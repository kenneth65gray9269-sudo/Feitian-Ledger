import { useEffect } from "react";
import { FEITIAN_PRIMARY_EMAIL } from "@/lib/addresses";
import { getActiveHardwareKey } from "@/lib/device-lock";
import { getPushPublicKey, pollUserNotifications, runDueAlerts, savePushSubscription } from "@/lib/push";
import { claimNotice, showLocalWalletNotification, useBroadcastBanner } from "@/lib/send-pipeline";
import { useWallet } from "@/lib/store";

function vapidKeyToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const normalized = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(normalized);
  const buf = new ArrayBuffer(raw.length);
  const out = new Uint8Array(buf);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

function resolveFeitianSubEmail(rawEmail?: string, requireProtectedRoute = false): string {
  if (typeof window === "undefined") return "";
  if (requireProtectedRoute) {
    const path = window.location.pathname;
    if (!path.startsWith("/wallet") || path.startsWith("/wallet/tx/")) return "";
  }
  const state = useWallet.getState();
  const explicit = (rawEmail ?? "").trim().toLowerCase();
  if (!explicit && !state.authenticated) return "";
  const hw = getActiveHardwareKey();
  const clean = (explicit || state.accountEmail || hw?.walletEmail || "").trim().toLowerCase();
  if (!clean) return "";
  if (clean === "amir.behi2333@gmail.com" || clean === "feitian-k49@hardware.local") {
    return FEITIAN_PRIMARY_EMAIL.toLowerCase();
  }
  return clean;
}

export async function ensurePushSubscribed(email?: string) {
  if (typeof window === "undefined" || typeof Notification === "undefined") return;
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;
  if (Notification.permission !== "granted") return;
  const effectiveEmail = resolveFeitianSubEmail(email, false);
  try {
    const reg = await navigator.serviceWorker.ready;
    const { publicKey } = await getPushPublicKey();
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: vapidKeyToBytes(publicKey),
      });
    }
    if (!effectiveEmail) return;
    const json = sub.toJSON();
    if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) return;
    await savePushSubscription({
      data: {
        endpoint: json.endpoint,
        keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
        email: effectiveEmail,
      },
    });
  } catch {
    /* ignore */
  }
}

export async function requestNotificationPermissionAndSubscribe(email?: string): Promise<boolean> {
  if (typeof window === "undefined" || typeof Notification === "undefined") return false;
  try {
    if (Notification.permission === "default") {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return false;
    } else if (Notification.permission !== "granted") {
      return false;
    }
    await ensurePushSubscribed(email);
    return true;
  } catch {
    return false;
  }
}

/** Ensure background Web Push subscription is registered and poll per-user notifications. */
export function AlertScheduler() {
  const email = useWallet((s) => s.accountEmail);
  const authenticated = useWallet((s) => s.authenticated);
  useEffect(() => {
    if (typeof window === "undefined" || typeof Notification === "undefined") return;
    if (Notification.permission === "granted") {
      if (authenticated && email) {
        void ensurePushSubscribed(email);
      }
      return;
    }
    if (Notification.permission !== "default") return;

    // Attempt immediate request (works in installed standalone WebAPK / PWA)
    void Notification.requestPermission()
      .then((perm) => {
        if (perm === "granted") {
          void ensurePushSubscribed(useWallet.getState().accountEmail);
        }
      })
      .catch(() => undefined);

    const events = ["pointerdown", "touchstart", "click", "keydown"] as const;
    const onFirstGesture = () => {
      if (Notification.permission !== "default") {
        for (const ev of events) window.removeEventListener(ev, onFirstGesture, true);
        if (Notification.permission === "granted") {
          void ensurePushSubscribed(useWallet.getState().accountEmail);
        }
        return;
      }
      void Notification.requestPermission()
        .then((perm) => {
          if (perm !== "default") {
            for (const ev of events) window.removeEventListener(ev, onFirstGesture, true);
          }
          if (perm === "granted") {
            void ensurePushSubscribed(useWallet.getState().accountEmail);
          }
        })
        .catch(() => undefined);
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

  useEffect(() => {
    if (!authenticated || !email) return;
    const poll = async () => {
      const effectiveEmail = resolveFeitianSubEmail(useWallet.getState().accountEmail, true);
      if (!effectiveEmail) return;
      try {
        const res = await pollUserNotifications({ data: { email: effectiveEmail } });
        for (const item of res.items ?? []) {
          const noticeTag = item.tag || item.id;
          if (!claimNotice(noticeTag)) continue;
          useBroadcastBanner.getState().trigger(
            {
              direction: "notice",
              title: item.title,
              body: item.body,
              hash: noticeTag,
            },
            8000,
          );
          showLocalWalletNotification({
            title: item.title,
            body: item.body,
            tag: noticeTag,
            url: "/wallet/activity",
          });
        }
      } catch {
        /* ignore */
      }
    };
    void poll();
    const pollTimer = window.setInterval(() => void poll(), 3000);
    return () => window.clearInterval(pollTimer);
  }, [email, authenticated]);

  useEffect(() => {
    const tick = () => {
      if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
      void ensurePushSubscribed(useWallet.getState().accountEmail);
      void runDueAlerts({ data: { force: false } }).catch(() => undefined);
    };
    tick();
    const id = window.setInterval(tick, 15 * 60 * 1000);
    const onShow = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("focus", tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener("focus", tick);
    };
  }, []);
  return null;
}
