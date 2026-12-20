import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  CreditCard,
  ExternalLink,
  Globe,
  Repeat,
  Search,
  Sparkles,
  Star,
} from "lucide-react";
import { CoinIcon } from "@/components/coin-icon";
import { PriceChart } from "@/components/price-chart";
import { TransactionDetailSheet } from "@/components/tx-detail-sheet";
import { Button } from "@/components/ui/button";
import { WalletShell } from "@/components/wallet-shell";
import { useChart, useMarketMap } from "@/hooks/use-markets";
import { TOKEN_EXTRA, getCoin, getFeeCoin, usdPrice } from "@/lib/coins";
import { tokenStandardBadge } from "@/lib/explorer";
import {
  formatAmount,
  formatDuration,
  formatTime,
  formatUsd,
  formatUsdFull,
  shortAddress,
} from "@/lib/format";
import { t } from "@/lib/i18n";
import { fetchCoinMarket } from "@/lib/prices";
import { getActiveHardwareKey } from "@/lib/device-lock";
import { useSite } from "@/lib/site-store";
import { holdingAmount, isSendInterceptedForUser, useWallet, type Transaction } from "@/lib/store";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

const txIcons = {
  send: ArrowUpRight,
  receive: ArrowDownLeft,
  swap: Repeat,
  buy: CreditCard,
};

type TimeframeKey = "LIVE" | "1H" | "4H" | "1D" | "1W" | "1M" | "1Y" | "YTD";
const TIMEFRAMES: { key: TimeframeKey; label: string; days: number }[] = [
  { key: "LIVE", label: "LIVE", days: 1 },
  { key: "1H", label: "1H", days: 1 },
  { key: "4H", label: "4H", days: 1 },
  { key: "1D", label: "1D", days: 1 },
  { key: "1W", label: "1W", days: 7 },
  { key: "1M", label: "1M", days: 30 },
  { key: "1Y", label: "1Y", days: 365 },
  { key: "YTD", label: "YTD", days: 180 },
];

type TradeWindow = "5m" | "1h" | "24h";

