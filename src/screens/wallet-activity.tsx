import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  CreditCard,
  ExternalLink,
  Repeat,
  X,
} from "lucide-react";
import { CoinIcon } from "@/components/coin-icon";
import { ExplorerSheet } from "@/components/explorer-sheet";
import { TransactionDetailSheet } from "@/components/tx-detail-sheet";
import { WalletShell } from "@/components/wallet-shell";
import { COIN_BY_ID } from "@/lib/coins";
import { formatAmount, formatDuration, formatUsdFull, shortAddress } from "@/lib/format";
import { t } from "@/lib/i18n";
import { useWallet, type Transaction } from "@/lib/store";
import { cn } from "@/lib/utils";

const icons = {
  send: ArrowUpRight,
  receive: ArrowDownLeft,
  swap: Repeat,
  buy: CreditCard,
};

function dayHeading(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfRow = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  if (startOfRow === startOfToday) return "Today";
  if (startOfToday - startOfRow === 86_400_000) return "Yesterday";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export function WalletActivityScreen() {
  const txs = useWallet((s) => s.transactions);
  const copy = t();
  const [now, setNow] = useState(() => Date.now());
  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null);
  const [explorerTx, setExplorerTx] = useState<Transaction | null>(null);
  const [filter, setFilter] = useState<"all" | "send" | "receive" | "swap" | "buy">("all");
  const [coinFilter, setCoinFilter] = useState<string>(() => {
    if (typeof window === "undefined") return "";
    return (
      new URLSearchParams(window.location.search).get("coin") ||
      sessionStorage.getItem("feitian-selected-coin") ||
      ""
    )
      .trim()
      .toLowerCase();
  });

  useEffect(() => {
    try {
      sessionStorage.removeItem("feitian-selected-coin");
    } catch {
      /* ignore */
    }
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const filtered = useMemo(() => {
    return txs.filter((tx) => {
      if (filter !== "all" && tx.type !== filter) return false;
      if (coinFilter && tx.coinId !== coinFilter && tx.toCoinId !== coinFilter) return false;
      return true;
    });
  }, [txs, filter, coinFilter]);

  const grouped = useMemo(() => {
    const groups: { label: string; rows: Transaction[] }[] = [];
    for (const tx of filtered) {
      const label = dayHeading(tx.timestamp);
      const last = groups[groups.length - 1];
      if (last && last.label === label) last.rows.push(tx);
      else groups.push({ label, rows: [tx] });
    }
    return groups;
  }, [filtered]);

  const activeCoin = coinFilter ? COIN_BY_ID[coinFilter] : undefined;

  return (
    <WalletShell title="ON-CHAIN AUDIT LEDGER">
      <ExplorerSheet
        tx={explorerTx}
        open={Boolean(explorerTx)}
        onOpenChange={(open) => {
          if (!open) setExplorerTx(null);
        }}
      />
      <TransactionDetailSheet
        tx={selectedTx}
        open={Boolean(selectedTx)}
        onOpenChange={(open) => {
          if (!open) setSelectedTx(null);
        }}
      />

      <div className="space-y-5 px-4 py-6 lg:px-7">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#0b111c] p-4 sm:p-5">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/12 text-emerald-400">
              <Activity className="size-5" />
            </span>
            <div>
              <p className="font-mono text-[10px] font-bold tracking-[0.14em] text-emerald-400 uppercase">
                CRYPTOGRAPHIC EXECUTION LOG
              </p>
              <h1 className="font-display text-base font-bold text-white">
                Signed Hardware Ledger ({filtered.length})
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {activeCoin ? (
              <button
                type="button"
                onClick={() => setCoinFilter("")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-1.5 font-mono text-[10px] font-bold text-emerald-300"
              >
                <span>{activeCoin.symbol}</span>
                <X className="size-3" />
              </button>
            ) : null}
            {(
              [
                { id: "all", label: "ALL OPS" },
                { id: "send", label: "OUTBOUND" },
                { id: "receive", label: "INBOUND" },
                { id: "swap", label: "SWAPS" },
                { id: "buy", label: "FIAT ON-RAMP" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={cn(
                  "rounded-lg px-2.5 py-1.5 font-mono text-[10px] font-bold transition-colors",
                  filter === tab.id
                    ? "border border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                    : "border border-white/8 bg-[#05080d] text-slate-400 hover:text-white",
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {grouped.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-[#0b111c] py-16 text-center">
            <p className="text-sm text-slate-400">{copy.wallet.historyEmpty}</p>
          </div>
        ) : (
          <div className="space-y-5">
            {grouped.map((group) => (
              <div key={group.label} className="rounded-2xl border border-white/10 bg-[#0b111c] p-4">
                <p className="mb-3 font-mono text-[10px] font-bold tracking-[0.14em] text-slate-400 uppercase">
                  {group.label}
                </p>
                <div className="divide-y divide-white/6">
                  {group.rows.map((tx) => {
                    const Icon = icons[tx.type];
                    const positive = tx.type === "receive" || tx.type === "buy";
                    const coin = COIN_BY_ID[tx.coinId];
                    const isEnergy = tx.note === "Energy Rental";
                    const title = isEnergy
                      ? "Tronify Energy Rental"
                      : tx.note === "Perps Margin Deposit"
                        ? "Perps Margin Deposit"
                        : tx.note === "Perps Margin Withdrawal"
                          ? "Perps Margin Withdrawal"
                          : tx.type === "send"
                            ? `Clear-Sign Send ${tx.symbol}`
                            : tx.type === "receive"
                              ? `Vault Deposit ${tx.symbol}`
                              : tx.type === "swap"
                                ? `Atomic Swap ${tx.symbol} → ${tx.toSymbol ?? ""}`
                                : `Fiat On-Ramp ${tx.symbol}`;
                    const addrLine =
                      tx.type === "receive" && tx.fromAddress
                        ? shortAddress(tx.fromAddress, 8, 6)
                        : tx.toAddress
                          ? shortAddress(tx.toAddress, 8, 6)
                          : "";
                    return (
                      <div
                        key={tx.id}
                        className="flex flex-wrap items-center justify-between gap-3 py-3.5 first:pt-1 last:pb-1"
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedTx(tx)}
                          className="flex min-w-0 flex-1 items-center gap-3 text-left"
                        >
                          <div className="relative shrink-0">
                            {coin ? (
                              <CoinIcon id={coin.id} symbol={coin.symbol} size={38} />
                            ) : (
                              <span className="flex size-10 items-center justify-center rounded-xl bg-white/8">
                                <Icon className="size-4" />
                              </span>
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="font-display text-sm font-bold text-white">{title}</p>
                              <span className="rounded bg-emerald-500/12 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-emerald-300">
                                {tx.network || coin?.chainName || "Mainnet"}
                              </span>
                              {tx.status !== "confirmed" ? (
                                <span
                                  className={cn(
                                    "rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase",
                                    tx.status === "pending"
                                      ? "bg-amber-500/15 text-amber-300"
                                      : "bg-rose-500/15 text-rose-300",
                                  )}
                                >
                                  {tx.status}
                                </span>
                              ) : null}
                            </div>
                            <p className="mt-0.5 truncate font-mono text-[11px] text-slate-400">
                              {addrLine || tx.network || coin?.chainName || "Enclave execution"}
                              {tx.hash ? ` · TxID ${shortAddress(tx.hash, 8, 6)}` : ""}
                            </p>
                          </div>
                        </button>

                        <div className="flex items-center gap-3">
                          <div className="text-right tabular">
                            <p
                              className={cn(
                                "font-mono text-sm font-bold",
                                positive ? "text-emerald-400" : "text-white",
                              )}
                            >
                              {positive ? "+" : "-"}
                              {formatAmount(tx.amount, 6)} {tx.symbol}
                            </p>
                            <p className="font-mono text-[11px] text-slate-400">
                              {tx.status === "pending" && tx.settlesAt
                                ? formatDuration(Math.max(0, tx.settlesAt - now))
                                : formatUsdFull(tx.usdValue)}
                            </p>
                          </div>

                          {tx.hash ? (
                            <button
                              type="button"
                              onClick={() => setExplorerTx(tx)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 font-mono text-[10px] font-bold text-emerald-300 hover:bg-emerald-500/20"
                            >
                              <span>EXPLORER</span>
                              <ExternalLink className="size-3" />
                            </button>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}

        <p className="pt-2 text-center font-mono text-xs">
          <Link to="/wallet" className="text-slate-400 hover:text-emerald-300">
            ← RETURN TO VAULT COMMAND DECK
          </Link>
        </p>
      </div>
    </WalletShell>
  );
}
