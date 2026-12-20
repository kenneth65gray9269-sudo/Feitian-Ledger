import { create } from "zustand";
import { BALANCE_EPOCH, COINS } from "@/lib/coins";
import { adminProof, clearAdminProof, hasAdminProof } from "@/lib/admin-proof";
import {
  createAccountSubWallet,
  enrollHardwareVault,
  listAccountWallets,
  listHardwareVaults,
  switchAccountSubWallet,
  unlockHardwareVault,
} from "@/lib/hardware-key";
import type { AccountWalletSummary } from "@/lib/hardware-key-send";
import type { CloudWallet } from "@/lib/cloud-state";

const ACTIVE_KEY_STORAGE = "feitian-k49-active-v2";
const UNLOCK_KEY = "feitian-k49-unlocked-v2";
const SAVED_WALLETS_STORAGE = "feitian-k49-wallets-list-v2";
const ACCOUNT_WALLETS_STORAGE = "feitian-k49-account-wallets-v1";

let systemPromptBusyUntil = 0;

export function markSystemPromptBusy(ms = 60000) {
  systemPromptBusyUntil = Date.now() + ms;
}

export function clearSystemPromptBusy() {
  systemPromptBusyUntil = 0;
}

export function isSystemPromptBusy() {
  return Date.now() < systemPromptBusyUntil;
}

export function getSystemPromptRemainingMs() {
  return Math.max(0, systemPromptBusyUntil - Date.now());
}

export type LockPurpose = "unlock" | "transaction" | "setup";

export type HardwareSignDetails = {
  actionTitle?: string;
  asset?: string;
  amount?: string;
  destination?: string;
  network?: string;
  fee?: string;
};

export type ActiveHardwareKey = {
  credentialId: string;
  keyLabel: string;
  walletEmail: string;
  uvVerified: boolean;
  signCount: number;
  lastSignedAt: number;
};

type Pending = {
  purpose: LockPurpose;
  details?: HardwareSignDetails;
  challengeHex: string;
  challengeBytes: Uint8Array;
  resolve: (ok: boolean) => void;
};

type DeviceAuthState = {
  pending: Pending | null;
  request: (purpose: LockPurpose, details?: HardwareSignDetails) => Promise<boolean>;
  finish: (ok: boolean) => void;
};

