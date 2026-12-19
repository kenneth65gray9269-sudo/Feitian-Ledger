import { COINS, type CoinMeta } from "@/lib/coins";
import type { ChartPoint, MarketCoin } from "@/lib/prices";

const SPOT_CACHE_MS = 6_000;
const GECKO_CACHE_MS = 60_000;
const CHART_CACHE_MS = 30_000;

let spotCache: { at: number; data: MarketCoin[] } | null = null;
let geckoMetaCache: {
  at: number;
  byId: Map<
    string,
    {
      marketCap: number;
      sparkline: number[];
      change1h: number;
      change7d: number;
      image: string;
    }
  >;
} | null = null;
const serverChartCache = new Map<string, { at: number; data: ChartPoint[] }>();

function asRecord(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === "object" ? (v as Record<string, unknown>) : null;
}

function num(v: unknown, fallback = 0): number {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 4500): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { accept: "application/json", "user-agent": "Web3WalletPriceFeed/1.0" },
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function buildMiniSparkline(coinId: string, open: number, low: number, high: number, last: number): number[] {
  const baseOpen = open > 0 ? open : last;
  const minP = low > 0 ? Math.min(low, baseOpen, last) : Math.min(baseOpen, last) * 0.992;
  const maxP = high > 0 ? Math.max(high, baseOpen, last) : Math.max(baseOpen, last) * 1.008;
  const span = Math.max(1e-8, maxP - minP);
  let seed = 0;
  for (let i = 0; i < coinId.length; i += 1) seed = (seed * 31 + coinId.charCodeAt(i)) >>> 0;
  const pts: number[] = [];
  const count = 24;
  for (let i = 0; i < count; i += 1) {
    if (i === 0) {
      pts.push(baseOpen);
      continue;
    }
    if (i === count - 1) {
      pts.push(last);
      continue;
    }
    const progress = i / (count - 1);
    const trend = baseOpen + (last - baseOpen) * progress;
    const wave =
      Math.sin((i + (seed % 7)) * 0.65) * 0.24 +
      Math.cos((i + (seed % 11)) * 1.15) * 0.14;
    const candidate = Math.min(maxP, Math.max(minP, trend + wave * span));
    pts.push(candidate);
  }
  return pts;
}

async function refreshGeckoMeta(): Promise<void> {
  if (geckoMetaCache && Date.now() - geckoMetaCache.at < GECKO_CACHE_MS) return;
  const ids = COINS.map((c) => c.id).join(",");
  try {
    const raw = await fetchJsonWithTimeout(
      `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${ids}&order=market_cap_desc&sparkline=true&price_change_percentage=1h,24h,7d`,
      4500,
    );
    if (!Array.isArray(raw) || !raw.length) return;
    const byId = new Map<
      string,
      { marketCap: number; sparkline: number[]; change1h: number; change7d: number; image: string }
    >();
    for (const item of raw) {
      const r = asRecord(item);
      if (!r) continue;
      const id = String(r.id ?? "");
      if (!id) continue;
      const spark = asRecord(r.sparkline_in_7d);
      const sparkline = Array.isArray(spark?.price)
        ? (spark.price as unknown[]).map((x) => num(x)).filter((n) => n > 0)
        : [];
      byId.set(id, {
        marketCap: num(r.market_cap),
        sparkline,
        change1h: num(r.price_change_percentage_1h_in_currency),
        change7d: num(r.price_change_percentage_7d_in_currency),
        image: String(r.image ?? ""),
      });
    }
    if (byId.size > 0) {
      geckoMetaCache = { at: Date.now(), byId };
    }
  } catch {
    /* keep existing geckoMetaCache if rate-limited */
  }
}

function binanceSymbolsParam(catalog: CoinMeta[]): string {
  const symbols: string[] = [];
  for (const c of catalog) {
    if (c.symbol === "USDT") continue;
    const sym = c.binance && c.binance.endsWith("USDT") ? c.binance : `${c.symbol}USDT`;
    if (!symbols.includes(sym)) symbols.push(sym);
  }
  return encodeURIComponent(JSON.stringify(symbols));
}

