import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowDownLeft, ArrowLeft, ArrowUpRight, CreditCard, Repeat, SlidersHorizontal, X } from "lucide-react";
import { CoinIcon } from "@/components/coin-icon";
import { TransactionDetailSheet } from "@/components/tx-detail-sheet";
import { WalletShell } from "@/components/wallet-shell";
import { COIN_BY_ID } from "@/lib/coins";
import { formatAmount, formatDuration, shortAddress } from "@/lib/format";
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
  const navigate = useNavigate();
  const [now, setNow] = useState(() => Date.now());
  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null);
  const [filter, setFilter] = useState<"all" | "send" | "receive" | "swap" | "buy">("all");
  const [coinFilter, setCoinFilter] = useState<string>(() => {
    if (typeof window === "undefined") return "";
    return new URLSearchParams(window.location.search).get("coin")?.trim().toLowerCase() ?? "";
  });
  const [showFilters, setShowFilters] = useState(false);

  useEffect(() => {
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
    <WalletShell title={copy.wallet.activity}>
      <TransactionDetailSheet
        tx={selectedTx}
        open={Boolean(selectedTx)}
        onOpenChange={(open) => {
          if (!open) setSelectedTx(null);
        }}
      />
      <div className="mx-auto w-full max-w-4xl px-4 py-6 lg:px-6">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => void navigate({ to: "/wallet" })}
            className="flex size-9 items-center justify-center rounded-full text-foreground hover:bg-card"
            aria-label="Back"
          >
            <ArrowLeft className="size-5" />
          </button>
          <h1 className="font-display text-lg font-semibold">{copy.wallet.activity}</h1>
          <button
            type="button"
            onClick={() => setShowFilters((s) => !s)}
            className="flex size-9 items-center justify-center rounded-full text-muted hover:bg-card hover:text-foreground"
            aria-label="Filter"
          >
            <SlidersHorizontal className="size-4" />
          </button>
        </div>

        {(activeCoin || showFilters) && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {activeCoin ? (
              <button
                type="button"
                onClick={() => setCoinFilter("")}
                className="inline-flex items-center gap-1.5 rounded-full bg-card px-3 py-1 text-xs font-medium text-foreground shadow-border"
              >
                <span>{activeCoin.symbol}</span>
                <X className="size-3.5 text-muted" />
              </button>
            ) : null}
            {showFilters ? (
              ([
                { id: "all", label: "All" },
                { id: "send", label: "Sent" },
                { id: "receive", label: "Received" },
                { id: "swap", label: "Swaps" },
                { id: "buy", label: "Purchases" },
              ] as const).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={cn(
                    "rounded-full px-3 py-1 text-xs font-medium transition-colors",
                    filter === tab.id ? "bg-primary text-primary-foreground" : "bg-card text-muted hover:text-foreground",
                  )}
                >
                  {tab.label}
                </button>
              ))
            ) : null}
          </div>
        )}

        {grouped.length === 0 ? (
          <p className="mt-16 text-center text-sm text-muted">{copy.wallet.historyEmpty}</p>
        ) : (
          <div className="mt-4 space-y-5">
            {grouped.map((group) => (
              <div key={group.label}>
                <p className="mb-2 px-1 text-xs font-medium text-muted">{group.label}</p>
                <div className="divide-y divide-border/60 rounded-2xl bg-card shadow-border">
                  {group.rows.map((tx) => {
                    const Icon = icons[tx.type];
                    const positive = tx.type === "receive" || tx.type === "buy";
                    const coin = COIN_BY_ID[tx.coinId];
                    const isEnergy = tx.note === "Energy Rental";
                    const title = isEnergy
                      ? "Energy Rental"
                      : tx.type === "send"
                        ? "Send"
                        : tx.type === "receive"
                          ? "Receive"
                          : tx.type === "swap"
                            ? `Swap ${tx.symbol}`
                            : `Buy ${tx.symbol}`;
                    const addrLine =
                      tx.type === "receive" && tx.fromAddress
                        ? shortAddress(tx.fromAddress, 6, 4)
                        : tx.toAddress
                          ? shortAddress(tx.toAddress, 6, 4)
                          : "";
                    return (
                      <button
                        key={tx.id}
                        type="button"
                        onClick={() => setSelectedTx(tx)}
                        className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-card-elevated/60 first:rounded-t-2xl last:rounded-b-2xl"
                      >
                        <div className="relative shrink-0">
                          {coin ? (
                            <CoinIcon id={coin.id} symbol={coin.symbol} size={40} />
                          ) : (
                            <span className="flex size-10 items-center justify-center rounded-full bg-card-elevated">
                              <Icon className="size-4" />
                            </span>
                          )}
                          <span
                            className={cn(
                              "absolute -right-0.5 -bottom-0.5 flex size-4 items-center justify-center rounded-full border-2 border-card",
                              positive ? "bg-success text-background" : "bg-card-elevated text-foreground",
                            )}
                          >
                            <Icon className="size-2.5" />
                          </span>
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <p className="text-sm font-semibold text-foreground">{title}</p>
                              {tx.status !== "confirmed" ? (
                                <span
                                  className={cn(
                                    "rounded-full px-2 py-0.5 text-[10px] font-medium",
                                    tx.status === "pending" ? "bg-warning/15 text-warning" : "bg-danger/15 text-danger",
                                  )}
                                >
                                  {tx.status === "pending" ? "Pending" : "Failed"}
                                </span>
                              ) : null}
                            </div>
                            <p className={cn("text-sm font-semibold tabular", positive ? "text-success" : "text-foreground")}>
                              {positive ? "+" : "-"}
                              {formatAmount(tx.amount, 6)} {tx.symbol}
                            </p>
                          </div>

                          <div className="mt-0.5 flex items-center justify-between text-xs text-muted">
                            <span className="truncate font-mono">{addrLine || "Platform transfer"}</span>
                            {tx.status === "pending" && tx.settlesAt ? (
                              <span className="text-warning">{formatDuration(Math.max(0, tx.settlesAt - now))}</span>
                            ) : null}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
        <p className="mt-8 text-center text-sm">
          <Link to="/wallet" className="text-muted hover:text-foreground">
            ← {copy.wallet.home}
          </Link>
        </p>
      </div>
    </WalletShell>
  );
}
