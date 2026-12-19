import { useEffect, useState } from "react";
import { CheckCircle2, Download, PlusSquare, Share, Smartphone, X } from "lucide-react";
import type { BeforeInstallPromptEvent } from "@/components/pwa-register";
import { Button } from "@/components/ui/button";

export function PwaInstall({ compact = false }: { compact?: boolean }) {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(() =>
    typeof window !== "undefined" ? window.__feitianInstallPrompt ?? null : null,
  );
  const [installed, setInstalled] = useState(false);
  const [showGuide, setShowGuide] = useState(false);

  const isIos =
    typeof navigator !== "undefined" && /iphone|ipad|ipod/i.test(navigator.userAgent);

  useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      ("standalone" in navigator &&
        Boolean((navigator as Navigator & { standalone?: boolean }).standalone));
    if (standalone) setInstalled(true);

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

  if (installed) {
    if (compact) return null;
    return (
      <section className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs text-primary">
        <div className="flex items-center gap-2 font-bold">
          <CheckCircle2 className="size-4" />
          <span>FEITIAN LEDGER Web App is installed on your home screen.</span>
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
          className="flex h-11 w-full items-center justify-center gap-2 rounded-2xl border border-emerald-500/35 bg-emerald-500/12 px-4 text-xs font-bold text-primary transition-colors hover:bg-emerald-500/20"
        >
          <Download className="size-4" />
          <span>Install FEITIAN LEDGER App on Phone (iPhone & Android)</span>
        </button>
      ) : (
        <section className="rounded-3xl border border-emerald-500/30 bg-[#0b111c] p-5">
          <div className="flex items-center gap-2.5">
            <div className="flex size-9 items-center justify-center rounded-xl bg-emerald-500/15 text-primary">
              <Smartphone className="size-4" />
            </div>
            <div>
              <h2 className="font-display text-sm font-bold text-white">
                Install FEITIAN LEDGER Web App (iPhone & Android)
              </h2>
              <p className="text-xs text-muted">
                Add FEITIAN LEDGER to your phone home screen as a standalone hardware wallet app.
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
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-4 backdrop-blur-sm sm:items-center">
          <div className="w-full max-w-md rounded-3xl border border-emerald-500/40 bg-[#0b111c] p-5 text-left shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2">
                <Smartphone className="size-4 text-primary" />
                <span className="font-display text-sm font-bold text-white">
                  Install FEITIAN LEDGER on Your Phone
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="rounded-lg p-1 text-muted hover:text-white"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              {isIos ? (
                <div className="space-y-2.5 rounded-2xl border border-emerald-500/30 bg-[#070b12] p-4">
                  <p className="font-display text-xs font-bold text-primary uppercase">
                    iPhone / iPad (Safari Browser):
                  </p>
                  <div className="flex items-start gap-2.5 text-white">
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 font-mono text-[11px] font-bold text-primary">
                      1
                    </span>
                    <p className="leading-relaxed">
                      Tap the <strong>Share</strong> button{" "}
                      <Share className="inline size-3.5 text-sky-400" /> at the bottom of Safari.
                    </p>
                  </div>
                  <div className="flex items-start gap-2.5 text-white">
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 font-mono text-[11px] font-bold text-primary">
                      2
                    </span>
                    <p className="leading-relaxed">
                      Scroll down and tap{" "}
                      <strong>
                        Add to Home Screen <PlusSquare className="inline size-3.5 text-primary" />
                      </strong>
                      , then tap <strong>Add</strong> in the top-right corner.
                    </p>
                  </div>
                </div>
              ) : null}

              <div className="space-y-2.5 rounded-2xl border border-white/12 bg-[#070b12] p-4">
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
            </div>

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-4 flex h-11 w-full items-center justify-center rounded-2xl bg-primary font-display text-xs font-bold text-[#04120a]"
            >
              Got It
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}
