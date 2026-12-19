import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  Plus,
  ShieldCheck,
  Usb,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { K49DeviceIllustration } from "@/components/k49-device";
import { PwaInstall } from "@/components/pwa-install";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { WalletShell } from "@/components/wallet-shell";
import { useMarketMap } from "@/hooks/use-markets";
import { WALLET_CODES, deriveWalletKeyMaterial } from "@/lib/addresses";
import { usdPrice } from "@/lib/coins";
import { formatUsdFull } from "@/lib/format";
import {
  createNewWalletInAccount,
  formatWebAuthnError,
  getActiveHardwareKey,
  getSavedAccountWallets,
  refreshAccountWalletsList,
  requestDeviceAuth,
  switchWalletInAccount,
} from "@/lib/device-lock";
import type { AccountWalletSummary } from "@/lib/hardware-key-send";
import { getPushPublicKey, removePushSubscription, runDueAlerts, savePushSubscription } from "@/lib/push";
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

function AlertToggle() {
  const email = useWallet((s) => s.accountEmail);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const supported =
    typeof window !== "undefined" && "Notification" in window && "serviceWorker" in navigator && "PushManager" in window;

  useEffect(() => {
    if (!supported) return;
    void navigator.serviceWorker.ready.then(async (reg) => {
      const sub = await reg.pushManager.getSubscription();
      setOn(Boolean(sub));
    });
  }, [supported]);

  async function enable() {
    if (!supported) {
      toast.error("This browser does not support alerts.");
      return;
    }
    if (iosBrowser()) {
      toast.error("On iPhone, install the app to your home screen first, then enable alerts.");
      return;
    }
    setBusy(true);
    try {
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
        data: { endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth }, email },
      });
      await runDueAlerts({ data: { force: true } });
      setOn(true);
      toast.success("Hardware vault push notifications enabled.");
    } catch {
      toast.error("Could not turn alerts on.");
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await removePushSubscription({ data: { endpoint: sub.endpoint } });
        await sub.unsubscribe();
      }
      setOn(false);
      toast.success("Alerts disabled.");
    } catch {
      toast.error("Could not turn alerts off.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-2xl border border-white/10 bg-[#211e41] p-5">
      <p className="font-mono text-[10px] font-semibold tracking-wider text-emerald-400 uppercase">
        VAPID TELEMETRY DISPATCH
      </p>
      <h2 className="mt-1 font-display text-base font-bold text-white">Real-Time Deposit & Withdrawal Alerts</h2>
      <p className="mt-1.5 text-xs leading-relaxed text-muted">
        Instant cryptographic Web Push notifications whenever funds are deposited into or signed out of any vault slot
        under your FEITIAN BioPass K49 key.
      </p>
      <Button
        type="button"
        variant={on ? "outline" : "solid"}
        className="mt-4 w-full rounded-xl"
        disabled={!supported || busy}
        onClick={() => void (on ? disable() : enable())}
      >
        {on ? "Disable Push Alerts" : "Enable Hardware Push Alerts"}
      </Button>
    </section>
  );
}

