import { randomBytes } from "node:crypto";
import { getSql } from "@/lib/db";
import { FEITIAN_PRIMARY_EMAIL } from "@/lib/addresses";
import { ADMIN_ACCOUNT } from "@/lib/auth-config";
import { hashPassword, sessionMatches } from "@/lib/accounts-send";
import { settlePrivate } from "@/lib/transfer-send";
import { loadAppState, type CloudWallet } from "@/lib/cloud-state";
import { ensureUserWallet, getAccountOwnerEmail } from "@/lib/user-wallet-send";

export type HardwareVaultSummary = {
  credentialId: string;
  walletEmail: string;
  keyLabel: string;
  transports: string[];
  uvVerified: boolean;
  signCount: number;
  createdAt: number;
  lastUsedAt: number;
  trc20Address: string;
  btcAddress: string;
  ethAddress: string;
};

export type AccountWalletSummary = {
  walletEmail: string;
  ownerEmail: string;
  credentialId: string;
  walletLabel: string;
  walletIndex: number;
  createdAt: number;
  trc20Address: string;
  btcAddress: string;
  ethAddress: string;
  txCount: number;
  holdings: { id: string; amount: number }[];
};

const PRIMARY_VAULT_EMAIL = FEITIAN_PRIMARY_EMAIL.toLowerCase();

let schemaReady = false;

async function ensureHardwareSchema() {
  if (schemaReady) return;
  const sql = await getSql();
  await sql.query(
    `create table if not exists hardware_keys (
      credential_id text primary key,
      wallet_email  text not null,
      key_label     text not null,
      transports    text not null default '["usb","nfc"]',
      uv_verified   boolean not null default false,
      sign_count    bigint not null default 0,
      created_at    bigint not null,
      last_used_at  bigint not null
    )`,
  );
  await sql.query(
    `create table if not exists account_wallets (
      wallet_email  text primary key,
      owner_email   text not null,
      credential_id text not null default '',
      wallet_label  text not null default 'Wallet #1 (Main)',
      wallet_index  integer not null default 1,
      created_at    bigint not null
    )`,
  );
  await sql.query(
    `create table if not exists app_accounts (
      email text primary key,
      password_hash text not null,
      created_at bigint not null
    )`,
  );
  await sql.query(`alter table app_accounts add column if not exists session_token text not null default ''`);
  schemaReady = true;
}

function decodeBase64Url(input: string): Buffer {
  const clean = input.trim().replace(/-/g, "+").replace(/_/g, "/");
  const pad = clean.length % 4 === 0 ? "" : "=".repeat(4 - (clean.length % 4));
  return Buffer.from(clean + pad, "base64");
}

function parseClientData(clientDataB64: string, expectedType: "webauthn.create" | "webauthn.get"): boolean {
  try {
    const raw = decodeBase64Url(clientDataB64).toString("utf8");
    const parsed = JSON.parse(raw) as { type?: string; challenge?: string };
    return parsed.type === expectedType && typeof parsed.challenge === "string" && parsed.challenge.length >= 16;
  } catch {
    return false;
  }
}

export function parseAuthenticatorData(b64Url: string): {
  ok: boolean;
  up: boolean;
  uv: boolean;
  signCount: number;
} {
  try {
    const buf = decodeBase64Url(b64Url);
    if (buf.length < 37) return { ok: false, up: false, uv: false, signCount: 0 };
    const flags = buf[32];
    const up = (flags & 0x01) !== 0;
    const uv = (flags & 0x04) !== 0;
    const signCount = buf.readUInt32BE(33);
    return { ok: up, up, uv, signCount };
  } catch {
    return { ok: false, up: false, uv: false, signCount: 0 };
  }
}

async function ensureHardwareAccountSession(email: string): Promise<string> {
  const cleanEmail = email.trim().toLowerCase();
  const sql = await getSql();
  const rows = await sql.query<{ session_token: string }>(
    "select session_token from app_accounts where lower(email) = $1",
    [cleanEmail],
  );
  if (!rows[0]) {
    const token = randomBytes(24).toString("hex");
    const hash = await hashPassword(randomBytes(32).toString("hex"));
    await sql.query(
      "insert into app_accounts (email, password_hash, created_at, session_token) values ($1, $2, $3, $4)",
      [cleanEmail, hash, Date.now(), token],
    );
    return token;
  }
  const existing = rows[0].session_token || "";
  if (existing.length >= 20) return existing;
  const fresh = randomBytes(24).toString("hex");
  await sql.query("update app_accounts set session_token = $1 where lower(email) = $2", [fresh, cleanEmail]);
  return fresh;
}

