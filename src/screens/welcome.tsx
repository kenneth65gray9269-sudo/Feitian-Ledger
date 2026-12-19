import { useEffect, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Fingerprint,
  Plus,
  ShieldCheck,
  Usb,
  Wifi,
} from "lucide-react";
import { K49DeviceIllustration } from "@/components/k49-device";
import { LogoMark } from "@/components/logo";
import { PwaInstall } from "@/components/pwa-install";
import {
  checkWebAuthnOrigin,
  clearActiveHardwareKey,
  clearSessionUnlock,
  formatWebAuthnError,
  getActiveHardwareKey,
  pairFeitianK49,
  sessionUnlocked,
  unlockWithFeitianK49,
  verifyAndActivateK49Fingerprint,
} from "@/lib/device-lock";
import { refreshCloud } from "@/lib/cloud-sync";
import { useWallet } from "@/lib/store";
import { cn } from "@/lib/utils";

const HTTPS_URL = "https://ledgerfeitian.com";

export function WelcomeScreen() {
  const navigate = useNavigate();
  const authenticated = useWallet((s) => s.hydrated && s.authenticated);
  const role = useWallet((s) => s.role);
  const activeKey = getActiveHardwareKey();
  const originCheck = checkWebAuthnOrigin();

  const [busyMode, setBusyMode] = useState<"" | "create" | "enroll_fp" | "verify_fp" | "unlock">("");
  const [error, setError] = useState("");
  const [deviceState, setDeviceState] = useState<"ready" | "waiting" | "verified" | "error">("ready");
  const [fingerprintPendingKey, setFingerprintPendingKey] = useState<string>(
    activeKey && !activeKey.uvVerified ? activeKey.credentialId : "",
  );
  const [fpScans, setFpScans] = useState<number>(0);
  const [customWalletLabel, setCustomWalletLabel] = useState<string>("");

  useEffect(() => {
    // Never store or expose a public list of user names/emails on the login screen
    try {
      localStorage.removeItem("feitian-k49-wallets-list-v2");
      if (!authenticated && !fingerprintPendingKey) {
        clearSessionUnlock();
      }
    } catch {
      /* ignore */
    }
  }, [authenticated, fingerprintPendingKey]);

  const needsFingerprintSetup = Boolean(
    fingerprintPendingKey || (activeKey && !activeKey.uvVerified && role !== "admin"),
  );
  const canOpenWalletDirectly = Boolean(
    authenticated && ((role === "admin") || (activeKey && activeKey.uvVerified && sessionUnlocked())),
  );

  async function handleCreateWallet() {
    setError("");
    setBusyMode("create");
    setDeviceState("waiting");
    try {
      const labelToUse = customWalletLabel.trim() || "FEITIAN BioPass K49 #1";
      const paired = await pairFeitianK49(labelToUse);
      if (paired.uvVerified) {
        setFingerprintPendingKey("");
        setCustomWalletLabel("");
        setDeviceState("verified");
        void refreshCloud().catch(() => undefined);
        void navigate({ to: "/wallet" });
        return;
      }
      setFingerprintPendingKey(paired.credentialId);
      setFpScans(0);
      setDeviceState("ready");
    } catch (err) {
      setError(formatWebAuthnError(err));
      setDeviceState("error");
    } finally {
      setBusyMode("");
    }
  }

  async function handleFingerprintScanStep() {
    if (busyMode) return;
    setError("");
    setBusyMode("enroll_fp");
    setDeviceState("waiting");
    setFpScans(1);
    try {
      const currentPending = getActiveHardwareKey();
      const labelToUse = customWalletLabel.trim() || currentPending?.keyLabel || "FEITIAN BioPass K49";
      await verifyAndActivateK49Fingerprint("enroll", labelToUse);
      setFpScans(3);
      setFingerprintPendingKey("");
      setCustomWalletLabel("");
      setDeviceState("verified");
      void refreshCloud().catch(() => undefined);
      void navigate({ to: "/wallet/profile" });
    } catch (err) {
      setFpScans(0);
      setError(formatWebAuthnError(err));
      setDeviceState("error");
    } finally {
      setBusyMode("");
    }
  }

  function handleResetPendingKey() {
    clearActiveHardwareKey();
    setFingerprintPendingKey("");
    setFpScans(0);
    setError("");
    setDeviceState("ready");
  }

  async function handleUnlockExisting(specificCredentialId?: string) {
    setError("");
    setBusyMode("unlock");
    setDeviceState("waiting");
    try {
      await unlockWithFeitianK49(specificCredentialId);
      setDeviceState("verified");
      void refreshCloud().catch(() => undefined);
      void navigate({ to: "/wallet" });
    } catch (err) {
      setError(formatWebAuthnError(err));
      setDeviceState("error");
    } finally {
      setBusyMode("");
    }
  }

  return (
    <div className="hardware-grid flex min-h-dvh flex-col bg-[#06090e] text-foreground">
      <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-between px-5 py-6">
        {/* Top Hardware Brand Bar */}
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <LogoMark size={34} />
            <div>
              <p className="font-display text-sm font-bold tracking-[0.08em] uppercase">FEITIAN LEDGER</p>
              <p className="font-mono text-[10px] text-primary">BIOPASS K49 HARDWARE WALLET</p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 font-mono text-[10px] font-semibold text-primary">
            <span className="size-1.5 rounded-full bg-primary animate-pulse" />
            USB-C / NFC
          </span>
        </header>

        {/* HTTPS Warning if accessed over raw IP */}
        {!originCheck.ok ? (
          <div className="mt-4 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-100">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-400" />
              <div>
                <p className="font-semibold text-amber-300">Open Secure HTTPS Link for Security Key</p>
                <p className="mt-1 text-amber-100/80">
                  Phones require HTTPS to communicate with your physical Feitian BioPass K49 key:
                </p>
                <a
                  href={HTTPS_URL}
                  className="mt-2.5 inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-3.5 py-2 font-bold text-black"
                >
                  Open Secure Hardware Wallet
                  <ArrowRight className="size-3.5" />
                </a>
              </div>
            </div>
          </div>
        ) : null}

        {/* Center Physical Hardware Key Showcase */}
        <main className="my-auto py-6 text-center">
          <div className="relative mx-auto flex flex-col items-center rounded-3xl border border-emerald-500/25 bg-gradient-to-b from-[#0d1522] to-[#080c14] px-5 py-7 shadow-[0_24px_60px_rgba(0,0,0,0.75)]">
            <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 font-mono text-[11px] text-muted">
              <Usb className="size-3.5 text-primary" />
              <span>Plug into Phone USB-C</span>
              <span>·</span>
              <Wifi className="size-3.5 text-primary" />
              <span>or Hold NFC</span>
            </div>

            <K49DeviceIllustration
              status={deviceState}
              onSensorClick={() => {
                if (busyMode) return;
                if (needsFingerprintSetup) {
                  void handleFingerprintScanStep();
                } else {
                  void handleCreateWallet();
                }
              }}
            />

            <div className="mt-5">
              <h1 className="font-display text-2xl font-bold tracking-tight text-foreground">
                {deviceState === "waiting"
                  ? "Scan Fingerprint on BioPass K49"
                  : deviceState === "verified"
                    ? "Biometric Fingerprint Verified"
                    : needsFingerprintSetup
                      ? "Step 2: Set Up & Verify Fingerprint"
                      : "Connect Your Feitian BioPass K49"}
              </h1>
              <p className="mx-auto mt-1.5 max-w-xs text-xs leading-relaxed text-muted">
                {deviceState === "waiting"
                  ? "Place your finger on the circular biometric sensor of your physical Feitian BioPass FIDO2 K49 key."
                  : needsFingerprintSetup
                    ? "Your wallet has been created on the Feitian BioPass FIDO2 K49. You must set up and scan your fingerprint before entering the wallet."
                    : "Plug your Feitian BioPass K49 into your phone (or tap via NFC) to create your wallet, then lock it with your fingerprint."}
              </p>
            </div>

            {/* 3 Simple Physical Steps */}
            <div className="mt-6 grid w-full grid-cols-3 gap-2 text-left">
              {[
                {
                  step: "01",
                  title: "Create Wallet",
                  sub: needsFingerprintSetup ? "Completed ✓" : "Connect Raw K49",
                  active: !needsFingerprintSetup,
                  done: needsFingerprintSetup,
                },
                {
                  step: "02",
                  title: "Set Fingerprint",
                  sub: "Mandatory UV Scan",
                  active: needsFingerprintSetup,
                  done: canOpenWalletDirectly,
                },
                {
                  step: "03",
                  title: "Enter Wallet",
                  sub: "Biometric Locked",
                  active: false,
                  done: canOpenWalletDirectly,
                },
              ].map((item) => (
                <div
                  key={item.step}
                  className={cn(
                    "rounded-2xl border p-2.5 transition-colors",
                    item.active
                      ? "border-emerald-400/60 bg-emerald-500/12"
                      : item.done
                        ? "border-emerald-500/35 bg-emerald-500/8"
                        : "border-white/8 bg-[#060a10]/90",
                  )}
                >
                  <span className="font-mono text-[10px] font-bold text-primary">{item.step}</span>
                  <p className="mt-0.5 text-xs font-semibold text-foreground">{item.title}</p>
                  <p className="text-[10px] text-muted">{item.sub}</p>
                </div>
              ))}
            </div>
          </div>

          {needsFingerprintSetup ? (
            <div
              onClick={() => void handleFingerprintScanStep()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  void handleFingerprintScanStep();
                }
              }}
              className="mt-4 cursor-pointer rounded-2xl border border-emerald-500/45 bg-[#0b131e] p-4 text-left text-xs text-foreground transition-all hover:border-emerald-400 active:scale-[0.99]"
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 font-display font-bold text-primary">
                  <Fingerprint className="size-4 animate-pulse" />
                  Tap Here or K49 Sensor to Scan Fingerprint
                </span>
                <span className="rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-primary">
                  {fpScans} / 3 SCANS ({Math.round((fpScans / 3) * 100)}%)
                </span>
              </div>
              <p className="mt-1.5 leading-relaxed text-muted">
                Wallet created on your raw Feitian BioPass FIDO2 K49. Touch the circular K49 sensor above or tap the button below to scan and lock your fingerprint before entering the wallet.
              </p>
              <div className="mt-3 grid grid-cols-3 gap-2">
                {[1, 2, 3].map((stepNum) => {
                  const done = fpScans >= stepNum;
                  const current = fpScans + 1 === stepNum;
                  return (
                    <div
                      key={stepNum}
                      className={cn(
                        "flex items-center justify-center gap-1.5 rounded-xl border py-2 font-mono text-[10px] font-bold transition-all",
                        done
                          ? "border-emerald-400/60 bg-emerald-500/20 text-primary"
                          : current
                            ? "border-amber-400/50 bg-amber-500/15 text-amber-300"
                            : "border-white/8 bg-[#06090e] text-muted",
                      )}
                    >
                      <Fingerprint className="size-3.5" />
                      <span>{done ? `Scan ${stepNum} ✓` : `Scan ${stepNum}/3`}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          {error ? (
            <div className="mt-4 rounded-2xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-left text-xs leading-relaxed text-rose-200">
              {error}
            </div>
          ) : null}
        </main>

        {/* Bottom Simple Action Buttons */}
        <footer className="space-y-2.5">
          {canOpenWalletDirectly ? (
            <Link
              to="/wallet"
              className="flex h-14 w-full items-center justify-center gap-2.5 rounded-2xl bg-primary font-display text-base font-bold text-primary-fg shadow-[0_10px_30px_rgba(16,185,129,0.3)] transition-all hover:bg-primary-hover"
            >
              <CheckCircle2 className="size-5" />
              <span>Open My Hardware Wallet</span>
              <ArrowRight className="size-4" />
            </Link>
          ) : null}

          {needsFingerprintSetup ? (
            <>
              <button
                type="button"
                disabled={Boolean(busyMode)}
                onClick={() => void handleFingerprintScanStep()}
                className="flex h-14 w-full items-center justify-center gap-2.5 rounded-2xl bg-primary font-display text-base font-bold text-primary-fg shadow-[0_10px_30px_rgba(16,185,129,0.3)] transition-all hover:bg-primary-hover disabled:opacity-60"
              >
                <Fingerprint className="size-5 animate-pulse" />
                <span>
                  {busyMode === "enroll_fp"
                    ? `Scanning BioPass K49 Fingerprint (${fpScans}/3)…`
                    : "Step 2: Scan Fingerprint on K49 & Open Wallet"}
                </span>
              </button>

              <button
                type="button"
                disabled={Boolean(busyMode)}
                onClick={handleResetPendingKey}
                className="flex h-9 w-full items-center justify-center rounded-xl text-[11px] font-medium text-muted hover:text-foreground"
              >
                Start Over with a Different BioPass K49 Key
              </button>
            </>
          ) : (
            <>
              <div className="rounded-2xl border border-white/10 bg-[#0b121e] p-3 text-left">
                <label className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-muted">
                  <span>New Hardware Wallet Label (Optional)</span>
                  <span className="font-mono text-[10px] text-primary">Unlimited Vaults Supported</span>
                </label>
                <input
                  type="text"
                  value={customWalletLabel}
                  onChange={(e) => setCustomWalletLabel(e.target.value)}
                  placeholder="e.g. FEITIAN BioPass K49"
                  className="h-10 w-full rounded-xl border border-white/10 bg-[#06090e] px-3 text-xs text-white placeholder:text-muted/60 focus:border-emerald-400 focus:outline-none"
                />
              </div>

              <button
                type="button"
                disabled={Boolean(busyMode)}
                onClick={() => void handleCreateWallet()}
                className={cn(
                  "flex h-14 w-full items-center justify-center gap-2.5 rounded-2xl font-display text-base font-bold transition-all disabled:opacity-60",
                  canOpenWalletDirectly
                    ? "border border-emerald-500/35 bg-emerald-500/12 text-primary hover:bg-emerald-500/20"
                    : "bg-primary text-primary-fg shadow-[0_10px_30px_rgba(16,185,129,0.3)] hover:bg-primary-hover",
                )}
              >
                <Plus className="size-5" />
                <span>
                  {busyMode === "create"
                    ? "Touch BioPass K49 to Connect…"
                    : "Step 1: Connect Key & Create Wallet"}
                </span>
              </button>

              <button
                type="button"
                disabled={Boolean(busyMode)}
                onClick={() => void handleUnlockExisting()}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl border border-border bg-card text-xs font-semibold text-foreground transition-colors hover:bg-card-elevated disabled:opacity-60"
              >
                <ShieldCheck className="size-4 text-primary" />
                <span>
                  {busyMode === "unlock"
                    ? "Scan Fingerprint on BioPass K49…"
                    : "Unlock Existing Wallet with K49 Fingerprint"}
                </span>
              </button>
            </>
          )}

          <PwaInstall compact />

          <p className="pt-1 text-center font-mono text-[10px] text-muted">
            FEITIAN LEDGER · BioPass K49 Hardware Security Module
          </p>
        </footer>
      </div>
    </div>
  );
}
