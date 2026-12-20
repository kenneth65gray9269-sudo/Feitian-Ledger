import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Check, Copy, ExternalLink, Share2, X } from "lucide-react";
import { ExplorerSheet } from "@/components/explorer-sheet";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useMarketMap } from "@/hooks/use-markets";
import { COIN_BY_ID, getCoin, getFeeCoin, getTokenSpec, usdPrice } from "@/lib/coins";
import { adminProof, hasAdminProof } from "@/lib/admin-proof";
import { getActiveHardwareKey } from "@/lib/device-lock";
import { deriveTxChainMeta } from "@/lib/explorer";
import { formatAmount, formatUsdFull, shortAddress } from "@/lib/format";
import { holdingAmount, useWallet, type Transaction } from "@/lib/store";
import { applyServerWalletSnapshot } from "@/lib/cloud-sync";
import { mutatePendingTransferFn } from "@/lib/transfer";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

function explorerBrandForChain(chain: string): string {
  switch (chain) {
    case "btc":
      return "mempool.space";
    case "trc20":
    case "trx":
      return "TRONSCAN";
    case "eth":
      return "Etherscan";
    case "bnb":
      return "BscScan";
    case "sol":
      return "Solscan";
    case "xrp":
      return "XRPSCAN";
    case "ltc":
      return "litecoinspace.org";
    case "doge":
      return "Dogechain";
    case "ada":
      return "Cardanoscan";
    case "avax":
      return "Snowtrace";
    case "pol":
      return "PolygonScan";
    case "ton":
      return "Tonviewer";
    case "dot":
      return "Subscan";
    case "atom":
      return "Mintscan";
    case "near":
      return "NearBlocks";
    case "sui":
      return "Suiscan";
    default:
      return "Block Explorer";
  }
}

