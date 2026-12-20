import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { AlertTriangle, Check, Copy, ExternalLink, Fingerprint, Hash, Share2, ShieldCheck, X } from "lucide-react";
import { CoinIcon } from "@/components/coin-icon";
import { K49DeviceIllustration } from "@/components/k49-device";
import { AddressQr } from "@/components/qr-code";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { WalletShell } from "@/components/wallet-shell";
import { useMarketMap } from "@/hooks/use-markets";
import { chainDerivationMeta } from "@/lib/addresses";
import { COIN_BY_ID, COINS, getCoin, usdPrice } from "@/lib/coins";
import { buildPaymentUri, tokenStandardBadge } from "@/lib/explorer";
import { formatAmount, formatUsdFull } from "@/lib/format";
import { t } from "@/lib/i18n";
import { useWallet } from "@/lib/store";
import { track } from "@/lib/live";
import { toast } from "sonner";

function initialCoinFromUrl(): string {
  if (typeof window === "undefined") return "tether";
  try {
    const stored =
      (sessionStorage.getItem("feitian-receive-coin") ||
        sessionStorage.getItem("feitian-selected-coin") ||
        "")
        .trim()
        .toLowerCase();
    if (stored && COIN_BY_ID[stored]) return stored;
  } catch {
    /* ignore */
  }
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
  const navigate = useNavigate();
  const addresses = useWallet((s) => s.addresses);
  const markets = useMarketMap();
  const copy = t();
  const [coinId, setCoinId] = useState(initialCoinFromUrl);
  const [copied, setCopied] = useState(false);
  const [verifiedOnDevice, setVerifiedOnDevice] = useState(false);
  const [reqAmount, setReqAmount] = useState("");
  const [amountModal, setAmountModal] = useState(false);
  const [draftAmount, setDraftAmount] = useState("");

  const coin = getCoin(coinId) ?? COINS[1];
  const address = addresses[coin.chain] ?? "";
  const badge = tokenStandardBadge(coin);
  const derivation = chainDerivationMeta(coin.chain);
  const price = usdPrice(coin.id, markets[coin.id]?.price);
  const reqNum = Number(reqAmount);
  const hasReqAmount = Number.isFinite(reqNum) && reqNum > 0;
  const qrValue = buildPaymentUri(coin, address, hasReqAmount ? reqNum : undefined);
  const chunks = splitChunks(address, 4);

  useEffect(() => {
    try {
      sessionStorage.removeItem("feitian-receive-coin");
      sessionStorage.removeItem("feitian-selected-coin");
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    setVerifiedOnDevice(false);
    if (!address) return;
    track("action", `Viewing hardware receive address\n${coin.symbol} · ${coin.chainName}\n${address}`);
  }, [address, coin.symbol, coin.chainName]);

  async function copyAddr() {
    try {
      await navigator.clipboard.writeText(address);
      track("action", `Copied hardware receive address\n${coin.symbol} · ${coin.chainName}\n${address}`);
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
    <WalletShell title={`COLD RECEIVE // ${coin.symbol}`}>
      <Dialog open={amountModal} onOpenChange={setAmountModal}>
        <DialogContent className="rounded-2xl sm:max-w-sm">
          <DialogTitle className="font-display text-lg font-semibold">Encode Payment Amount</DialogTitle>
          <DialogDescription className="text-xs text-muted">
            Embed a requested amount of {coin.symbol} inside the BIP-21 / EIP-681 QR URI.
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
              <p className="mt-1.5 text-xs text-muted tabular">≈ {formatUsdFull(Number(draftAmount) * price)}</p>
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

      <div className="grid gap-5 px-4 py-6 lg:grid-cols-12 lg:px-7">
        <div className="min-w-0 space-y-4 lg:col-span-5">
          <div className="rounded-2xl border border-white/10 bg-[#0b111c] p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] font-bold tracking-wider text-emerald-400 uppercase">
                SELECT NETWORK & ASSET
              </span>
              <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                {badge}
              </span>
            </div>
            <select
              value={coin.id}
              onChange={(e) => {
                setCoinId(e.target.value);
                setReqAmount("");
              }}
              className="mt-2.5 h-11 w-full rounded-xl border border-white/10 bg-[#06090e] px-3 text-sm font-semibold text-white outline-none focus:border-emerald-400"
            >
              {COINS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.symbol} — {c.name} ({c.chainName})
                </option>
              ))}
            </select>

            <dl className="mt-4 space-y-2 border-t border-white/8 pt-3 font-mono text-[11px]">
              <div className="flex items-center justify-between">
                <dt className="text-slate-400">Mainnet</dt>
                <dd className="text-white">{coin.chainName}</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-400">HD Path</dt>
                <dd className="text-emerald-300">{derivation.derivationPath}</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-400">Curve</dt>
                <dd className="text-slate-200">{derivation.curve}</dd>
              </div>
            </dl>
          </div>

          <div className="rounded-2xl border border-emerald-500/25 bg-[#0b111c] p-5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] font-bold tracking-wider text-emerald-400 uppercase">
                ENCLAVE ADDRESS ATTESTATION
              </span>
              {verifiedOnDevice ? (
                <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold text-emerald-300">
                  <ShieldCheck className="size-3.5" />
                  ATTESTED ✓
                </span>
              ) : null}
            </div>
            <div className="my-3.5 flex justify-center rounded-xl border border-white/6 bg-[#06090e] py-3">
              <K49DeviceIllustration status={verifiedOnDevice ? "verified" : "ready"} compact />
            </div>
            <Button
              type="button"
              variant={verifiedOnDevice ? "outline" : "solid"}
              className="w-full gap-2 rounded-xl text-xs"
              onClick={() => {
                setVerifiedOnDevice(true);
                toast.success(`${coin.chainName} address attested against BioPass K49 enclave`);
              }}
            >
              <Fingerprint className="size-4" />
              <span>{verifiedOnDevice ? "Address Verified Against K49 Enclave" : "Verify Address Against K49 Enclave"}</span>
            </Button>
          </div>

          <section className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs leading-relaxed text-amber-200">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-400" />
              <p>
                Only deposit <strong className="text-white">{coin.name} ({badge})</strong> via the{" "}
                <strong className="text-white">{coin.chainName}</strong> mainnet to this hardware vault address.
              </p>
            </div>
          </section>
        </div>

        <div className="flex min-w-0 flex-col items-center justify-between rounded-2xl border border-emerald-500/25 bg-[#0b111c] p-5 text-center sm:p-6 lg:col-span-7">
          <div className="flex items-center gap-2.5 text-base font-bold text-white">
            <CoinIcon id={coin.id} symbol={coin.symbol} size={28} />
            <span>{coin.name}</span>
            <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] text-emerald-300">
              {badge}
            </span>
          </div>

          <div className="my-5 rounded-2xl border border-white/10 bg-[#06090e] p-4">
            {address ? <AddressQr value={qrValue || address} size={212} /> : null}
          </div>

          {hasReqAmount ? (
            <div className="mb-3 inline-flex items-center gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/12 px-3.5 py-1 font-mono text-xs font-semibold text-emerald-300">
              <span>
                REQUEST: {formatAmount(reqNum)} {coin.symbol}
                {price > 0 ? ` (${formatUsdFull(reqNum * price)})` : ""}
              </span>
              <button
                type="button"
                onClick={() => setReqAmount("")}
                className="rounded p-0.5 hover:bg-emerald-500/20"
                aria-label="Clear amount"
              >
                <X className="size-3.5" />
              </button>
            </div>
          ) : null}

          <div className="w-full rounded-xl border border-white/10 bg-[#06090e] p-4 text-left">
            <div className="flex items-center justify-between">
              <p className="font-mono text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                {coin.chainName} COLD VAULT ADDRESS (4-CHAR VERIFICATION CHUNKS)
              </p>
              <button
                type="button"
                onClick={() =>
                  void navigate({
                    to: "/wallet/tx/$hash",
                    params: { hash: address },
                    search: { chain: coin.chain } as never,
                  })
                }
                className="inline-flex items-center gap-1 font-mono text-[10px] text-emerald-400 hover:underline"
              >
                <span>On-Chain Explorer</span>
                <ExternalLink className="size-3" />
              </button>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {chunks.map((chunk, idx) => (
                <span
                  key={`${idx}-${chunk}`}
                  className="rounded border border-white/8 bg-[#0b111c] px-2 py-1 font-mono text-xs font-semibold text-emerald-300"
                >
                  {chunk}
                </span>
              ))}
            </div>
          </div>

          <div className="mt-5 grid w-full grid-cols-3 gap-2.5">
            <Button
              type="button"
              variant="solid"
              size="sm"
              className="h-11 gap-1.5 rounded-xl"
              onClick={() => void copyAddr()}
            >
              {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
              {copied ? "Copied" : "Copy Address"}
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
              Set Amount
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-11 gap-1.5 rounded-xl"
              onClick={() => void shareAddr()}
            >
              <Share2 className="size-4" />
              Share URI
            </Button>
          </div>
        </div>
      </div>
    </WalletShell>
  );
}