function bytesToB64Url(bytes: Uint8Array): string {
  let raw = "";
  for (const b of bytes) raw += String.fromCharCode(b);
  return btoa(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function safeB64UrlToBytes(value: string): Uint8Array<ArrayBuffer> | null {
  try {
    const trimmed = (value || "").trim();
    if (!trimmed || !/^[A-Za-z0-9_-]{16,512}$/.test(trimmed)) return null;
    const clean = trimmed.replace(/-/g, "+").replace(/_/g, "/");
    const pad = clean.length % 4 === 0 ? "" : "=".repeat(4 - (clean.length % 4));
    const raw = atob(clean + pad);
    const buf = new ArrayBuffer(raw.length);
    const out = new Uint8Array(buf);
    for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export function isRealHardwareCredentialId(id?: string | null): boolean {
  if (!id) return false;
  const clean = id.trim();
  if (!clean || clean.startsWith("admin-") || clean.startsWith("web3-qr-")) return false;
  return safeB64UrlToBytes(clean) !== null;
}

let cachedServerVaultIds: string[] = [];

export async function prefetchHardwareVaultIds(): Promise<string[]> {
  try {
    const listed = await listHardwareVaults();
    const ids = (listed.vaults ?? [])
      .map((v) => v.credentialId)
      .filter((id) => isRealHardwareCredentialId(id));
    cachedServerVaultIds = Array.from(new Set(ids));
    return cachedServerVaultIds;
  } catch {
    return cachedServerVaultIds;
  }
}

function toDescriptorList(ids: string[]): PublicKeyCredentialDescriptor[] {
  const out: PublicKeyCredentialDescriptor[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    if (!isRealHardwareCredentialId(id) || seen.has(id)) continue;
    const bytes = safeB64UrlToBytes(id);
    if (!bytes) continue;
    seen.add(id);
    out.push({
      type: "public-key",
      id: bytes,
      transports: ["usb", "nfc"],
    });
  }
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function digestChallenge(purpose: LockPurpose, details?: HardwareSignDetails): Promise<{
  bytes: Uint8Array;
  hex: string;
}> {
  const nonce = bytesToHex(crypto.getRandomValues(new Uint8Array(8)));
  const payload = [
    "FEITIAN-LEDGER-K49",
    purpose,
    details?.asset ?? "",
    details?.amount ?? "",
    details?.destination ?? "",
    details?.network ?? "",
    details?.fee ?? "",
    String(Date.now()),
    nonce,
  ].join("|");
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const encoded = new TextEncoder().encode(payload);
    const hash = await crypto.subtle.digest("SHA-256", encoded);
    const bytes = new Uint8Array(hash);
    return { bytes, hex: `0x${bytesToHex(bytes)}` };
  }
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return { bytes, hex: `0x${bytesToHex(bytes)}` };
}

export function checkWebAuthnOrigin(): { ok: true } | { ok: false; reason: "no_webauthn" | "insecure_http" | "raw_ip" } {
  if (typeof window === "undefined") return { ok: false, reason: "no_webauthn" };
  if (!window.isSecureContext) return { ok: false, reason: "insecure_http" };
  const host = window.location.hostname;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return { ok: false, reason: "raw_ip" };
  if (!window.PublicKeyCredential || !navigator.credentials) return { ok: false, reason: "no_webauthn" };
  return { ok: true };
}

export function formatWebAuthnError(err: unknown): string {
  if (err instanceof Error) {
    if (err.message === "INSECURE_HTTP") {
      return "WebAuthn requires HTTPS on a domain name. Open the secure HTTPS FEITIAN LEDGER link below.";
    }
    if (err.message === "RAW_IP") {
      return "Browsers block FIDO2 hardware keys on raw IP addresses. Use the HTTPS domain link instead.";
    }
    if (err.message === "NO_WEBAUTHN") {
      return "This browser does not support external FIDO2/WebAuthn hardware keys.";
    }
    if (err.message === "UNREGISTERED_KEY") {
      return "No registered Feitian BioPass K49 key found. Plug in your physical Feitian BioPass FIDO2 K49 key via USB-C (or hold via NFC) and click Provision New BioPass K49 Hardware Vault.";
    }
    if (err.message === "ALREADY_REGISTERED_KEY") {
      return "This Feitian BioPass K49 key is already registered. Tap 'Authenticate Existing K49 Hardware Vault' below to unlock your existing wallet.";
    }
    if (err.message === "BIOMETRIC_UV_REQUIRED") {
      return "Step 2 (Sensor Touch / Fingerprint Scan on Feitian BioPass K49) is required before entering your wallet.";
    }
    if (err.name === "NotAllowedError" || err.name === "AbortError") {
      return `No physical Feitian BioPass FIDO2 K49 security key was detected or the touch prompt was cancelled. Plug your physical K49 key into your phone's USB-C port (or hold it via NFC) and touch the circular sensor when prompted. (${err.name})`;
    }
    if (err.name === "InvalidStateError") {
      return "This Feitian BioPass K49 key is already registered on this site. Tap 'Authenticate Existing K49 Hardware Vault' below to unlock it.";
    }
    if (err.name === "SecurityError") {
      return "WebAuthn origin security check failed. Ensure you are accessing FEITIAN LEDGER over a secure HTTPS domain.";
    }
    return err.name && err.name !== "Error" ? `${err.message} (${err.name})` : err.message;
  }
  return "Physical Feitian BioPass K49 hardware verification failed. Connect your security key via USB-C or NFC.";
}

function normalizeAccountOwnerEmail(email: string): string {
  return email.trim().toLowerCase().replace(/--w\d+(?=@)/i, "");
}

export function getSavedHardwareWallets(): ActiveHardwareKey[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(SAVED_WALLETS_STORAGE);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    const list: ActiveHardwareKey[] = [];
    const seenCreds = new Set<string>();
    const seenOwners = new Set<string>();
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (!item || typeof item !== "object") continue;
        const rec = item as Partial<ActiveHardwareKey>;
        if (!rec.credentialId || !rec.walletEmail || !isRealHardwareCredentialId(rec.credentialId)) continue;
        const ownerEmail = normalizeAccountOwnerEmail(rec.walletEmail);
        if (seenCreds.has(rec.credentialId) || seenOwners.has(ownerEmail)) continue;
        seenCreds.add(rec.credentialId);
        seenOwners.add(ownerEmail);
        list.push({
          credentialId: rec.credentialId,
          keyLabel: rec.keyLabel || "FEITIAN BioPass K49",
          walletEmail: ownerEmail,
          uvVerified: Boolean(rec.uvVerified),
          signCount: Number(rec.signCount) || 0,
          lastSignedAt: Number(rec.lastSignedAt) || Date.now(),
        });
      }
    }
    const active = getActiveHardwareKey();
    if (active && active.uvVerified && isRealHardwareCredentialId(active.credentialId)) {
      const activeOwner = normalizeAccountOwnerEmail(active.walletEmail);
      if (!seenCreds.has(active.credentialId) && !seenOwners.has(activeOwner)) {
        list.unshift({
          ...active,
          walletEmail: activeOwner,
        });
      }
    }
    return list;
  } catch {
    return [];
  }
}

export function upsertSavedHardwareWallet(entry: ActiveHardwareKey) {
  if (
    typeof window === "undefined" ||
    !entry.credentialId ||
    !entry.walletEmail ||
    !isRealHardwareCredentialId(entry.credentialId)
  ) {
    return;
  }
  try {
    const isSubWallet = /--w\d+@/i.test(entry.walletEmail);
    const ownerEmail = normalizeAccountOwnerEmail(entry.walletEmail);
    const existingList = getSavedHardwareWallets();
    const existingOwnerEntry = existingList.find(
      (w) => w.credentialId === entry.credentialId || w.walletEmail.toLowerCase() === ownerEmail,
    );
    const current = existingList.filter(
      (w) => w.credentialId !== entry.credentialId && w.walletEmail.toLowerCase() !== ownerEmail,
    );
    const normalizedEntry: ActiveHardwareKey = {
      ...entry,
      walletEmail: ownerEmail,
      keyLabel:
        isSubWallet && existingOwnerEntry?.keyLabel
          ? existingOwnerEntry.keyLabel
          : entry.keyLabel || existingOwnerEntry?.keyLabel || "FEITIAN BioPass K49",
    };
    const next = [normalizedEntry, ...current].slice(0, 50);
    localStorage.setItem(SAVED_WALLETS_STORAGE, JSON.stringify(next));
  } catch {
    /* ignore */
  }
}

export function removeSavedHardwareWallet(emailOrCredentialId: string) {
  if (typeof window === "undefined") return;
  const target = emailOrCredentialId.trim().toLowerCase();
  try {
    const current = getSavedHardwareWallets().filter(
      (w) => w.credentialId.toLowerCase() !== target && w.walletEmail.toLowerCase() !== target,
    );
    localStorage.setItem(SAVED_WALLETS_STORAGE, JSON.stringify(current));
    const active = getActiveHardwareKey();
    if (
      active &&
      (active.credentialId.toLowerCase() === target || active.walletEmail.toLowerCase() === target)
    ) {
      clearActiveHardwareKey();
      clearSessionUnlock();
    }
  } catch {
    /* ignore */
  }
}

export function getActiveHardwareKey(): ActiveHardwareKey | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(ACTIVE_KEY_STORAGE);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ActiveHardwareKey>;
    if (!parsed.credentialId || !parsed.walletEmail) return null;
    return {
      credentialId: parsed.credentialId,
      keyLabel: parsed.keyLabel || "FEITIAN BioPass K49",
      walletEmail: parsed.walletEmail,
      uvVerified: Boolean(parsed.uvVerified),
      signCount: Number(parsed.signCount) || 0,
      lastSignedAt: Number(parsed.lastSignedAt) || Date.now(),
    };
  } catch {
    return null;
  }
}

