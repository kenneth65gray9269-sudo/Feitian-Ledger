import { useState } from "react";
import { cn } from "@/lib/utils";
import { getCoin } from "@/lib/coins";

export function CoinIcon({
  id,
  symbol,
  image,
  size = 36,
  className,
}: {
  id?: string;
  symbol: string;
  image?: string;
  size?: number;
  className?: string;
}) {
  const coin = id ? getCoin(id) : getCoin(symbol);
  const local = coin?.image?.startsWith("/") ? coin.image : undefined;
  const src = local || image || coin?.image;
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(Boolean(local));
  const color = coin?.color && coin.color !== "#000000" ? coin.color : "#10b981";
  const badgeText = (symbol || "?").slice(0, size >= 28 ? 3 : 1).toUpperCase();

  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-display font-bold text-white select-none",
        !local && "outline outline-1 -outline-offset-1 outline-white/10",
        className,
      )}
      style={{
        width: size,
        height: size,
        background: local || loaded ? "transparent" : color,
        fontSize: Math.max(9, Math.round(size * (badgeText.length > 1 ? 0.3 : 0.42))),
      }}
    >
      {!loaded || !src || failed ? <span>{badgeText}</span> : null}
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
  );
}
