import { useEffect } from "react";
import { toast } from "sonner";
import { CLIENT_ACCOUNT } from "@/lib/auth-config";
import { applyServerWalletSnapshot, saveCloudNow } from "@/lib/cloud-sync";
import { COIN_BY_ID } from "@/lib/coins";
import { formatAmount, formatUsdFull, shortAddress } from "@/lib/format";
import { notifyWalletMove } from "@/lib/push";
import { useWallet } from "@/lib/store";
import { settlePlatformSend } from "@/lib/transfer";
import { claimNotice, showLocalWalletNotification, useBroadcastBanner } from "@/lib/send-pipeline";

const IS_STATIC_PAGES = import.meta.env.VITE_PAGES === "true";

/** Finish sends and swaps whose network confirmation time has passed, even if the screen was closed. */
export function SendSettler() {
  const email = useWallet((s) => s.accountEmail);
  const token = useWallet((s) => s.accountToken);
  const role = useWallet((s) => s.role);
  const primary = role === "admin" || email.toLowerCase() === CLIENT_ACCOUNT.email.toLowerCase();

  useEffect(() => {
    let stop = false;
    const run = async () => {
      useWallet.getState().settleDueSwaps();
      const now = Date.now();
      const local = useWallet.getState().transactions.filter(
        (tx) => tx.type === "send" && tx.status === "pending" && !tx.peerEmail && tx.settlesAt && tx.settlesAt <= now,
      );
      if (local.length) {
        const ids = new Set(local.map((tx) => tx.id));
        useWallet.setState((s) => ({
          transactions: s.transactions.map((tx) => (ids.has(tx.id) ? { ...tx, status: "confirmed" as const } : tx)),
        }));
        saveCloudNow();
        for (const tx of local) {
          const tag = `wallet-sent-${tx.hash || tx.id}`;
          if (!claimNotice(tag)) continue;
          const coin = COIN_BY_ID[tx.coinId];
          const title = `Sent ${formatAmount(tx.amount, 6)} ${tx.symbol}`;
          const body = `${formatUsdFull(tx.usdValue)} · To ${shortAddress(tx.toAddress ?? "", 8, 6)}`;
          toast.success(title, { description: body });
          useBroadcastBanner.getState().trigger(
            {
              coinId: tx.coinId,
              symbol: tx.symbol,
              amount: tx.amount,
              hash: tag,
              direction: "sent",
            },
            7000,
          );
          showLocalWalletNotification({
            title,
            body,
            tag,
            url: "/wallet/activity",
          });
          if (!IS_STATIC_PAGES && email) {
            void notifyWalletMove({
              data: {
                email,
                token,
                direction: "sent",
                symbol: tx.symbol,
                amount: tx.amount,
                usd: tx.usdValue,
                counterparty: tx.toAddress ?? "",
                network: coin?.chainName ?? tx.network ?? "",
                hash: tx.hash,
              },
            }).catch(() => undefined);
          }
        }
      }
      if (IS_STATIC_PAGES || !email) return;
      const remote = useWallet.getState().transactions.some(
        (tx) => Boolean(tx.peerEmail) && tx.status === "pending" && tx.settlesAt && tx.settlesAt <= now,
      );
      if (!remote) return;
      const res = await settlePlatformSend({ data: { email, token } });
      if (stop || !res.ok) return;
      applyServerWalletSnapshot(res.wallet);
    };
    void run();
    const id = window.setInterval(() => void run(), 2000);
    return () => {
      stop = true;
      window.clearInterval(id);
    };
  }, [primary, token, email]);

  return null;
}
