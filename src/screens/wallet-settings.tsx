import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  Bell,
  BookUser,
  Check,
  ChevronRight,
  Copy,
  Cpu,
  Eye,
  EyeOff,
  Fingerprint,
  Globe,
  Infinity as InfinityIcon,
  KeyRound,
  Lock,
  LogOut,
  Plus,
  QrCode,
  ShieldCheck,
  SlidersHorizontal,
  Usb,
  UserCheck,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { K49DeviceIllustration } from "@/components/k49-device";
import { PwaInstall } from "@/components/pwa-install";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { WalletShell } from "@/components/wallet-shell";
import { useMarketMap } from "@/hooks/use-markets";
import { hasAdminProof } from "@/lib/admin-proof";
import { WALLET_CODES, deriveWalletKeyMaterial } from "@/lib/addresses";
import { usdPrice } from "@/lib/coins";
import {
  createNewWalletInAccount,
  formatWebAuthnError,
  getActiveHardwareKey,
  getSavedAccountWallets,
  refreshAccountWalletsList,
  requestDeviceAuth,
  switchWalletInAccount,
} from "@/lib/device-lock";
import { formatUsdFull } from "@/lib/format";
import type { AccountWalletSummary } from "@/lib/hardware-key-send";
import { getPushPublicKey, removePushSubscription, savePushSubscription } from "@/lib/push";
import { useWallet } from "@/lib/store";
import { cn } from "@/lib/utils";

