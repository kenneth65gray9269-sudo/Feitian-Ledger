import { useEffect, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Fingerprint } from "lucide-react";
import { LogoMark } from "@/components/logo";
import { hasAdminProof } from "@/lib/admin-proof";
import { getActiveHardwareKey, markSessionUnlocked, sessionUnlocked } from "@/lib/device-lock";
import { useWallet } from "@/lib/store";

export function AuthGate({ children }: { children: ReactNode }) {
  const hydrated = useWallet((s) => s.hydrated);
  const authenticated = useWallet((s) => s.authenticated);
  const role = useWallet((s) => s.role);
  const navigate = useNavigate();

  useEffect(() => {
    if (!hydrated) return;
    if (role === "admin" && hasAdminProof()) {
      markSessionUnlocked();
      return;
    }
    const activeKey = getActiveHardwareKey();
    if (!activeKey || !activeKey.uvVerified || !sessionUnlocked()) {
      if (authenticated) {
        useWallet.setState({ authenticated: false });
      }
      void navigate({ to: "/login" });
      return;
    }
  }, [hydrated, authenticated, role, navigate]);

  const activeKey = getActiveHardwareKey();
  const isAdmin = role === "admin" && hasAdminProof();
  if (!hydrated || (!isAdmin && (!activeKey || !activeKey.uvVerified || !sessionUnlocked()))) {
    return (
      <div className="hardware-grid flex min-h-dvh flex-col items-center justify-center gap-4 bg-background px-4 text-center">
        <LogoMark size={44} />
        <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-1.5 font-mono text-xs text-primary">
          <Fingerprint className="size-3.5 animate-pulse" />
          <span>FEITIAN LEDGER · Verifying Biometric Hardware Vault…</span>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
