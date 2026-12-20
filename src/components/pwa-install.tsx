import { useEffect, useState } from "react";
import { ArrowDown, Bell, Check, CheckCircle2, Copy, Download, Smartphone, X } from "lucide-react";
import { toast } from "sonner";
import { requestNotificationPermissionAndSubscribe } from "@/components/alert-scheduler";
import type { BeforeInstallPromptEvent } from "@/components/pwa-register";
import { Button } from "@/components/ui/button";
import { useWallet } from "@/lib/store";

function IosShareIcon({ className = "size-5" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M12 3v12" />
      <path d="m8 7 4-4 4 4" />
      <path d="M6 11H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2h-1" />
    </svg>
  );
}

function IosAddHomeIcon({ className = "size-5" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <rect width="18" height="18" x="3" y="3" rx="4" />
      <path d="M12 8v8" />
      <path d="M8 12h8" />
    </svg>
  );
}

export function PwaInstall({ compact = false }: { compact?: boolean }) {
  const accountEmail = useWallet((s) => s.accountEmail);
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(() =>
    typeof window !== "undefined" ? window.__feitianInstallPrompt ?? null : null,
  );
  const [installed, setInstalled] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [notifPerm, setNotifPerm] = useState<NotificationPermission>(() =>
    typeof window !== "undefined" && "Notification" in window ? Notification.permission : "default",
  );

  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  const isIos =
    typeof navigator !== "undefined" &&
    (/iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1));
  const isIosChrome = isIos && /crios/i.test(ua);
  const isInAppBrowser = isIos && /fbav|instagram|telegram|line|twitter|wv/i.test(ua);

  useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      ("standalone" in navigator &&
        Boolean((navigator as Navigator & { standalone?: boolean }).standalone));
    if (standalone) setInstalled(true);
    if ("Notification" in window) {
      setNotifPerm(Notification.permission);
    }

    function syncPrompt() {
      if (window.__feitianInstallPrompt) {
        setDeferred(window.__feitianInstallPrompt);
      }
    }
    function onPrompt(e: Event) {
      e.preventDefault();
      const ev = e as BeforeInstallPromptEvent;
      window.__feitianInstallPrompt = ev;
      setDeferred(ev);
    }
    function onInstalled() {
      setInstalled(true);
      setShowGuide(false);
    }

    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("feitian-pwa-ready", syncPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("feitian-pwa-ready", syncPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  async function handleInstallClick() {
    const promptEvent = deferred || (typeof window !== "undefined" ? window.__feitianInstallPrompt : null);
    if (promptEvent) {
      try {
        await promptEvent.prompt();
        const choice = await promptEvent.userChoice;
        if (choice.outcome === "accepted") {
          setInstalled(true);
          window.__feitianInstallPrompt = null;
          setDeferred(null);
          return;
        }
      } catch {
        /* fall through to guide modal */
      }
    }
    setShowGuide(true);
  }

  async function handleEnableIosPush() {
    const ok = await requestNotificationPermissionAndSubscribe(accountEmail);
    if (typeof window !== "undefined" && "Notification" in window) {
      setNotifPerm(Notification.permission);
    }
    if (ok) {
      toast.success("FEITIAN LEDGER push notifications enabled on your device.");
    } else if (typeof Notification !== "undefined" && Notification.permission === "denied") {
      toast.error("Notifications are blocked in iOS Settings > FEITIAN LEDGER > Notifications.");
    }
  }

  async function handleCopySafariUrl() {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopiedUrl(true);
      toast.success("Link copied — paste in Safari to install FEITIAN LEDGER.");
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      toast.error("Could not copy URL");
    }
  }

  if (installed) {
    if (typeof window !== "undefined" && "Notification" in window && notifPerm === "default") {
      return (
        <section className="rounded-2xl border border-[#05d18c]/40 bg-[#0b111c] p-4 shadow-lg">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#05d18c]/15 text-[#05d18c]">
                <Bell className="size-5" />
              </div>
              <div>
                <p className="font-display text-xs font-bold text-white">
                  Enable iPhone Push Notifications
                </p>
                <p className="text-[11px] text-zinc-400">
                  Receive instant hardware vault transfer &amp; security alerts on your Lock Screen.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleEnableIosPush()}
              className="shrink-0 rounded-xl bg-[#05d18c] px-3.5 py-2 font-display text-xs font-bold text-[#04110b] transition-transform active:scale-95"
            >
              Enable Alerts
            </button>
          </div>
        </section>
      );
    }
    if (compact) return null;
    return (
      <section className="rounded-2xl border border-[#05d18c]/30 bg-[#05d18c]/10 p-4 text-xs text-[#05d18c]">
        <div className="flex items-center gap-2 font-bold">
          <CheckCircle2 className="size-4 shrink-0" />
          <span>FEITIAN LEDGER is installed in standalone native app mode · Push Alerts Active</span>
        </div>
      </section>
    );
  }

  return (
    <>
      {compact ? (
        <button
          type="button"
          onClick={() => void handleInstallClick()}
          className="flex h-11 w-full items-center justify-center gap-2 rounded-2xl border border-[#05d18c]/35 bg-[#05d18c]/12 px-4 text-xs font-bold text-[#05d18c] transition-colors hover:bg-[#05d18c]/20"
        >
          <Download className="size-4" />
          <span>Install FEITIAN LEDGER App on Phone (iPhone &amp; Android)</span>
        </button>
      ) : (
        <section className="rounded-3xl border border-[#05d18c]/30 bg-[#0b111c] p-5">
          <div className="flex items-center gap-3">
            <img
              src="/apple-touch-icon.png"
              alt="FEITIAN LEDGER"
              className="size-11 shrink-0 rounded-[12px] border border-[#05d18c]/35 shadow-md"
            />
            <div>
              <h2 className="font-display text-sm font-bold text-white">
                Install FEITIAN LEDGER App (iPhone &amp; Android)
              </h2>
              <p className="text-xs text-zinc-400">
                Add FEITIAN LEDGER to your Home Screen for full-screen standalone mode &amp; native push alerts.
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="solid"
            className="mt-4 h-11 w-full gap-2 rounded-2xl"
            onClick={() => void handleInstallClick()}
          >
            <Download className="size-4" />
            <span>Install App on Home Screen</span>
          </Button>
        </section>
      )}

      {showGuide ? (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-end bg-black/80 p-4 pb-6 backdrop-blur-md sm:justify-center">
          <div className="w-full max-w-md rounded-3xl border border-[#05d18c]/40 bg-[#0b111c]/95 p-5 text-left shadow-2xl">
            {/* App Icon & Brand Header */}
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <div className="flex items-center gap-3">
                <img
                  src="/apple-touch-icon.png"
                  alt="FEITIAN LEDGER"
                  className="size-14 rounded-[14px] border border-[#05d18c]/35 shadow-lg"
                />
                <div>
                  <span className="font-display text-base font-bold text-white">
                    FEITIAN LEDGER
                  </span>
                  <p className="mt-0.5 font-mono text-[11px] text-[#05d18c]">
                    iOS Full-Screen App · FIDO2 NFC/USB-C &amp; Push Ready
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="rounded-xl border border-white/10 bg-white/5 p-1.5 text-zinc-400 hover:text-white"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              {/* iPhone / iPad Instructions */}
              <div className="space-y-3 rounded-2xl border border-[#05d18c]/30 bg-[#06090e] p-4">
                <div className="flex items-center justify-between">
                  <p className="font-display text-xs font-bold text-[#05d18c] uppercase">
                    iPhone &amp; iPad Installation
                  </p>
                  <span className="rounded-full bg-[#05d18c]/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#05d18c]">
                    iOS 16.4+ WebApp
                  </span>
                </div>

                {/* Step 1 */}
                <div className="flex items-center gap-3 rounded-xl border border-white/8 bg-[#0b111c] p-3 text-white">
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#007AFF]/20 text-[#38bdf8]">
                    <IosShareIcon className="size-5" />
                  </div>
                  <p className="leading-snug">
                    {isIosChrome ? (
                      <>
                        <strong>1.</strong> Tap the <strong>Share</strong> icon{" "}
                        <span className="font-mono text-[#38bdf8]">[↑]</span> in the top-right address bar of Chrome.
                      </>
                    ) : (
                      <>
                        <strong>1.</strong> Tap the <strong>Share</strong> button{" "}
                        <span className="font-mono text-[#38bdf8]">[↑]</span> in the bottom toolbar of Safari.
                      </>
                    )}
                  </p>
                </div>

                {/* Step 2 */}
                <div className="flex items-center gap-3 rounded-xl border border-white/8 bg-[#0b111c] p-3 text-white">
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#05d18c]/20 text-[#05d18c]">
                    <IosAddHomeIcon className="size-5" />
                  </div>
                  <p className="leading-snug">
                    <strong>2.</strong> Scroll down the share menu and tap{" "}
                    <strong className="text-[#05d18c]">Add to Home Screen</strong>.
                  </p>
                </div>

                {/* Step 3 */}
                <div className="flex items-center gap-3 rounded-xl border border-white/8 bg-[#0b111c] p-3 text-white">
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-white/10 font-mono text-xs font-bold text-white">
                    Add
                  </div>
                  <p className="leading-snug">
                    <strong>3.</strong> Tap <strong className="text-[#05d18c]">Add</strong> in the top-right corner —{" "}
                    <strong>FEITIAN LEDGER</strong> appears on your iPhone Home Screen as a full-screen hardware wallet app.
                  </p>
                </div>

                {isInAppBrowser ? (
                  <button
                    type="button"
                    onClick={() => void handleCopySafariUrl()}
                    className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-sky-400/40 bg-sky-500/15 font-mono text-xs font-bold text-sky-300"
                  >
                    {copiedUrl ? <Check className="size-4 text-emerald-400" /> : <Copy className="size-4" />}
                    <span>{copiedUrl ? "Link Copied — Open Safari & Paste" : "Copy Link to Open in Safari"}</span>
                  </button>
                ) : null}
              </div>

              {/* Android Instructions (shown when not on iOS) */}
              {!isIos ? (
                <div className="space-y-2.5 rounded-2xl border border-white/12 bg-[#06090e] p-4">
                  <p className="font-display text-xs font-bold text-sky-300 uppercase">
                    Android (Chrome / Samsung Internet):
                  </p>
                  <div className="flex items-start gap-2.5 text-white">
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-sky-500/20 font-mono text-[11px] font-bold text-sky-300">
                      1
                    </span>
                    <p className="leading-relaxed">
                      Tap the browser menu icon (<strong>⋮</strong> in the top-right of Chrome).
                    </p>
                  </div>
                  <div className="flex items-start gap-2.5 text-white">
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-sky-500/20 font-mono text-[11px] font-bold text-sky-300">
                      2
                    </span>
                    <p className="leading-relaxed">
                      Select <strong>Install app</strong> or <strong>Add to Home screen</strong> and confirm.
                    </p>
                  </div>
                </div>
              ) : null}
            </div>

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-4 flex h-11 w-full items-center justify-center rounded-2xl bg-[#05d18c] font-display text-xs font-bold text-[#04110b]"
            >
              Got It
            </button>
          </div>

          {/* Animated Safari Bottom Toolbar Share Pointer */}
          {isIos && !isIosChrome ? (
            <div className="mt-3 flex animate-bounce items-center gap-2 rounded-full border border-[#007AFF]/60 bg-[#081526]/95 px-4 py-2 text-xs font-bold text-white shadow-xl">
              <IosShareIcon className="size-4 text-[#38bdf8]" />
              <span>Tap Safari&apos;s Share button below</span>
              <ArrowDown className="size-4 text-[#05d18c]" />
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
