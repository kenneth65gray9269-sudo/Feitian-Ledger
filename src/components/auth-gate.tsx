import { useEffect, type ReactNode } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { Fingerprint } from "lucide-react";
import { LogoMark } from "@/components/logo";
import { hasAdminProof } from "@/lib/admin-proof";
import {
  clearSessionUnlock,
  getActiveHardwareKey,
  isSystemPromptBusy,
  sessionUnlocked,
} from "@/lib/device-lock";
import { useWallet } from "@/lib/store";

const isPublicExplorerRoute = (pathname?: string) => {
  if (pathname && pathname.startsWith("/wallet/tx/")) return true;
  if (typeof window !== "undefined" && window.location.pathname.startsWith("/wallet/tx/")) return true;
  return false;
};

export function AuthGate({ children }: { children: ReactNode }) {
  const hydrated = useWallet((s) => s.hydrated);
  const authenticated = useWallet((s) => s.authenticated);
  const role = useWallet((s) => s.role);
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const publicExplorer = isPublicExplorerRoute(pathname);

  useEffect(() => {
    if (publicExplorer) return;
    if (!hydrated) return;
    const unlocked = sessionUnlocked();
    if (role === "admin" && hasAdminProof() && unlocked) {
      return;
    }
    const activeKey = getActiveHardwareKey();
    if (!activeKey || !activeKey.uvVerified || !unlocked) {
      if (authenticated) {
        useWallet.setState({ authenticated: false });
      }
      void navigate({ to: "/login" });
      return;
    }
  }, [hydrated, authenticated, role, publicExplorer, navigate]);

  // Mandatory 1-Second Lock whenever user leaves the wallet (tab hidden, app backgrounded, or navigating outside /wallet*)
  useEffect(() => {
    let hiddenTimer: number | null = null;

    function clearHiddenTimer() {
      if (hiddenTimer !== null) {
        window.clearTimeout(hiddenTimer);
        hiddenTimer = null;
      }
    }

    function performLock() {
      if (isSystemPromptBusy() || isPublicExplorerRoute()) return;
      clearSessionUnlock();
      useWallet.setState({ authenticated: false });
      void navigate({ to: "/login" });
    }

    function onVisibilityChange() {
      if (isPublicExplorerRoute()) return;
      if (document.visibilityState === "hidden") {
        clearHiddenTimer();
        hiddenTimer = window.setTimeout(() => {
          if (document.visibilityState === "hidden") {
            performLock();
          }
        }, 1000);
      } else {
        clearHiddenTimer();
      }
    }

    function onPageHide() {
      if (!isSystemPromptBusy() && !isPublicExplorerRoute()) {
        clearSessionUnlock();
        useWallet.setState({ authenticated: false });
      }
    }

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", onPageHide);

    return () => {
      clearHiddenTimer();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", onPageHide);
      window.setTimeout(() => {
        if (
          !isSystemPromptBusy() &&
          typeof window !== "undefined" &&
          !window.location.pathname.startsWith("/wallet")
        ) {
          clearSessionUnlock();
          useWallet.setState({ authenticated: false });
        }
      }, 1000);
    };
  }, [navigate]);

  if (publicExplorer) {
    return <>{children}</>;
  }

  const activeKey = getActiveHardwareKey();
  const isUnlocked = sessionUnlocked();
  const isAdminUnlocked = role === "admin" && hasAdminProof() && isUnlocked;
  const isHardwareUnlocked = Boolean(activeKey && activeKey.uvVerified && isUnlocked);

  if (!hydrated || (!isAdminUnlocked && !isHardwareUnlocked)) {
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