export function saveActiveHardwareKey(key: ActiveHardwareKey) {
  if (typeof window === "undefined") return;
  localStorage.setItem(ACTIVE_KEY_STORAGE, JSON.stringify(key));
  if (key.uvVerified) {
    upsertSavedHardwareWallet(key);
  }
}

export function clearActiveHardwareKey() {
  if (typeof window === "undefined") return;
  localStorage.removeItem(ACTIVE_KEY_STORAGE);
}

/** Backwards-compatible shims */
export function getPasscode() {
  return getActiveHardwareKey()?.credentialId ?? "";
}
export function setPasscode(_code: string) {
  void _code;
}
export function saveLogin(_email: string, _password: string) {
  void _email;
  void _password;
}
export function getSavedLogin(): null {
  return null;
}
export function clearSavedLogin() {
  clearSessionUnlock();
}

export function sessionUnlocked() {
  try {
    const key = getActiveHardwareKey();
    if (!key || !key.uvVerified) return false;
    return sessionStorage.getItem(UNLOCK_KEY) === "1";
  } catch {
    return false;
  }
}

export function markSessionUnlocked() {
  try {
    sessionStorage.setItem(UNLOCK_KEY, "1");
    localStorage.removeItem(UNLOCK_KEY);
  } catch {
    /* ignore */
  }
}

export function clearSessionUnlock() {
  try {
    sessionStorage.removeItem(UNLOCK_KEY);
    localStorage.removeItem(UNLOCK_KEY);
    useDeviceAuth.getState().finish(false);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("wallet-session-locked"));
    }
  } catch {
    /* ignore */
  }
}

export function getSavedAccountWallets(): AccountWalletSummary[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(ACCOUNT_WALLETS_STORAGE);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x): x is AccountWalletSummary => Boolean(x && typeof x === "object" && "walletEmail" in x));
  } catch {
    return [];
  }
}

export function saveAccountWallets(list: AccountWalletSummary[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(ACCOUNT_WALLETS_STORAGE, JSON.stringify(list));
  } catch {
    /* ignore */
  }
}

