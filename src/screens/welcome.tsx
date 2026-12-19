import { useEffect, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Cpu,
  Fingerprint,
  Lock,
  Plus,
  QrCode,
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
  const [mounted, setMounted] = useState(false);
  const activeKey = mounted ? getActiveHardwareKey() : null;
  const originCheck = mounted ? checkWebAuthnOrigin() : { ok: true };

  const [busyMode, setBusyMode] = useState<"" | "create" | "enroll_fp" | "verify_fp" | "unlock">("");
  const [error, setError] = useState("");
  const [deviceState, setDeviceState] = useState<"ready" | "waiting" | "verified" | "error">("ready");
  const [fingerprintPendingKey, setFingerprintPendingKey] = useState<string>("");
  const [fpScans, setFpScans] = useState<number>(0);
  const [customWalletLabel, setCustomWalletLabel] = useState<string>("");

  useEffect(() => {
    setMounted(true);
    const key = getActiveHardwareKey();
    if (key && !key.uvVerified) {
      setFingerprintPendingKey(key.credentialId);
    }
  }, []);

  useEffect(() => {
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
    authenticated && (role === "admin" || (activeKey && activeKey.uvVerified && sessionUnlocked())),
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
    <div className="hardware-grid flex min-h-dvh flex-col bg-[#05080d] text-foreground">
      <div className="mx-auto flex min-h-dvh w-full max-w-6xl flex-col justify-between px-5 py-6 lg:px-10 lg:py-8">
        {/* Top Enterprise HSM Header Bar */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/8 pb-4">
          <div className="flex items-center gap-3">
            <LogoMark size={36} />
            <div>
              <p className="font-display text-sm font-bold tracking-[0.12em] text-white uppercase">
                FEITIAN LEDGER WORKSTATION
              </p>
              <p className="font-mono text-[10px] text-emerald-400">
                BIOPASS FIDO2 K49 · HARDWARE SECURITY MODULE
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              to="/qr-bridge"
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#0b111c] px-3 py-1.5 font-mono text-[10px] font-semibold text-slate-300 hover:border-emerald-500/40 hover:text-emerald-300"
            >
              <QrCode className="size-3.5 text-emerald-400" />
              <span>WEB3 QR BRIDGE</span>
            </Link>
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 font-mono text-[10px] font-semibold text-emerald-300">
              <span className="size-1.5 rounded-full bg-emerald-400 animate-pulse" />
              CTAP2.1 · USB-C / NFC
            </span>
          </div>
        </header>

        {/* HTTPS Warning if accessed over non-HTTPS origin */}
        {!originCheck.ok ? (
          <div className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-100">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-400" />
              <div>
                <p className="font-semibold text-amber-300">HTTPS Origin Required for FIDO2 Hardware Transport</p>
                <p className="mt-1 text-amber-100/80">
                  Mobile browsers enforce TLS encryption before opening CTAP2 USB-C / NFC channels to your physical
                  Feitian BioPass K49 key:
                </p>
                <a
                  href={HTTPS_URL}
                  className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3.5 py-2 font-bold text-black"
                >
                  Launch Secure HSM Endpoint
                  <ArrowRight className="size-3.5" />
                </a>
              </div>
            </div>
          </div>
        ) : null}

        {/* 2-COLUMN ENTERPRISE PROVISIONING WORKSTATION */}
        <main className="my-auto grid items-center gap-6 py-8 lg:grid-cols-12">
          {/* LEFT 7 COLS: HARDWARE ARCHITECTURE & INTERACTIVE BIOPASS K49 CHASSIS */}
          <div className="rounded-2xl border border-emerald-500/25 bg-gradient-to-br from-[#0c1522] via-[#09101a] to-[#060a10] p-6 shadow-[0_28px_70px_rgba(0,0,0,0.75)] lg:col-span-7 lg:p-8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 rounded-md border border-white/10 bg-[#05080d] px-3 py-1 font-mono text-[10px] text-slate-300">
                <Usb className="size-3.5 text-emerald-400" />
                <span>USB-C DIRECT</span>
                <span className="text-slate-600">|</span>
                <Wifi className="size-3.5 text-emerald-400" />
                <span>ISO-14443 NFC</span>
              </span>
              <span className="font-mono text-[10px] text-emerald-400">CC EAL6+ SECURE ELEMENT</span>
            </div>

            <div className="my-7 flex justify-center">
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
            </div>

            <div className="text-center lg:text-left">
              <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
                {deviceState === "waiting"
                  ? "Touch Capacitive Sensor on BioPass K49"
                  : deviceState === "verified"
                    ? "Hardware Biometric Attestation Verified"
                    : needsFingerprintSetup
                      ? "Stage 02 // Biometric Fingerprint Enrollment"
                      : "Hardware-Isolated Multi-Chain Cold Vault"}
              </h1>
              <p className="mt-2 text-xs leading-relaxed text-slate-400 sm:text-sm">
                {deviceState === "waiting"
                  ? "Place your enrolled finger on the circular biometric ring of your physical FEITIAN BioPass FIDO2 K49 module."
                  : needsFingerprintSetup
                    ? "Cryptographic vault slot initialized on your BioPass K49. Complete mandatory FIDO2 User Verification (UV) fingerprint binding before unlocking the workstation."
                    : "Derive and clear-sign across 17 blockchain mainnets (Bitcoin SegWit, Ethereum, TRON TRC-20, Solana, Sui, XRP, Cardano, TON) with zero private-key exposure."}
              </p>
            </div>

            {/* 3-Stage Technical Pipeline */}
            <div className="mt-6 grid grid-cols-3 gap-2.5">
              {[
                {
                  step: "STAGE 01",
                  title: "Pair K49 Enclave",
                  sub: needsFingerprintSetup ? "ATTESTED ✓" : "CTAP2 Key Init",
                  active: !needsFingerprintSetup,
                  done: needsFingerprintSetup,
                },
                {
                  step: "STAGE 02",
                  title: "Bind Biometric",
                  sub: "On-Chip UV Lock",
                  active: needsFingerprintSetup,
                  done: canOpenWalletDirectly,
                },
                {
                  step: "STAGE 03",
                  title: "Command Deck",
                  sub: "17-Chain Signing",
                  active: false,
                  done: canOpenWalletDirectly,
                },
              ].map((item) => (
                <div
                  key={item.step}
                  className={cn(
                    "rounded-xl border p-3 transition-colors",
                    item.active
                      ? "border-emerald-400/60 bg-emerald-500/12"
                      : item.done
                        ? "border-emerald-500/35 bg-emerald-500/8"
                        : "border-white/8 bg-[#05080d]",
                  )}
                >
                  <span className="font-mono text-[9px] font-bold tracking-wider text-emerald-400">{item.step}</span>
                  <p className="mt-1 font-display text-xs font-bold text-white">{item.title}</p>
                  <p className="mt-0.5 font-mono text-[10px] text-slate-400">{item.sub}</p>
                </div>
              ))}
            </div>
          </div>

          {/* RIGHT 5 COLS: AUTHENTICATION & VAULT PROVISIONING TERMINAL */}
          <div className="flex flex-col gap-3.5 rounded-2xl border border-white/10 bg-[#090f18] p-6 lg:col-span-5">
            <div className="flex items-center justify-between border-b border-white/8 pb-3">
              <div className="flex items-center gap-2">
                <Cpu className="size-4 text-emerald-400" />
                <span className="font-mono text-[11px] font-bold text-white uppercase">
                  ENCLAVE ACCESS TERMINAL
                </span>
              </div>
              <Lock className="size-3.5 text-emerald-400" />
            </div>

            {canOpenWalletDirectly ? (
              <Link
                to="/wallet"
                className="flex h-13 w-full items-center justify-center gap-2.5 rounded-xl bg-emerald-500 font-display text-sm font-bold text-[#04120a] shadow-[0_10px_28px_rgba(16,185,129,0.28)] transition-all hover:bg-emerald-400"
              >
                <CheckCircle2 className="size-4" />
                <span>Enter Active Hardware Workstation</span>
                <ArrowRight className="size-4" />
              </Link>
            ) : null}

            {needsFingerprintSetup ? (
              <div className="space-y-3">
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
                  className="cursor-pointer rounded-xl border border-emerald-500/45 bg-[#060a10] p-4 text-left text-xs transition-all hover:border-emerald-400"
                >
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 font-display font-bold text-emerald-300">
                      <Fingerprint className="size-4 animate-pulse" />
                      Biometric UV Sensor Enrollment
                    </span>
                    <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                      {fpScans}/3 SCANS
                    </span>
                  </div>
                  <p className="mt-1.5 leading-relaxed text-slate-400">
                    Touch the capacitive sensor on your BioPass K49 key to seal private-key signing behind hardware
                    biometric verification.
                  </p>
                  <div className="mt-3 grid grid-cols-3 gap-2">
                    {[1, 2, 3].map((stepNum) => {
                      const done = fpScans >= stepNum;
                      const current = fpScans + 1 === stepNum;
                      return (
                        <div
                          key={stepNum}
                          className={cn(
                            "flex items-center justify-center gap-1 rounded-lg border py-2 font-mono text-[10px] font-bold",
                            done
                              ? "border-emerald-400/60 bg-emerald-500/20 text-emerald-300"
                              : current
                                ? "border-amber-400/50 bg-amber-500/15 text-amber-300"
                                : "border-white/8 bg-[#05080d] text-slate-500",
                          )}
                        >
                          <Fingerprint className="size-3" />
                          <span>{done ? `UV ${stepNum} ✓` : `UV ${stepNum}/3`}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={Boolean(busyMode)}
                  onClick={() => void handleFingerprintScanStep()}
                  className="flex h-13 w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 font-display text-sm font-bold text-[#04120a] shadow-[0_10px_28px_rgba(16,185,129,0.28)] hover:bg-emerald-400 disabled:opacity-60"
                >
                  <Fingerprint className="size-4 animate-pulse" />
                  <span>
                    {busyMode === "enroll_fp"
                      ? `Verifying BioPass K49 Sensor (${fpScans}/3)…`
                      : "Scan K49 Fingerprint & Unlock Workstation"}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={Boolean(busyMode)}
                  onClick={handleResetPendingKey}
                  className="flex h-9 w-full items-center justify-center rounded-lg font-mono text-[11px] text-slate-400 hover:text-white"
                >
                  Reset & Pair a Different BioPass K49 Module
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="rounded-xl border border-white/8 bg-[#060a10] p-3.5">
                  <label className="mb-1.5 flex items-center justify-between font-mono text-[10px] font-semibold text-slate-400 uppercase">
                    <span>Hardware Vault Designation</span>
                    <span className="text-emerald-400">Multi-Slot Enabled</span>
                  </label>
                  <input
                    type="text"
                    value={customWalletLabel}
                    onChange={(e) => setCustomWalletLabel(e.target.value)}
                    placeholder="e.g. Institutional Cold Vault #1"
                    className="h-10 w-full rounded-lg border border-white/10 bg-[#090f18] px-3 text-xs text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
                  />
                </div>

                <button
                  type="button"
                  disabled={Boolean(busyMode)}
                  onClick={() => void handleCreateWallet()}
                  className={cn(
                    "flex h-13 w-full items-center justify-center gap-2 rounded-xl font-display text-sm font-bold transition-all disabled:opacity-60",
                    canOpenWalletDirectly
                      ? "border border-emerald-500/35 bg-emerald-500/12 text-emerald-300 hover:bg-emerald-500/20"
                      : "bg-emerald-500 text-[#04120a] shadow-[0_10px_28px_rgba(16,185,129,0.28)] hover:bg-emerald-400",
                  )}
                >
                  <Plus className="size-4" />
                  <span>
                    {busyMode === "create"
                      ? "Touch BioPass K49 Module…"
                      : "Provision New BioPass K49 Hardware Vault"}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={Boolean(busyMode)}
                  onClick={() => void handleUnlockExisting()}
                  className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-white/12 bg-[#060a10] text-xs font-semibold text-white transition-colors hover:border-emerald-500/40 hover:bg-[#0c1420] disabled:opacity-60"
                >
                  <ShieldCheck className="size-4 text-emerald-400" />
                  <span>
                    {busyMode === "unlock"
                      ? "Awaiting K49 Biometric Touch…"
                      : "Authenticate Existing K49 Hardware Vault"}
                  </span>
                </button>
              </div>
            )}

            {error ? (
              <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-left text-xs leading-relaxed text-rose-200">
                {error}
              </div>
            ) : null}

            <div className="border-t border-white/8 pt-3">
              <PwaInstall compact />
            </div>
          </div>
        </main>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-white/8 pt-4 font-mono text-[10px] text-slate-500">
          <span>FEITIAN LEDGER · BIOPASS FIDO2 K49 HARDWARE ENCLAVE</span>
          <span>FIDO2 WEBAUTHN · ZERO-KNOWLEDGE PRIVATE KEY ISOLATION</span>
        </footer>
      </div>
    </div>
  );
}