async function verifyAccountWalletAuth(targetOrOwnerEmail: string, token?: string): Promise<boolean> {
  const cleanEmail = (targetOrOwnerEmail || "").trim().toLowerCase();
  const cleanToken = (token || "").trim();
  if (!cleanEmail || !cleanToken || cleanToken === "admin-session") return false;
  if (cleanToken === ADMIN_ACCOUNT.password) return true;
  if (cleanToken.length < 20) return false;
  if (await sessionMatches(cleanEmail, cleanToken)) return true;
  const ownerEmail = getAccountOwnerEmail(cleanEmail);
  if (ownerEmail !== cleanEmail && (await sessionMatches(ownerEmail, cleanToken))) return true;
  return false;
}

async function loadFeitianPrimaryVault(): Promise<CloudWallet> {
  const settled = await settlePrivate(PRIMARY_VAULT_EMAIL);
  if (settled) return settled;
  const snap = await loadAppState();
  if (snap.wallet) return snap.wallet;
  throw new Error("Unable to load FEITIAN primary vault state.");
}

async function loadVaultForEmail(walletEmail: string): Promise<CloudWallet> {
  const normalized = walletEmail.trim().toLowerCase();
  if (normalized === PRIMARY_VAULT_EMAIL) {
    return loadFeitianPrimaryVault();
  }
  const settled = await settlePrivate(normalized).catch(() => null);
  if (settled) return settled;
  return ensureUserWallet(normalized);
}

export async function listHardwareVaultsServer(): Promise<{ ok: true; vaults: HardwareVaultSummary[] }> {
  await ensureHardwareSchema();
  const sql = await getSql();
  const rows = await sql.query<{
    credential_id: string;
    transports: string;
    uv_verified: boolean;
    sign_count: number;
    created_at: number;
    last_used_at: number;
  }>(
    `select credential_id, transports, uv_verified, sign_count, created_at, last_used_at
     from hardware_keys
     where credential_id not like 'admin-k49-%'
     order by last_used_at desc
     limit 500`,
  );

  const vaults: HardwareVaultSummary[] = [];
  for (const row of rows) {
    let transports = ["usb", "nfc"];
    try {
      const parsed = JSON.parse(row.transports) as unknown;
      if (Array.isArray(parsed)) transports = parsed.filter((x): x is string => typeof x === "string");
    } catch {
      /* ignore */
    }
    // Never expose user names, emails, or wallet addresses on the public pre-login endpoint
    vaults.push({
      credentialId: row.credential_id,
      walletEmail: "",
      keyLabel: "FEITIAN BioPass K49",
      transports,
      uvVerified: Boolean(row.uv_verified),
      signCount: Number(row.sign_count) || 0,
      createdAt: Number(row.created_at) || 0,
      lastUsedAt: Number(row.last_used_at) || 0,
      trc20Address: "",
      btcAddress: "",
      ethAddress: "",
    });
  }
  return { ok: true as const, vaults };
}

export async function enrollHardwareVaultServer(input: {
  credentialId: string;
  keyLabel?: string;
  transports?: string[];
  authenticatorDataB64?: string;
  clientDataB64: string;
  requireUv?: boolean;
  biometricEnrolled?: boolean;
}): Promise<
  | {
      ok: true;
      email: string;
      token: string;
      keyLabel: string;
      credentialId: string;
      uvVerified: boolean;
      wallet: CloudWallet;
      accountWallets: AccountWalletSummary[];
    }
  | { ok: false; error: "invalid_credential" | "invalid_client_data" | "presence_required" | "biometric_uv_required" }