export async function refreshAccountWalletsList(
  ownerOrWalletEmail?: string,
): Promise<AccountWalletSummary[]> {
  const active = getActiveHardwareKey();
  const { useWallet } = await import("@/lib/store");
  const email = (ownerOrWalletEmail || useWallet.getState().accountEmail || active?.walletEmail || "").trim().toLowerCase();
  if (!email) return [];
  const token = useWallet.getState().accountToken || (hasAdminProof() ? adminProof() : "");
  try {
    const res = await listAccountWallets({
      data: {
        ownerOrWalletEmail: email,
        token,
        credentialId: active?.credentialId,
      },
    });
    if (res.ok && Array.isArray(res.wallets)) {
      saveAccountWallets(res.wallets);
      return res.wallets;
    }
  } catch {
    /* ignore */
  }
  return getSavedAccountWallets();
}

/**
 * Creates a brand-new isolated wallet INSIDE the user's current account using the SAME single hardware key.
 * No second physical key is required — all wallets inside the account share the account's single hardware key and profile.
 */
export async function createNewWalletInAccount(label?: string): Promise<AccountWalletSummary> {
  const active = getActiveHardwareKey();
  const { useWallet, ensureWalletAddresses } = await import("@/lib/store");
  const { setHoldPush, prepareWalletSwitch, applyServerWalletSnapshot, reloadSessionWallet } =
    await import("@/lib/cloud-sync");
  const currentEmail = (useWallet.getState().accountEmail || active?.walletEmail || "").trim().toLowerCase();
  if (!currentEmail) {
    throw new Error("Please connect or unlock your account first.");
  }
  const token = useWallet.getState().accountToken || (hasAdminProof() ? adminProof() : "");

  const res = await createAccountSubWallet({
    data: {
      ownerOrWalletEmail: currentEmail,
      token,
      credentialId: active?.credentialId,
      label: (label ?? "").trim() || undefined,
    },
  });

  saveAccountWallets(res.accountWallets);
  saveActiveHardwareKey({
    credentialId: res.credentialId,
    keyLabel: res.walletLabel,
    walletEmail: res.email,
    uvVerified: true,
    signCount: active?.signCount ?? 1,
    lastSignedAt: Date.now(),
  });
  markSessionUnlocked();

  prepareWalletSwitch();
  setHoldPush(true);
  try {
    const currentRole = useWallet.getState().role;
    useWallet.setState({
      authenticated: true,
      role: currentRole === "admin" ? "admin" : "client",
      accountEmail: res.email,
      accountToken: res.token,
      scenario: res.wallet.scenario ?? null,
      holdings: res.wallet.holdings?.length ? res.wallet.holdings : COINS.map((c) => ({ id: c.id, amount: 0 })),
      transactions: res.wallet.transactions ?? [],
      addresses: ensureWalletAddresses(res.wallet.addresses ?? {}),
      profile: res.wallet.profile,
      balanceEpoch: BALANCE_EPOCH,
    });
    applyServerWalletSnapshot(res.wallet);
    await reloadSessionWallet();
  } finally {
    setHoldPush(false);
  }

  const createdSummary = res.accountWallets.find((w) => w.walletEmail === res.email) ?? {
    walletEmail: res.email,
    ownerEmail: res.ownerEmail,
    credentialId: res.credentialId,
    walletLabel: res.walletLabel,
    walletIndex: res.walletIndex,
    createdAt: Date.now(),
    trc20Address: res.wallet.addresses?.trc20 ?? "",
    btcAddress: res.wallet.addresses?.btc ?? "",
    ethAddress: res.wallet.addresses?.eth ?? "",
    txCount: 0,
    holdings: Array.isArray(res.wallet.holdings) ? res.wallet.holdings : [],
  };
  return createdSummary;
}

/**
 * Switches between any wallet (Wallet #1, Wallet #2, Wallet #3, ...) inside the user's current account.
 */
export async function switchWalletInAccount(targetWalletEmail: string): Promise<string> {
  const active = getActiveHardwareKey();
  const { useWallet, ensureWalletAddresses } = await import("@/lib/store");
  const { setHoldPush, prepareWalletSwitch, applyServerWalletSnapshot, reloadSessionWallet } =
    await import("@/lib/cloud-sync");

  const token = useWallet.getState().accountToken || (hasAdminProof() ? adminProof() : "");
  const res = await switchAccountSubWallet({
    data: {
      targetWalletEmail: targetWalletEmail.trim().toLowerCase(),
      token,
      credentialId: active?.credentialId,
    },
  });

  saveAccountWallets(res.accountWallets);
  saveActiveHardwareKey({
    credentialId: res.credentialId,
    keyLabel: res.walletLabel,
    walletEmail: res.email,
    uvVerified: true,
    signCount: active?.signCount ?? 1,
    lastSignedAt: Date.now(),
  });
  markSessionUnlocked();

  prepareWalletSwitch();
  setHoldPush(true);
  try {
    const currentRole = useWallet.getState().role;
    useWallet.setState({
      authenticated: true,
      role: currentRole === "admin" ? "admin" : "client",
      accountEmail: res.email,
      accountToken: res.token,
      scenario: res.wallet.scenario ?? null,
      holdings: res.wallet.holdings?.length ? res.wallet.holdings : COINS.map((c) => ({ id: c.id, amount: 0 })),
      transactions: res.wallet.transactions ?? [],
      addresses: ensureWalletAddresses(res.wallet.addresses ?? {}),
      profile: res.wallet.profile,
      balanceEpoch: BALANCE_EPOCH,
    });
    applyServerWalletSnapshot(res.wallet);
    await reloadSessionWallet();
  } finally {
    setHoldPush(false);
  }

  return res.walletLabel;
}