export function TransactionDetailSheet({
  tx,
  open,
  onOpenChange,
}: {
  tx: Transaction | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  const markets = useMarketMap();
  const addresses = useWallet((s) => s.addresses);
  const holdings = useWallet((s) => s.holdings);
  const accountEmail = useWallet((s) => s.accountEmail);
  const accountToken = useWallet((s) => s.accountToken);
  const activeKey = getActiveHardwareKey();
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [explorerOpen, setExplorerOpen] = useState(false);
  const [explorerInitialAddress, setExplorerInitialAddress] = useState<string | undefined>(undefined);
  const [mutatingRbf, setMutatingRbf] = useState<"" | "speed_up" | "cancel">("");

  if (!tx) return null;

  const coin = COIN_BY_ID[tx.coinId] ?? getCoin(tx.symbol);
  const walletChainAddr = coin ? addresses[coin.chain] : "";
  const walletChainBal = coin ? holdingAmount(holdings, coin.id) : 0;
  const tokenSpec = coin ? getTokenSpec(coin) : undefined;
  const effectiveFeeSymbol = tx.feeSymbol || (coin ? getFeeCoin(coin).symbol : tx.symbol);
  const feeCoin = getCoin(effectiveFeeSymbol);
  const positive = tx.type === "receive" || tx.type === "buy";
  const isEnergyRental = tx.note === "Energy Rental";
  const feePx = feeCoin ? usdPrice(feeCoin.id, markets[feeCoin.id]?.price) : 0;
  const feeUsd = tx.fee === 0 ? 0 : effectiveFeeSymbol === "USD" ? tx.fee : tx.fee * feePx;
  const liveCoinPx = coin ? usdPrice(coin.id, markets[coin.id]?.price) : 0;
  const displayUsd = tx.usdValue > 0 ? tx.usdValue : tx.amount * liveCoinPx;

  const title = isEnergyRental
    ? "Energy Rental"
    : tx.type === "send"
      ? `Sent ${tx.symbol}`
      : tx.type === "receive"
        ? `Received ${tx.symbol}`
        : tx.type === "swap"
          ? `Swap ${tx.symbol} → ${tx.toSymbol ?? ""}`
          : `Buy ${tx.symbol}`;

  async function copyValue(key: string, value: string) {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      toast.success("Copied to clipboard");
      setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      toast.error("Clipboard unavailable");
    }
  }

  const fullDate = new Date(tx.timestamp).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

  const counterparty = tx.type === "receive" ? tx.fromAddress : tx.toAddress;
  const senderAddr = tx.fromAddress || (tx.type === "send" || tx.type === "swap" ? walletChainAddr : "");
  const recipientAddr = tx.toAddress || (tx.type === "receive" || tx.type === "buy" ? walletChainAddr : "");
  const chainKey = coin?.chain ?? "btc";
  const explorerBrand = explorerBrandForChain(chainKey);
  const chainMeta = deriveTxChainMeta(tx.hash || tx.id || "0x0", tx.timestamp, chainKey, tx.status);
  const blockLabel =
    chainKey === "sol"
      ? "Slot Height"
      : chainKey === "xrp"
        ? "Ledger Index"
        : chainKey === "sui"
          ? "Checkpoint"
          : "Block Height";
  const resourceTelemetry =
    chainKey === "btc" || chainKey === "ltc" || chainKey === "doge" || chainKey === "ada"
      ? `${chainMeta.vsize ?? 141} vB · ${chainMeta.weight ?? 564} WU (SegWit UTXO)`
      : chainKey === "trc20" || chainKey === "trx"
        ? `${chainMeta.bandwidth.toLocaleString()} Bandwidth · ${chainMeta.energy.toLocaleString()} Energy`
        : chainKey === "sol"
          ? `${chainMeta.gasUsed.toLocaleString()} / ${chainMeta.gasLimit.toLocaleString()} Compute Units`
          : chainKey === "xrp"
            ? `12 drops burned · Sequence #${chainMeta.nonce}`
            : `${chainMeta.gasUsed.toLocaleString()} / ${chainMeta.gasLimit.toLocaleString()} Gas`;
  const networkName = tx.network || coin?.chainName || "Mainnet";
  const standardBadge = tx.tokenStandard || tokenSpec?.badge || "";
  const contractAddr = tx.contractAddress || tokenSpec?.contractAddress;
  const methodLabel = tx.txMethod || tokenSpec?.txMethod;
  const gasBreakdown = tx.feeBreakdown || tokenSpec?.gasModel;
  const feeUsdFormatted =
    feeUsd > 0 && feeUsd < 0.01
      ? `$${feeUsd.toFixed(4)}`
      : formatUsdFull(feeUsd);

  return (
    <>
      <ExplorerSheet
        tx={tx}
        initialAddress={explorerInitialAddress}
        open={explorerOpen}
        onOpenChange={(next) => {
          setExplorerOpen(next);
          if (!next) setExplorerInitialAddress(undefined);
        }}
      />
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto rounded-3xl border border-white/10 bg-[#0b111c] p-0 text-white sm:max-w-md [&>button]:hidden">
          <div className="flex items-center justify-between px-5 pt-5 pb-2">
            <button
              type="button"
              onClick={() => void copyValue("share", tx.hash || counterparty || "")}
              className="flex size-9 items-center justify-center rounded-full text-zinc-400 hover:bg-white/5 hover:text-white"
              aria-label="Share"
            >
              <Share2 className="size-4" />
            </button>
            <DialogTitle className="font-display text-base font-bold text-white">
              {title}
            </DialogTitle>
            <DialogDescription className="sr-only">
              Transaction receipt and block explorer details
            </DialogDescription>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="flex size-9 items-center justify-center rounded-full text-zinc-400 hover:bg-white/5 hover:text-white"
              aria-label="Close"
            >
              <X className="size-5" />
            </button>
          </div>

          <div className="px-6 pt-2 pb-4 text-center">
            <p className="font-display text-3xl font-bold tracking-tight text-white tabular">
              ≈ {formatUsdFull(displayUsd)}
            </p>
            <p
              className={cn(
                "mt-1 font-mono text-sm font-medium tabular",
                positive ? "text-[#05d18c]" : "text-zinc-400",
              )}
            >
              {positive ? "+" : "-"}
              {formatAmount(tx.amount, 8)} {tx.symbol}
            </p>
            {tx.type === "swap" && tx.toAmount && tx.toSymbol ? (
              <p className="mt-1 font-mono text-xs font-semibold text-[#05d18c] tabular">
                Credited: +{formatAmount(tx.toAmount, 8)} {tx.toSymbol}
              </p>
            ) : null}
          </div>

          <div className="space-y-4 px-5 pb-6 text-sm">
            <div className="space-y-3.5 rounded-2xl border border-white/8 bg-[#0f1623] p-4">
              {tx.hash ? (
                <div className="flex items-start justify-between gap-3">
                  <span className="shrink-0 text-zinc-400">Tx Hash ID</span>
                  <button
                    type="button"
                    onClick={() => void copyValue("hash", tx.hash)}
                    className="inline-flex items-center gap-1 text-right font-mono text-xs text-[#05d18c] hover:underline"
                  >
                    <span>{shortAddress(tx.hash, 10, 8)}</span>
                    {copiedKey === "hash" ? <Check className="size-3.5 text-[#05d18c]" /> : <Copy className="size-3" />}
                  </button>
                </div>
              ) : null}

              <div className="flex items-center justify-between gap-3">
                <span className="text-zinc-400">Hardware Vault</span>
                <span className="font-medium text-white">
                  {activeKey?.keyLabel || "BioPass K49"} ({formatAmount(walletChainBal, 6)} {coin?.symbol ?? tx.symbol})
                </span>
              </div>

              {walletChainAddr ? (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-zinc-400">Vault address</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setExplorerInitialAddress(walletChainAddr);
                        setExplorerOpen(true);
                      }}
                      className="font-mono text-xs text-[#05d18c] underline decoration-[#05d18c]/40 underline-offset-4 hover:text-white"
                      title="Inspect full historical ledger of this wallet address"
                    >
                      {shortAddress(walletChainAddr, 8, 6)}
                    </button>
                    <button
                      type="button"
                      onClick={() => void copyValue("myAddr", walletChainAddr)}
                      className="inline-flex items-center text-zinc-300 hover:text-white"
                    >
                      {copiedKey === "myAddr" ? <Check className="size-3.5 text-[#05d18c]" /> : <Copy className="size-3" />}
                    </button>
                  </div>
                </div>
              ) : null}

              <div className="flex items-center justify-between gap-3">
                <span className="text-zinc-400">Date</span>
                <span className="font-medium text-white tabular">{fullDate}</span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-zinc-400">Status</span>
                <span
                  className={cn(
                    "font-semibold",
                    tx.status === "confirmed"
                      ? "text-[#05d18c]"
                      : tx.status === "pending"
                        ? "text-amber-400"
                        : "text-red-400",
                  )}
                >
                  {tx.status === "confirmed"
                    ? `Completed (${chainMeta.confirmations} Confirmations)`
                    : tx.status === "pending"
                      ? "Pending (In Mempool)"
                      : "Failed"}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-zinc-400">{blockLabel}</span>
                <span className="font-mono text-xs font-semibold text-white tabular">
                  {chainMeta.blockNumber ? `#${chainMeta.blockNumber.toLocaleString()}` : "Mempool Queue"}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-zinc-400">Network</span>
                <div className="flex items-center gap-1.5">
                  <span className="font-medium text-white">{networkName}</span>
                  {standardBadge ? (
                    <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-zinc-300">
                      {standardBadge}
                    </span>
                  ) : null}
                </div>
              </div>

              {senderAddr ? (
                <div className="flex items-start justify-between gap-4">
                  <span className="shrink-0 text-zinc-400">Sender (From)</span>
                  <div className="flex flex-col items-end gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setExplorerInitialAddress(senderAddr);
                        setExplorerOpen(true);
                      }}
                      className="max-w-[15rem] text-right font-mono text-xs leading-relaxed break-all text-[#05d18c] underline decoration-[#05d18c]/40 underline-offset-4 hover:text-white"
                      title="Click to inspect full historical ledger of this address"
                    >
                      {senderAddr}
                    </button>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setExplorerInitialAddress(senderAddr);
                          setExplorerOpen(true);
                        }}
                        className="rounded bg-[#05d18c]/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#05d18c] hover:bg-[#05d18c]/25"
                      >
                        Inspect Address →
                      </button>
                      <button
                        type="button"
                        onClick={() => void copyValue("fromAddr", senderAddr)}
                        className="inline-flex items-center gap-1 font-mono text-[10px] text-zinc-400 hover:text-white"
                      >
                        {copiedKey === "fromAddr" ? <Check className="size-3 text-[#05d18c]" /> : <Copy className="size-3" />}
                        <span>Copy</span>
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}

              {recipientAddr ? (
                <div className="flex items-start justify-between gap-4">
                  <span className="shrink-0 text-zinc-400">Recipient (To)</span>
                  <div className="flex flex-col items-end gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setExplorerInitialAddress(recipientAddr);
                        setExplorerOpen(true);
                      }}
                      className="max-w-[15rem] text-right font-mono text-xs leading-relaxed break-all text-[#05d18c] underline decoration-[#05d18c]/40 underline-offset-4 hover:text-white"
                      title="Click to inspect full historical ledger of this address"
                    >
                      {recipientAddr}
                    </button>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setExplorerInitialAddress(recipientAddr);
                          setExplorerOpen(true);
                        }}
                        className="rounded bg-[#05d18c]/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#05d18c] hover:bg-[#05d18c]/25"
                      >
                        Inspect Address →
                      </button>
                      <button
                        type="button"
                        onClick={() => void copyValue("toAddr", recipientAddr)}
                        className="inline-flex items-center gap-1 font-mono text-[10px] text-zinc-400 hover:text-white"
                      >
                        {copiedKey === "toAddr" ? <Check className="size-3 text-[#05d18c]" /> : <Copy className="size-3" />}
                        <span>Copy</span>
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}

              <div className="flex items-center justify-between gap-3">
                <span className="text-zinc-400">Execution Telemetry</span>
                <span className="font-mono text-[11px] text-zinc-200">{resourceTelemetry}</span>
              </div>

              {contractAddr ? (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-zinc-400">Token contract</span>
                  <button
                    type="button"
                    onClick={() => void copyValue("contract", contractAddr)}
                    className="font-mono text-xs text-zinc-300 hover:text-white"
                  >
                    {shortAddress(contractAddr, 8, 6)}
                    {copiedKey === "contract" ? (
                      <Check className="ms-1 inline size-3.5 text-[#05d18c]" />
                    ) : null}
                  </button>
                </div>
              ) : null}

              {methodLabel ? (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-zinc-400">Protocol call</span>
                  <span className="font-mono text-xs text-zinc-300">{methodLabel}</span>
                </div>
              ) : null}

              {tx.memo ? (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-zinc-400">Memo / Tag</span>
                  <span className="font-mono text-xs font-medium text-white">{tx.memo}</span>
                </div>
              ) : null}

              <div className="flex items-start justify-between gap-3 pt-1">
                <span className="text-zinc-400">Network fee</span>
                <div className="text-right tabular">
                  <p className="font-semibold text-white">
                    {formatAmount(tx.fee, 8)} {effectiveFeeSymbol}
                  </p>
                  <p className="text-xs text-zinc-400">≈ {feeUsdFormatted}</p>
                  {gasBreakdown ? (
                    <p className="mt-0.5 text-[11px] text-zinc-500">{gasBreakdown}</p>
                  ) : null}
                </div>
              </div>
            </div>

            {tx.status === "pending" && tx.type === "send" ? (
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={Boolean(mutatingRbf)}
                  onClick={async () => {
                    setMutatingRbf("speed_up");
                    try {
                      const res = await mutatePendingTransferFn({
                        data: {
                          email: accountEmail,
                          token: accountToken || (hasAdminProof() ? adminProof() : ""),
                          txHash: tx.hash || tx.id,
                          action: "speed_up",
                        },
                      });
                      if (res.ok) {
                        applyServerWalletSnapshot(res.wallet);
                        toast.success("Transaction accelerated via Replace-By-Fee (RBF) & confirmed!");
                        onOpenChange(false);
                      } else {
                        toast.error("Could not accelerate transaction.");
                      }
                    } catch {
                      toast.error("Could not accelerate transaction.");
                    } finally {
                      setMutatingRbf("");
                    }
                  }}
                  className="flex h-11 items-center justify-center rounded-2xl border border-amber-400/40 bg-amber-400/15 font-display text-xs font-bold text-amber-300 transition-colors hover:bg-amber-400/25 disabled:opacity-50"
                >
                  {mutatingRbf === "speed_up" ? "Accelerating…" : "⚡ Speed Up (RBF)"}
                </button>
                <button
                  type="button"
                  disabled={Boolean(mutatingRbf)}
                  onClick={async () => {
                    setMutatingRbf("cancel");
                    try {
                      const res = await mutatePendingTransferFn({
                        data: {
                          email: accountEmail,
                          token: accountToken || (hasAdminProof() ? adminProof() : ""),
                          txHash: tx.hash || tx.id,
                          action: "cancel",
                        },
                      });
                      if (res.ok) {
                        applyServerWalletSnapshot(res.wallet);
                        toast.success("Pending transaction cancelled & refunded to wallet!");
                        onOpenChange(false);
                      } else {
                        toast.error("Could not cancel transaction.");
                      }
                    } catch {
                      toast.error("Could not cancel transaction.");
                    } finally {
                      setMutatingRbf("");
                    }
                  }}
                  className="flex h-11 items-center justify-center rounded-2xl border border-red-400/40 bg-red-500/15 font-display text-xs font-bold text-red-300 transition-colors hover:bg-red-500/25 disabled:opacity-50"
                >
                  {mutatingRbf === "cancel" ? "Cancelling…" : "✕ Cancel (RBF)"}
                </button>
              </div>
            ) : null}

            {tx.hash ? (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    setExplorerInitialAddress(undefined);
                    setExplorerOpen(true);
                  }}
                  className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#05d18c] font-display text-sm font-bold text-[#04120a] transition-colors hover:bg-[#05d18c]/90"
                >
                  <span>Inspect Vault &amp; Tx in Quick Explorer</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onOpenChange(false);
                    void navigate({
                      to: "/wallet/tx/$hash",
                      params: { hash: tx.hash || tx.id },
                      search: { chain: chainKey } as never,
                    });
                  }}
                  className="flex h-11 w-full items-center justify-center gap-2 rounded-2xl border border-[#05d18c]/40 bg-[#05d18c]/12 font-display text-xs font-bold text-[#05d18c] transition-colors hover:bg-[#05d18c]/20"
                >
                  <span>Open in {explorerBrand} ({coin?.chainName ?? tx.symbol} Explorer)</span>
                  <ExternalLink className="size-3.5" />
                </button>
              </div>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
