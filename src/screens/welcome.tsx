import { useEffect, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Fingerprint,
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
    // Visiting / or /login immediately locks any previously unlocked session
    clearSessionUnlock();
    if (useWallet.getState().authenticated) {
      useWallet.setState({ authenticated: false });
    }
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
    <div className="figma-welcome-aurora relative flex min-h-dvh flex-col overflow-hidden text-white">
      {/* Frosted glass ambient layer matching Figma Main Screen 0:18 */}
      <div className="pointer-events-none absolute inset-0 backdrop-blur-[32px]" />

      <div className="relative z-10 mx-auto flex min-h-dvh w-full max-w-6xl flex-col justify-between px-5 py-6 lg:px-10 lg:py-8">
        {/* Top Header */}
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <LogoMark size={36} />
            <div>
              <p className="font-display text-sm font-bold tracking-wider text-white uppercase">
                FEITIAN LEDGER
              </p>
              <p className="font-mono text-[10px] text-[#ded8ff]">
                BIOPASS FIDO2 K49 · SECURE CRYPTO WALLET
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              to="/qr-bridge"
              className="inline-flex items-center gap-1.5 rounded-full bg-[#1d1b32]/80 px-3.5 py-1.5 font-mono text-[10px] font-semibold text-white shadow-[0_6px_20px_rgba(0,0,0,0.25)] backdrop-blur-md transition-colors hover:bg-[#211e41]"
            >
              <QrCode className="size-3.5 text-[#9e86ff]" />
              <span>WEB3 QR BRIDGE</span>
            </Link>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#211e41]/90 px-3.5 py-1.5 font-mono text-[10px] font-semibold text-[#45e3c8]">
              <span className="size-1.5 rounded-full bg-[#45e3c8] animate-pulse" />
              CTAP2.1 · USB-C / NFC
            </span>
          </div>
        </header>

        {/* HTTPS Warning if accessed over non-HTTPS origin */}
        {mounted && !originCheck.ok ? (
          <div className="mt-4 rounded-2xl border border-amber-400/40 bg-[#1d1b32]/90 p-4 text-xs text-amber-100 backdrop-blur-md">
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
                  className="mt-2.5 inline-flex items-center gap-1.5 rounded-full bg-amber-400 px-4 py-2 font-bold text-black"
                >
                  Launch Secure HSM Endpoint
                  <ArrowRight className="size-3.5" />
                </a>
              </div>
            </div>
          </div>
        ) : null}

        {/* 2-COLUMN FIGMA HERO + HARDWARE AUTHENTICATION */}
        <main className="my-auto grid items-center gap-8 py-8 lg:grid-cols-12">
          {/* LEFT 7 COLS: FIGMA MAIN SCREEN (0:12) CAPSULE SHOWCASE + HEADLINE */}
          <div className="flex flex-col justify-center lg:col-span-7">
            {/* Figma D-Capsule Deep Violet Card (#211e41, rounded-r-[190px]) */}
            <div className="relative overflow-hidden rounded-[42px] rounded-r-[170px] bg-[#211e41] px-6 py-7 shadow-[inset_0px_3px_24px_0px_rgba(112,78,244,0.32),0_28px_70px_rgba(12,9,28,0.55)] sm:px-10 sm:py-8">
              <div className="pointer-events-none absolute -top-12 right-8 size-44 rounded-full bg-[#704ef4]/25 blur-3xl" />
              <div className="flex flex-wrap items-center justify-between gap-2 pr-14 sm:pr-16">
                <span className="inline-flex items-center gap-2 rounded-full bg-[#1d1b32]/90 px-3 py-1 font-mono text-[10px] text-[#d5d0f5]">
                  <Usb className="size-3.5 text-[#9e86ff]" />
                  <span>USB-C</span>
                  <span className="text-white/25">|</span>
                  <Wifi className="size-3.5 text-[#45e3c8]" />
                  <span>ISO-14443 NFC</span>
                </span>
                <span className="font-mono text-[10px] font-semibold text-[#b8a6ff]">CC EAL6+ ENCLAVE</span>
              </div>

              <div className="mt-5 flex flex-col items-center justify-around gap-6 sm:flex-row">
                <img
                  src="/figma/hero-coins.png"
                  alt="Trusted Crypto Assets"
                  width={186}
                  height={259}
                  className="h-52 w-auto object-contain mix-blend-lighten drop-shadow-[0_18px_36px_rgba(0,0,0,0.5)] sm:h-60"
                />
                <div className="shrink-0">
                  <K49DeviceIllustration
                    status={deviceState}
                    compact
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
              </div>
            </div>

            {/* Exact Figma Main Screen (0:22 & 0:23) Typography */}
            <div className="mt-7 max-w-xl">
              <h1 className="font-display text-3xl leading-[1.14] font-bold tracking-tight text-white sm:text-[42px]">
                {deviceState === "waiting" ? (
                  "Touch Capacitive Sensor on BioPass K49"
                ) : needsFingerprintSetup ? (
                  "Complete Biometric Fingerprint Binding"
                ) : (
                  <>
                    The Most
                    <br />
                    Trusted &amp; Secure
                    <br />
                    Crypto Wallet
                  </>
                )}
              </h1>
              <p className="mt-3.5 max-w-md text-sm leading-relaxed font-medium text-white/85 sm:text-base">
                {needsFingerprintSetup
                  ? "Touch your FEITIAN BioPass FIDO2 K49 biometric ring to seal multi-chain cold-vault signing."
                  : "Best trading platform and hardware-isolated multi-chain financial transactions across 17 mainnets."}
              </p>

              {/* Signature Figma Pill CTA (0:24 - "Swipe / Tap to get started") */}
              <button
                type="button"
                disabled={Boolean(busyMode)}
                onClick={() => {
                  if (canOpenWalletDirectly) {
                    void navigate({ to: "/wallet" });
                  } else if (needsFingerprintSetup) {
                    void handleFingerprintScanStep();
                  } else {
                    void handleCreateWallet();
                  }
                }}
                className="group mt-6 inline-flex h-[60px] items-center gap-4 rounded-[35px] bg-[#1d1b32] pr-7 pl-2.5 text-sm font-medium text-white shadow-[0_18px_40px_rgba(10,8,24,0.55)] transition-transform hover:scale-[1.02] active:scale-[0.99] disabled:opacity-60"
              >
                <span className="flex size-[45px] items-center justify-center rounded-full bg-[#704ef4] text-white shadow-[0_0_24px_rgba(112,78,244,0.9)] transition-transform group-hover:translate-x-0.5">
                  <ArrowRight className="size-5" />
                </span>
                <span>
                  {canOpenWalletDirectly
                    ? "Enter Active Crypto Wallet"
                    : needsFingerprintSetup
                      ? "Scan K49 Fingerprint to Unlock"
                      : busyMode === "create"
                        ? "Touch BioPass K49 Sensor…"
                        : "Tap to get started with BioPass K49"}
                </span>
              </button>
            </div>
          </div>

          {/* RIGHT 5 COLS: HARDWARE PROVISIONING & MULTI-WALLET VAULT TERMINAL */}
          <div className="rounded-[26px] border border-white/12 bg-[#1d1b32]/90 p-6 shadow-[0_28px_70px_rgba(8,6,22,0.68)] backdrop-blur-xl lg:col-span-5">
            <div className="flex items-center justify-between border-b border-white/10 pb-3.5">
              <div>
                <p className="text-xs font-semibold text-white">BioPass K49 Hardware Access</p>
                <p className="mt-0.5 text-[11px] text-[#a7a7a7]">
                  Create or unlock unlimited isolated wallets with your key
                </p>
              </div>
              <Fingerprint className="size-5 text-[#9e86ff]" />
            </div>

            <div className="mt-4 space-y-3.5">
              {canOpenWalletDirectly ? (
                <Link
                  to="/wallet"
                  className="flex h-13 w-full items-center justify-center gap-2.5 rounded-2xl bg-[#704ef4] font-display text-sm font-semibold text-white shadow-[0_12px_28px_rgba(112,78,244,0.48)] transition-all hover:bg-[#8364ff]"
                >
                  <CheckCircle2 className="size-4" />
                  <span>Enter Active Hardware Wallet</span>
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
                    className="figma-surface cursor-pointer rounded-2xl p-4 text-left text-xs transition-all hover:border-[#704ef4]"
                  >
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 font-display font-semibold text-[#cbbcff]">
                        <Fingerprint className="size-4 animate-pulse text-[#704ef4]" />
                        Biometric UV Sensor Enrollment
                      </span>
                      <span className="rounded-full bg-[#704ef4]/25 px-2.5 py-0.5 font-mono text-[10px] font-bold text-white">
                        {fpScans}/3 SCANS
                      </span>
                    </div>
                    <p className="mt-1.5 leading-relaxed text-[#a7a7a7]">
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
                              "flex items-center justify-center gap-1 rounded-xl border py-2 font-mono text-[10px] font-bold",
                              done
                                ? "border-[#45e3c8]/60 bg-[#45e3c8]/15 text-[#45e3c8]"
                                : current
                                  ? "border-[#704ef4] bg-[#704ef4]/20 text-white"
                                  : "border-white/10 bg-[#1d1b32] text-[#a7a7a7]",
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
                    className="flex h-13 w-full items-center justify-center gap-2 rounded-2xl bg-[#704ef4] font-display text-sm font-semibold text-white shadow-[0_12px_30px_rgba(112,78,244,0.48)] hover:bg-[#8364ff] disabled:opacity-60"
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
                    className="flex h-9 w-full items-center justify-center rounded-xl text-xs text-[#a7a7a7] hover:text-white"
                  >
                    Reset &amp; Pair a Different BioPass K49 Module
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="figma-surface rounded-2xl p-3.5">
                    <label className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-[#a7a7a7]">
                      <span>Wallet Label</span>
                      <span className="text-[#45e3c8]">Multi-Wallet Enabled</span>
                    </label>
                    <input
                      type="text"
                      value={customWalletLabel}
                      onChange={(e) => setCustomWalletLabel(e.target.value)}
                      placeholder="e.g. Cold Vault #1"
                      className="h-10 w-full rounded-xl border border-white/10 bg-[#171529] px-3 text-xs text-white placeholder:text-[#a7a7a7]/60 focus:border-[#704ef4] focus:outline-none"
                    />
                  </div>

                  <button
                    type="button"
                    disabled={Boolean(busyMode)}
                    onClick={() => void handleCreateWallet()}
                    className={cn(
                      "flex h-13 w-full items-center justify-center gap-2 rounded-2xl font-display text-sm font-semibold transition-all disabled:opacity-60",
                      canOpenWalletDirectly
                        ? "border border-[#704ef4]/45 bg-[#211e41] text-white hover:bg-[#2b2752]"
                        : "bg-[#704ef4] text-white shadow-[0_12px_30px_rgba(112,78,244,0.48)] hover:bg-[#8364ff]",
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
                    className="figma-surface flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-xs font-semibold text-white transition-colors hover:bg-[#2b2752] disabled:opacity-60"
                  >
                    <ShieldCheck className="size-4 text-[#45e3c8]" />
                    <span>
                      {busyMode === "unlock"
                        ? "Awaiting K49 Biometric Touch…"
                        : "Authenticate Existing K49 Hardware Vault"}
                    </span>
                  </button>
                </div>
              )}

              {error ? (
                <div className="rounded-2xl border border-rose-500/40 bg-rose-500/15 px-3.5 py-2.5 text-left text-xs leading-relaxed text-rose-200">
                  {error}
                </div>
              ) : null}

              <div className="border-t border-white/10 pt-3">
                <PwaInstall compact />
              </div>
            </div>
          </div>
        </main>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-4 font-mono text-[10px] text-white/65">
          <span>FEITIAN LEDGER · BIOPASS FIDO2 K49 HARDWARE ENCLAVE</span>
          <span>17 MAINNETS · MULTI-WALLET ISOLATION</span>
        </footer>
      </div>
    </div>
  );
}