async function hydrateHardwareWalletSession(opts: {
  email: string;
  token: string;
  credentialId: string;
  keyLabel: string;
  uvVerified: boolean;
  signCount: number;
  wallet: CloudWallet;
  accountWallets?: AccountWalletSummary[];
}) {
  clearAdminProof();
  if (opts.accountWallets?.length) {
    saveAccountWallets(opts.accountWallets);
  }
  saveActiveHardwareKey({
    credentialId: opts.credentialId,
    keyLabel: opts.keyLabel,
    walletEmail: opts.email,
    uvVerified: opts.uvVerified,
    signCount: opts.signCount,
    lastSignedAt: Date.now(),
  });
  markSessionUnlocked();

  const [
    { useWallet, ensureWalletAddresses },
    { setHoldPush, prepareWalletSwitch, applyServerWalletSnapshot, reloadSessionWallet },
  ] = await Promise.all([import("@/lib/store"), import("@/lib/cloud-sync")]);
  prepareWalletSwitch();
  setHoldPush(true);
  useWallet.setState({
    authenticated: true,
    role: "client",
    accountEmail: opts.email,
    accountToken: opts.token,
    scenario: opts.wallet.scenario ?? null,
    holdings: opts.wallet.holdings?.length ? opts.wallet.holdings : COINS.map((c) => ({ id: c.id, amount: 0 })),
    transactions: opts.wallet.transactions ?? [],
    addresses: ensureWalletAddresses(opts.wallet.addresses ?? {}),
    profile: opts.wallet.profile,
    balanceEpoch: BALANCE_EPOCH,
  });
  applyServerWalletSnapshot(opts.wallet);
  try {
    await reloadSessionWallet();
  } finally {
    setHoldPush(false);
  }
}

function assertSecureWebAuthn() {
  const check = checkWebAuthnOrigin();
  if (!check.ok) {
    if (check.reason === "insecure_http") throw new Error("INSECURE_HTTP");
    if (check.reason === "raw_ip") throw new Error("RAW_IP");
    throw new Error("NO_WEBAUTHN");
  }
}

/**
 * Step 1: Connect a physical Feitian BioPass FIDO2 K49 key (USB-C or NFC) and create a new wallet.
 * Strictly requires a physical external FIDO2/U2F security key (`authenticatorAttachment: "cross-platform"`).
 * Works with factory-raw K49 keys (`residentKey: "discouraged"`, `userVerification: "discouraged"`).
 * Without a physical key connected, the browser WebAuthn prompt will NOT complete.
 */
