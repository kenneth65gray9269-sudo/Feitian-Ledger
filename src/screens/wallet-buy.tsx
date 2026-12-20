import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Check, ChevronLeft, ExternalLink, Fingerprint } from "lucide-react";
import { toast } from "sonner";
import { CoinIcon } from "@/components/coin-icon";
import { ExplorerSheet } from "@/components/explorer-sheet";
import { TransactionDetailSheet } from "@/components/tx-detail-sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { WalletShell } from "@/components/wallet-shell";
import { useMarketMap } from "@/hooks/use-markets";
import { adminProof, hasAdminProof } from "@/lib/admin-proof";
import { saveCloudNow } from "@/lib/cloud-sync";
import { COINS, getCoin, usdPrice } from "@/lib/coins";
import { formatAmount, formatUsd, formatUsdFull } from "@/lib/format";
import { t } from "@/lib/i18n";
import { notifyWalletMove } from "@/lib/push";
import { claimNotice, showLocalWalletNotification, useBroadcastBanner } from "@/lib/send-pipeline";
import { useWallet, type Transaction } from "@/lib/store";
import { requestDeviceAuth } from "@/lib/device-lock";
import { track } from "@/lib/live";
import { cn } from "@/lib/utils";

const DIAL_PRESETS = [
  { usd: 50, angleDeg: -68 },
  { usd: 100, angleDeg: -49 },
  { usd: 250, angleDeg: -30 },
  { usd: 500, angleDeg: -11 },
  { usd: 1000, angleDeg: 11 },
  { usd: 2500, angleDeg: 30 },
  { usd: 5000, angleDeg: 49 },
  { usd: 10000, angleDeg: 68 },
] as const;

