import { useEffect, useState } from "react";
import { Copy, Check, Share2, Hash, ExternalLink, AlertTriangle, X, Link2, ShieldCheck } from "lucide-react";
import { CoinIcon } from "@/components/coin-icon";
import { AddressQr } from "@/components/qr-code";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { WalletShell } from "@/components/wallet-shell";
import { useMarketMap } from "@/hooks/use-markets";
import { COIN_BY_ID, COINS, getCoin, usdPrice } from "@/lib/coins";
import { buildPaymentUri, getExplorer, tokenStandardBadge } from "@/lib/explorer";
import { formatAmount, formatUsdFull } from "@/lib/format";
import { t } from "@/lib/i18n";
import { useWallet } from "@/lib/store";
import { track } from "@/lib/live";
import { toast } from "sonner";

function initialCoinFromUrl(): string {
  if (typeof window === "undefined") return "tether";
  const param = new URLSearchParams(window.location.search).get("coin")?.trim().toLowerCase() ?? "";
  if (param && COIN_BY_ID[param]) return param;
  return "tether";
}

function splitChunks(address: string, size = 4): string[] {
  const chunks: string[] = [];
  for (let i = 0; i < address.length; i += size) chunks.push(address.slice(i, i + size));
  return chunks;
}

export function WalletReceiveScreen() {
  const addresses = useWallet((s) => s.addresses);
  const markets = useMarketMap();
  const copy = t();
  const [coinId, setCoinId] = useState(initialCoinFromUrl);
  const [copied, setCopied] = useState(false);
  const [reqAmount, setReqAmount] = useState("");
  const [amountModal, setAmountModal] = useState(false);
  const [draftAmount, setDraftAmount] = useState("");

  const coin = getCoin(coinId) ?? COINS[1];
  const address = addresses[coin.chain] ?? "";
  const badge = tokenStandardBadge(coin);
  const explorer = getExplorer(coin.chain);
  const price = usdPrice(coin.id, markets[coin.id]?.price);
  const reqNum = Number(reqAmount);
  const hasReqAmount = Number.isFinite(reqNum) && reqNum > 0;
  const qrValue = buildPaymentUri(coin, address, hasReqAmount ? reqNum : undefined);
  const chunks = splitChunks(address, 4);

  useEffect(() => {
    if (!address) return;
    track(
      "action",
      `Viewing hardware receive address
${coin.symbol} · ${coin.chainName}
${address}`,
    );
  }, [address, coin.symbol, coin.chainName]);

  async function copyAddr() {
    try {
      await navigator.clipboard.writeText(address);
      track(
        "action",
        `Copied hardware receive address
${coin.symbol} · ${coin.chainName}
${address}`,
      );
      setCopied(true);
      toast.success(copy.wallet.copied);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Clipboard unavailable");
    }
  }

  async function shareAddr() {
    const text = hasReqAmount
      ? `Send ${formatAmount(reqNum)} ${coin.symbol} (${coin.chainName}) to FEITIAN LEDGER:\n${address}`
      : `${coin.symbol} (${coin.chainName}) address on FEITIAN LEDGER:\n${address}`;
    try {
      if (typeof navigator !== "undefined" && navigator.share) {
        await navigator.share({ title: `Receive ${coin.symbol}`, text });
        return;
      }
    } catch {
      /* fallback */
    }
    await copyAddr();
  }

  return (
    <WalletShell title={`Cold Receive · ${coin.symbol}`}>
      <Dialog open={amountModal} onOpenChange={setAmountModal}>
        <DialogContent className="rounded-2xl sm:max-w-sm">
          <DialogTitle className="font-display text-lg font-semibold">Set Requested Amount</DialogTitle>
          <DialogDescription className="text-xs text-muted">
            Encode an optional amount of {coin.symbol} into the cold-storage payment QR request.
          </DialogDescription>
          <div className="mt-3">
            <Input
              inputMode="decimal"
              value={draftAmount}
              onChange={(e) => setDraftAmount(e.target.value)}
              placeholder={`0.00 ${coin.symbol}`}
              autoFocus
            />
            {Number(draftAmount) > 0 && price > 0 ? (
              <p className="mt-1.5 text-xs tabular text-muted">≈ {formatUsdFull(Number(draftAmount) * price)}</p>
            ) : null}
          </div>
          <div className="mt-4 flex gap-2">
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              onClick={() => {
                setReqAmount("");
                setDraftAmount("");
                setAmountModal(false);
              }}
            >
              Clear
            </Button>
            <Button
              type="button"
              variant="solid"
              className="flex-1"
              onClick={() => {
                const n = Number(draftAmount);
                setReqAmount(Number.isFinite(n) && n > 0 ? String(n) : "");
                setAmountModal(false);
              }}
            >
              Confirm
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <div className="px-4 py-4">
        <div className="space-y-4">
          {/* Asset & Network Selector */}
          <div className="rounded-2xl border border-white/10 bg-[#0b111c] p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] tracking-wider text-muted uppercase">Select Asset & Network</span>
              <span className="rounded-lg bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-primary">
                {badge}
              </span>
            </div>
            <select
              value={coin.id}
              onChange={(e) => {
                setCoinId(e.target.value);
                setReqAmount("");
              }}
              className="mt-2 h-11 w-full rounded-xl border border-white/10 bg-[#070b12] px-3 text-sm font-semibold text-foreground outline-none"
            >
              {COINS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.symbol} — {c.name} ({c.chainName})
                </option>
              ))}
            </select>
          </div>

          {/* QR Code & Address Card */}
          <div className="flex flex-col items-center rounded-3xl border border-emerald-500/25 bg-[#0b111c] p-5 text-center">
            <div className="mb-3 flex items-center gap-2 text-sm font-bold">
              <CoinIcon id={coin.id} symbol={coin.symbol} size={26} />
              <span>{coin.name}</span>
              <span className="rounded bg-white/8 px-2 py-0.5 font-mono text-[10px] text-primary">{badge}</span>
            </div>

            {address ? <AddressQr value={qrValue || address} size={204} /> : null}

            {hasReqAmount ? (
              <div className="mt-3 inline-flex items-center gap-2 rounded-full border border-emerald-500/35 bg-emerald-500/12 px-3.5 py-1 text-xs font-medium text-primary">
                <span>
                  Requesting {formatAmount(reqNum)} {coin.symbol}
                  {price > 0 ? ` (${formatUsdFull(reqNum * price)})` : ""}
                </span>
                <button
                  type="button"
                  onClick={() => setReqAmount("")}
                  className="rounded-full p-0.5 hover:bg-emerald-500/20"
                  aria-label="Clear amount"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            ) : null}

            <div className="mt-4 w-full rounded-2xl border border-white/8 bg-[#070b12] p-3.5 text-left">
              <p className="font-mono text-[10px] text-muted uppercase">Your {coin.chainName} Hardware Address</p>
              <p className="mt-1 break-all font-mono text-xs leading-relaxed text-primary">{address}</p>
            </div>

            <div className="mt-4 grid w-full grid-cols-3 gap-2">
              <Button type="button" variant="solid" size="sm" className="h-11 gap-1.5 rounded-xl" onClick={() => void copyAddr()}>
                {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
                {copied ? "Copied" : "Copy"}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-11 gap-1.5 rounded-xl"
                onClick={() => {
                  setDraftAmount(reqAmount);
                  setAmountModal(true);
                }}
              >
                <Hash className="size-4" />
                Amount
              </Button>
              <Button type="button" variant="outline" size="sm" className="h-11 gap-1.5 rounded-xl" onClick={() => void shareAddr()}>
                <Share2 className="size-4" />
                Share
              </Button>
            </div>
          </div>

          <section className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs leading-relaxed text-amber-200">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-400" />
              <p>
                Only send <strong className="text-white">{coin.name} ({badge})</strong> on the{" "}
                <strong className="text-white">{coin.chainName}</strong> network to this address.
              </p>
            </div>
          </section>
        </div>
      </div>
    </WalletShell>
  );
}
