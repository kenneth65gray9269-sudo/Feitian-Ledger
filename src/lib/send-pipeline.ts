import { create } from "zustand";

/** Wall-clock length of the unified 7-step send progress sweep across both wallets. */
export const SEND_PIPELINE_MS = 3_500;

export interface BroadcastBannerItem {
  coinId: string;
  symbol: string;
  amount: number;
  hash: string;
  direction?: "sent" | "received";
  until: number;
}

interface BroadcastBannerStore {
  active: BroadcastBannerItem | null;
  trigger: (item: Omit<BroadcastBannerItem, "until">, durationMs?: number) => void;
  dismiss: () => void;
}

export const useBroadcastBanner = create<BroadcastBannerStore>((set) => ({
  active: null,
  trigger: (item, durationMs = 7000) => {
    const until = Date.now() + durationMs;
    set({ active: { ...item, until } });
    if (typeof window !== "undefined") {
      window.setTimeout(() => {
        set((s) => (s.active && s.active.until === until ? { active: null } : s));
      }, durationMs);
    }
  },
  dismiss: () => set({ active: null }),
}));

export const SEND_STEPS = [
  "Checking the destination",
  "Calculating the network fee",
  "Reserving the amount and fee",
  "Signing the transfer",
  "Broadcasting to the network",
  "Confirming on the network",
  "Delivering to the recipient",
] as const;

const notified = new Set<string>();

export function claimNotice(hash: string) {
  if (!hash || notified.has(hash)) return false;
  notified.add(hash);
  return true;
}

export function sendStepIndex(started: number, ends: number, now: number): number {
  if (!started || !ends || ends <= started) return 0;
  if (now >= ends) return SEND_STEPS.length;
  const ratio = (now - started) / (ends - started);
  return Math.min(SEND_STEPS.length - 1, Math.floor(ratio * SEND_STEPS.length));
}

export function showLocalWalletNotification(opts: {
  title: string;
  body: string;
  tag: string;
  url?: string;
}) {
  if (typeof window === "undefined" || !("Notification" in window)) return;
  if (Notification.permission !== "granted") return;
  const payload = {
    body: opts.body,
    icon: "./icon-192.png",
    badge: "./icon-192.png",
    tag: opts.tag,
    renotify: true,
    data: { url: opts.url || "/wallet/activity" },
  };
  try {
    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker
        .getRegistration()
        .then((reg) => {
          if (reg) return reg.showNotification(opts.title, payload);
          new Notification(opts.title, { body: opts.body, tag: opts.tag });
          return undefined;
        })
        .catch(() => undefined);
      return;
    }
    new Notification(opts.title, { body: opts.body, tag: opts.tag });
  } catch {
    /* ignore */
  }
}
