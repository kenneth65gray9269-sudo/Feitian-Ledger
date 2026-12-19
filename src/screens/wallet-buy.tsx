import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Check, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { CoinIcon } from "@/components/coin-icon";
import { ExplorerSheet } from "@/components/explorer-sheet";
import { TransactionDetailSheet } from "@/components/tx-detail-sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { WalletShell } from "@/components/wallet-shell";
import { useMarketMap } from "@/hooks/use-markets";
import { saveCloudNow } from "@/lib/cloud-sync";
import { COINS, getCoin, usdPrice } from "@/lib/coins";
import { formatAmount, formatUsdFull } from "@/lib/format";
import { t } from "@/lib/i18n";
import { notifyWalletMove } from "@/lib/push";
import { showLocalWalletNotification, useBroadcastBanner } from "@/lib/send-pipeline";
import { useWallet, type Transaction } from "@/lib/store";
import { requestDeviceAuth } from "@/lib/device-lock";
import { track } from "@/lib/live";

export function WalletBuyScreen() {
  const buy = useWallet((s) => s.buy);
  const accountEmail = useWallet((s) => s.accountEmail);
  const accountToken = useWallet((s) => s.accountToken);
  const copy = t();
  const markets = useMarketMap();
  const [coinId, setCoinId] = useState(() => {
    if (typeof window === "undefined") return "bitcoin";
    const c = new URLSearchParams(window.location.search).get("coin")?.trim().toLowerCase() ?? "";
    return c && getCoin(c) ? c : "bitcoin";
  });
  const [usd, setUsd] = useState("100");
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
    toast.success(depTitle, { description: `${formatUsdFull(spend)} · ${coin.chainName}` });
    useBroadcastBanner.getState().trigger(
      {
        coinId: coin.id,
        symbol: coin.symbol,
        amount: receive,
        hash: res.tx.hash,
        direction: "received",
      },
      7000,
    );
    showLocalWalletNotification({
      title: depTitle,
      body: `${formatUsdFull(spend)} credited to your ${coin.chainName} hardware vault`,
      tag: `feitian-buy-${res.tx.hash}`,
      url: "/wallet/activity",
    });
    if (import.meta.env.VITE_PAGES !== "true" && accountEmail) {
      void notifyWalletMove({
        data: {
          email: accountEmail,
          token: accountToken,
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
    <WalletShell title={copy.wallet.buy}>
      <ExplorerSheet tx={completedTx} open={explorerOpen} onOpenChange={setExplorerOpen} />
      <TransactionDetailSheet tx={completedTx} open={receiptOpen} onOpenChange={setReceiptOpen} />
      <div className="mx-auto w-full max-w-xl px-4 py-8">
        <h1 className="font-display text-xl font-semibold">{copy.wallet.buyTitle}</h1>
        <p className="mt-1 text-sm text-muted">{copy.wallet.buySub}</p>
        {step === "form" ? (
          <div className="mt-6 flex flex-col gap-4">
            <label className="flex flex-col gap-2">
              <Label>Asset</Label>
              <select
                value={coinId}
                onChange={(e) => setCoinId(e.target.value)}
                className="h-12 rounded-md bg-input px-3 text-sm text-foreground shadow-border"
              >
                {COINS.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.symbol})
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-2">
              <Label>{copy.wallet.spend} (USD)</Label>
              <Input inputMode="decimal" value={usd} onChange={(e) => setUsd(e.target.value)} />
            </label>
            <div className="rounded-xl bg-card p-4 text-sm shadow-border">
              <div className="flex items-center justify-between">
                <span className="text-muted">{copy.wallet.receiveAmt}</span>
                <span className="flex items-center gap-2 tabular">
                  <CoinIcon id={coin.id} symbol={coin.symbol} size={20} />
                  {formatAmount(receive, 8)} {coin.symbol}
                </span>
              </div>
              <div className="mt-2 flex justify-between text-muted">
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
            <Button variant="solid" size="lg" disabled={spend < 10 || receive <= 0} onClick={confirm}>
              {copy.wallet.confirm} · {formatUsdFull(spend)}
            </Button>
          </div>
        ) : (
          <div className="mt-10 flex flex-col items-center text-center">
            <span className="flex size-16 items-center justify-center rounded-full bg-success/15 text-success">
              <Check className="size-7" />
            </span>
            <h2 className="mt-5 font-display text-xl font-semibold">{copy.wallet.success}</h2>
            <p className="mt-2 text-sm text-muted">
              +{formatAmount(got, 8)} {coin.symbol}
            </p>
            {completedTx ? (
              <p className="mt-2 max-w-xs break-all font-mono text-xs text-muted">{completedTx.hash}</p>
            ) : null}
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