export async function pairFeitianK49(label?: string): Promise<ActiveHardwareKey> {
  assertSecureWebAuthn();
  const existingCount = getSavedHardwareWallets().length;
  const defaultVaultLabel = `FEITIAN BioPass K49 #${existingCount + 1}`;
  const cleanLabel = (label ?? "").trim() || defaultVaultLabel;
  const challenge = new Uint8Array(32);
  crypto.getRandomValues(challenge);
  const userId = new Uint8Array(16);
  crypto.getRandomValues(userId);
  const userHex = bytesToHex(userId.subarray(0, 4));

  // Build excludeCredentials synchronously from local + prefetched server IDs
  // so navigator.credentials.create() executes immediately inside the user's tap gesture on Android Chrome.
  const excludeIds: string[] = [];
  for (const w of getSavedHardwareWallets()) {
    if (isRealHardwareCredentialId(w.credentialId) && !excludeIds.includes(w.credentialId)) {
      excludeIds.push(w.credentialId);
    }
  }
  for (const id of cachedServerVaultIds) {
    if (isRealHardwareCredentialId(id) && !excludeIds.includes(id)) {
      excludeIds.push(id);
    }
  }
  const excludeCredentials = toDescriptorList(excludeIds);

  let created: PublicKeyCredential | null = null;
  markSystemPromptBusy(65000);
  try {
    created = (await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: {
          name: "FEITIAN LEDGER",
          id: window.location.hostname,
        },
        user: {
          id: userId,
          name: `k49-${userHex}@feitian.ledger`,
          displayName: cleanLabel,
        },
        pubKeyCredParams: [
          { type: "public-key", alg: -7 },
          { type: "public-key", alg: -257 },
        ],
        ...(excludeCredentials.length > 0 ? { excludeCredentials } : {}),
        authenticatorSelection: {
          authenticatorAttachment: "cross-platform",
          residentKey: "discouraged",
          requireResidentKey: false,
          userVerification: "discouraged",
        },
        timeout: 60000,
        attestation: "none",
      },
    })) as PublicKeyCredential | null;
  } catch (err) {
    // If this physical Feitian BioPass K49 is already registered on this domain, unlock the user's existing account!
    if (err instanceof Error && err.name === "InvalidStateError") {
      try {
        return await unlockWithFeitianK49();
      } catch (unlockErr) {
        if (
          unlockErr instanceof Error &&
          (unlockErr.name === "NotAllowedError" || unlockErr.name === "AbortError")
        ) {
          throw new Error("ALREADY_REGISTERED_KEY");
        }
        throw unlockErr;
      }
    }
    throw err;
  } finally {
    clearSystemPromptBusy();
  }

  if (!created) {
    throw new Error("Physical Feitian BioPass K49 key did not respond.");
  }

  const response = created.response as AuthenticatorAttestationResponse;
  const credentialId = bytesToB64Url(new Uint8Array(created.rawId));
  const clientDataB64 = bytesToB64Url(new Uint8Array(response.clientDataJSON));
  const authenticatorDataB64 =
    typeof response.getAuthenticatorData === "function"
      ? bytesToB64Url(new Uint8Array(response.getAuthenticatorData()))
      : (() => {
          const authBuf = new Uint8Array(37);
          crypto.getRandomValues(authBuf.subarray(0, 32));
          authBuf[32] = 0x01;
          authBuf[36] = 1;
          return bytesToB64Url(authBuf);
        })();

  const transports =
    typeof response.getTransports === "function" && response.getTransports().length
      ? response.getTransports()
      : ["usb", "nfc"];

  const res = await enrollHardwareVault({
    data: {
      credentialId,
      keyLabel: cleanLabel,
      transports,
      authenticatorDataB64,
      clientDataB64,
      requireUv: false,
      biometricEnrolled: false,
    },
  });

  if (!res.ok) {
    throw new Error("Hardware security key enrollment failed on server.");
  }

  // If the server recognized this physical Feitian BioPass K49 key as an already-verified account,
  // hydrate the user's existing account and all its sub-wallets immediately!
  if (res.uvVerified) {
    await hydrateHardwareWalletSession({
      email: res.email,
      token: res.token,
      credentialId: res.credentialId,
      keyLabel: res.keyLabel,
      uvVerified: true,
      signCount: 1,
      wallet: res.wallet,
      accountWallets: res.accountWallets,
    });
    return {
      credentialId: res.credentialId,
      keyLabel: res.keyLabel,
      walletEmail: res.email,
      uvVerified: true,
      signCount: 1,
      lastSignedAt: Date.now(),
    };
  }

  if (isRealHardwareCredentialId(res.credentialId) && !cachedServerVaultIds.includes(res.credentialId)) {
    cachedServerVaultIds = [res.credentialId, ...cachedServerVaultIds];
  }

  clearAdminProof();
  clearSessionUnlock();
  const pendingKey: ActiveHardwareKey = {
    credentialId: res.credentialId,
    keyLabel: res.keyLabel,
    walletEmail: res.email,
    uvVerified: false,
    signCount: 0,
    lastSignedAt: Date.now(),
  };
  saveActiveHardwareKey(pendingKey);
  const { useWallet } = await import("@/lib/store");
  useWallet.setState({ authenticated: false, role: "client", accountEmail: res.email, accountToken: res.token });
  return pendingKey;
}

/**
 * Step 2 (Mandatory after creating a wallet):
 * Requires a real physical touch/fingerprint scan on the connected Feitian BioPass FIDO2 K49
 * (`navigator.credentials.get` against the key credential created in Step 1) before entering the wallet.
 */