export function WalletSettingsScreen() {
  const logout = useWallet((s) => s.logout);
  const holdings = useWallet((s) => s.holdings);
  const hide = useWallet((s) => s.hideBalances);
  const addresses = useWallet((s) => s.addresses);
  const accountEmail = useWallet((s) => s.accountEmail);
  const markets = useMarketMap();
  const navigate = useNavigate();
  const activeKey = getActiveHardwareKey();
  const [testingKey, setTestingKey] = useState(false);
  const [copiedCode, setCopiedCode] = useState("");
  const [newVaultLabel, setNewVaultLabel] = useState("");
  const [creatingVault, setCreatingVault] = useState(false);
  const [switchingWalletEmail, setSwitchingWalletEmail] = useState("");
  const [keysModalOpen, setKeysModalOpen] = useState(false);
  const [revealedChain, setRevealedChain] = useState("");
  const [accountWallets, setAccountWallets] = useState<AccountWalletSummary[]>(() =>
    getSavedAccountWallets(),
  );

  const keyMaterial = useMemo(
    () =>
      deriveWalletKeyMaterial(
        `${activeKey?.credentialId ?? ""}:${accountEmail || "FEITIAN-BIOPASS-K49-PRIMARY-V2"}`,
        addresses,
      ),
    [activeKey?.credentialId, accountEmail, addresses],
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
      toast.success(`Activated ${label}`);
    } catch (err) {
      toast.error(formatWebAuthnError(err));
    } finally {
      setSwitchingWalletEmail("");
    }
  }

  return (
    <WalletShell title="K49 ENCLAVE & CRYPTOGRAPHIC KEYS">
      <Dialog
        open={keysModalOpen}
        onOpenChange={(next) => {
          setKeysModalOpen(next);
          if (!next) setRevealedChain("");
        }}
      >
        <DialogContent className="max-h-[88dvh] w-[min(100%-1.5rem,42rem)] overflow-y-auto rounded-2xl border border-emerald-500/30 bg-[#211e41] text-white">
          <DialogTitle className="flex items-center gap-2 font-display text-base font-bold">
            <KeyRound className="size-4 text-emerald-400" />
            <span>BioPass K49 Enclave Key Attestation & Private Keys</span>
          </DialogTitle>
          <DialogDescription className="text-xs text-amber-300">
            Confidential Hardware Key Material. Never expose private keys outside air-gapped recovery workflows.
          </DialogDescription>

          <div data-private className="mt-3 space-y-3">
            <div className="rounded-xl border border-emerald-500/25 bg-[#191730] p-3.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] text-emerald-400 uppercase">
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
                  className="inline-flex items-center gap-1 font-mono text-[11px] text-emerald-400 hover:underline"
                >
                  {copiedCode === "master-hash" ? <Check className="size-3" /> : <Copy className="size-3" />}
                  Copy
                </button>
              </div>
              <p className="mt-1 font-mono text-[11px] break-all text-white">{keyMaterial.masterKeyHashId}</p>
              <p className="mt-1 font-mono text-[10px] text-slate-400">
                BIP-32 Master Fingerprint: [{keyMaterial.masterFingerprint}] · Vault: {accountEmail || "Primary Enclave"}
              </p>
            </div>

            {keyMaterial.chains.map((item) => {
              const shown = revealedChain === item.chain;
              return (
                <div key={item.chain} className="rounded-xl border border-white/10 bg-[#191730] p-3.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-display font-bold text-white">{item.label}</span>
                      <span className="rounded bg-white/8 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                        {item.derivationPath}
                      </span>
                      <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                        {item.curve}
                      </span>
                    </div>
                    <span className="font-mono text-[10px] text-emerald-400">Key ID: {item.keyHashId}</span>
                  </div>

                  <p className="mt-1.5 font-mono text-[11px] break-all text-slate-400">Public: {item.address}</p>

                  <div className="mt-2 rounded-lg border border-white/8 bg-[#26224a] p-2.5">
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
                          className="inline-flex items-center gap-1 font-mono text-[10px] font-bold text-emerald-400"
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

      <div className="grid gap-5 px-4 py-6 lg:grid-cols-12 lg:px-7">
        {/* LEFT COLUMN: HARDWARE SECURITY MODULE & ENCLAVE KEY EXPORT */}
        <div className="space-y-5 lg:col-span-5">
          <section className="rounded-2xl border border-emerald-500/25 bg-[#211e41] p-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="font-mono text-[10px] font-semibold tracking-wider text-emerald-400 uppercase">
                  FIDO2 / CTAP2.1 SECURE ELEMENT
                </p>
                <h2 className="mt-0.5 font-display text-lg font-bold text-white">FEITIAN BioPass K49</h2>
              </div>
              <ShieldCheck className="size-6 text-emerald-400" />
            </div>

            <div className="my-4 flex justify-center rounded-xl border border-white/8 bg-[#191730] p-4">
              <K49DeviceIllustration status={testingKey ? "waiting" : "ready"} compact />
            </div>

            <dl className="space-y-2.5 rounded-xl border border-white/8 bg-[#191730] p-4 text-xs">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted">Hardware Module</dt>
                <dd className="font-semibold text-white">{activeKey?.keyLabel || "FEITIAN BioPass K49"}</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted">Transport Bus</dt>
                <dd className="font-mono text-emerald-400">USB-C / ISO-14443 NFC</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted">Master Fingerprint</dt>
                <dd className="font-mono text-white">[{keyMaterial.masterFingerprint}]</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted">Credential ID</dt>
                <dd className="font-mono text-muted">
                  {activeKey?.credentialId ? `${activeKey.credentialId.slice(0, 16)}…` : "Enclave Active"}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted">Hardware Sign Counter</dt>
                <dd className="font-mono text-white">#{activeKey?.signCount ?? 0}</dd>
              </div>
            </dl>

            <div className="mt-4 flex flex-col gap-2">
              <Button
                type="button"
                variant="solid"
                className="h-11 w-full gap-2 rounded-xl"
                disabled={testingKey}
                onClick={() => void testBioPassSensor()}
              >
                <Fingerprint className="size-4" />
                {testingKey ? "Touch BioPass K49 Sensor…" : "Run Biometric Sensor Diagnostic"}
              </Button>

              <Button
                type="button"
                variant="outline"
                className="h-11 w-full gap-2 rounded-xl border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/10"
                onClick={() => void openEnclavePrivateKeys()}
              >
                <KeyRound className="size-4" />
                Inspect Private Keys & Key Hash IDs
              </Button>

              <Button
                type="button"
                variant="outline"
                className="h-10 w-full gap-2 rounded-xl border-rose-500/35 text-rose-300 hover:bg-rose-500/10"
                onClick={() => {
                  logout();
                  void navigate({ to: "/login" });
                }}
              >
                <Usb className="size-4" />
                Lock & Disconnect Hardware Key
              </Button>
            </div>
          </section>

          <AlertToggle />
          <PwaInstall />
        </div>

        {/* RIGHT COLUMN: MULTI-VAULT SLOTS & 17-CHAIN PUBLIC REGISTRY */}
        <div className="space-y-5 lg:col-span-7">
          <section className="rounded-2xl border border-emerald-500/25 bg-[#211e41] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Wallet className="size-5 text-emerald-400" />
                <div>
                  <h2 className="font-display text-sm font-bold text-white">
                    Isolated Hardware Vault Slots (1 Physical Security Key)
                  </h2>
                  <p className="text-xs text-muted">
                    Provision unlimited segregated vault accounts derived under your single BioPass K49 key.
                  </p>
                </div>
              </div>
              <span className="rounded-lg bg-emerald-500/15 px-2.5 py-1 font-mono text-[10px] font-bold text-emerald-300">
                {Math.max(1, accountWallets.length)} ACTIVE SLOTS
              </span>
            </div>

            <div className="mt-4 flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={newVaultLabel}
                onChange={(e) => setNewVaultLabel(e.target.value)}
                placeholder={`New Vault Slot Label (e.g. Treasury Vault #${Math.max(1, accountWallets.length) + 1})`}
                className="h-10 flex-1 rounded-xl border border-white/10 bg-[#191730] px-3 text-xs text-white placeholder:text-muted/60 focus:border-emerald-400 focus:outline-none"
              />
              <Button
                type="button"
                variant="solid"
                className="h-10 gap-1.5 rounded-xl px-4 text-xs font-bold"
                disabled={creatingVault}
                onClick={() => void handleCreateAnotherWallet()}
              >
                <Plus className="size-4" />
                <span>{creatingVault ? "Provisioning…" : "Provision New Vault Slot"}</span>
              </Button>
            </div>

            {accountWallets.length > 0 ? (
              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                {accountWallets.map((w, idx) => {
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
                        "flex items-center justify-between gap-2 rounded-xl border p-3 text-xs",
                        isCurrent
                          ? "border-[#704ef4] bg-[#704ef4]/20"
                          : "border-white/10 bg-[#191730]",
                      )}
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-white">{w.walletLabel || `Vault #${idx + 1}`}</p>
                        <p className="mt-0.5 font-mono text-[11px] font-semibold text-[#45e3c8] tabular">
                          {hide ? "••••" : formatUsdFull(walletUsd)}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={isCurrent || Boolean(switchingWalletEmail)}
                        onClick={() => void handleSwitchWallet(w.walletEmail)}
                        className={cn(
                          "shrink-0 rounded-lg px-2.5 py-1.5 font-mono text-[10px] font-bold transition-all",
                          isCurrent
                            ? "bg-[#45e3c8]/20 text-[#45e3c8]"
                            : "border border-[#704ef4]/50 bg-[#704ef4]/20 text-white hover:bg-[#704ef4]",
                        )}
                      >
                        {isCurrent
                          ? "ACTIVE ✓"
                          : switchingWalletEmail === w.walletEmail
                            ? "LOADING…"
                            : "ACTIVATE"}
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </section>

          <section className="rounded-2xl border border-white/10 bg-[#211e41] p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-sm font-bold text-white">Hardware Enclave Auto-Lock Timer</h2>
                <p className="text-xs text-muted">
                  Automatically lock FIDO2 biometric session after workstation inactivity.
                </p>
              </div>
              <select
                defaultValue={typeof window !== "undefined" ? localStorage.getItem("feitian-auto-lock-mins") || "15" : "15"}
                onChange={(e) => {
                  try {
                    localStorage.setItem("feitian-auto-lock-mins", e.target.value);
                  } catch {
                    /* ignore */
                  }
                  toast.success(
                    `Hardware enclave auto-lock set to ${e.target.value === "0" ? "Immediate" : e.target.value === "never" ? "Never" : `${e.target.value} minutes`}`,
                  );
                }}
                className="h-9 rounded-xl border border-white/12 bg-[#191730] px-3 font-mono text-xs font-semibold text-emerald-300 outline-none"
              >
                <option value="0">Immediate</option>
                <option value="1">1 Minute</option>
                <option value="5">5 Minutes</option>
                <option value="15">15 Minutes</option>
                <option value="30">30 Minutes</option>
                <option value="never">Never</option>
              </select>
            </div>
          </section>

          <section className="rounded-2xl border border-white/10 bg-[#211e41] p-5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-sm font-bold text-white">17-Mainnet Hardware Address Registry</h2>
                <p className="text-xs text-muted">
                  Deterministic cold-storage addresses paired with derivation paths & Key Hash IDs.
                </p>
              </div>
              <span className="rounded-lg bg-emerald-500/12 px-2.5 py-1 font-mono text-[10px] font-semibold text-emerald-300">
                {WALLET_CODES.length} MAINNETS
              </span>
            </div>

            <div className="mt-3.5 grid gap-2 sm:grid-cols-2">
              {keyMaterial.chains.map((spec) => (
                <div key={spec.chain} className="rounded-xl border border-white/8 bg-[#191730] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-xs font-bold text-white">{spec.label}</span>
                      <span className="ms-1.5 font-mono text-[9px] text-slate-400">{spec.derivationPath}</span>
                    </div>
                    <button
                      type="button"
                      className="inline-flex shrink-0 items-center gap-1 rounded-md bg-emerald-500/12 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/20"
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
          </section>
        </div>
      </div>
    </WalletShell>
  );
}