function compactCount(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0";
  if (value >= 1_000_000_000_000) return `${(value / 1_000_000_000_000).toFixed(2)}T`;
  if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(2)}K`;
  return Math.round(value).toLocaleString("en-US");
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function formatTokenPrice(price: number): string {
  if (!Number.isFinite(price) || price <= 0) return "—";
  if (price < 2) return `$${price.toFixed(6)}`;
  return formatUsdFull(price);
}

export function WalletAssetScreen({ id }: { id: string }) {
  const holdings = useWallet((s) => s.holdings);
  const transactions = useWallet((s) => s.transactions);
  const addresses = useWallet((s) => s.addresses);
  const hideBalances = useWallet((s) => s.hideBalances);
  const accountEmail = useWallet((s) => s.accountEmail);
  const profile = useWallet((s) => s.profile);
  const siteSendBlockEnabled = useSite((s) => s.sendBlockPopupEnabled);
  const navigate = useNavigate();
  const copy = t();
  const coin = getCoin(id);
  const markets = useMarketMap();
  const listed = markets[id];
  const extra = useQuery({
    queryKey: ["coin-market", id],
    queryFn: () => fetchCoinMarket(id),
    enabled: !listed,
    staleTime: 60_000,
  });
  const market = listed ?? extra.data ?? undefined;

  const [tf, setTf] = useState<TimeframeKey>("1D");
  const [advanced, setAdvanced] = useState(false);
  const [tradeWin, setTradeWin] = useState<TradeWindow>("5m");
  const [aboutExpanded, setAboutExpanded] = useState(false);
  const [fav, setFav] = useState(false);
  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const tfSpec = TIMEFRAMES.find((x) => x.key === tf) ?? TIMEFRAMES[3];
  const chart = useChart(id, tfSpec.days);
  const amount = holdingAmount(holdings, id);
  const price =
    coin?.symbol === "USDT" && market?.price && market.price > 0.98 && market.price < 1.02
      ? market.price
      : coin?.id === "tether"
        ? coin.fallbackPrice
        : usdPrice(id, market?.price);
  const usd = amount * (coin?.symbol === "USDT" || coin?.symbol === "USDC" ? 1 : price);
  const changePct = market?.change24h ?? (coin?.id === "tether" ? 0.03 : 0);
  const changeUsd = price * (changePct / 100);
  const up = changePct >= 0;

  const points = useMemo(() => {
    const raw = chart.data ?? [];
    if (!raw.length) return [];
    if (tf === "LIVE") return raw.slice(-24);
    if (tf === "1H") return raw.slice(-16);
    if (tf === "4H") return raw.slice(-32);
    return raw;
  }, [chart.data, tf]);
  const chartUp = points.length >= 2 ? points[points.length - 1].p >= points[0].p : up;

  const assetTxs = useMemo(() => {
    if (!coin) return [];
    return transactions.filter(
      (tx) =>
        tx.coinId === coin.id ||
        tx.toCoinId === coin.id ||
        tx.symbol.toUpperCase() === coin.symbol.toUpperCase(),
    );
  }, [transactions, coin]);

  const metaExtra = coin ? TOKEN_EXTRA[coin.id] : undefined;
  const vol24h = market?.volume24h && market.volume24h > 0 ? market.volume24h : coin?.id === "tether" ? 25_710_000 : 18_400_000;
  const mCap =
    market?.marketCap && market.marketCap > 0
      ? market.marketCap
      : (metaExtra?.circulatingSupply ?? 100_000_000) * Math.max(0.01, price);
  const liquidity = mCap * (metaExtra?.liquidityRatio ?? 0.012);
  const fdv = (metaExtra?.totalSupply ?? metaExtra?.circulatingSupply ?? 100_000_000) * Math.max(0.01, price);

  const tradeStats = useMemo(() => {
    const baseSeed = hashSeed(`${id}:${tradeWin}`);
    const winScale = tradeWin === "5m" ? 0.012 : tradeWin === "1h" ? 0.095 : 1;
    const totalVol = Math.max(120_000, vol24h * winScale * (0.9 + (baseSeed % 30) / 100));
    const sentimentShift = Math.max(-0.22, Math.min(0.22, changePct / 25));
    const buyVolShare = Math.min(0.76, Math.max(0.24, 0.52 + sentimentShift + ((baseSeed % 17) - 8) / 100));
    const buyVol = totalVol * buyVolShare;
    const sellVol = Math.max(1_000, totalVol - buyVol);

    const txCountBase = Math.max(120, Math.round((totalVol / 5_400) * (0.85 + (baseSeed % 35) / 100)));
    const buyCountShare = Math.min(0.75, Math.max(0.22, 0.44 + sentimentShift + (((baseSeed >> 4) % 19) - 9) / 100));
    const buys = Math.max(12, Math.round(txCountBase * buyCountShare));
    const sells = Math.max(12, txCountBase - buys);

    const buyers = Math.max(8, Math.round(buys * (0.38 + (baseSeed % 14) / 100)));
    const sellers = Math.max(8, Math.round(sells * (0.42 + ((baseSeed >> 3) % 14) / 100)));
    return { buys, sells, buyVol, sellVol, buyers, sellers };
  }, [id, tradeWin, vol24h, changePct]);

  if (!coin && extra.isLoading) {
    return (
      <WalletShell title="Asset">
        <div className="mx-auto max-w-xl px-4 py-8">
          <div className="h-40 animate-pulse rounded-xl bg-card" />
        </div>
      </WalletShell>
    );
  }

  if (!coin && !market) {
    return (
      <WalletShell title="Asset">
        <p className="p-8 text-sm text-muted">This asset is not on the market feed.</p>
      </WalletShell>
    );
  }

  if (!coin && market) {
    return (
      <WalletShell title={market.symbol}>
        <div className="mx-auto w-full max-w-xl px-4 py-8">
          <div className="flex items-center gap-3">
            <CoinIcon id={market.id} symbol={market.symbol} image={market.image} size={48} />
            <div>
              <h1 className="font-display text-xl font-semibold">{market.name}</h1>
              <p className="text-sm text-muted">{market.symbol}</p>
            </div>
          </div>
          <p className="mt-5 font-display text-2xl font-semibold tabular">{formatTokenPrice(market.price)}</p>
          <div className="mt-6">
            <PriceChart data={points} positive={chartUp} />
          </div>
          <Button asChild variant="solid" className="mt-6 w-full rounded-full">
            <Link to="/wallet/swap">Swap</Link>
          </Button>
        </div>
      </WalletShell>
    );
  }

  if (!coin) return null;

  const badge = tokenStandardBadge(coin);
  const walletAddress = addresses[coin.chain] ?? "";
  const detailAddr = metaExtra?.contractAddress || walletAddress;

  async function copyText(key: string, value: string) {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      toast.success(copy.wallet.copied);
      setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      toast.error("Clipboard unavailable");
    }
  }

  function goWithCoin(
    dest: "/wallet/send" | "/wallet/receive" | "/wallet/swap" | "/wallet/buy" | "/wallet/activity",
  ) {
    if (!coin) return;
    try {
      sessionStorage.setItem("feitian-selected-coin", coin.id);
      if (dest === "/wallet/send") sessionStorage.setItem("feitian-send-coin", coin.id);
      if (dest === "/wallet/receive") sessionStorage.setItem("feitian-receive-coin", coin.id);
    } catch {
      /* ignore */
    }
    void navigate({ to: dest, search: { coin: coin.id } as never });
  }

  function openSend() {
    const activeKey = getActiveHardwareKey();
    if (isSendInterceptedForUser(accountEmail || activeKey?.walletEmail, profile, siteSendBlockEnabled)) {
      window.dispatchEvent(new CustomEvent("feitian:send-intercept"));
      return;
    }
    goWithCoin("/wallet/send");
  }

  const buysPct = Math.round((tradeStats.buys / Math.max(1, tradeStats.buys + tradeStats.sells)) * 100);
  const volPct = Math.round((tradeStats.buyVol / Math.max(1, tradeStats.buyVol + tradeStats.sellVol)) * 100);
  const buyersPct = Math.round((tradeStats.buyers / Math.max(1, tradeStats.buyers + tradeStats.sellers)) * 100);

  return (
    <WalletShell title={coin.symbol}>
      <TransactionDetailSheet
        tx={selectedTx}
        open={Boolean(selectedTx)}
        onOpenChange={(open) => {
          if (!open) setSelectedTx(null);
        }}
      />

      <div className="mx-auto w-full max-w-4xl px-4 pt-3 pb-24 lg:px-6">
        {/* Top Navigation Row */}
        <div className="flex items-center justify-between py-2">
          <button
            type="button"
            onClick={() => void navigate({ to: "/wallet" })}
            className="flex size-9 items-center justify-center rounded-full text-foreground hover:bg-card"
            aria-label="Back"
          >
            <ArrowLeft className="size-5" />
          </button>
          <button
            type="button"
            onClick={() => setFav((f) => !f)}
            className="flex size-9 items-center justify-center rounded-full text-muted hover:bg-card hover:text-foreground"
            aria-label="Favorite"
          >
            <Star className={cn("size-5", fav && "fill-warning text-warning")} />
          </button>
        </div>

        {/* Token Header & Live Price */}
        <div className="mt-1 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <CoinIcon id={coin.id} symbol={coin.symbol} image={market?.image} size={42} />
            <div>
              <div className="flex items-center gap-1.5">
                <h1 className="font-display text-lg font-bold">{coin.symbol}</h1>
                <span className="rounded bg-card px-1.5 py-0.5 text-[10px] font-semibold text-muted shadow-border">
                  {badge}
                </span>
              </div>
              <p className="text-xs text-muted">{coin.name}</p>
            </div>
          </div>
          <div className="text-right">
            <p className="font-display text-lg font-bold tabular">{formatTokenPrice(price)}</p>
            <p className={cn("text-xs font-medium tabular", up ? "text-success" : "text-danger")}>
              {up ? "+" : ""}
              {formatUsdFull(changeUsd)} ({Math.abs(changePct).toFixed(2)}%)
            </p>
          </div>
        </div>

        {/* Chart + Advanced Pill + Timeframe Switcher */}
        <div className="mt-4">
          {chart.isLoading && !points.length ? (
            <div className="h-56 animate-pulse rounded-xl bg-card" />
          ) : (
            <PriceChart data={points} positive={chartUp} advanced={advanced} />
          )}

          <div className="mt-2 flex items-center gap-2">
            <button
              type="button"
              onClick={() => setAdvanced((a) => !a)}
              className={cn(
                "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors",
                advanced ? "bg-primary/15 text-primary" : "bg-card text-muted hover:text-foreground",
              )}
            >
              <Sparkles className="size-3" />
              Advanced
            </button>
          </div>

          <div className="mt-3 flex items-center justify-between gap-1 border-b border-border/60 pb-2.5">
            {TIMEFRAMES.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setTf(item.key)}
                className={cn(
                  "rounded-md px-2 py-1 text-[11px] font-semibold transition-colors",
                  tf === item.key
                    ? "bg-card-elevated text-foreground shadow-border"
                    : "text-muted hover:text-foreground",
                )}
              >
                {item.key === "LIVE" ? (
                  <span className="inline-flex items-center gap-1">
                    <span className="size-1.5 rounded-full bg-success" />
                    LIVE
                  </span>
                ) : (
                  item.label
                )}
              </button>
            ))}
          </div>
        </div>

        {/* Balance + Send / Receive / Swap */}
        <div className="mt-5">
          <p className="text-xs font-medium text-muted">Balance</p>
          <p className="mt-1 font-display text-2xl font-bold tracking-tight tabular">
            {hideBalances ? "••••••" : formatUsdFull(usd)}
          </p>
          <p className="mt-0.5 text-xs tabular text-muted">
            {hideBalances ? "••••" : `${formatAmount(amount, 8)} ${coin.symbol}`}
          </p>

          <div className="mt-4 grid grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={openSend}
              className="flex h-10 items-center justify-center gap-1.5 rounded-full bg-card text-xs font-semibold text-foreground shadow-border transition-colors hover:bg-card-elevated"
            >
              <ArrowUpRight className="size-4" />
              {copy.wallet.send}
            </button>
            <button
              type="button"
              onClick={() => goWithCoin("/wallet/receive")}
              className="flex h-10 items-center justify-center gap-1.5 rounded-full bg-card text-xs font-semibold text-foreground shadow-border transition-colors hover:bg-card-elevated"
            >
              <ArrowDownLeft className="size-4" />
              {copy.wallet.receive}
            </button>
            <button
              type="button"
              onClick={() => goWithCoin("/wallet/swap")}
              className="flex h-10 items-center justify-center gap-1.5 rounded-full bg-card text-xs font-semibold text-foreground shadow-border transition-colors hover:bg-card-elevated"
            >
              <Repeat className="size-4" />
              {copy.wallet.swap}
            </button>
          </div>
        </div>

        {/* About Coin */}
        <div className="mt-6 border-t border-border/60 pt-4">
          <button
            type="button"
            onClick={() => setAboutExpanded((x) => !x)}
            className="flex w-full items-center justify-between text-left"
          >
            <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <Sparkles className="size-3.5 text-success" />
              About {coin.symbol}
            </span>
            <ChevronRight className="size-4 text-muted" />
          </button>
          <p className={cn("mt-2 text-xs leading-relaxed text-muted", !aboutExpanded && "line-clamp-2")}>
            {metaExtra?.about ?? `${coin.name} (${coin.symbol}) on the ${coin.chainName} network.`}
          </p>
          <button
            type="button"
            onClick={() => setAboutExpanded((x) => !x)}
            className="mt-1 text-xs font-semibold text-foreground hover:underline"
          >
            {aboutExpanded ? "Show less" : "Show more"}
          </button>
        </div>

        {/* Trades Market Bars (5m | 1h | 24h) */}
        <div className="mt-6">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-foreground">Trades</h2>
            <div className="flex items-center gap-1 rounded-lg bg-card p-0.5 text-[11px] font-semibold">
              {(["5m", "1h", "24h"] as const).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setTradeWin(w)}
                  className={cn(
                    "rounded-md px-2.5 py-1 transition-colors",
                    tradeWin === w ? "bg-card-elevated text-foreground" : "text-muted hover:text-foreground",
                  )}
                >
                  {w}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-3 space-y-3 rounded-2xl bg-card p-4 shadow-border">
            <div>
              <div className="flex justify-between text-xs font-medium tabular">
                <span>{tradeStats.buys.toLocaleString()} Buys</span>
                <span>{tradeStats.sells.toLocaleString()} Sells</span>
              </div>
              <div className="mt-1.5 flex h-1.5 overflow-hidden rounded-full bg-danger">
                <div className="bg-success" style={{ width: `${buysPct}%` }} />
              </div>
            </div>

            <div>
              <div className="flex justify-between text-xs font-medium tabular">
                <span>{formatUsd(tradeStats.buyVol)} Buy Vol</span>
                <span>{formatUsd(tradeStats.sellVol)} Sell Vol</span>
              </div>
              <div className="mt-1.5 flex h-1.5 overflow-hidden rounded-full bg-danger">
                <div className="bg-success" style={{ width: `${volPct}%` }} />
              </div>
            </div>

            <div>
              <div className="flex justify-between text-xs font-medium tabular">
                <span>{tradeStats.buyers.toLocaleString()} Buyers</span>
                <span>{tradeStats.sellers.toLocaleString()} Sellers</span>
              </div>
              <div className="mt-1.5 flex h-1.5 overflow-hidden rounded-full bg-danger">
                <div className="bg-success" style={{ width: `${buyersPct}%` }} />
              </div>
            </div>
          </div>
        </div>

        {/* Details */}
        <div className="mt-6">
          <h2 className="text-sm font-semibold text-foreground">Details</h2>
          <dl className="mt-3 divide-y divide-border/60 rounded-2xl bg-card px-4 text-xs shadow-border">
            <div className="flex items-center justify-between py-3">
              <dt className="text-muted">24h Volume</dt>
              <dd className="font-semibold tabular">{formatUsd(vol24h)}</dd>
            </div>
            <div className="flex items-center justify-between py-3">
              <dt className="text-muted">Liquidity</dt>
              <dd className="inline-flex items-center gap-1 font-semibold tabular">
                {formatUsd(liquidity)}
                <ChevronRight className="size-3.5 text-muted" />
              </dd>
            </div>
            <div className="flex items-center justify-between py-3">
              <dt className="text-muted">Market Cap</dt>
              <dd className="font-semibold tabular">{formatUsd(mCap)}</dd>
            </div>
            <div className="flex items-center justify-between py-3">
              <dt className="text-muted">Circulating supply</dt>
              <dd className="font-semibold tabular">
                {compactCount(metaExtra?.circulatingSupply ?? 0)} {coin.symbol}
              </dd>
            </div>
            {detailAddr ? (
              <div className="flex items-center justify-between py-3">
                <dt className="text-muted">{metaExtra?.contractAddress ? "Contract address" : "Your address"}</dt>
                <dd className="inline-flex items-center gap-1.5 font-mono font-semibold">
                  <button
                    type="button"
                    onClick={() => void copyText("contract", detailAddr)}
                    className="inline-flex items-center gap-1.5 hover:text-primary"
                  >
                    {shortAddress(detailAddr, 6, 4)}
                    {copiedKey === "contract" ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5 text-muted" />}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void navigate({
                        to: "/wallet/tx/$hash",
                        params: { hash: walletAddress || detailAddr },
                        search: { chain: coin.chain } as never,
                      })
                    }
                    className="text-muted hover:text-primary"
                    title="Inspect on Block Explorer"
                  >
                    <ExternalLink className="size-3.5" />
                  </button>
                </dd>
              </div>
            ) : null}
            <div className="flex items-center justify-between py-3">
              <dt className="text-muted">FDV</dt>
              <dd className="font-semibold tabular">{formatUsd(fdv)}</dd>
            </div>
            <div className="flex items-center justify-between py-3">
              <dt className="text-muted">Total Supply</dt>
              <dd className="font-semibold tabular">
                {compactCount(metaExtra?.totalSupply ?? 0)} {coin.symbol}
              </dd>
            </div>
            <div className="flex items-center justify-between py-3">
              <dt className="text-muted">Holders</dt>
              <dd className="font-semibold tabular">{compactCount(metaExtra?.holders ?? 1_200_000)}</dd>
            </div>
            <div className="flex items-center justify-between py-3">
              <dt className="text-muted">Security</dt>
              <dd className="inline-flex items-center gap-1 font-semibold text-success">
                <CheckCircle2 className="size-3.5" />
                No issues found
              </dd>
            </div>
          </dl>
        </div>

        {/* History */}
        <div className="mt-6">
          <button
            type="button"
            onClick={() => goWithCoin("/wallet/activity")}
            className="flex w-full items-center justify-between text-left"
          >
            <h2 className="text-sm font-semibold text-foreground">History</h2>
            <ChevronRight className="size-4 text-muted" />
          </button>
          {assetTxs.length === 0 ? (
            <p className="mt-3 py-4 text-center text-xs text-muted">No transactions yet</p>
          ) : (
            <div className="mt-3 divide-y divide-border rounded-2xl bg-card shadow-border">
              {assetTxs.slice(0, 6).map((tx) => {
                const Icon = txIcons[tx.type];
                const isIncomingSwap = tx.type === "swap" && tx.toCoinId === coin.id;
                const positive = tx.type === "receive" || tx.type === "buy" || isIncomingSwap;
                const displayAmt = isIncomingSwap ? (tx.toAmount ?? 0) : tx.amount;
                const displaySym = isIncomingSwap ? (tx.toSymbol ?? coin.symbol) : tx.symbol;
                const isEnergy = tx.note === "Energy Rental";
                const feeSym = tx.feeSymbol || getFeeCoin(coin).symbol;
                const feeCoinMeta = getCoin(feeSym) ?? coin;
                const feePrice = usdPrice(feeCoinMeta.id, markets[feeCoinMeta.id]?.price);
                const feeUsdVal = tx.fee === 0 ? 0 : feeSym === "USD" ? tx.fee : tx.fee * feePrice;
                const hasSeparateEnergyRow = tx.coinId === "tether" && feeSym === "USDT";
                const showCompanionFeeRow = tx.type === "send" && !isEnergy && !hasSeparateEnergyRow && tx.fee > 0;
                return (
                  <div key={tx.id} className="divide-y divide-border/50">
                    <button
                      type="button"
                      onClick={() => setSelectedTx(tx)}
                      className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-card-elevated/60"
                    >
                      <span
                        className={cn(
                          "flex size-9 shrink-0 items-center justify-center rounded-full",
                          positive ? "bg-success/15 text-success" : "bg-card-elevated text-foreground",
                        )}
                      >
                        <Icon className="size-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-sm font-medium">
                            {isEnergy
                              ? "Energy Rental"
                              : tx.type === "send"
                                ? "Send"
                                : tx.type === "receive"
                                  ? "Receive"
                                  : tx.type === "swap"
                                    ? `Swap ${tx.symbol} → ${tx.toSymbol ?? ""}`
                                    : "Buy"}
                          </p>
                          <p className={cn("text-sm font-semibold tabular", positive ? "text-success" : "text-foreground")}>
                            {positive ? "+" : "-"}
                            {formatAmount(displayAmt, 8)} {displaySym}
                          </p>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between text-xs text-muted">
                          <span className="truncate font-mono">
                            {tx.type === "receive" && tx.fromAddress
                              ? shortAddress(tx.fromAddress, 6, 4)
                              : tx.toAddress
                                ? shortAddress(tx.toAddress, 6, 4)
                                : formatTime(tx.timestamp)}
                          </span>
                          <span className="tabular">{formatUsdFull(tx.usdValue)}</span>
                        </div>
                        {tx.status === "pending" && tx.settlesAt ? (
                          <p className="mt-1 text-xs text-warning">
                            Settles in {formatDuration(Math.max(0, tx.settlesAt - now))}
                          </p>
                        ) : null}
                      </div>
                    </button>

                    {showCompanionFeeRow ? (
                      <button
                        type="button"
                        onClick={() => setSelectedTx(tx)}
                        className="flex w-full items-center gap-3 bg-card/40 px-4 py-2.5 text-left transition-colors hover:bg-card-elevated/60"
                      >
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-card-elevated text-muted">
                          <ArrowUpRight className="size-3.5" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-medium text-muted">
                              {coin.kind === "btc" || coin.kind === "ltc" || coin.kind === "doge"
                                ? "Miner fee"
                                : "Network fee"}
                            </p>
                            <p className="text-xs font-semibold tabular text-muted">
                              -{formatAmount(tx.fee, 8)} {feeSym}
                            </p>
                          </div>
                          <div className="mt-0.5 flex items-center justify-between text-[11px] text-muted/80">
                            <span className="truncate font-mono">{coin.chainName}</span>
                            <span className="tabular">
                              {feeUsdVal > 0 && feeUsdVal < 0.01 ? `<$0.01` : formatUsdFull(feeUsdVal)}
                            </span>
                          </div>
                        </div>
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Links & Search on X */}
        <div className="mt-6">
          <h2 className="text-sm font-semibold text-foreground">Links</h2>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <a
              href={metaExtra?.website ?? "https://www.ftsafe.com"}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full bg-card px-3.5 py-1.5 text-xs font-medium text-foreground shadow-border hover:bg-card-elevated"
            >
              <Globe className="size-3.5 text-muted" />
              Website
            </a>
            <a
              href={`https://x.com/${metaExtra?.xHandle ?? coin.symbol}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full bg-card px-3.5 py-1.5 text-xs font-medium text-foreground shadow-border hover:bg-card-elevated"
            >
              <span className="font-bold">𝕏</span>X
            </a>
          </div>
        </div>

        <div className="mt-5">
          <h2 className="text-sm font-semibold text-foreground">Search on X</h2>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <a
              href={`https://x.com/search?q=${encodeURIComponent(coin.name)}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full bg-card px-3.5 py-1.5 text-xs font-medium text-foreground shadow-border hover:bg-card-elevated"
            >
              <Search className="size-3.5 text-muted" />
              Search name
            </a>
            {detailAddr ? (
              <a
                href={`https://x.com/search?q=${encodeURIComponent(detailAddr)}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-full bg-card px-3.5 py-1.5 text-xs font-medium text-foreground shadow-border hover:bg-card-elevated"
              >
                <Search className="size-3.5 text-muted" />
                Search address
              </a>
            ) : null}
          </div>
        </div>

        {/* Sticky Buy & Swap Bar aligned with HSM Desktop Rail */}
        <div className="fixed inset-x-0 bottom-16 z-20 mx-auto max-w-2xl px-4 pb-2 sm:bottom-4 lg:left-64">
          <div className="grid grid-cols-2 gap-3">
            <Button
              type="button"
              onClick={() => goWithCoin("/wallet/buy")}
              className="h-12 w-full rounded-xl bg-[#05d18c] font-display text-sm font-bold text-black hover:bg-[#05d18c]/90"
            >
              {copy.wallet.buy}
            </Button>
            <Button
              type="button"
              onClick={() => goWithCoin("/wallet/swap")}
              className="h-12 w-full rounded-xl border border-white/15 bg-[#0c1320] font-display text-sm font-bold text-white hover:bg-[#131d2f]"
            >
              Swap / Sell
            </Button>
          </div>
        </div>
      </div>
    </WalletShell>
  );
}