function keyBytes(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const normalized = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(normalized);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

function iosBrowser() {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    ("standalone" in navigator && Boolean((navigator as Navigator & { standalone?: boolean }).standalone));
  return ios && !standalone;
}

export function WalletSettingsScreen() {
  const logout = useWallet((s) => s.logout);
  const holdings = useWallet((s) => s.holdings);
  const hide = useWallet((s) => s.hideBalances);
  const addresses = useWallet((s) => s.addresses);
  const accountEmail = useWallet((s) => s.accountEmail);
  const role = useWallet((s) => s.role);
  const markets = useMarketMap();
  const navigate = useNavigate();
  const activeKey = getActiveHardwareKey();

  const [testingKey, setTestingKey] = useState(false);
  const [copiedCode, setCopiedCode] = useState("");
  const [newVaultLabel, setNewVaultLabel] = useState("");
  const [creatingVault, setCreatingVault] = useState(false);
  const [switchingWalletEmail, setSwitchingWalletEmail] = useState("");

  // Interactive Settings Modals
  const [vaultsModalOpen, setVaultsModalOpen] = useState(false);
  const [enclaveModalOpen, setEnclaveModalOpen] = useState(false);
  const [keysModalOpen, setKeysModalOpen] = useState(false);
  const [addressesModalOpen, setAddressesModalOpen] = useState(false);
  const [securityModalOpen, setSecurityModalOpen] = useState(false);
  const [preferencesModalOpen, setPreferencesModalOpen] = useState(false);
  const [revealedChain, setRevealedChain] = useState("");

  const [accountWallets, setAccountWallets] = useState<AccountWalletSummary[]>(() =>
    getSavedAccountWallets(),
  );

  // Push Notifications state
  const [pushOn, setPushOn] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const pushSupported =
    typeof window !== "undefined" &&
    "Notification" in window &&
    "serviceWorker" in navigator &&
    "PushManager" in window;

  useEffect(() => {
    if (!pushSupported) return;
    void navigator.serviceWorker.ready.then(async (reg) => {
      const sub = await reg.pushManager.getSubscription();
      setPushOn(Boolean(sub));
    });
  }, [pushSupported]);

  async function togglePushAlerts() {
    if (!pushSupported) {
      toast.error("This browser does not support Web Push notifications.");
      return;
    }
    if (!pushOn && iosBrowser()) {
      toast.error("On iPhone, install FEITIAN LEDGER to your Home Screen first, then enable notifications.");
      return;
    }
    setPushBusy(true);
    try {
      if (pushOn) {
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          await removePushSubscription({ data: { endpoint: sub.endpoint } });
          await sub.unsubscribe();
        }
        setPushOn(false);
        toast.success("Push notifications disabled.");
        return;
      }
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        toast.error("Notifications are blocked in browser settings.");
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const { publicKey } = await getPushPublicKey();
      const existing = await reg.pushManager.getSubscription();
      const sub =
        existing ??
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: keyBytes(publicKey),
        }));
      const json = sub.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) throw new Error("subscription");
      await savePushSubscription({
        data: {
          endpoint: json.endpoint,
          keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
          email: accountEmail,
        },
      });
      setPushOn(true);
      toast.success("FEITIAN LEDGER push notifications enabled.");
    } catch {
      toast.error("Could not update push notification settings.");
    } finally {
      setPushBusy(false);
    }
  }

  const keyMaterial = useMemo(
    () =>
      deriveWalletKeyMaterial(
        `${activeKey?.credentialId ?? ""}:${accountEmail || "FEITIAN-BIOPASS-K49-PRIMARY-V2"}`,
        addresses,
      ),
    [activeKey?.credentialId, accountEmail, addresses],
  );

  const totalUsd = useMemo(
    () =>
      holdings.reduce(
        (sum, item) => sum + item.amount * usdPrice(item.id, markets[item.id]?.price),
        0,
      ),
    [holdings, markets],
  );

  useEffect(() => {
    const email = accountEmail || activeKey?.walletEmail || "";
    if (!email) return;
    void refreshAccountWalletsList(email).then((list) => {
      if (list.length) setAccountWallets(list);
    });
  }, [accountEmail, activeKey?.walletEmail]);

  async function testBioPassSensor() {
    setTestingKey(true);
    try {
      const ok = await requestDeviceAuth("unlock", {
        actionTitle: "BioPass K49 Sensor Diagnostic Test",
      });
      if (ok) toast.success("FEITIAN BioPass K49 FIDO2 signature verified.");
    } finally {
      setTestingKey(false);
    }
  }

  async function openEnclavePrivateKeys() {
    const ok = await requestDeviceAuth("unlock", {
      actionTitle: "Authorize Enclave Private Key & Hash ID Inspection",
    });
    if (!ok) return;
    setRevealedChain("");
    setKeysModalOpen(true);
  }

  async function handleCreateAnotherWallet() {
    if (creatingVault) return;
    setCreatingVault(true);
    try {
      const nextIdx = Math.max(1, accountWallets.length) + 1;
      const label = newVaultLabel.trim() || `Vault Slot #${nextIdx}`;
      const created = await createNewWalletInAccount(label);
      const updated = await refreshAccountWalletsList(created.walletEmail);
      setAccountWallets(updated);
      setNewVaultLabel("");
      toast.success(`Provisioned & activated ${created.walletLabel}`);
    } catch (err) {
      toast.error(formatWebAuthnError(err));
    } finally {
      setCreatingVault(false);
    }
  }

  async function handleSwitchWallet(targetWalletEmail: string) {
    if (switchingWalletEmail) return;
    setSwitchingWalletEmail(targetWalletEmail);
    try {
      const label = await switchWalletInAccount(targetWalletEmail);
      const updated = await refreshAccountWalletsList(targetWalletEmail);
      setAccountWallets(updated);
      setVaultsModalOpen(false);
      toast.success(`Activated ${label}`);
    } catch (err) {
      toast.error(formatWebAuthnError(err));
    } finally {
      setSwitchingWalletEmail("");
    }
  }

  const displayVaultName = activeKey?.keyLabel || "BioPass K49 Vault #1";
  const safeVaultIdLabel =
    activeKey?.keyLabel ||
    (accountEmail && !accountEmail.endsWith("@feitian.ledger") && !accountEmail.endsWith("@hardware.local")
      ? accountEmail
      : "Primary Enclave");

  return (
    <WalletShell title="Settings">
      {/* ============================================================
          MODAL 1: MULTI-VAULT SLOTS MANAGER
         ============================================================ */}
      <Dialog open={vaultsModalOpen} onOpenChange={setVaultsModalOpen}>
        <DialogContent className="max-h-[88dvh] w-[min(100%-1.5rem,34rem)] overflow-y-auto rounded-3xl border border-[#05d18c]/30 bg-[#0b111c] p-5 text-white">
          <DialogTitle className="flex items-center gap-2 font-display text-base font-bold">
            <Wallet className="size-4 text-[#05d18c]" />
            <span>Isolated Hardware Vault Slots</span>
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-400">
            Provision unlimited segregated vault accounts derived under your single BioPass K49 key.
          </DialogDescription>

          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={newVaultLabel}
              onChange={(e) => setNewVaultLabel(e.target.value)}
              placeholder={`New Vault Slot Label (e.g. Treasury Vault #${Math.max(1, accountWallets.length) + 1})`}
              className="h-10 flex-1 rounded-xl border border-white/10 bg-[#06090e] px-3 text-xs text-white placeholder:text-slate-500 focus:border-[#05d18c] focus:outline-none"
            />
            <Button
              type="button"
              variant="solid"
              className="h-10 gap-1.5 rounded-xl bg-[#05d18c] px-4 text-xs font-bold text-[#04110b] hover:bg-[#19e39e]"
              disabled={creatingVault}
              onClick={() => void handleCreateAnotherWallet()}
            >
              <Plus className="size-4" />
              <span>{creatingVault ? "Provisioning…" : "Add Vault Slot"}</span>
            </Button>
          </div>

          <div className="mt-4 space-y-2">
            {accountWallets.length > 0 ? (
              accountWallets.map((w, idx) => {
                const isCurrent =
                  (accountEmail || activeKey?.walletEmail || "").toLowerCase() === w.walletEmail.toLowerCase();
                const effectiveHoldings = isCurrent ? holdings : (w.holdings ?? []);
                const walletUsd = effectiveHoldings.reduce(
                  (sum, item) => sum + item.amount * usdPrice(item.id, markets[item.id]?.price),
                  0,
                );
                return (
                  <div
                    key={w.walletEmail}
                    className={cn(
                      "flex items-center justify-between gap-3 rounded-2xl border p-3.5 text-xs",
                      isCurrent
                        ? "border-[#05d18c] bg-[#05d18c]/12"
                        : "border-white/10 bg-[#06090e]",
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-[#05d18c]/30 bg-[#0b111c] font-mono text-xs font-bold text-[#05d18c]">
                        #{idx + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-display text-sm font-bold text-white">
                          {w.walletLabel || `Vault #${idx + 1}`}
                        </p>
                        <p className="mt-0.5 font-mono text-xs font-semibold text-[#05d18c] tabular">
                          {hide ? "••••" : formatUsdFull(walletUsd)}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={isCurrent || Boolean(switchingWalletEmail)}
                      onClick={() => void handleSwitchWallet(w.walletEmail)}
                      className={cn(
                        "shrink-0 rounded-xl px-3 py-1.5 font-mono text-[10px] font-bold transition-all",
                        isCurrent
                          ? "bg-[#05d18c]/20 text-[#05d18c]"
                          : "border border-[#05d18c]/45 bg-[#05d18c] text-[#04110b] hover:bg-[#19e39e]",
                      )}
                    >
                      {isCurrent
                        ? "ACTIVE ✓"
                        : switchingWalletEmail === w.walletEmail
                          ? "LOADING…"
                          : "SWITCH"}
                    </button>
                  </div>
                );
              })
            ) : (
              <div className="rounded-2xl border border-white/10 bg-[#06090e] p-4 text-center text-xs text-slate-400">
                Active Vault: <strong className="text-white">{displayVaultName}</strong> ({formatUsdFull(totalUsd)})
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* ============================================================
          MODAL 2: BIOPASS FIDO2 K49 HARDWARE ENCLAVE DIAGNOSTICS
         ============================================================ */}
      <Dialog open={enclaveModalOpen} onOpenChange={setEnclaveModalOpen}>
        <DialogContent className="max-h-[88dvh] w-[min(100%-1.5rem,30rem)] overflow-y-auto rounded-3xl border border-[#05d18c]/30 bg-[#0b111c] p-5 text-white">
          <DialogTitle className="flex items-center gap-2 font-display text-base font-bold">
            <Cpu className="size-4 text-[#05d18c]" />
            <span>FEITIAN BioPass FIDO2 K49 Enclave</span>
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-400">
            CC EAL6+ Hardware Secure Element · USB-C &amp; ISO-14443 NFC
          </DialogDescription>

          <div className="my-3 flex justify-center rounded-2xl border border-white/8 bg-[#06090e] p-4">
            <K49DeviceIllustration status={testingKey ? "waiting" : "ready"} compact />
          </div>

          <dl className="space-y-2.5 rounded-2xl border border-white/8 bg-[#06090e] p-4 text-xs">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-slate-400">Hardware Module</dt>
              <dd className="font-semibold text-white">{displayVaultName}</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-slate-400">Transport Bus</dt>
              <dd className="font-mono text-[#05d18c]">USB-C / ISO-14443 NFC</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-slate-400">Master Fingerprint</dt>
              <dd className="font-mono text-white">[{keyMaterial.masterFingerprint}]</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-slate-400">Credential ID</dt>
              <dd className="font-mono text-slate-300">
                {activeKey?.credentialId ? `${activeKey.credentialId.slice(0, 16)}…` : "Enclave Active"}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-slate-400">Hardware Sign Counter</dt>
              <dd className="font-mono text-white">#{activeKey?.signCount ?? 0}</dd>
            </div>
          </dl>

          <Button
            type="button"
            variant="solid"
            className="mt-3 h-11 w-full gap-2 rounded-xl bg-[#05d18c] font-bold text-[#04110b] hover:bg-[#19e39e]"
            disabled={testingKey}
            onClick={() => void testBioPassSensor()}
          >
            <Fingerprint className="size-4" />
            {testingKey ? "Touch BioPass K49 Sensor…" : "Run Biometric Sensor Diagnostic"}
          </Button>
        </DialogContent>
      </Dialog>

      {/* ============================================================
          MODAL 3: PRIVATE KEYS & ENCLAVE KEY HASH IDS
         ============================================================ */}
      <Dialog
        open={keysModalOpen}
        onOpenChange={(next) => {
          setKeysModalOpen(next);
          if (!next) setRevealedChain("");
        }}
      >
        <DialogContent className="max-h-[88dvh] w-[min(100%-1.5rem,42rem)] overflow-y-auto rounded-3xl border border-[#05d18c]/30 bg-[#0b111c] p-5 text-white">
          <DialogTitle className="flex items-center gap-2 font-display text-base font-bold">
            <KeyRound className="size-4 text-[#05d18c]" />
            <span>BioPass K49 Enclave Key Attestation &amp; Private Keys</span>
          </DialogTitle>
          <DialogDescription className="text-xs text-amber-300">
            Confidential Hardware Key Material. Never expose private keys outside air-gapped recovery workflows.
          </DialogDescription>

          <div data-private className="mt-3 space-y-3">
            <div className="rounded-xl border border-[#05d18c]/25 bg-[#06090e] p-3.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] text-[#05d18c] uppercase">
                  Master Enclave Attestation Hash ID
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(keyMaterial.masterKeyHashId).then(() => {
                      setCopiedCode("master-hash");
                      toast.success("Master Attestation Hash ID copied");
                      setTimeout(() => setCopiedCode(""), 1400);
                    });
                  }}
                  className="inline-flex items-center gap-1 font-mono text-[11px] text-[#05d18c] hover:underline"
                >
                  {copiedCode === "master-hash" ? <Check className="size-3" /> : <Copy className="size-3" />}
                  Copy
                </button>
              </div>
              <p className="mt-1 font-mono text-[11px] break-all text-white">{keyMaterial.masterKeyHashId}</p>
              <p className="mt-1 font-mono text-[10px] text-slate-400">
                BIP-32 Master Fingerprint: [{keyMaterial.masterFingerprint}] · Vault: {safeVaultIdLabel}
              </p>
            </div>

            {keyMaterial.chains.map((item) => {
              const shown = revealedChain === item.chain;
              return (
                <div key={item.chain} className="rounded-xl border border-white/10 bg-[#06090e] p-3.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-display font-bold text-white">{item.label}</span>
                      <span className="rounded bg-white/8 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                        {item.derivationPath}
                      </span>
                      <span className="rounded bg-[#05d18c]/15 px-1.5 py-0.5 font-mono text-[10px] text-[#05d18c]">
                        {item.curve}
                      </span>
                    </div>
                    <span className="font-mono text-[10px] text-[#05d18c]">Key ID: {item.keyHashId}</span>
                  </div>

                  <p className="mt-1.5 font-mono text-[11px] break-all text-slate-400">Public: {item.address}</p>

                  <div className="mt-2 rounded-lg border border-white/8 bg-[#101726] p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] text-slate-400">{item.privateKeyFormat}</span>
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => setRevealedChain(shown ? "" : item.chain)}
                          className="inline-flex items-center gap-1 font-mono text-[10px] text-slate-300 hover:text-white"
                        >
                          {shown ? <EyeOff className="size-3" /> : <Eye className="size-3" />}
                          {shown ? "Mask" : "Unmask"}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard.writeText(item.privateKey).then(() => {
                              setCopiedCode(`priv-${item.chain}`);
                              toast.success(`${item.label} private key copied`);
                              setTimeout(() => setCopiedCode(""), 1400);
                            });
                          }}
                          className="inline-flex items-center gap-1 font-mono text-[10px] font-bold text-[#05d18c]"
                        >
                          {copiedCode === `priv-${item.chain}` ? <Check className="size-3" /> : <Copy className="size-3" />}
                          Copy Key
                        </button>
                      </div>
                    </div>
                    <p className="mt-1 font-mono text-[11px] break-all text-white">
                      {shown ? item.privateKey : "•".repeat(48)}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>

      {/* ============================================================
          MODAL 4: 17-MAINNET PUBLIC VAULT ADDRESS REGISTRY
         ============================================================ */}
      <Dialog open={addressesModalOpen} onOpenChange={setAddressesModalOpen}>
        <DialogContent className="max-h-[88dvh] w-[min(100%-1.5rem,42rem)] overflow-y-auto rounded-3xl border border-[#05d18c]/30 bg-[#0b111c] p-5 text-white">
          <DialogTitle className="flex items-center gap-2 font-display text-base font-bold">
            <Globe className="size-4 text-[#05d18c]" />
            <span>17-Mainnet Hardware Address Registry</span>
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-400">
            Deterministic cold-storage addresses paired with derivation paths &amp; Key Hash IDs.
          </DialogDescription>

          <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
            {keyMaterial.chains.map((spec) => (
              <div key={spec.chain} className="rounded-xl border border-white/8 bg-[#06090e] p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-xs font-bold text-white">{spec.label}</span>
                    <span className="ms-1.5 font-mono text-[9px] text-slate-400">{spec.derivationPath}</span>
                  </div>
                  <button
                    type="button"
                    className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[#05d18c]/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#05d18c] hover:bg-[#05d18c]/25"
                    onClick={() => {
                      if (!spec.address) return;
                      void navigator.clipboard.writeText(spec.address).then(
                        () => {
                          setCopiedCode(spec.chain);
                          toast.success(`${spec.label} address copied`);
                          setTimeout(() => setCopiedCode(""), 1200);
                        },
                        () => toast.error("Clipboard unavailable"),
                      );
                    }}
                  >
                    {copiedCode === spec.chain ? <Check className="size-3" /> : <Copy className="size-3" />}
                    {copiedCode === spec.chain ? "Copied" : "Copy"}
                  </button>
                </div>
                <p className="mt-1.5 break-all font-mono text-[10px] leading-relaxed text-slate-300">
                  {spec.address}
                </p>
                <p className="mt-1 font-mono text-[9px] text-slate-500">
                  Key Hash ID: {spec.keyHashId} · {spec.curve}
                </p>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* ============================================================
          MODAL 5: SECURITY & MANDATORY 1-SECOND AUTO-LOCK POLICY
         ============================================================ */}
      <Dialog open={securityModalOpen} onOpenChange={setSecurityModalOpen}>
        <DialogContent className="w-[min(100%-1.5rem,28rem)] rounded-3xl border border-[#05d18c]/30 bg-[#0b111c] p-5 text-white">
          <DialogTitle className="flex items-center gap-2 font-display text-base font-bold">
            <Lock className="size-4 text-[#05d18c]" />
            <span>Security &amp; Auto-Lock Policy</span>
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-400">
            Hardware-enforced session protection for your FEITIAN BioPass FIDO2 K49 vault.
          </DialogDescription>

          <div className="mt-3 space-y-2.5 text-xs">
            <div className="flex items-center justify-between rounded-2xl border border-[#05d18c]/30 bg-[#06090e] p-3.5">
              <div>
                <p className="font-semibold text-white">Auto-Lock Security Timer</p>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  Locks immediately when leaving the wallet or switching apps (1s grace).
                </p>
              </div>
              <span className="shrink-0 rounded-full bg-[#05d18c]/15 px-2.5 py-1 font-mono text-[10px] font-bold text-[#05d18c]">
                Mandatory Instant Lock
              </span>
            </div>

            <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-[#06090e] p-3.5">
              <div>
                <p className="font-semibold text-white">Transaction Clear-Signing</p>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  Requires physical BioPass K49 FIDO2 sensor touch on every Send, Swap &amp; Perps action.
                </p>
              </div>
              <span className="shrink-0 rounded-full bg-[#05d18c]/15 px-2.5 py-1 font-mono text-[10px] font-bold text-[#05d18c]">
                Always Required
              </span>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ============================================================
          MODAL 6: PREFERENCES
         ============================================================ */}
      <Dialog open={preferencesModalOpen} onOpenChange={setPreferencesModalOpen}>
        <DialogContent className="w-[min(100%-1.5rem,26rem)] rounded-3xl border border-[#05d18c]/30 bg-[#0b111c] p-5 text-white">
          <DialogTitle className="flex items-center gap-2 font-display text-base font-bold">
            <SlidersHorizontal className="size-4 text-[#05d18c]" />
            <span>Preferences</span>
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-400">
            Display currency, enclave architecture, and active mainnet telemetry.
          </DialogDescription>

          <div className="mt-3 divide-y divide-white/8 rounded-2xl border border-white/10 bg-[#06090e] text-xs">
            <div className="flex items-center justify-between px-4 py-3">
              <span className="text-slate-400">Display Currency</span>
              <span className="font-mono font-bold text-white">USD ($)</span>
            </div>
            <div className="flex items-center justify-between px-4 py-3">
              <span className="text-slate-400">Theme</span>
              <span className="font-mono font-bold text-[#05d18c]">Carbon-Emerald Dark</span>
            </div>
            <div className="flex items-center justify-between px-4 py-3">
              <span className="text-slate-400">Secure Element</span>
              <span className="font-mono font-bold text-white">CC EAL6+ FIDO2</span>
            </div>
            <div className="flex items-center justify-between px-4 py-3">
              <span className="text-slate-400">Active Mainnets</span>
              <span className="font-mono font-bold text-[#05d18c]">{WALLET_CODES.length} Mainnets Live</span>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ============================================================
          TRUST-WALLET-STYLE CLEAN SETTINGS DIRECTORY LAYOUT
         ============================================================ */}
      <div className="mx-auto w-full max-w-xl space-y-5 px-4 py-5 pb-28">
        {/* TOP ACTIVE VAULT CARD (Wallets / Hardware Vault Slots) */}
        <button
          type="button"
          onClick={() => setVaultsModalOpen(true)}
          className="flex w-full items-center justify-between gap-3 rounded-2xl border border-[#05d18c]/30 bg-[#0b111c] p-4 text-left shadow-[0_12px_32px_rgba(0,0,0,0.45)] transition-colors hover:border-[#05d18c]/60 hover:bg-[#101726]"
        >
          <div className="flex min-w-0 items-center gap-3.5">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl border border-[#05d18c]/35 bg-[#05d18c]/15 text-[#05d18c]">
              <Wallet className="size-6" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-display text-sm font-bold text-white">Wallets &amp; Vault Slots</span>
                <span className="rounded-full bg-[#05d18c]/15 px-2 py-0.5 font-mono text-[10px] font-bold text-[#05d18c]">
                  {Math.max(1, accountWallets.length)} Active
                </span>
              </div>
              <p className="mt-0.5 truncate text-xs text-slate-400">
                {displayVaultName} ·{" "}
                <span className="font-mono font-semibold text-[#05d18c] tabular">
                  {hide ? "••••" : formatUsdFull(totalUsd)}
                </span>
              </p>
            </div>
          </div>
          <ChevronRight className="size-5 shrink-0 text-slate-400" />
        </button>

        {/* GROUP 1: HARDWARE SECURITY & KEYS */}
        <div>
          <p className="mb-2 px-1 font-mono text-[10px] font-bold tracking-wider text-slate-400 uppercase">
            Hardware Security &amp; Keys
          </p>
          <div className="divide-y divide-white/8 overflow-hidden rounded-2xl border border-white/10 bg-[#0b111c]">
            <button
              type="button"
              onClick={() => setEnclaveModalOpen(true)}
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[#101726]"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#05d18c]/12 text-[#05d18c]">
                  <Fingerprint className="size-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white">BioPass FIDO2 K49 Hardware Enclave</p>
                  <p className="truncate text-xs text-slate-400">
                    Sensor diagnostic · SIG #{activeKey?.signCount ?? 0} · [{keyMaterial.masterFingerprint}]
                  </p>
                </div>
              </div>
              <ChevronRight className="size-4 shrink-0 text-slate-400" />
            </button>

            <button
              type="button"
              onClick={() => void openEnclavePrivateKeys()}
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[#101726]"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/12 text-amber-400">
                  <KeyRound className="size-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white">Private Keys &amp; Enclave Key Hash IDs</p>
                  <p className="truncate text-xs text-slate-400">
                    Inspect BIP-32/44/84 private keys &amp; master attestation hash
                  </p>
                </div>
              </div>
              <ChevronRight className="size-4 shrink-0 text-slate-400" />
            </button>

            <button
              type="button"
              onClick={() => setAddressesModalOpen(true)}
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[#101726]"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#00d4ff]/12 text-[#00d4ff]">
                  <Globe className="size-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white">Public Vault Addresses (17 Mainnets)</p>
                  <p className="truncate text-xs text-slate-400">
                    Deterministic cold addresses &amp; derivation paths
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <span className="rounded-md bg-white/8 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-300">
                  {WALLET_CODES.length} Chains
                </span>
                <ChevronRight className="size-4 text-slate-400" />
              </div>
            </button>

            <button
              type="button"
              onClick={() => setSecurityModalOpen(true)}
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[#101726]"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#05d18c]/12 text-[#05d18c]">
                  <ShieldCheck className="size-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white">Security &amp; Auto-Lock Policy</p>
                  <p className="truncate text-xs text-slate-400">
                    Mandatory Instant Lock (locks immediately on exit)
                  </p>
                </div>
              </div>
              <span className="shrink-0 rounded-full bg-[#05d18c]/15 px-2.5 py-0.5 font-mono text-[10px] font-bold text-[#05d18c]">
                Instant (1s)
              </span>
            </button>
          </div>
        </div>

        {/* GROUP 2: NOTIFICATIONS, IDENTITY & CONNECTIONS */}
        <div>
          <p className="mb-2 px-1 font-mono text-[10px] font-bold tracking-wider text-slate-400 uppercase">
            Notifications, Identity &amp; Connections
          </p>
          <div className="divide-y divide-white/8 overflow-hidden rounded-2xl border border-white/10 bg-[#0b111c]">
            <div className="flex items-center justify-between gap-3 px-4 py-3.5">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#05d18c]/12 text-[#05d18c]">
                  <Bell className="size-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white">Push Notifications &amp; Alerts</p>
                  <p className="truncate text-xs text-slate-400">
                    Real-time deposit, withdrawal &amp; security alerts
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={pushBusy}
                onClick={() => void togglePushAlerts()}
                className={cn(
                  "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50",
                  pushOn ? "bg-[#05d18c]" : "bg-white/15",
                )}
                aria-label="Toggle push notifications"
              >
                <span
                  className={cn(
                    "inline-block size-4.5 rounded-full bg-white shadow transition-transform",
                    pushOn ? "translate-x-5.5" : "translate-x-1",
                  )}
                />
              </button>
            </div>

            <Link
              to="/wallet/profile"
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[#101726]"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#05d18c]/12 text-[#05d18c]">
                  <UserCheck className="size-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white">Identity &amp; KYC Verification</p>
                  <p className="truncate text-xs text-slate-400">
                    Holder profile &amp; hardware-bound identity status
                  </p>
                </div>
              </div>
              <ChevronRight className="size-4 shrink-0 text-slate-400" />
            </Link>

            <Link
              to="/qr-bridge"
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[#101726]"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#00d4ff]/12 text-[#00d4ff]">
                  <QrCode className="size-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white">Web3 QR Bridge (Desktop Pairing)</p>
                  <p className="truncate text-xs text-slate-400">
                    Pair your phone hardware vault with a desktop session
                  </p>
                </div>
              </div>
              <ChevronRight className="size-4 shrink-0 text-slate-400" />
            </Link>

            <Link
              to="/wallet/send"
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[#101726]"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-white/8 text-slate-200">
                  <BookUser className="size-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white">Address Book &amp; Saved Contacts</p>
                  <p className="truncate text-xs text-slate-400">
                    Manage trusted recipient addresses across 17 chains
                  </p>
                </div>
              </div>
              <ChevronRight className="size-4 shrink-0 text-slate-400" />
            </Link>

            <Link
              to="/wallet/perps"
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[#101726]"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#00d4ff]/12 text-[#00d4ff]">
                  <InfinityIcon className="size-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white">Perpetuals (Up to 50× Leverage)</p>
                  <p className="truncate text-xs text-slate-400">
                    USDT-margined perpetual futures trading
                  </p>
                </div>
              </div>
              <ChevronRight className="size-4 shrink-0 text-slate-400" />
            </Link>

            <button
              type="button"
              onClick={() => setPreferencesModalOpen(true)}
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[#101726]"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-white/8 text-slate-200">
                  <SlidersHorizontal className="size-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white">Preferences</p>
                  <p className="truncate text-xs text-slate-400">USD ($) · Carbon-Emerald Dark · 17 Mainnets</p>
                </div>
              </div>
              <ChevronRight className="size-4 shrink-0 text-slate-400" />
            </button>
          </div>
        </div>

        {/* INSTALL APP CARD */}
        <PwaInstall />

        {/* FOOTER ACTIONS */}
        <div className="space-y-2.5 pt-1">
          {role === "admin" && hasAdminProof() ? (
            <Link
              to="/studio"
              className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl border border-amber-400/35 bg-amber-500/15 font-display text-xs font-bold text-amber-200 hover:bg-amber-500/25"
            >
              <SlidersHorizontal className="size-4" />
              <span>Open Admin Control Studio</span>
            </Link>
          ) : null}

          <button
            type="button"
            onClick={() => {
              logout();
              void navigate({ to: "/login" });
            }}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl border border-rose-500/35 bg-rose-500/10 font-display text-xs font-bold text-rose-300 transition-colors hover:bg-rose-500/20"
          >
            <Usb className="size-4" />
            <LogOut className="size-4" />
            <span>Lock &amp; Disconnect Hardware Key</span>
          </button>
        </div>
      </div>
    </WalletShell>
  );
}
