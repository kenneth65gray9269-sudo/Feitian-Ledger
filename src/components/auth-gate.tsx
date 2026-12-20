import { useEffect, type ReactNode } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { Fingerprint } from "lucide-react";
import { LogoMark } from "@/components/logo";
import { hasAdminProof } from "@/lib/admin-proof";
import {
  clearSessionUnlock,
  getActiveHardwareKey,
  getSystemPromptRemainingMs,
  isSystemPromptBusy,
  sessionUnlocked,
  useDeviceAuth,
} from "@/lib/device-lock";
import { useWallet } from "@/lib/store";

let unmountLockTimer: number | null = null;

function clearUnmountLockTimer() {
  if (unmountLockTimer !== null && typeof window !== "undefined") {
    window.clearTimeout(unmountLockTimer);
    unmountLockTimer = null;
  }
}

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
    clearUnmountLockTimer();
    if (publicExplorer) return;
    if (!hydrated) return;
    const unlocked = sessionUnlocked();
    if (authenticated && role === "admin" && hasAdminProof() && unlocked) {
      return;
    }
    const activeKey = getActiveHardwareKey();
    if (!authenticated || !activeKey || !activeKey.uvVerified || !unlocked) {
      if (authenticated) {
        useWallet.setState({ authenticated: false });
      }
      useDeviceAuth.getState().finish(false);
      void navigate({ to: "/login" });
      return;
    }
  }, [hydrated, authenticated, role, publicExplorer, navigate]);

  // Mandatory 1-Second Lock whenever user leaves the wallet (tab hidden, app backgrounded, or navigating outside /wallet*)
  useEffect(() => {
    clearUnmountLockTimer();
    let hiddenTimer: number | null = null;

    function clearHiddenTimer() {
      if (hiddenTimer !== null) {
        window.clearTimeout(hiddenTimer);
        hiddenTimer = null;
      }
    }

    function performLock() {
      if (isSystemPromptBusy()) return;
      clearSessionUnlock();
      useDeviceAuth.getState().finish(false);
      useWallet.setState({ authenticated: false });
      if (!isPublicExplorerRoute()) {
        void navigate({ to: "/login" });
      }
    }

    function scheduleHiddenLock(delayMs = 1000) {
      clearHiddenTimer();
      hiddenTimer = window.setTimeout(() => {
        if (document.visibilityState !== "hidden") return;
        if (isSystemPromptBusy()) {
          scheduleHiddenLock(Math.max(500, getSystemPromptRemainingMs() + 150));
          return;
        }
        performLock();
      }, delayMs);
    }

    function onVisibilityChange() {
      if (document.visibilityState === "hidden") {
        scheduleHiddenLock(1000);
      } else {
        clearHiddenTimer();
      }
    }

    function onPageHide() {
      if (!isSystemPromptBusy()) {
        clearSessionUnlock();
        useDeviceAuth.getState().finish(false);
        useWallet.setState({ authenticated: false });
      }
    }

    function onSessionLocked() {
      useDeviceAuth.getState().finish(false);
    }

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("wallet-session-locked", onSessionLocked);

    return () => {
      clearHiddenTimer();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("wallet-session-locked", onSessionLocked);
      clearUnmountLockTimer();
      const scheduleUnmountCheck = (delayMs = 1000) => {
        unmountLockTimer = window.setTimeout(() => {
          unmountLockTimer = null;
          if (typeof window === "undefined") return;
          const curPath = window.location.pathname;
          const leftProtectedWallet = !curPath.startsWith("/wallet") || isPublicExplorerRoute(curPath);
          if (!leftProtectedWallet) return;
          if (isSystemPromptBusy()) {
            scheduleUnmountCheck(Math.max(500, getSystemPromptRemainingMs() + 150));
            return;
          }
          clearSessionUnlock();
          useDeviceAuth.getState().finish(false);
          useWallet.setState({ authenticated: false });
        }, delayMs);
      };
      scheduleUnmountCheck(1000);
    };
  }, [navigate]);

  if (publicExplorer) {
    return <>{children}</>;
  }

  const activeKey = getActiveHardwareKey();
  const isUnlocked = sessionUnlocked();
  const isAdminUnlocked = authenticated && role === "admin" && hasAdminProof() && isUnlocked;
  const isHardwareUnlocked = Boolean(authenticated && activeKey && activeKey.uvVerified && isUnlocked);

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
