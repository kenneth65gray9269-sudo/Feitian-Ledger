import { create } from "zustand";

/** Wall-clock length of the unified 7-step send progress sweep across both wallets. */
export const SEND_PIPELINE_MS = 3_500;

export interface BroadcastBannerItem {
  coinId?: string;
  symbol?: string;
  amount?: number;
  hash?: string;
  direction?: "sent" | "received" | "notice";
  title?: string;
  body?: string;
  until: number;
}

interface QueuedBannerEntry {
  item: Omit<BroadcastBannerItem, "until">;
  durationMs: number;
}

interface BroadcastBannerStore {
  active: BroadcastBannerItem | null;
  queue: QueuedBannerEntry[];
  trigger: (item: Omit<BroadcastBannerItem, "until">, durationMs?: number) => void;
  dismiss: () => void;
}

let bannerTimerId: number | null = null;

function clearBannerTimer() {
  if (bannerTimerId !== null && typeof window !== "undefined") {
    window.clearTimeout(bannerTimerId);
    bannerTimerId = null;
  }
}

export const useBroadcastBanner = create<BroadcastBannerStore>((set, get) => {
  const showNextOrClear = () => {
    clearBannerTimer();
    const currentQueue = get().queue;
    if (currentQueue.length === 0) {
      set({ active: null });
      return;
    }
    const [next, ...rest] = currentQueue;
    const until = Date.now() + next.durationMs;
    set({
      active: { ...next.item, until },
      queue: rest,
    });
    if (typeof window !== "undefined") {
      bannerTimerId = window.setTimeout(() => {
        showNextOrClear();
      }, next.durationMs);
    }
  };

  return {
    active: null,
    queue: [],
    trigger: (rawItem, durationMs = 7500) => {
      const item: Omit<BroadcastBannerItem, "until"> = {
        ...rawItem,
        title: rawItem.title ? sanitizeClientNotice(rawItem.title) : rawItem.title,
        body: rawItem.body ? sanitizeClientNotice(rawItem.body) : rawItem.body,
      };
      const cur = get().active;
      if (cur && cur.until > Date.now()) {
        if (item.hash && (cur.hash === item.hash || get().queue.some((q) => q.item.hash === item.hash))) {
          return;
        }
        set((s) => ({ queue: [...s.queue, { item, durationMs }] }));
        return;
      }
      clearBannerTimer();
      const until = Date.now() + durationMs;
      set({ active: { ...item, until } });
      if (typeof window !== "undefined") {
        bannerTimerId = window.setTimeout(() => {
          showNextOrClear();
        }, durationMs);
      }
    },
    dismiss: () => {
      showNextOrClear();
    },
  };
});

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

export function sanitizeClientNotice(raw: string): string {
  if (!raw) return "";
  return raw
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\b\S+@(feitian\.ledger|wallet\.trust|wallet\.local|hardware\.local)\b/gi, "")
    .replace(/\b(?:https?:\/\/)?(?:www\.)?(?:[a-z0-9-]+\.)*(?:ledgerfeitian\.com|trustwallet\.com|sslip\.io|nip\.io|localhost)(?::\d+)?(?:\/\S*)?\b/gi, "")
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?(?:\/\S*)?\b/g, "")
    .replace(/[^\S\r\n]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/^[\s·•-]+|[\s·•-]+$/g, "")
    .trim();
}

export function showLocalWalletNotification(opts: {
  title: string;
  body: string;
  tag: string;
  url?: string;
}) {
  if (typeof window === "undefined" || !("Notification" in window)) return;
  if (Notification.permission !== "granted") return;
  const rawTitle = sanitizeClientNotice(opts.title);
  const cleanTitle =
    !rawTitle || rawTitle.toUpperCase() === "FEITIAN LEDGER"
      ? "FEITIAN LEDGER"
      : rawTitle.toUpperCase().startsWith("FEITIAN")
        ? rawTitle
        : `FEITIAN LEDGER · ${rawTitle}`;
  const cleanBody = sanitizeClientNotice(opts.body);
  const payload = {
    body: cleanBody,
    icon: "/icon-192.png",
    badge: "/badge-96.png",
    tag: opts.tag,
    renotify: true,
    data: { url: opts.url || "/wallet/activity" },
  };
  try {
    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker
        .getRegistration()
        .then((reg) => {
          if (reg) return reg.showNotification(cleanTitle, payload);
          new Notification(cleanTitle, {
            body: cleanBody,
            icon: "/icon-192.png",
            badge: "/badge-96.png",
            tag: opts.tag,
          });
          return undefined;
        })
        .catch(() => undefined);
      return;
    }
    new Notification(cleanTitle, {
      body: cleanBody,
      icon: "/icon-192.png",
      badge: "/badge-96.png",
      tag: opts.tag,
    });
  } catch {
    /* ignore */
  }
}