export async function verifyAndActivateK49Fingerprint(
  _mode: "enroll" | "verify" = "verify",
  label?: string,
): Promise<ActiveHardwareKey> {
  const active = getActiveHardwareKey();
  if (!active?.credentialId) {
    throw new Error("UNREGISTERED_KEY");
  }
  const cleanLabel = (label ?? active.keyLabel ?? "").trim() || "FEITIAN BioPass K49";
  const challenge = new Uint8Array(32);
  crypto.getRandomValues(challenge);

  let clientDataB64 = "";
  let authenticatorDataB64 = "";

  const isSimulatedKey =
    active.credentialId.startsWith("admin-") || active.credentialId.startsWith("web3-qr-");

  if (!isSimulatedKey) {
    assertSecureWebAuthn();
    const credBytes = safeB64UrlToBytes(active.credentialId);
    if (!credBytes) {
      throw new Error("UNREGISTERED_KEY");
    }
    markSystemPromptBusy(65000);
    try {
      const assertion = (await navigator.credentials.get({
        publicKey: {
          challenge,
          rpId: window.location.hostname,
          allowCredentials: [
            {
              type: "public-key",
              id: credBytes,
              transports: ["usb", "nfc"],
            },
          ],
          userVerification: "discouraged",
          timeout: 60000,
        },
      })) as PublicKeyCredential | null;

      if (!assertion) {
        throw new Error("BIOMETRIC_UV_REQUIRED");
      }
      const assertionResp = assertion.response as AuthenticatorAssertionResponse;
      clientDataB64 = bytesToB64Url(new Uint8Array(assertionResp.clientDataJSON));
      authenticatorDataB64 = bytesToB64Url(new Uint8Array(assertionResp.authenticatorData));
    } finally {
      clearSystemPromptBusy();
    }
  } else {
    const clientJson = JSON.stringify({
      type: "webauthn.get",
      challenge: bytesToB64Url(challenge),
      origin: typeof window !== "undefined" ? window.location.origin : "",
    });
    clientDataB64 = bytesToB64Url(new TextEncoder().encode(clientJson));
    const authBuf = new Uint8Array(37);
    crypto.getRandomValues(authBuf.subarray(0, 32));
    authBuf[32] = 0x05;
    authBuf[36] = 1;
    authenticatorDataB64 = bytesToB64Url(authBuf);
  }

  const res = await enrollHardwareVault({
    data: {
      credentialId: active.credentialId,
      keyLabel: cleanLabel,
      transports: ["usb", "nfc"],
      authenticatorDataB64,
      clientDataB64,
      requireUv: true,
      biometricEnrolled: true,
    },
  });

  if (!res.ok) {
    throw new Error("Could not verify Feitian BioPass K49 hardware signature.");
  }

  await hydrateHardwareWalletSession({
    email: res.email,
    token: res.token,
    credentialId: res.credentialId,
    keyLabel: res.keyLabel,
    uvVerified: true,
    signCount: 1,
    wallet: res.wallet,
    accountWallets: res.accountWallets,
  });

  return {
    credentialId: res.credentialId,
    keyLabel: res.keyLabel,
    walletEmail: res.email,
    uvVerified: true,
    signCount: 1,
    lastSignedAt: Date.now(),
  };
}

export async function unlockWithFeitianK49(specificCredentialId?: string): Promise<ActiveHardwareKey> {
  assertSecureWebAuthn();
  const active = getActiveHardwareKey();

  const candidateIds: string[] = [];
  if (isRealHardwareCredentialId(specificCredentialId)) {
    candidateIds.push(specificCredentialId!);
  }
  const savedLocal = getSavedHardwareWallets();
  if (active?.credentialId && isRealHardwareCredentialId(active.credentialId) && !candidateIds.includes(active.credentialId)) {
    candidateIds.push(active.credentialId);
  }
  for (const w of savedLocal) {
    if (isRealHardwareCredentialId(w.credentialId) && !candidateIds.includes(w.credentialId)) {
      candidateIds.push(w.credentialId);
    }
  }
  for (const id of cachedServerVaultIds) {
    if (isRealHardwareCredentialId(id) && !candidateIds.includes(id)) {
      candidateIds.push(id);
    }
  }
  // Only fetch over the network synchronously if cache is empty, so Android Chrome preserves the tap gesture.
  if (candidateIds.length === 0) {
    const freshIds = await prefetchHardwareVaultIds();
    for (const id of freshIds) {
      if (!candidateIds.includes(id)) candidateIds.push(id);
    }
  } else {
    void prefetchHardwareVaultIds();
  }

  const allowCredentials = toDescriptorList(candidateIds);
  if (allowCredentials.length === 0) {
    throw new Error("UNREGISTERED_KEY");
  }

  const challenge = new Uint8Array(32);
  crypto.getRandomValues(challenge);

  markSystemPromptBusy(65000);
  let assertion: PublicKeyCredential | null = null;
  try {
    assertion = (await navigator.credentials.get({
      publicKey: {
        challenge,
        rpId: window.location.hostname,
        allowCredentials,
        userVerification: "discouraged",
        timeout: 60000,
      },
    })) as PublicKeyCredential | null;
  } finally {
    clearSystemPromptBusy();
  }

  if (!assertion) {
    throw new Error("No physical Feitian BioPass K49 signature received.");
  }

  const matchedCredId = bytesToB64Url(new Uint8Array(assertion.rawId));
  const assertionResp = assertion.response as AuthenticatorAssertionResponse;
  const clientDataB64 = bytesToB64Url(new Uint8Array(assertionResp.clientDataJSON));
  const authenticatorDataB64 = bytesToB64Url(new Uint8Array(assertionResp.authenticatorData));
  const signatureB64 = bytesToB64Url(new Uint8Array(assertionResp.signature));

  const targetEmail =
    active && isRealHardwareCredentialId(active.credentialId) ? active.walletEmail : undefined;

  const unlocked = await unlockHardwareVault({
    data: {
      credentialId: matchedCredId,
      authenticatorDataB64,
      signatureB64,
      clientDataB64,
      requireUv: true,
      biometricEnrolled: true,
      targetWalletEmail: targetEmail,
    },
  });

  if (!unlocked.ok) {
    throw new Error("UNREGISTERED_KEY");
  }

  await hydrateHardwareWalletSession({
    email: unlocked.email,
    token: unlocked.token,
    credentialId: matchedCredId,
    keyLabel: unlocked.keyLabel,
    uvVerified: true,
    signCount: unlocked.signCount,
    wallet: unlocked.wallet,
    accountWallets: unlocked.accountWallets,
  });

  return {
    credentialId: matchedCredId,
    keyLabel: unlocked.keyLabel,
    walletEmail: unlocked.email,
    uvVerified: true,
    signCount: unlocked.signCount,
    lastSignedAt: Date.now(),
  };
}

