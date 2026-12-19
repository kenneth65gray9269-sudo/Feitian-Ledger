import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Check, Copy, Fingerprint, Plus, ShieldCheck, Usb, Wallet } from "lucide-react";
import { toast } from "sonner";
import { K49DeviceIllustration } from "@/components/k49-device";
import { PwaInstall } from "@/components/pwa-install";
import { Button } from "@/components/ui/button";
import { WalletShell } from "@/components/wallet-shell";
import { WALLET_CODES } from "@/lib/addresses";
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
    <section className="rounded-2xl border border-border bg-card p-5">
      <h2 className="font-display text-base font-bold">Real-Time Push Alerts</h2>
      <p className="mt-1.5 text-xs leading-relaxed text-muted">
        Instant browser push notifications whenever you send, swap, or receive transfers on FEITIAN LEDGER.
      </p>
      <Button
        type="button"
        variant={on ? "outline" : "solid"}
        className="mt-4 w-full"
        disabled={!supported || busy}
        onClick={() => void (on ? disable() : enable())}
      >
        {on ? "Disable Push Alerts" : "Enable Push Alerts"}
      </Button>
    </section>
  );
}

export function WalletSettingsScreen() {
  const logout = useWallet((s) => s.logout);
  const addresses = useWallet((s) => s.addresses);
  const accountEmail = useWallet((s) => s.accountEmail);
  const navigate = useNavigate();
  const activeKey = getActiveHardwareKey();
  const [testingKey, setTestingKey] = useState(false);
  const [copiedCode, setCopiedCode] = useState("");
  const [newVaultLabel, setNewVaultLabel] = useState("");
  const [creatingVault, setCreatingVault] = useState(false);
  const [switchingWalletEmail, setSwitchingWalletEmail] = useState("");
  const [accountWallets, setAccountWallets] = useState<AccountWalletSummary[]>(() =>
    getSavedAccountWallets(),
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

  async function handleCreateAnotherWallet() {
    if (creatingVault) return;
    setCreatingVault(true);
    try {
      const nextIdx = Math.max(1, accountWallets.length) + 1;
      const label = newVaultLabel.trim() || `Wallet #${nextIdx}`;
      const created = await createNewWalletInAccount(label);
      const updated = await refreshAccountWalletsList(created.walletEmail);
      setAccountWallets(updated);
      setNewVaultLabel("");
      toast.success(`Created & switched to ${created.walletLabel} in your account`);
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
      toast.success(`Switched to ${label}`);
    } catch (err) {
      toast.error(formatWebAuthnError(err));
    } finally {
      setSwitchingWalletEmail("");
    }
  }

  return (
    <WalletShell title="Device & Security Module">
      <div className="space-y-4 px-4 py-4">
        <section className="rounded-3xl border border-emerald-500/25 bg-[#0b111c] p-5">
          <div className="flex items-center justify-between">
            <div>
              <p className="font-mono text-[10px] font-semibold tracking-wider text-primary uppercase">
                Connected Security Key
              </p>
              <h1 className="mt-0.5 font-display text-lg font-bold">FEITIAN BioPass K49</h1>
            </div>
            <ShieldCheck className="size-6 text-primary" />
          </div>

          <div className="my-4 flex justify-center rounded-2xl border border-white/8 bg-[#070b11] p-4">
            <K49DeviceIllustration status={testingKey ? "waiting" : "ready"} compact />
          </div>

          <dl className="space-y-2.5 rounded-2xl border border-white/8 bg-[#070b11] p-4 text-xs">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-muted">Hardware Key</dt>
              <dd className="font-semibold text-foreground">{activeKey?.keyLabel || "FEITIAN BioPass K49"}</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-muted">Connection</dt>
              <dd className="font-mono text-primary">USB-C / NFC FIDO2</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-muted">Key ID</dt>
              <dd className="font-mono text-muted">
                {activeKey?.credentialId ? `${activeKey.credentialId.slice(0, 14)}…` : "Active"}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-muted">Signed Operations</dt>
              <dd className="font-mono text-foreground">{activeKey?.signCount ?? 0}</dd>
            </div>
          </dl>

          <div className="mt-4 flex flex-col gap-2">
            <Button
              type="button"
              variant="solid"
              className="h-12 w-full gap-2 rounded-2xl"
              disabled={testingKey}
              onClick={() => void testBioPassSensor()}
            >
              <Fingerprint className="size-4" />
              {testingKey ? "Touch BioPass K49 Sensor…" : "Verify Security Key Touch"}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-11 w-full gap-2 rounded-2xl border-rose-500/35 text-rose-300 hover:bg-rose-500/10"
              onClick={() => {
                logout();
                void navigate({ to: "/login" });
              }}
            >
              <Usb className="size-4" />
              Disconnect Security Key
            </Button>
          </div>
        </section>

        <section className="rounded-3xl border border-emerald-500/25 bg-[#0b111c] p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Wallet className="size-5 text-primary" />
              <div>
                <h2 className="font-display text-sm font-bold text-white">
                  Wallets in Your Account (Protected by 1 Security Key)
                </h2>
                <p className="text-xs text-muted">
                  Create unlimited wallets inside your current account using the same single security key.
                </p>
              </div>
            </div>
            <span className="rounded-lg bg-emerald-500/15 px-2.5 py-1 font-mono text-[10px] font-bold text-primary">
              {Math.max(1, accountWallets.length)} WALLETS
            </span>
          </div>

          <div className="mt-3.5 flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={newVaultLabel}
              onChange={(e) => setNewVaultLabel(e.target.value)}
              placeholder={`New Wallet Name (e.g. Wallet #${Math.max(1, accountWallets.length) + 1} / Savings)`}
              className="h-10 flex-1 rounded-xl border border-white/10 bg-[#070b11] px-3 text-xs text-white placeholder:text-muted/60 focus:border-emerald-400 focus:outline-none"
            />
            <Button
              type="button"
              variant="solid"
              className="h-10 gap-1.5 rounded-xl px-4 text-xs font-bold"
              disabled={creatingVault}
              onClick={() => void handleCreateAnotherWallet()}
            >
              <Plus className="size-4" />
              <span>{creatingVault ? "Creating Wallet…" : "+ Create New Wallet in Account"}</span>
            </Button>
          </div>

          {accountWallets.length > 0 ? (
            <div className="mt-3.5 space-y-2">
              {accountWallets.map((w, idx) => {
                const isCurrent =
                  (accountEmail || activeKey?.walletEmail || "").toLowerCase() ===
                  w.walletEmail.toLowerCase();
                return (
                  <div
                    key={w.walletEmail}
                    className={cn(
                      "flex items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 text-xs",
                      isCurrent
                        ? "border-emerald-500/50 bg-emerald-500/12"
                        : "border-white/8 bg-[#070b11]",
                    )}
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-white">
                        {w.walletLabel || `Wallet #${idx + 1}`}
                      </p>
                      <p className="truncate font-mono text-[10px] text-muted">{w.walletEmail}</p>
                    </div>
                    <button
                      type="button"
                      disabled={isCurrent || Boolean(switchingWalletEmail)}
                      onClick={() => void handleSwitchWallet(w.walletEmail)}
                      className={cn(
                        "shrink-0 rounded-xl px-3 py-1.5 font-mono text-[10px] font-bold transition-all",
                        isCurrent
                          ? "bg-emerald-500/20 text-primary"
                          : "border border-emerald-500/35 bg-emerald-500/12 text-primary hover:bg-emerald-500/25",
                      )}
                    >
                      {isCurrent
                        ? "Active Wallet ✓"
                        : switchingWalletEmail === w.walletEmail
                          ? "Switching…"
                          : "Switch Wallet →"}
                    </button>
                  </div>
                );
              })}
            </div>
          ) : null}
        </section>

        <section className="rounded-3xl border border-white/8 bg-[#0b111c] p-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-sm font-bold">Your Hardware Wallet Addresses</h2>
              <p className="text-xs text-muted">Tap Copy to share any network address.</p>
            </div>
            <span className="rounded-lg bg-emerald-500/12 px-2.5 py-1 font-mono text-[10px] font-semibold text-primary">
              {WALLET_CODES.length} NETWORKS
            </span>
          </div>

          <div className="mt-3 space-y-2">
            {WALLET_CODES.map((spec) => {
              const code = addresses[spec.chain] || "";
              return (
                <div key={spec.chain} className="rounded-2xl border border-white/8 bg-[#070b11] px-3.5 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-foreground">{spec.label}</span>
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/12 px-2.5 py-1 font-mono text-[11px] font-semibold text-primary"
                      onClick={() => {
                        if (!code) return;
                        void navigator.clipboard.writeText(code).then(
                          () => {
                            setCopiedCode(spec.chain);
                            toast.success(`${spec.label} copied`);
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
                  <p className="mt-1.5 break-all font-mono text-[11px] text-muted">{code || "Deriving…"}</p>
                </div>
              );
            })}
          </div>
        </section>

        <PwaInstall />

        <AlertToggle />
      </div>
    </WalletShell>
  );
}