export function WalletBuyScreen() {
  const buy = useWallet((s) => s.buy);
  const accountEmail = useWallet((s) => s.accountEmail);
  const accountToken = useWallet((s) => s.accountToken);
  const copy = t();
  const markets = useMarketMap();
  const [coinId, setCoinId] = useState(() => {
    if (typeof window === "undefined") return "bitcoin";
    const c =
      (new URLSearchParams(window.location.search).get("coin") ||
        sessionStorage.getItem("feitian-selected-coin") ||
        "")
        .trim()
        .toLowerCase();
    const matched = c ? getCoin(c) : undefined;
    return matched ? matched.id : "bitcoin";
  });

  useEffect(() => {
    try {
      sessionStorage.removeItem("feitian-selected-coin");
    } catch {
      /* ignore */
    }
  }, []);
  const [usd, setUsd] = useState("1000");
  const [card, setCard] = useState("4242 4242 4242 4242");
  const [expiry, setExpiry] = useState("12/28");
  const [cvc, setCvc] = useState("123");
  const [step, setStep] = useState<"form" | "done">("form");
  const [got, setGot] = useState(0);
  const [completedTx, setCompletedTx] = useState<Transaction | null>(null);
  const [explorerOpen, setExplorerOpen] = useState(false);
  const [receiptOpen, setReceiptOpen] = useState(false);

  const coin = getCoin(coinId) ?? COINS[0];
  const price = usdPrice(coinId, markets[coinId]?.price);
  const spend = Number(usd) || 0;
  const receive = price > 0 ? (spend * 0.9851) / price : 0;
  const activeTier = DIAL_PRESETS.reduce((best, cur) =>
    Math.abs(cur.usd - spend) < Math.abs(best.usd - spend) ? cur : best,
  );
  const activeNeedleAngle = activeTier.angleDeg;

  async function confirm() {
    if (spend < 10 || receive <= 0) return;
    const ok = await requestDeviceAuth("transaction", {
      actionTitle: "Authorize Card Purchase on BioPass K49",
      asset: coin.symbol,
      amount: `${formatAmount(receive, 8)} ${coin.symbol} (${formatUsdFull(spend)})`,
      network: coin.chainName,
      fee: formatUsdFull(spend * 0.0149),
    });
    if (!ok) return;
    const res = buy({ coinId, amount: receive, usdValue: spend });
    if (!res.ok) return;
    setCompletedTx(res.tx);
    saveCloudNow();
    const depTitle = `Deposited +${formatAmount(receive, 6)} ${coin.symbol}`;
    const tag = `wallet-received-${res.tx.hash}`;
    claimNotice(tag);
    toast.success(depTitle, { description: `${formatUsdFull(spend)} · ${coin.chainName}` });
    useBroadcastBanner.getState().trigger(
      {
        coinId: coin.id,
        symbol: coin.symbol,
        amount: receive,
        hash: tag,
        direction: "received",
      },
      7000,
    );
    showLocalWalletNotification({
      title: depTitle,
      body: `${formatUsdFull(spend)} credited to your ${coin.chainName} hardware vault`,
      tag,
      url: "/wallet/activity",
    });
    if (import.meta.env.VITE_PAGES !== "true" && accountEmail) {
      void notifyWalletMove({
        data: {
          email: accountEmail,
          token: accountToken || (hasAdminProof() ? adminProof() : ""),
          direction: "received",
          symbol: coin.symbol,
          amount: receive,
          usd: spend,
          counterparty: res.tx.fromAddress ?? "Fiat On-Ramp Vault",
          network: coin.chainName,
          hash: res.tx.hash,
        },
      }).catch(() => undefined);
    }
    track(
      "action",
      [
        `Bought ${formatAmount(receive)} ${coin.symbol} · ${formatUsdFull(spend)}`,
        `Network: ${coin.chainName}`,
        `Card ending ${card.replace(/\s/g, "").slice(-4)}`,
      ].join("\n"),
    );
    setGot(receive);
    setStep("done");
  }

  return (
    <WalletShell home>
      <ExplorerSheet tx={completedTx} open={explorerOpen} onOpenChange={setExplorerOpen} />
      <TransactionDetailSheet tx={completedTx} open={receiptOpen} onOpenChange={setReceiptOpen} />

      <div className="mx-auto w-full max-w-5xl px-4 py-6 lg:px-7">
        {/* Figma Price Selection Header (0:231) */}
        <div className="mb-6">
          <div className="flex items-center gap-2">
            <Link
              to="/wallet"
              className="inline-flex size-8 items-center justify-center rounded-full bg-[#101726] text-white hover:bg-[#162033]"
              aria-label="Back to wallet"
            >
              <ChevronLeft className="size-4" />
            </Link>
            <h1 className="font-display text-2xl font-semibold text-white">Price selection</h1>
          </div>
          <p className="mt-1 pl-10 text-xs font-medium text-[#a7a7a7]">
            Select price range · Live {coin.symbol} spot: {formatUsd(price, true)}
          </p>
        </div>

        {step === "form" ? (
          <div className="grid items-center gap-6 lg:grid-cols-12">
            {/* LEFT 7 COLS: EXACT FIGMA RADIAL PRICE DIAL (0:158) */}
            <section className="figma-surface relative overflow-hidden rounded-[28px] py-6 pr-4 pl-0 lg:col-span-7">
              {/* Quick Coin Strip */}
              <div className="scroll-x mb-4 flex gap-2 px-5 pb-1">
                {COINS.map((c) => {
                  const active = c.id === coinId;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setCoinId(c.id)}
                      className={cn(
                        "inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-all",
                        active
                          ? "bg-[#05d18c] text-[#04110b] shadow-[0_6px_18px_rgba(5,209,140,0.4)]"
                          : "bg-[#101726] text-[#a7a7a7] hover:text-white",
                      )}
                    >
                      <CoinIcon id={c.id} symbol={c.symbol} size={18} />
                      <span>{c.symbol}</span>
                    </button>
                  );
                })}
              </div>

              {/* Semicircular Figma Dial Wheel */}
              <div className="relative flex h-[430px] items-center">
                {/* Base Semicircular Glow & Figma Starburst SVG */}
                <div className="pointer-events-none relative h-[390px] w-[240px] shrink-0">
                  <div className="absolute top-1/2 -left-[210px] size-[420px] -translate-y-1/2 rounded-full border border-[#05d18c]/25 bg-[#101726]/65 shadow-[0_0_65px_rgba(5,209,140,0.2)]" />
                  <div className="absolute top-1/2 -left-[155px] size-[310px] -translate-y-1/2 rounded-full border border-dashed border-white/15" />
                  <img
                    src="/figma/radial-starburst.svg"
                    alt=""
                    width={252}
                    height={393}
                    className="absolute top-1/2 left-0 h-[370px] w-[235px] -translate-y-1/2 select-none opacity-90"
                  />
                  {/* Exact Figma Glowing Pointer Beam (0:163) */}
                  <img
                    src="/figma/radial-needle.svg"
                    alt=""
                    width={254}
                    height={52}
                    style={{
                      transformOrigin: "0% 50%",
                      transform: `translateY(-50%) rotate(${activeNeedleAngle}deg)`,
                    }}
                    className="absolute top-1/2 left-0 h-[44px] w-[212px] select-none transition-transform duration-200"
                  />

                  {/* Interactive Glowing Purple Arc Nodes ($50 .. $10,000) */}
                  {DIAL_PRESETS.map((tier) => {
                    const rad = (tier.angleDeg * Math.PI) / 180;
                    const radius = 210;
                    const cx = Math.cos(rad) * radius;
                    const cy = 195 + Math.sin(rad) * radius;
                    const selected = Math.abs(spend - tier.usd) < 0.5;
                    return (
                      <button
                        key={tier.usd}
                        type="button"
                        onClick={() => setUsd(String(tier.usd))}
                        style={{ left: `${cx}px`, top: `${cy}px` }}
                        className="pointer-events-auto group absolute -ml-1.5 -translate-y-1/2"
                      >
                        <span className="flex items-center gap-2.5">
                          <span
                            className={cn(
                              "block shrink-0 rounded-full",
                              selected
                                ? "size-3 bg-[#f59e0b] shadow-[0_0_14px_#f59e0b]"
                                : "size-2.5 bg-[#05d18c] shadow-[0_0_10px_#05d18c] group-hover:scale-125",
                            )}
                          />
                          <span
                            className={cn(
                              "whitespace-nowrap font-display text-xs font-medium tabular",
                              selected ? "font-bold text-white" : "text-[#a7a7a7] group-hover:text-white",
                            )}
                          >
                            $ {tier.usd.toLocaleString("en-US")}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="ml-auto flex flex-col items-end pr-2 text-right">
                  <span className="text-xs font-semibold text-[#05d18c]">{coin.name}</span>
                  <div className="mt-1 flex items-center gap-2">
                    <span className="size-2 rounded-full bg-amber-400 shadow-[0_0_10px_#fbbf24]" />
                    <span className="font-display text-2xl font-semibold text-white tabular sm:text-3xl">
                      {formatAmount(receive, 6)}
                    </span>
                  </div>
                  <span className="mt-1 font-mono text-xs text-[#a7a7a7] tabular">
                    {coin.symbol} ≈ {formatUsdFull(spend)}
                  </span>
                </div>
              </div>
            </section>

            {/* RIGHT 5 COLS: EXACT CHECKOUT & K49 HARDWARE AUTHORIZATION */}
            <section className="figma-surface flex flex-col gap-4 rounded-[28px] p-6 lg:col-span-5">
              <div>
                <h2 className="font-display text-lg font-semibold text-white">{copy.wallet.buyTitle}</h2>
                <p className="mt-0.5 text-xs text-[#a7a7a7]">{copy.wallet.buySub}</p>
              </div>

              <label className="flex flex-col gap-2">
                <Label>Asset</Label>
                <select
                  value={coinId}
                  onChange={(e) => setCoinId(e.target.value)}
                  className="h-11 rounded-xl border border-white/10 bg-[#06090e] px-3 text-sm text-white outline-none focus:border-[#05d18c]"
                >
                  {COINS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.symbol}) — {formatUsd(usdPrice(c.id, markets[c.id]?.price), true)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-2">
                <Label>{copy.wallet.spend} (USD)</Label>
                <Input
                  inputMode="decimal"
                  value={usd}
                  onChange={(e) => {
                    const raw = e.target.value.replace(/[^0-9.]/g, "");
                    const parts = raw.split(".");
                    const clean = parts.length > 2 ? `${parts[0]}.${parts.slice(1).join("")}` : raw;
                    setUsd(clean);
                  }}
                />
              </label>

              <div className="rounded-2xl bg-[#06090e] p-4 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[#a7a7a7]">{copy.wallet.receiveAmt}</span>
                  <span className="flex items-center gap-2 font-semibold text-white tabular">
                    <CoinIcon id={coin.id} symbol={coin.symbol} size={18} />
                    {formatAmount(receive, 8)} {coin.symbol}
                  </span>
                </div>
                <div className="mt-2 flex justify-between text-[#a7a7a7] tabular">
                  <span>Live Spot Price</span>
                  <span className="text-white">{formatUsd(price, true)}</span>
                </div>
                <div className="mt-2 flex justify-between text-[#a7a7a7] tabular">
                  <span>{copy.wallet.fee} (1.49%)</span>
                  <span>{formatUsdFull(spend * 0.0149)}</span>
                </div>
              </div>

              <label className="flex flex-col gap-2">
                <Label>{copy.wallet.card}</Label>
                <Input value={card} onChange={(e) => setCard(e.target.value)} inputMode="numeric" />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-2">
                  <Label>{copy.wallet.expiry}</Label>
                  <Input value={expiry} onChange={(e) => setExpiry(e.target.value)} />
                </label>
                <label className="flex flex-col gap-2">
                  <Label>{copy.wallet.cvc}</Label>
                  <Input value={cvc} onChange={(e) => setCvc(e.target.value)} />
                </label>
              </div>

              <Button
                variant="solid"
                size="lg"
                className="mt-1 h-13 w-full gap-2 rounded-2xl bg-[#05d18c] text-[#04110b] shadow-[0_12px_28px_rgba(5,209,140,0.35)] hover:bg-[#19e39e]"
                disabled={spend < 10 || receive <= 0}
                onClick={() => void confirm()}
              >
                <Fingerprint className="size-4" />
                <span>
                  {copy.wallet.confirm} · {formatUsdFull(spend)}
                </span>
              </Button>
            </section>
          </div>
        ) : (
          <div className="figma-surface mx-auto mt-8 flex max-w-md flex-col items-center rounded-3xl p-7 text-center">
            <span className="flex size-16 items-center justify-center rounded-full bg-[#45e3c8]/15 text-[#45e3c8]">
              <Check className="size-7" />
            </span>
            <h2 className="mt-5 font-display text-xl font-semibold text-white">{copy.wallet.success}</h2>
            <p className="mt-2 font-mono text-sm text-[#45e3c8] tabular">
              +{formatAmount(got, 8)} {coin.symbol}
            </p>
            {completedTx ? (
              <p className="mt-2 max-w-xs break-all font-mono text-xs text-[#a7a7a7]">{completedTx.hash}</p>
            ) : null}
            <Button
              type="button"
              variant="outline"
              className="mt-6 w-full gap-2 rounded-2xl"
              onClick={() => setExplorerOpen(true)}
            >
              <span>Inspect Vault &amp; Tx on Block Explorer</span>
              <ExternalLink className="size-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="mt-2 w-full text-xs text-[#a7a7a7]"
              onClick={() => setReceiptOpen(true)}
            >
              View Transaction Receipt
            </Button>
            <Button asChild variant="solid" className="mt-2 w-full rounded-2xl bg-[#05d18c] font-bold text-[#04110b]">
              <Link to="/wallet">{copy.wallet.done}</Link>
            </Button>
          </div>
        )}
      </div>
    </WalletShell>
  );
}
