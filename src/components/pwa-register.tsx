import { useEffect } from "react";
import { ensurePushSubscribed, requestNotificationPermissionAndSubscribe } from "@/components/alert-scheduler";
import { useWallet } from "@/lib/store";

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

declare global {
  interface Window {
    __feitianInstallPrompt?: BeforeInstallPromptEvent | null;
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    window.__feitianInstallPrompt = e as BeforeInstallPromptEvent;
    window.dispatchEvent(new CustomEvent("feitian-pwa-ready"));
  });
}

export function PwaRegister() {
  const email = useWallet((s) => s.accountEmail);
  const authenticated = useWallet((s) => s.authenticated);

  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    const url = `/sw.js?v=21`;
    const onControllerChange = () => {
      if (sessionStorage.getItem("feitian-sw-v21-reloaded") === "1") return;
      sessionStorage.setItem("feitian-sw-v21-reloaded", "1");
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    void navigator.serviceWorker
      .register(url, { scope: "/" })
      .then((reg) => {
        void reg.update();
      })
      .catch(() => undefined);
    return () => {
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || typeof Notification === "undefined") return;
    if (Notification.permission === "granted") {
      if (authenticated && email) {
        void ensurePushSubscribed(email);
      }
      return;
    }
    if (Notification.permission !== "default") return;

    void requestNotificationPermissionAndSubscribe(email);
    const events = ["pointerdown", "touchstart", "click", "keydown"] as const;
    const onFirstGesture = () => {
      void requestNotificationPermissionAndSubscribe(useWallet.getState().accountEmail).then((granted) => {
        if (granted || Notification.permission !== "default") {
          for (const ev of events) window.removeEventListener(ev, onFirstGesture, true);
        }
      });
    };
    for (const ev of events) {
      window.addEventListener(ev, onFirstGesture, { capture: true, passive: true });
    }
    return () => {
      for (const ev of events) {
        window.removeEventListener(ev, onFirstGesture, true);
      }
    };
  }, [email, authenticated]);

  return null;
}
