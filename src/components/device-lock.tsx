import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Fingerprint, ShieldCheck, Usb, X } from "lucide-react";
import { toast } from "sonner";
import { K49DeviceIllustration } from "@/components/k49-device";
import { Button } from "@/components/ui/button";
import {
  checkWebAuthnOrigin,
  formatWebAuthnError,
  getActiveHardwareKey,
  signWithActiveFeitianK49,
  unlockWithFeitianK49,
  useDeviceAuth,
} from "@/lib/device-lock";

const HTTPS_URL = "https://feitian.34-63-119-97.sslip.io";

export function DeviceLockHost() {
  const pending = useDeviceAuth((s) => s.pending);
  const finish = useDeviceAuth((s) => s.finish);
  const [phase, setPhase] = useState<"waiting" | "verified" | "error">("waiting");
  const [errorMsg, setErrorMsg] = useState("");
  const triggeredForRef = useRef<string>("");

  const originCheck = checkWebAuthnOrigin();
  const activeKey = getActiveHardwareKey();

  const triggerHardwarePrompt = useCallback(async () => {
    if (!pending) return;
    setPhase("waiting");
    setErrorMsg("");
    try {
      const ok = activeKey?.credentialId
        ? await signWithActiveFeitianK49(pending.challengeBytes)
        : Boolean(await unlockWithFeitianK49());
      if (!ok) {
        setPhase("error");
        setErrorMsg("Signature rejected by hardware verifier.");
        return;
      }
      setPhase("verified");
      window.setTimeout(() => {
        finish(true);
      }, 320);
    } catch (err) {
      const msg = formatWebAuthnError(err);
      setPhase("error");
      setErrorMsg(msg);
      toast.error(msg);
    }
  }, [pending, activeKey?.credentialId, finish]);

  useEffect(() => {
    if (!pending) {
      triggeredForRef.current = "";
      return;
    }
    if (triggeredForRef.current === pending.challengeHex) return;
    triggeredForRef.current = pending.challengeHex;
    void triggerHardwarePrompt();
  }, [pending, triggerHardwarePrompt]);

  useEffect(() => {
    if (!pending) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        finish(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pending, finish]);

  if (!pending) return null;

  const isTx = pending.purpose === "transaction";
  const details = pending.details;
  const heading = isTx
    ? details?.actionTitle || "Hardware Transaction Signature"
    : "Unlock FEITIAN BioPass K49 Vault";

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/80 px-4 py-6 backdrop-blur-md">
      <div className="relative w-full max-w-lg overflow-hidden rounded-2xl border border-emerald-500/25 bg-[#0b111b] text-foreground shadow-[0_32px_90px_rgba(0,0,0,0.85)]">
        <div className="flex items-center justify-between border-b border-border bg-[#0f1724] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex size-2.5 rounded-full bg-primary animate-pulse" />
            <span className="font-mono text-[11px] font-semibold tracking-[0.16em] text-primary uppercase">
              FEITIAN BioPass FIDO2 K49 · Clear-Sign
            </span>
          </div>
          <button
            type="button"
            onClick={() => finish(false)}
            className="inline-flex size-8 items-center justify-center rounded-lg text-muted hover:bg-card-elevated hover:text-foreground"
            aria-label="Cancel hardware confirmation"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="p-6">
          <h2 className="text-center font-display text-xl font-semibold tracking-tight">{heading}</h2>
          <p className="mt-1.5 text-center text-xs text-muted">
            {phase === "verified"
              ? "Hardware signature verified by Secure Element."
              : "Insert your FEITIAN BioPass K49 (USB / NFC) and touch the biometric fingerprint sensor."}
          </p>

          <div className="my-5 flex justify-center">
            <K49DeviceIllustration
              status={phase}
              compact
              onSensorClick={() => {
                if (phase !== "verified") void triggerHardwarePrompt();
              }}
            />
          </div>

          {details && (details.asset || details.destination || details.amount) ? (
            <div className="mb-4 space-y-2 rounded-xl border border-border bg-[#070b11] p-3.5 text-xs">
              {details.amount || details.asset ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted">Operation Value</span>
                  <span className="font-mono font-semibold text-foreground">
                    {details.amount} {details.asset}
                  </span>
                </div>
              ) : null}
              {details.network ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted">Network</span>
                  <span className="font-medium text-foreground">{details.network}</span>
                </div>
              ) : null}
              {details.destination ? (
                <div className="flex items-start justify-between gap-2">
                  <span className="shrink-0 text-muted">Destination</span>
                  <span className="break-all text-right font-mono text-[11px] text-foreground">{details.destination}</span>
                </div>
              ) : null}
              {details.fee ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted">Network Fee</span>
                  <span className="font-mono text-emerald-400">{details.fee}</span>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="rounded-xl border border-border bg-card px-3.5 py-2.5">
            <p className="font-mono text-[10px] tracking-wider text-muted uppercase">SHA-256 Challenge Digest</p>
            <p className="mt-1 break-all font-mono text-[11px] text-emerald-400/90">{pending.challengeHex}</p>
          </div>

          {!originCheck.ok ? (
            <div className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-400" />
                <div>
                  <p className="font-semibold">HTTPS Domain Required for Physical BioPass K49</p>
                  <p className="mt-1 text-amber-200/80">
                    Open FEITIAN LEDGER on the secure HTTPS address so Chrome/Safari can access your USB/NFC key.
                  </p>
                  <a
                    href={HTTPS_URL}
                    className="mt-2 inline-block rounded-lg bg-amber-400 px-3 py-1.5 font-semibold text-black"
                  >
                    Switch to {HTTPS_URL}
                  </a>
                </div>
              </div>
            </div>
          ) : null}

          {errorMsg ? (
            <div className="mt-4 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
              {errorMsg}
            </div>
          ) : null}

          <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
            <Button
              type="button"
              variant="outline"
              className="h-11 flex-1"
              onClick={() => finish(false)}
            >
              Reject
            </Button>
            <Button
              type="button"
              variant="solid"
              className="h-11 flex-[1.6] gap-2"
              disabled={phase === "verified"}
              onClick={() => void triggerHardwarePrompt()}
            >
              {phase === "verified" ? (
                <>
                  <ShieldCheck className="size-4" />
                  Hardware Verified
                </>
              ) : phase === "waiting" ? (
                <>
                  <Fingerprint className="size-4 animate-pulse" />
                  Waiting for K49 Sensor Touch…
                </>
              ) : (
                <>
                  <Usb className="size-4" />
                  Retry BioPass K49 Touch
                </>
              )}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