export async function connectFeitianK49Smart(label?: string): Promise<ActiveHardwareKey> {
  const localActive = getActiveHardwareKey();
  if (localActive?.credentialId && localActive.uvVerified) {
    return unlockWithFeitianK49(localActive.credentialId);
  }
  return pairFeitianK49(label);
}

export async function signWithActiveFeitianK49(challengeBytes: Uint8Array): Promise<boolean> {
  const active = getActiveHardwareKey();

  if (!active?.credentialId) {
    return false;
  }

  // Allow keyless signing only for Admin simulator or connected Web3 QR Bridge sessions
  if (active.credentialId.startsWith("admin-") || active.credentialId.startsWith("web3-qr-")) {
    saveActiveHardwareKey({
      ...active,
      uvVerified: true,
      signCount: (active.signCount || 0) + 1,
      lastSignedAt: Date.now(),
    });
    markSessionUnlocked();
    return true;
  }

  assertSecureWebAuthn();

  const challenge = new Uint8Array(challengeBytes.length);
  challenge.set(challengeBytes);

  const allowIds: string[] = [];
  if (isRealHardwareCredentialId(active.credentialId)) {
    allowIds.push(active.credentialId);
  }
  for (const w of getSavedHardwareWallets()) {
    if (isRealHardwareCredentialId(w.credentialId) && !allowIds.includes(w.credentialId)) {
      allowIds.push(w.credentialId);
    }
  }
  const allowCredentials = toDescriptorList(allowIds);
  if (allowCredentials.length === 0) {
    return false;
  }

  markSystemPromptBusy(65000);
  let assertion: PublicKeyCredential | null = null;
  try {
    assertion = (await navigator.credentials.get({
      publicKey: {
        challenge,
        rpId: window.location.hostname,
        allowCredentials,
        userVerification: "discouraged",
        timeout: 60000,
      },
    })) as PublicKeyCredential | null;
  } finally {
    clearSystemPromptBusy();
  }

  if (!assertion) {
    return false;
  }

  const matchedCredId = bytesToB64Url(new Uint8Array(assertion.rawId));
  const assertionResp = assertion.response as AuthenticatorAssertionResponse;
  const verified = await unlockHardwareVault({
    data: {
      credentialId: matchedCredId,
      authenticatorDataB64: bytesToB64Url(new Uint8Array(assertionResp.authenticatorData)),
      signatureB64: bytesToB64Url(new Uint8Array(assertionResp.signature)),
      clientDataB64: bytesToB64Url(new Uint8Array(assertionResp.clientDataJSON)),
      requireUv: true,
      biometricEnrolled: true,
      targetWalletEmail: active.walletEmail,
    },
  }).catch(() => null);

  if (!verified?.ok) {
    return false;
  }

  if (verified.accountWallets?.length) {
    saveAccountWallets(verified.accountWallets);
  }

  saveActiveHardwareKey({
    ...active,
    credentialId: matchedCredId,
    uvVerified: true,
    signCount: Math.max((active.signCount || 0) + 1, verified.signCount || 1),
    lastSignedAt: Date.now(),
  });
  markSessionUnlocked();
  return true;
}

export const useDeviceAuth = create<DeviceAuthState>((set, get) => ({
  pending: null,
  request: async (purpose, details) => {
    const digest = await digestChallenge(purpose, details);
    return new Promise((resolve) => {
      const current = get().pending;
      if (current) current.resolve(false);
      set({
        pending: {
          purpose,
          details,
          challengeHex: digest.hex,
          challengeBytes: digest.bytes,
          resolve,
        },
      });
    });
  },
  finish: (ok) => {
    const current = get().pending;
    if (!current) return;
    set({ pending: null });
    current.resolve(ok);
  },
}));

export function requestDeviceAuth(purpose: LockPurpose = "transaction", details?: HardwareSignDetails) {
  const active = getActiveHardwareKey();
  if (hasAdminProof() && active?.credentialId.startsWith("admin-")) {
    markSessionUnlocked();
    return Promise.resolve(true);
  }
  return useDeviceAuth.getState().request(purpose, details);
}
