import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Check, CheckCircle2, Copy, ExternalLink, FileText } from "lucide-react";
import { toast } from "sonner";
import { WalletShell } from "@/components/wallet-shell";
import { COIN_BY_ID, getCoin, getFeeCoin } from "@/lib/coins";
import { getExplorer } from "@/lib/explorer";
import { formatAmount, formatUsdFull } from "@/lib/format";
import { useWallet } from "@/lib/store";

export const Route = createFileRoute("/wallet/tx/$hash")({
  component: PlatformTxReceiptPage,
});

function PlatformTxReceiptPage() {
  const { hash } = Route.useParams();
  const transactions = useWallet((s) => s.transactions);
  const accountEmail = useWallet((s) => s.accountEmail);
  const [copiedKey, setCopiedKey] = useState("");

  const tx =
    transactions.find(
      (item) => item.hash.toLowerCase() === hash.toLowerCase() || item.id.toLowerCase() === hash.toLowerCase(),
    ) ?? null;

  const coin = tx ? (COIN_BY_ID[tx.coinId] ?? getCoin(tx.symbol)) : undefined;
  const explorer = getExplorer(coin?.chain ?? "btc");
  const feeSymbol = tx ? tx.feeSymbol || (coin ? getFeeCoin(coin).symbol : tx.symbol) : "";

  async function copyVal(key: string, val: string) {
    if (!val) return;
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      toast.success("Copied to clipboard");
      setTimeout(() => setCopiedKey(""), 1400);
    } catch {
      toast.error("Clipboard unavailable");
    }
  }

  return (
    <WalletShell title="PLATFORM TRANSACTION RECEIPT">
      <div className="mx-auto w-full max-w-2xl px-4 py-6">
        <div className="mb-4 flex items-center justify-between">
          <Link
            to="/wallet/activity"
            className="inline-flex items-center gap-1.5 rounded-xl bg-white/8 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/15"
          >
            <ArrowLeft className="size-3.5" />
            <span>Back to Activity</span>
          </Link>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 font-mono text-[11px] font-semibold text-emerald-300">
            <FileText className="size-3.5" />
            <span>Platform Transaction Receipt</span>
          </span>
        </div>

        {!tx ? (
          <div className="rounded-2xl border border-white/10 bg-[#141923] p-6 text-center text-sm text-zinc-300">
            <p className="font-semibold text-white">Transaction Receipt</p>
            <p className="mt-1 font-mono text-xs break-all text-zinc-400">{hash}</p>
            <p className="mt-3 text-xs text-zinc-400">
              No matching transaction found in the currently active wallet session ({accountEmail || "Local"}).
            </p>
          </div>
        ) : (
          <div className="space-y-4 rounded-2xl border border-white/10 bg-[#141923] p-5 text-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-4">
              <div>
                <p className="font-mono text-[10px] font-bold tracking-wider text-zinc-400 uppercase">
                  Internal Platform Receipt
                </p>
                <h1 className="mt-1 font-display text-xl font-bold">
                  {tx.type === "send"
                    ? `Sent ${formatAmount(tx.amount, 8)} ${tx.symbol}`
                    : tx.type === "receive"
                      ? `Received ${formatAmount(tx.amount, 8)} ${tx.symbol}`
                      : `${tx.type.toUpperCase()} ${formatAmount(tx.amount, 8)} ${tx.symbol}`}
                </h1>
                <p className="mt-0.5 font-mono text-xs text-zinc-400">≈ {formatUsdFull(tx.usdValue)}</p>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-300">
                <CheckCircle2 className="size-4" />
                <span>{tx.status === "pending" ? "Pending" : "Recorded"}</span>
              </span>
            </div>

            <dl className="divide-y divide-white/10 text-xs">
              <div className="flex items-start justify-between gap-3 py-3">
                <dt className="shrink-0 text-zinc-400">Transaction Hash</dt>
                <dd className="flex items-center gap-1.5 text-right font-mono break-all text-emerald-300">
                  <span>{tx.hash}</span>
                  <button
                    type="button"
                    onClick={() => void copyVal("hash", tx.hash)}
                    className="shrink-0 text-zinc-300 hover:text-white"
                  >
                    {copiedKey === "hash" ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
                  </button>
                </dd>
              </div>

              <div className="flex items-center justify-between gap-3 py-3">
                <dt className="text-zinc-400">Timestamp</dt>
                <dd className="font-mono text-white">{new Date(tx.timestamp).toLocaleString()}</dd>
              </div>

              <div className="flex items-center justify-between gap-3 py-3">
                <dt className="text-zinc-400">Network</dt>
                <dd className="font-semibold text-white">
                  {tx.network || coin?.chainName || "Mainnet"} {tx.tokenStandard ? `(${tx.tokenStandard})` : ""}
                </dd>
              </div>

              {tx.fromAddress ? (
                <div className="flex items-start justify-between gap-3 py-3">
                  <dt className="shrink-0 text-zinc-400">Sender Address</dt>
                  <dd className="text-right font-mono break-all text-zinc-200">{tx.fromAddress}</dd>
                </div>
              ) : null}

              {tx.toAddress ? (
                <div className="flex items-start justify-between gap-3 py-3">
                  <dt className="shrink-0 text-zinc-400">Recipient Address</dt>
                  <dd className="text-right font-mono break-all text-zinc-200">{tx.toAddress}</dd>
                </div>
              ) : null}

              {tx.memo ? (
                <div className="flex items-center justify-between gap-3 py-3">
                  <dt className="text-zinc-400">Memo / Destination Tag</dt>
                  <dd className="font-mono text-white">{tx.memo}</dd>
                </div>
              ) : null}

              <div className="flex items-center justify-between gap-3 py-3">
                <dt className="text-zinc-400">Network Fee</dt>
                <dd className="font-mono text-white">
                  {formatAmount(tx.fee, 8)} {feeSymbol}
                </dd>
              </div>
            </dl>

            <div className="pt-2">
              <a
                href={explorer.txUrl(tx.hash)}
                target="_blank"
                rel="noreferrer"
                className="flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-white/8 text-xs font-semibold text-zinc-200 hover:bg-white/15 hover:text-white"
              >
                <span>Open external {explorer.domain}</span>
                <ExternalLink className="size-3.5" />
              </a>
            </div>
          </div>
        )}
      </div>
    </WalletShell>
  );
}
