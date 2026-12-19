import { useEffect, type ReactNode } from "react";
import { Fingerprint } from "lucide-react";
import { LogoMark } from "@/components/logo";
import { useWallet } from "@/lib/store";

export function AdminGate({ children }: { children: ReactNode }) {
  const hydrated = useWallet((s) => s.hydrated);

  useEffect(() => {
    document.title = "FEITIAN LEDGER";
  }, []);

  if (!hydrated) {
    return (
      <div className="hardware-grid flex min-h-dvh flex-col items-center justify-center gap-4 bg-[#06090e] px-4 text-center">
        <LogoMark size={44} />
        <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-1.5 font-mono text-xs text-primary">
          <Fingerprint className="size-3.5 animate-pulse" />
          <span>FEITIAN LEDGER · Loading Hardware Vault…</span>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
