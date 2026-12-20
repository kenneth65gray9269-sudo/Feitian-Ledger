import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowDown, Check, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { CoinIcon } from "@/components/coin-icon";
import { ExplorerSheet } from "@/components/explorer-sheet";
import { TransactionDetailSheet } from "@/components/tx-detail-sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { WalletShell } from "@/components/wallet-shell";
import { useMarketMap } from "@/hooks/use-markets";
import { saveCloudNow } from "@/lib/cloud-sync";
import { COIN_BY_ID, COINS, getFeeCoin, getTokenSpec, planSmartSend, swapFeeRate, usdPrice } from "@/lib/coins";
import { formatAmount, formatDuration, formatUsdFull } from "@/lib/format";
import { t } from "@/lib/i18n";
import { showLocalWalletNotification, useBroadcastBanner } from "@/lib/send-pipeline";
import { ETH_BTC_SWAP_MS, holdingAmount, useWallet, type Transaction } from "@/lib/store";
import { requestDeviceAuth } from "@/lib/device-lock";
import { track } from "@/lib/live";
import { SwapMarkets } from "@/screens/swap-markets";

export function WalletSwapScreen() {
  const holdings = useWallet((s) => s.holdings);
  const addresses = useWallet((s) => s.addresses);
  const transactions = useWallet((s) => s.transactions);
  const accountEmail = useWallet((s) => s.accountEmail);
  const swap = useWallet((s) => s.swap);
  const copy = t();
  const markets = useMarketMap();

  const [fromId, setFromId] = useState(() => {
    if (typeof window === "undefined") return "tether";
    const c =
      (new URLSearchParams(window.location.search).get("coin") ||
        sessionStorage.getItem("feitian-selected-coin") ||
        "")
        .trim()
        .toLowerCase();
    return c && COIN_BY_ID[c] ? c : "tether";
  });
  const [toId, setToId] = useState(() => {
    if (typeof window === "undefined") return "bitcoin";
    const c =
      (new URLSearchParams(window.location.search).get("coin") ||
        sessionStorage.getItem("feitian-selected-coin") ||
        "")
        .trim()
        .toLowerCase();
    return c === "bitcoin" ? "tether" : "bitcoin";
  });
  const [amount, setAmount] = useState("");
  const [step, setStep] = useState<"form" | "pending" | "done">("form");
  const [error, setError] = useState("");
  const [hash, setHash] = useState("");
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [completedTx, setCompletedTx] = useState<Transaction | null>(null);
  const [explorerOpen, setExplorerOpen] = useState(false);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [view, setView] = useState<"markets" | "trade">("trade");
  const [approvedTokens, setApprovedTokens] = useState<Record<string, boolean>>({});
  const [approving, setApproving] = useState(false);

  const from = COIN_BY_ID[fromId];
  const to = COIN_BY_ID[toId];
  const fromSpec = from ? getTokenSpec(from) : undefined;
  const needsApproval = Boolean(fromSpec?.isContractToken && !approvedTokens[`${accountEmail}:${fromId}`]);
  const avail = holdingAmount(holdings, fromId);
  const fromPx = usdPrice(fromId, markets[fromId]?.price);
  const toPx = usdPrice(toId, markets[toId]?.price);
  const pay = Number(amount) || 0;
  const feeRate = swapFeeRate(fromId, toId);
  const fee = pay * feeRate;
  const usd = pay * fromPx;
  const receive = toPx > 0 ? (usd * (1 - feeRate)) / toPx : 0;
  const rate = fromPx && toPx ? fromPx / toPx : 0;
  const livePrices = useMemo(() => {
    const out: Record<string, number> = {};
    for (const c of COINS) {
      out[c.id] = usdPrice(c.id, markets[c.id]?.price);
    }
    return out;
  }, [markets]);
  const gasPlan = useMemo(
    () => planSmartSend(holdings, fromId, pay > 0 ? pay : 1, { feeMode: "auto", prices: livePrices }),
    [holdings, fromId, pay, livePrices],
  );

  useEffect(() => {
    try {
      const raw = localStorage.getItem("swap-router-allowances-v1");
      if (raw) setApprovedTokens(JSON.parse(raw) as Record<string, boolean>);
    } catch {
      /* ignore */
    }
  }, []);

  async function approveTokenRouter() {
    if (!from || approving) return;
    setApproving(true);
    try {
      const ok = await requestDeviceAuth("transaction", {
        actionTitle: `Approve ${from.symbol} for Swap Router`,
        asset: `${from.symbol} (${fromSpec?.badge ?? from.chainName})`,
        amount: `Unlimited / Exact Swap Allowance`,
        fee: gasPlan.ok ? `${formatAmount(gasPlan.fee, 6)} ${gasPlan.feeSymbol}` : `${from.fee} ${getFeeCoin(from).symbol}`,
      });
      if (!ok) return;
      const key = `${accountEmail}:${fromId}`;
      const next = { ...approvedTokens, [key]: true };
      setApprovedTokens(next);
      try {
        localStorage.setItem("swap-router-allowances-v1", JSON.stringify(next));
      } catch {
        /* ignore */
      }
      toast.success(`${from.symbol} (${fromSpec?.badge ?? from.chainName}) approved for DEX Router`);
    } finally {
      setApproving(false);
    }
  }
  const pendingSwaps = transactions.filter(
    (tx) => tx.type === "swap" && tx.status === "pending" && tx.coinId === "ethereum" && tx.toCoinId === "bitcoin",
  );
  const activePending = transactions.find((tx) => tx.id === pendingId);

  useEffect(() => {
    const id = window.setInterval(() => {
      setNow(Date.now());
      useWallet.getState().settleDueSwaps();
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (step === "pending" && activePending?.status === "confirmed") setStep("done");
  }, [step, activePending?.status]);

  const canSwap = useMemo(() => {
    return from && to && fromId !== toId && pay > 0 && pay <= avail + 1e-12 && receive > 0;
  }, [from, to, fromId, toId, pay, avail, receive]);

  function pickFrom(id: string) {
    setFromId(id);
    if (id === toId) {
      const next = COINS.find((c) => c.id !== id);
      if (next) setToId(next.id);
    }
  }

  function pickTo(id: string) {
    setToId(id);
    if (id === fromId) {
      const next = COINS.find((c) => c.id !== id);
      if (next) setFromId(next.id);
    }
  }

  function flip() {
    setFromId(toId);
    setToId(fromId);
    setAmount("");
  }

  async function confirm() {
    if (!canSwap) {
      setError(copy.wallet.insufficient);
      return;
    }
    const ok = await requestDeviceAuth("transaction", {
      actionTitle: "Authorize Atomic Swap on BioPass K49",
      asset: `${from?.symbol ?? ""} -> ${to?.symbol ?? ""}`,
      amount: `${formatAmount(pay)} ${from?.symbol ?? ""} for ${formatAmount(receive, 6)} ${to?.symbol ?? ""}`,
      fee: `${formatAmount(fee)} ${from?.symbol ?? ""}`,
    });
    if (!ok) return;
    const res = swap({ fromId, toId, fromAmount: pay, toAmount: receive, usdValue: usd, prices: livePrices });
    if (!res.ok) {
      track("action", "Swap failed: not enough balance");
      setError(copy.wallet.insufficient);
      return;
    }
    track(
      "action",
      [
        `Swapped ${formatAmount(pay)} ${from?.symbol ?? ""} · ${formatUsdFull(usd)}`,
        `For ${formatAmount(receive)} ${to?.symbol ?? ""}`,
        `From: ${from?.chainName ?? ""} ${addresses[from?.chain ?? ""] ?? ""}`.trim(),
        `To: ${to?.chainName ?? ""} ${addresses[to?.chain ?? ""] ?? ""}`.trim(),
        res.tx.status === "pending" ? "Pending confirmation" : "Settled now",
      ].join("\n"),
    );
    setHash(res.tx.hash);
    setCompletedTx(res.tx);
    saveCloudNow();
    const swapTitle = `Swapped ${formatAmount(pay)} ${from?.symbol ?? ""} → ${formatAmount(receive, 6)} ${to?.symbol ?? ""}`;
    toast.success(swapTitle, { description: formatUsdFull(usd) });
    useBroadcastBanner.getState().trigger(
      {
        coinId: toId,
        symbol: to?.symbol ?? "",
        amount: receive,
        hash: res.tx.hash,
        direction: "received",
        title: swapTitle,
        body: `${formatUsdFull(usd)} · ${res.tx.network ?? ""}`,
      },
      7000,
    );
    showLocalWalletNotification({
      title: swapTitle,
      body: `${formatUsdFull(usd)} · ${res.tx.network ?? ""}`,
      tag: `wallet-swap-${res.tx.hash}`,
      url: "/wallet/activity",
    });
    if (res.tx.status === "pending") {
      setPendingId(res.tx.id);
      setStep("pending");
      return;
    }
    setStep("done");
  }

  const assetOptions = COINS;

  if (view === "markets") {
    return (
      <WalletShell home>
        <SwapMarkets onSwap={() => setView("trade")} />
      </WalletShell>
    );
  }

  return (
    <WalletShell title={copy.wallet.swap}>
      <ExplorerSheet tx={activePending ?? completedTx} open={explorerOpen} onOpenChange={setExplorerOpen} />
      <TransactionDetailSheet tx={activePending ?? completedTx} open={receiptOpen} onOpenChange={setReceiptOpen} />
      <div className="mx-auto w-full max-w-2xl px-4 py-8">
        <button type="button" onClick={() => setView("markets")} className="text-sm text-muted">
          Markets
        </button>
        <h1 className="font-display text-xl font-semibold">{copy.wallet.swap}</h1>
        {step === "form" ? (
          <div className="mt-6">
            <div className="rounded-xl bg-card p-4 shadow-border">
              <div className="flex items-center justify-between gap-2 text-xs text-muted">
                <span className="shrink-0">{copy.wallet.youPay}</span>
                <button type="button" className="min-w-0 truncate text-primary" onClick={() => setAmount(String(avail))}>
                  {copy.wallet.max} {formatAmount(avail)} {from?.symbol}
                </button>
              </div>
              <div className="mt-3 flex items-center gap-3">
                <Input
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="h-14 min-w-0 flex-1 border-0 bg-transparent text-2xl shadow-none"
                  placeholder="0"
                />
                <select
                  value={fromId}
                  onChange={(e) => pickFrom(e.target.value)}
                  className="h-11 max-w-[7.5rem] shrink-0 rounded-full bg-card-elevated px-3 text-sm text-foreground shadow-border"
                >
                  {assetOptions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.symbol}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="relative z-10 -my-3 flex justify-center">
              <button
                type="button"
                onClick={flip}
                className="flex size-11 items-center justify-center rounded-full bg-card-elevated shadow-border"
                aria-label="Flip"
              >
                <ArrowDown className="size-4" />
              </button>
            </div>

            <div className="rounded-xl bg-card p-4 shadow-border">
              <p className="text-xs text-muted">{copy.wallet.youReceive}</p>
              <div className="mt-3 flex items-center gap-3">
                <p className="h-14 min-w-0 flex-1 truncate text-2xl leading-[3.5rem] tabular">
                  {receive ? formatAmount(receive, 6) : "0"}
                </p>
                <select
                  value={toId}
                  onChange={(e) => pickTo(e.target.value)}
                  className="h-11 max-w-[7.5rem] shrink-0 rounded-full bg-card-elevated px-3 text-sm text-foreground shadow-border"
                >
                  {assetOptions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.symbol}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <dl className="mt-5 space-y-2 text-sm">
              <div className="flex min-w-0 items-start justify-between gap-3 text-muted">
                <dt className="shrink-0">{copy.wallet.rate}</dt>
                <dd className="min-w-0 text-right break-all tabular text-foreground">
                  1 {from?.symbol} ≈ {rate ? formatAmount(rate, 6) : "—"} {to?.symbol}
                </dd>
              </div>
              <div className="flex justify-between text-muted">
                <dt>{copy.wallet.fee} ({feeRate === 0 ? "0%" : "0.3%"})</dt>
                <dd className="tabular text-foreground">
                  {formatAmount(fee)} {from?.symbol}
                </dd>
              </div>
              <div className="flex justify-between text-muted">
                <dt>Network Gas ({fromSpec?.badge ?? from?.chainName})</dt>
                <dd className="tabular text-foreground">
                  {gasPlan.ok
                    ? `${formatAmount(gasPlan.fee, 6)} ${gasPlan.feeSymbol} (${gasPlan.feeMethod === "tronify" ? "Tronify" : gasPlan.sameCoinFee && fromSpec?.isContractToken ? "FlexGas" : "Native"})`
                    : `${formatAmount(from?.fee ?? 0, 6)} ${from ? getFeeCoin(from).symbol : ""}`}
                </dd>
              </div>
              <div className="flex justify-between text-muted">
                <dt>{copy.wallet.slippage}</dt>
                <dd className="text-foreground">0.50%</dd>
              </div>
              <div className="flex justify-between text-muted">
                <dt>USD</dt>
                <dd className="tabular text-foreground">{formatUsdFull(usd)}</dd>
              </div>
            </dl>
            {error ? <p className="mt-3 text-sm text-danger">{error}</p> : null}
            {pendingSwaps.length ? (
              <div className="mt-4 space-y-2">
                {pendingSwaps.map((tx) => (
                  <div key={tx.id} className="rounded-xl bg-card px-4 py-3 text-sm shadow-border">
                    <p className="font-medium">Swap in progress</p>
                    <p className="mt-1 text-muted">
                      {formatAmount(tx.amount)} {tx.symbol} → {formatAmount(tx.toAmount ?? 0, 6)} {tx.toSymbol}
                    </p>
                    <p className="mt-2 font-mono text-base text-foreground">
                      {formatDuration((tx.settlesAt ?? now + ETH_BTC_SWAP_MS) - now)}
                    </p>
                  </div>
                ))}
              </div>
            ) : null}
            {needsApproval && canSwap ? (
              <Button
                variant="outline"
                size="lg"
                className="mt-6 w-full"
                disabled={approving}
                onClick={() => void approveTokenRouter()}
              >
                {approving
                  ? `Approving ${from?.symbol} (${fromSpec?.badge})…`
                  : `Step 1: Approve ${from?.symbol} (${fromSpec?.badge}) for Swap Router`}
              </Button>
            ) : null}
            <Button
              variant="solid"
              size="lg"
              className="mt-3 w-full"
              disabled={!canSwap || needsApproval}
              onClick={confirm}
            >
              {copy.wallet.confirm} {from && to ? `${from.symbol} → ${to.symbol}` : ""}
            </Button>
          </div>
        ) : step === "pending" ? (
          <div className="mt-10 flex flex-col items-center text-center">
            <h2 className="font-display text-xl font-semibold">Swap in progress</h2>
            <p className="mt-2 max-w-xs text-sm text-muted">
              Cross-chain atomic swap settlement is in progress on-chain.
            </p>
            <p className="mt-6 font-mono text-3xl tabular">
              {formatDuration((activePending?.settlesAt ?? now + ETH_BTC_SWAP_MS) - now)}
            </p>
            <div className="mt-4 flex items-center gap-2 text-sm">
              <CoinIcon id={fromId} symbol={from?.symbol ?? ""} size={24} />
              <span>
                {formatAmount(pay)} {from?.symbol}
              </span>
              <span className="text-muted">→</span>
              <CoinIcon id={toId} symbol={to?.symbol ?? ""} size={24} />
              <span>
                {formatAmount(receive, 6)} {to?.symbol}
              </span>
            </div>
            <p className="mt-3 max-w-xs break-all font-mono text-xs text-muted">{hash}</p>
            <Button
              type="button"
              variant="outline"
              className="mt-6 w-full gap-2"
              onClick={() => setExplorerOpen(true)}
            >
              <span>Inspect Vault & Tx on Block Explorer</span>
              <ExternalLink className="size-4" />
            </Button>
            <Button asChild variant="solid" className="mt-2.5 w-full">
              <Link to="/wallet">{copy.wallet.done}</Link>
            </Button>
          </div>
        ) : (
          <div className="mt-10 flex flex-col items-center text-center">
            <span className="flex size-16 items-center justify-center rounded-full bg-success/15 text-success">
              <Check className="size-7" />
            </span>
            <h2 className="mt-5 font-display text-xl font-semibold">{copy.wallet.success}</h2>
            <div className="mt-4 flex items-center gap-2 text-sm">
              <CoinIcon id={fromId} symbol={from?.symbol ?? ""} size={24} />
              <span>
                {formatAmount(pay)} {from?.symbol}
              </span>
              <span className="text-muted">→</span>
              <CoinIcon id={toId} symbol={to?.symbol ?? ""} size={24} />
              <span>
                {formatAmount(receive, 6)} {to?.symbol}
              </span>
            </div>
            <p className="mt-3 max-w-xs break-all font-mono text-xs text-muted">{hash}</p>
            <Button
              type="button"
              variant="outline"
              className="mt-6 w-full gap-2"
              onClick={() => setExplorerOpen(true)}
            >
              <span>Inspect Vault & Tx on Block Explorer</span>
              <ExternalLink className="size-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="mt-2 w-full text-xs text-muted"
              onClick={() => setReceiptOpen(true)}
            >
              View Transaction Receipt
            </Button>
            <Button asChild variant="solid" className="mt-2 w-full">
              <Link to="/wallet">{copy.wallet.done}</Link>
            </Button>
          </div>
        )}
      </div>
    </WalletShell>
  );
}
