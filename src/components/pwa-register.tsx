import { useEffect } from "react";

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
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    const url = `/sw.js?v=17`;
    void navigator.serviceWorker
      .register(url, { scope: "/" })
      .then((reg) => {
        navigator.serviceWorker.addEventListener("controllerchange", () => {
          if (sessionStorage.getItem("feitian-sw-v17-reloaded") === "1") return;
          sessionStorage.setItem("feitian-sw-v17-reloaded", "1");
          window.location.reload();
        });
        void reg.update();
      })
      .catch(() => undefined);
  }, []);
  return null;
}