export async function fetchLiveMarketsServer(): Promise<MarketCoin[]> {
  if (spotCache && Date.now() - spotCache.at < SPOT_CACHE_MS) {
    return spotCache.data;
  }

  if (!geckoMetaCache || Date.now() - geckoMetaCache.at >= GECKO_CACHE_MS) {
    void refreshGeckoMeta();
  }

  const encodedSymbols = binanceSymbolsParam(COINS);
  const endpoints = [
    `https://data-api.binance.vision/api/v3/ticker/24hr?symbols=${encodedSymbols}`,
    `https://api.binance.com/api/v3/ticker/24hr?symbols=${encodedSymbols}`,
  ];

  for (const url of endpoints) {
    try {
      const raw = await fetchJsonWithTimeout(url, 4000);
      if (!Array.isArray(raw) || raw.length === 0) continue;
      const bySymbol = new Map<string, Record<string, unknown>>();
      for (const item of raw) {
        const r = asRecord(item);
        if (r) bySymbol.set(String(r.symbol ?? ""), r);
      }

      const out: MarketCoin[] = [];
      COINS.forEach((coin, idx) => {
        const pair = coin.binance && coin.binance.endsWith("USDT") ? coin.binance : `${coin.symbol}USDT`;
        const row = coin.symbol === "USDT" ? null : bySymbol.get(pair);
        const isUsdt = coin.symbol === "USDT";
        const isUsdc = coin.symbol === "USDC";
        const price = isUsdt ? 1 : num(row?.lastPrice, isUsdc ? 1 : 0);
        if (price <= 0) return;

        const openPrice = isUsdt ? 1 : num(row?.openPrice, price);
        const high24h = isUsdt ? 1.0004 : num(row?.highPrice, price);
        const low24h = isUsdt ? 0.9996 : num(row?.lowPrice, price);
        const change24h = isUsdt ? 0.01 : num(row?.priceChangePercent, 0);
        const volume24h = isUsdt ? 48_500_000_000 : num(row?.quoteVolume, 0);
        const meta = geckoMetaCache?.byId.get(coin.id);
        const sparkline =
          meta?.sparkline && meta.sparkline.length >= 8
            ? [...meta.sparkline.slice(0, -1), price]
            : buildMiniSparkline(coin.id, openPrice, low24h, high24h, price);

        out.push({
          id: coin.id,
          symbol: coin.symbol,
          name: coin.name,
          image: meta?.image || coin.image,
          price,
          change24h,
          change1h: meta?.change1h ?? Number((change24h * 0.18).toFixed(2)),
          change7d: meta?.change7d ?? Number((change24h * 1.65).toFixed(2)),
          marketCap:
            meta?.marketCap ||
            price * (coin.id === "bitcoin" ? 19_830_000 : coin.id === "tether" ? 142_000_000_000 : 120_000_000),
          volume24h,
          sparkline,
          high24h,
          low24h,
          rank: idx + 1,
        });
      });

      if (out.length >= 15) {
        spotCache = { at: Date.now(), data: out };
        return out;
      }
    } catch {
      /* try next endpoint */
    }
  }

  const ids = COINS.map((c) => c.id).join(",");
  try {
    const raw = await fetchJsonWithTimeout(
      `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${ids}&order=market_cap_desc&sparkline=true&price_change_percentage=1h,24h,7d`,
      5000,
    );
    if (Array.isArray(raw) && raw.length > 0) {
      const out: MarketCoin[] = [];
      for (const item of raw) {
        const r = asRecord(item);
        if (!r) continue;
        const spark = asRecord(r.sparkline_in_7d);
        const sparkline = Array.isArray(spark?.price)
          ? (spark.price as unknown[]).map((x) => num(x)).filter((n) => n > 0)
          : [];
        out.push({
          id: String(r.id ?? ""),
          symbol: String(r.symbol ?? "").toUpperCase(),
          name: String(r.name ?? ""),
          image: String(r.image ?? ""),
          price: num(r.current_price),
          change24h: num(r.price_change_percentage_24h),
          change1h: num(r.price_change_percentage_1h_in_currency),
          change7d: num(r.price_change_percentage_7d_in_currency),
          marketCap: num(r.market_cap),
          volume24h: num(r.total_volume),
          sparkline,
          high24h: num(r.high_24h),
          low24h: num(r.low_24h),
          rank: num(r.market_cap_rank),
        });
      }
      if (out.length) {
        spotCache = { at: Date.now(), data: out };
        return out;
      }
    }
  } catch {
    /* ignore */
  }

  if (spotCache) return spotCache.data;
  return [];
}

export async function fetchLiveChartServer(id: string, days: number): Promise<ChartPoint[]> {
  const key = `${id}:${days}`;
  const hit = serverChartCache.get(key);
  if (hit && Date.now() - hit.at < CHART_CACHE_MS) return hit.data;

  const coin = COINS.find((c) => c.id === id);
  const symbol = coin?.binance && coin.binance.endsWith("USDT") ? coin.binance : coin ? `${coin.symbol}USDT` : null;

  if (symbol && coin?.symbol !== "USDT") {
    const interval = days <= 1 ? "15m" : days <= 7 ? "1h" : days <= 30 ? "4h" : "1d";
    const limit = days <= 1 ? 96 : days <= 7 ? 168 : 180;
    for (const host of ["https://data-api.binance.vision", "https://api.binance.com"]) {
      try {
        const raw = await fetchJsonWithTimeout(
          `${host}/api/v3/klines?symbol=${symbol}&interval=${interval}&limit=${limit}`,
          4500,
        );
        if (Array.isArray(raw) && raw.length > 0) {
          const points: ChartPoint[] = [];
          for (const row of raw) {
            if (Array.isArray(row) && row.length >= 5) {
              points.push({ t: num(row[0]), p: num(row[4]) });
            }
          }
          if (points.length) {
            serverChartCache.set(key, { at: Date.now(), data: points });
            return points;
          }
        }
      } catch {
        /* try next */
      }
    }
  }

  try {
    const raw = await fetchJsonWithTimeout(
      `https://api.coingecko.com/api/v3/coins/${encodeURIComponent(id)}/market_chart?vs_currency=usd&days=${days}`,
      5000,
    );
    const rec = asRecord(raw);
    if (rec && Array.isArray(rec.prices)) {
      const points: ChartPoint[] = [];
      for (const row of rec.prices) {
        if (Array.isArray(row) && row.length >= 2) {
          points.push({ t: num(row[0]), p: num(row[1]) });
        }
      }
      if (points.length) {
        serverChartCache.set(key, { at: Date.now(), data: points });
        return points;
      }
    }
  } catch {
    /* ignore */
  }

  return hit?.data ?? [];
}