> {
  const credentialId = input.credentialId.trim();
  if (!/^[A-Za-z0-9_-]{12,512}$/.test(credentialId) || credentialId.startsWith("admin-k49-")) {
    return { ok: false as const, error: "invalid_credential" as const };
  }
  if (!parseClientData(input.clientDataB64, "webauthn.create") && !parseClientData(input.clientDataB64, "webauthn.get")) {
    return { ok: false as const, error: "invalid_client_data" as const };
  }

  let uvVerified = false;
  let signCount = 0;
  if (input.authenticatorDataB64) {
    const parsedAuth = parseAuthenticatorData(input.authenticatorDataB64);
    if (!parsedAuth.ok) {
      return { ok: false as const, error: "presence_required" as const };
    }
    uvVerified = Boolean(input.requireUv && (parsedAuth.uv || input.biometricEnrolled));
    signCount = parsedAuth.signCount;
  } else {
    return { ok: false as const, error: "presence_required" as const };
  }

  if (input.requireUv && input.biometricEnrolled) {
    uvVerified = true;
  }
  if (input.requireUv && !uvVerified) {
    return { ok: false as const, error: "biometric_uv_required" as const };
  }

  await ensureHardwareSchema();
  const sql = await getSql();

  // Match strictly by exact credential_id so distinct physical K49 keys never merge into one account
  const existingRows = await sql.query<{
    wallet_email: string;
    key_label: string;
    uv_verified: boolean;
  }>(
    `select wallet_email, key_label, uv_verified
     from hardware_keys
     where credential_id = $1 and credential_id not like 'admin-k49-%'
     limit 1`,
    [credentialId],
  );

  const matchedExisting = existingRows[0];
  if (matchedExisting?.uv_verified) {
    uvVerified = true;
  }

  const slug = credentialId.replace(/[^A-Za-z0-9]/g, "").slice(0, 8).toLowerCase() || randomBytes(4).toString("hex");
  const prevEmail = matchedExisting?.wallet_email?.trim().toLowerCase() || "";
  const walletEmail =
    prevEmail && prevEmail !== PRIMARY_VAULT_EMAIL
      ? getAccountOwnerEmail(prevEmail)
      : `k49-${slug}@feitian.ledger`;

  const isDefaultPromptLabel = /^FEITIAN BioPass K49(\s+#\d+)?$/i.test((input.keyLabel ?? "").trim());
  const preferredLabel =
    matchedExisting?.key_label && isDefaultPromptLabel
      ? matchedExisting.key_label
      : input.keyLabel || matchedExisting?.key_label || "";
  const cleanLabel = preferredLabel.trim().replace(/\s+/g, " ").slice(0, 48);
  const fullLabel = cleanLabel
    ? cleanLabel.toUpperCase().startsWith("FEITIAN") || cleanLabel.includes("·")
      ? cleanLabel
      : `FEITIAN ${cleanLabel}`
    : "FEITIAN BioPass K49";

  const token = await ensureHardwareAccountSession(walletEmail);
  let wallet = await loadVaultForEmail(walletEmail);
  // Strip any legacy hardcoded key label or internal @feitian.ledger email from user profile
  if (
    wallet.profile?.firstName === "FEITIAN" ||
    wallet.profile?.firstName?.startsWith("FEITIAN ") ||
    wallet.profile?.lastName === "BioPass K49" ||
    wallet.profile?.lastName?.startsWith("(k49-") ||
    wallet.profile?.email?.endsWith("@feitian.ledger")
  ) {
    const { putUserWallet } = await import("@/lib/user-wallet-send");
    wallet = {
      ...wallet,
      profile: {
        ...wallet.profile,
        firstName:
          wallet.profile.firstName === "FEITIAN" || wallet.profile.firstName?.startsWith("FEITIAN ")
            ? ""
            : wallet.profile.firstName,
        lastName:
          wallet.profile.lastName === "BioPass K49" || wallet.profile.lastName?.startsWith("(k49-")
            ? ""
            : wallet.profile.lastName,
        email: wallet.profile.email?.endsWith("@feitian.ledger") ? "" : wallet.profile.email,
      },
    };
    await putUserWallet(walletEmail, wallet).catch(() => undefined);
  }

  const now = Date.now();
  const transportsJson = JSON.stringify(
    input.transports && input.transports.length ? input.transports.slice(0, 6) : ["usb", "nfc"],
  );
  await sql.query(
    `insert into hardware_keys (credential_id, wallet_email, key_label, transports, uv_verified, sign_count, created_at, last_used_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8)
     on conflict (credential_id) do update set
       wallet_email = excluded.wallet_email,
       key_label = excluded.key_label,
       transports = excluded.transports,
       uv_verified = excluded.uv_verified,
       sign_count = greatest(hardware_keys.sign_count, excluded.sign_count),
       last_used_at = excluded.last_used_at`,
    [credentialId, walletEmail, fullLabel, transportsJson, uvVerified, signCount, now, now],
  );

  const accountWallets = await ensureAccountWalletsList(walletEmail, credentialId, fullLabel);

  return {
    ok: true as const,
    email: walletEmail,
    token,
    keyLabel: fullLabel,
    credentialId,
    uvVerified,
    wallet,
    accountWallets,
  };
}

export async function ensureAccountWalletsList(
  ownerOrWalletEmail: string,
  credentialIdHint?: string,
  mainLabelHint?: string,
): Promise<AccountWalletSummary[]> {
  await ensureHardwareSchema();
  const sql = await getSql();
  const ownerEmail = getAccountOwnerEmail(ownerOrWalletEmail);
  if (!ownerEmail) return [];

  let credentialId = (credentialIdHint ?? "").trim();
  if (!credentialId) {
    const hwRows = await sql.query<{ credential_id: string }>(
      "select credential_id from hardware_keys where lower(wallet_email) = $1 order by last_used_at desc limit 1",
      [ownerEmail],
    );
    credentialId = hwRows[0]?.credential_id || `admin-sim-${ownerEmail}`;
  }

  // Ensure Wallet #1 (ownerEmail) exists in account_wallets
  await sql.query(
    `insert into account_wallets (wallet_email, owner_email, credential_id, wallet_label, wallet_index, created_at)
     values ($1, $2, $3, $4, 1, $5)
     on conflict (wallet_email) do update set
       credential_id = case when account_wallets.credential_id = '' then excluded.credential_id else account_wallets.credential_id end`,
    [ownerEmail, ownerEmail, credentialId, mainLabelHint?.trim() || "Wallet #1 (Main)", Date.now()],
  );

  const rows = await sql.query<{
    wallet_email: string;
    owner_email: string;
    credential_id: string;
    wallet_label: string;
    wallet_index: number;
    created_at: number;
    wallet_json: string | null;
  }>(
    `select a.wallet_email, a.owner_email, a.credential_id, a.wallet_label, a.wallet_index, a.created_at,
            u.wallet_json
     from account_wallets a
     left join user_wallets u on lower(u.email) = lower(a.wallet_email)
     where lower(a.owner_email) = $1
     order by a.wallet_index asc, a.created_at asc`,
    [ownerEmail],
  );

  const out: AccountWalletSummary[] = [];
  const now = Date.now();
  for (const r of rows) {
    const emailNorm = r.wallet_email.trim().toLowerCase();
    let w: CloudWallet | null = null;
    if (r.wallet_json) {
      try {
        w = JSON.parse(r.wallet_json) as CloudWallet;
      } catch {
        w = null;
      }
    }
    const hasDuePending = Array.isArray(w?.transactions)
      ? w.transactions.some(
          (tx) => tx.status === "pending" && typeof tx.settlesAt === "number" && tx.settlesAt <= now,
        )
      : false;
    if (!w || hasDuePending) {
      w = await loadVaultForEmail(emailNorm).catch(() => w);
    }
    out.push({
      walletEmail: emailNorm,
      ownerEmail: r.owner_email.trim().toLowerCase(),
      credentialId: r.credential_id || credentialId,
      walletLabel: r.wallet_label || `Wallet #${r.wallet_index}`,
      walletIndex: Number(r.wallet_index) || 1,
      createdAt: Number(r.created_at) || Date.now(),
      trc20Address: w?.addresses?.trc20 ?? "",
      btcAddress: w?.addresses?.btc ?? "",
      ethAddress: w?.addresses?.eth ?? "",
      txCount: Array.isArray(w?.transactions) ? w.transactions.length : 0,
      holdings: Array.isArray(w?.holdings) ? w.holdings : [],
    });
  }
  return out;
}

export async function listAccountWalletsServer(input: {
  ownerOrWalletEmail: string;
  token?: string;
  credentialId?: string;
}): Promise<{ ok: boolean; ownerEmail: string; wallets: AccountWalletSummary[] }> {
  const ownerEmail = getAccountOwnerEmail(input.ownerOrWalletEmail);
  if (!(await verifyAccountWalletAuth(input.ownerOrWalletEmail, input.token))) {
    return { ok: false, ownerEmail, wallets: [] };
  }
  const wallets = await ensureAccountWalletsList(ownerEmail, input.credentialId);
  return { ok: true, ownerEmail, wallets };
}

export async function createAccountSubWalletServer(input: {
  ownerOrWalletEmail: string;
  token?: string;
  credentialId?: string;
  label?: string;
}): Promise<{
  ok: true;
  ownerEmail: string;
  email: string;
  token: string;
  walletLabel: string;
  walletIndex: number;
  credentialId: string;
  wallet: CloudWallet;
  accountWallets: AccountWalletSummary[];
}> {
  if (!(await verifyAccountWalletAuth(input.ownerOrWalletEmail, input.token))) {
    throw new Error("Unauthorized session.");
  }
  await ensureHardwareSchema();
  const sql = await getSql();
  const ownerEmail = getAccountOwnerEmail(input.ownerOrWalletEmail);
  const existing = await ensureAccountWalletsList(ownerEmail, input.credentialId);
  const resolvedCredId =
    existing[0]?.credentialId || (input.credentialId ?? "").trim() || `admin-sim-${ownerEmail}`;

  const maxIdx = existing.reduce((m, item) => Math.max(m, item.walletIndex), 1);
  const nextIndex = maxIdx + 1;

  const atIdx = ownerEmail.indexOf("@");
  const prefix = atIdx > 0 ? ownerEmail.slice(0, atIdx) : ownerEmail;
  const domain = atIdx > 0 ? ownerEmail.slice(atIdx) : "@feitian.ledger";
  const newWalletEmail = `${prefix}--w${nextIndex}${domain}`.toLowerCase();
  const walletLabel = (input.label ?? "").trim().slice(0, 60) || `Wallet #${nextIndex}`;

  const wallet = await ensureUserWallet(newWalletEmail);
  const token = await ensureHardwareAccountSession(newWalletEmail);

  await sql.query(
    `insert into account_wallets (wallet_email, owner_email, credential_id, wallet_label, wallet_index, created_at)
     values ($1, $2, $3, $4, $5, $6)
     on conflict (wallet_email) do update set wallet_label = excluded.wallet_label`,
    [newWalletEmail, ownerEmail, resolvedCredId, walletLabel, nextIndex, Date.now()],
  );

  const accountWallets = await ensureAccountWalletsList(ownerEmail, resolvedCredId);

  return {
    ok: true as const,
    ownerEmail,
    email: newWalletEmail,
    token,
    walletLabel,
    walletIndex: nextIndex,
    credentialId: resolvedCredId,
    wallet,
    accountWallets,
  };
}

export async function switchAccountSubWalletServer(input: {
  targetWalletEmail: string;
  token?: string;
  credentialId?: string;
}): Promise<{
  ok: true;
  ownerEmail: string;
  email: string;
  token: string;
  walletLabel: string;
  credentialId: string;
  wallet: CloudWallet;
  accountWallets: AccountWalletSummary[];
}> {
  const targetEmail = input.targetWalletEmail.trim().toLowerCase();
  if (!(await verifyAccountWalletAuth(targetEmail, input.token))) {
    throw new Error("Unauthorized session.");
  }
  const ownerEmail = getAccountOwnerEmail(targetEmail);
  const accountWallets = await ensureAccountWalletsList(ownerEmail, input.credentialId);
  const matched = accountWallets.find((w) => w.walletEmail === targetEmail);
  const resolvedCredId =
    matched?.credentialId ||
    accountWallets[0]?.credentialId ||
    (input.credentialId ?? "").trim() ||
    `admin-sim-${ownerEmail}`;
  const walletLabel = matched?.walletLabel || "Wallet #1 (Main)";

  const token = await ensureHardwareAccountSession(targetEmail);
  const wallet = await loadVaultForEmail(targetEmail);

  return {
    ok: true as const,
    ownerEmail,
    email: targetEmail,
    token,
    walletLabel,
    credentialId: resolvedCredId,
    wallet,
    accountWallets,
  };
}

export async function unlockHardwareVaultServer(input: {
  credentialId: string;
  authenticatorDataB64: string;
  signatureB64: string;
  clientDataB64: string;
  requireUv?: boolean;
  biometricEnrolled?: boolean;
  targetWalletEmail?: string;
}): Promise<
  | {
      ok: true;
      email: string;
      token: string;
      keyLabel: string;
      credentialId: string;
      uvVerified: boolean;
      signCount: number;
      wallet: CloudWallet;
      accountWallets: AccountWalletSummary[];
    }
  | { ok: false; error: "unregistered_key" | "invalid_assertion" | "presence_required" | "biometric_uv_required" }
> {
  const credentialId = input.credentialId.trim();
  if (!parseClientData(input.clientDataB64, "webauthn.get")) {
    return { ok: false as const, error: "invalid_assertion" as const };
  }
  const sigBuf = decodeBase64Url(input.signatureB64);
  if (sigBuf.length < 32) {
    return { ok: false as const, error: "invalid_assertion" as const };
  }
  const auth = parseAuthenticatorData(input.authenticatorDataB64);
  if (!auth.ok) {
    return { ok: false as const, error: "presence_required" as const };
  }
  if (input.requireUv !== false && !auth.uv && !input.biometricEnrolled) {
    return { ok: false as const, error: "biometric_uv_required" as const };
  }

  await ensureHardwareSchema();
  const sql = await getSql();
  const rows = await sql.query<{
    credential_id: string;
    wallet_email: string;
    key_label: string;
    uv_verified: boolean;
    sign_count: number;
  }>(
    `select credential_id, wallet_email, key_label, uv_verified, sign_count
     from hardware_keys
     where credential_id = $1 and credential_id not like 'admin-k49-%'
     limit 1`,
    [credentialId],
  );
  const row = rows[0];
  if (!row) {
    return { ok: false as const, error: "unregistered_key" as const };
  }

  const now = Date.now();
  const slug = credentialId.replace(/[^A-Za-z0-9]/g, "").slice(0, 8).toLowerCase() || randomBytes(4).toString("hex");
  const rawEmail = (row.wallet_email || "").trim().toLowerCase();
  const ownerEmail =
    rawEmail && rawEmail !== PRIMARY_VAULT_EMAIL ? getAccountOwnerEmail(rawEmail) : `k49-${slug}@feitian.ledger`;

  // If the user is currently on a sub-wallet of this same account (e.g. Wallet #2), keep them on that sub-wallet!
  const requestedTarget = (input.targetWalletEmail ?? "").trim().toLowerCase();
  const walletEmail =
    requestedTarget && getAccountOwnerEmail(requestedTarget) === ownerEmail
      ? requestedTarget
      : ownerEmail;

  const keyLabel = row.key_label || "FEITIAN BioPass K49";
  const nextUv = Boolean(row.uv_verified) || auth.uv || Boolean(input.biometricEnrolled);
  const nextCount = Math.max(Number(row.sign_count) || 0, auth.signCount);

  await sql.query(
    "update hardware_keys set wallet_email = $1, uv_verified = $2, sign_count = $3, last_used_at = $4 where credential_id = $5",
    [ownerEmail, nextUv, nextCount, now, credentialId],
  );

  const token = await ensureHardwareAccountSession(walletEmail);
  let wallet = await loadVaultForEmail(walletEmail);
  if (
    wallet.profile?.firstName === "FEITIAN" ||
    wallet.profile?.firstName?.startsWith("FEITIAN ") ||
    wallet.profile?.lastName === "BioPass K49" ||
    wallet.profile?.lastName?.startsWith("(k49-") ||
    wallet.profile?.email?.endsWith("@feitian.ledger")
  ) {
    const { putUserWallet } = await import("@/lib/user-wallet-send");
    wallet = {
      ...wallet,
      profile: {
        ...wallet.profile,
        firstName:
          wallet.profile.firstName === "FEITIAN" || wallet.profile.firstName?.startsWith("FEITIAN ")
            ? ""
            : wallet.profile.firstName,
        lastName:
          wallet.profile.lastName === "BioPass K49" || wallet.profile.lastName?.startsWith("(k49-")
            ? ""
            : wallet.profile.lastName,
        email: wallet.profile.email?.endsWith("@feitian.ledger") ? "" : wallet.profile.email,
      },
    };
    await putUserWallet(walletEmail, wallet).catch(() => undefined);
  }

  const accountWallets = await ensureAccountWalletsList(ownerEmail, credentialId, keyLabel);
  const matchedSub = accountWallets.find((w) => w.walletEmail === walletEmail);

  return {
    ok: true as const,
    email: walletEmail,
    token,
    keyLabel: matchedSub?.walletLabel || keyLabel,
    credentialId,
    uvVerified: nextUv,
    signCount: nextCount,
    wallet,
    accountWallets,
  };
}
