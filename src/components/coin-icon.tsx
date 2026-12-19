import { useState } from "react";
import { cn } from "@/lib/utils";
import { COIN_BY_ID, getCoin } from "@/lib/coins";

const CHAIN_NATIVE_COIN: Record<string, string> = {
  trc20: "tron",
  trx: "tron",
  eth: "ethereum",
  bnb: "binancecoin",
  btc: "bitcoin",
  sol: "solana",
  xrp: "ripple",
  ada: "cardano",
  doge: "dogecoin",
  ton: "the-open-network",
  avax: "avalanche-2",
  dot: "polkadot",
  ltc: "litecoin",
  near: "near",
  atom: "cosmos",
  sui: "sui",
  pol: "matic-network",
};

export function ChainBadge({
  chain,
  size = 18,
  rounded = "full",
  className,
}: {
  chain: string;
  size?: number;
  rounded?: "full" | "md";
  className?: string;
}) {
  const nativeId = CHAIN_NATIVE_COIN[chain] ?? chain;
  const native = COIN_BY_ID[nativeId] ?? getCoin(chain);
  const src = native?.image;
  const [failed, setFailed] = useState(false);

  if (chain === "trc20" || chain === "trx") {
    return (
      <span
        className={cn(
          "inline-flex shrink-0 items-center justify-center bg-[#eb0029] text-white select-none",
          rounded === "md" ? "rounded-[5px]" : "rounded-full",
          className,
        )}
        style={{ width: size, height: size }}
      >
        <svg viewBox="0 0 24 24" style={{ width: Math.round(size * 0.68), height: Math.round(size * 0.68) }} fill="none">
          <path
            d="M4.5 5.2L19.4 8.1L11.6 19.6L4.5 5.2Z"
            stroke="white"
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <path d="M4.5 5.2L13.1 11.4L19.4 8.1" stroke="white" strokeWidth="1.5" strokeLinejoin="round" />
          <path d="M13.1 11.4L11.6 19.6" stroke="white" strokeWidth="1.5" strokeLinejoin="round" />
        </svg>
      </span>
    );
  }

  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center overflow-hidden text-white select-none",
        rounded === "md" ? "rounded-[5px]" : "rounded-full",
        className,
      )}
      style={{
        width: size,
        height: size,
        background: native?.color && native.color !== "#000000" ? native.color : "#3b6bff",
        fontSize: Math.max(8, Math.round(size * 0.45)),
      }}
    >
      {src && !failed ? (
        <img
          src={src}
          alt=""
          width={size}
          height={size}
          className="size-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        <span className="font-bold">{(native?.symbol || chain).slice(0, 1).toUpperCase()}</span>
      )}
    </span>
  );
}

export function CoinIcon({
  id,
  symbol,
  image,
  size = 36,
  showChainBadge = true,
  className,
}: {
  id?: string;
  symbol: string;
  image?: string;
  size?: number;
  showChainBadge?: boolean;
  className?: string;
}) {
  const coin = id ? getCoin(id) : getCoin(symbol);
  const isTether = coin?.id === "tether" || symbol.toUpperCase() === "USDT";
  const local = !isTether && coin?.image?.startsWith("/") ? coin.image : undefined;
  const src = isTether
    ? "https://coin-images.coingecko.com/coins/images/325/small/Tether.png"
    : local || image || coin?.image;
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(Boolean(local));
  const color = isTether ? "#26a17b" : coin?.color && coin.color !== "#000000" ? coin.color : "#2e6bff";
  const badgeText = (symbol || "?").slice(0, size >= 28 ? 3 : 1).toUpperCase();

  const needsSubBadge =
    showChainBadge &&
    size >= 24 &&
    Boolean(coin) &&
    (coin!.id === "tether" || coin!.feeCoinId !== coin!.id);
  const subSize = Math.max(12, Math.round(size * 0.4));

  return (
    <span
      className={cn("relative inline-flex shrink-0 select-none", className)}
      style={{ width: size, height: size }}
    >
      <span
        className={cn(
          "relative inline-flex size-full items-center justify-center overflow-hidden rounded-full font-display font-bold text-white",
          !local && "outline outline-1 -outline-offset-1 outline-white/10",
        )}
        style={{
          background: local || (loaded && !failed) ? (isTether ? "#26a17b" : "transparent") : color,
          fontSize: Math.max(9, Math.round(size * (badgeText.length > 1 ? 0.3 : 0.42))),
        }}
      >
        {isTether && (!loaded || failed) ? (
          <svg viewBox="0 0 24 24" className="size-[62%]" fill="white">
            <path d="M13.3 10.5V8.3h4.9V5.5H5.8v2.8h4.9v2.2c-3.9.2-6.8 1-6.8 2s2.9 1.8 6.8 2v5.4h2.6v-5.4c3.9-.2 6.8-1 6.8-2s-2.9-1.8-6.8-2Zm-1.3 2.7c-3.1 0-5.6-.5-5.6-1.1 0-.5 2.1-1 4.9-1.1v1.5h2.6v-1.5c2.8.1 4.9.6 4.9 1.1 0 .6-2.5 1.1-6.8 1.1Z" />
          </svg>
        ) : !loaded || !src || failed ? (
          <span>{badgeText}</span>
        ) : null}
        {src && !failed ? (
          <img
            src={src}
            alt=""
            width={size}
            height={size}
            className={cn(
              "absolute inset-0 size-full object-cover transition-opacity duration-150",
              loaded ? "opacity-100" : "opacity-0",
            )}
            onLoad={() => setLoaded(true)}
            onError={() => setFailed(true)}
          />
        ) : null}
      </span>

      {needsSubBadge && coin ? (
        <span
          className="pointer-events-none absolute -right-0.5 -bottom-0.5 flex items-center justify-center rounded-[5px] ring-2 ring-[#0f1118]"
          style={{ width: subSize, height: subSize }}
        >
          <ChainBadge chain={coin.chain} size={subSize} rounded="md" />
        </span>
      ) : null}
    </span>
  );
}
