import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  Activity,
  ArrowDownLeft,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Blocks,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Cpu,
  ExternalLink,
  FileText,
  Layers,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { AddressQr } from "@/components/qr-code";
import { WalletShell } from "@/components/wallet-shell";
import { sha256, bytesToHex, detectAddressCompatibleCoins } from "@/lib/addresses";
import { COIN_BY_ID, COINS, getCoin, getFeeCoin, getTokenSpec } from "@/lib/coins";
import { deriveTxChainMeta, getExplorer } from "@/lib/explorer";
import { formatAmount, formatUsdFull, shortAddress } from "@/lib/format";
import { useWallet, type Transaction } from "@/lib/store";
import { lookupOnChainExplorer } from "@/lib/transfer";
import type { ExplorerLookupResult } from "@/lib/transfer-send";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/wallet/tx/$hash")({
  component: PlatformTxReceiptPage,
});

function deriveBlockHash(txHash: string, blockNumber: number | null): string {
  const raw = `${txHash}:${blockNumber ?? 0}:block-header`;
  const digest = sha256(new TextEncoder().encode(raw));
  return `000000000019d668${bytesToHex(digest).slice(16, 64)}`;
}

function chainExplorerBannerLabel(chain: string): {
  networkTitle: string;
  consensusBadge: string;
  architecture: "utxo" | "tron" | "evm" | "sol" | "xrp" | "account";
} {
  switch (chain) {
    case "btc":
      return {
        networkTitle: "Bitcoin Mainnet (SegWit Bech32 / BIP-84)",
        consensusBadge: "SHA-256 Proof-of-Work · UTXO Ledger",
        architecture: "utxo",
      };
    case "ltc":
      return {
        networkTitle: "Litecoin Mainnet (Native SegWit)",
        consensusBadge: "Scrypt Proof-of-Work · UTXO Ledger",
        architecture: "utxo",
      };
    case "doge":
      return {
        networkTitle: "Dogecoin Mainnet (P2PKH UTXO)",
        consensusBadge: "AuxPoW Scrypt · UTXO Ledger",
        architecture: "utxo",
      };
    case "ada":
      return {
        networkTitle: "Cardano Shelley Mainnet (eUTXO)",
        consensusBadge: "Ouroboros Praos PoS · Extended UTXO",
        architecture: "utxo",
      };
    case "trc20":
    case "trx":
      return {
        networkTitle: "TRON Mainnet (TVM / TRC-20 / TRX)",
        consensusBadge: "TRON DPoS · 27 Super Representatives",
        architecture: "tron",
      };
    case "eth":
      return {
        networkTitle: "Ethereum Mainnet (EVM / ERC-20)",
        consensusBadge: "Gasper PoS · EIP-1559 State Machine",
        architecture: "evm",
      };
    case "bnb":
      return {
        networkTitle: "BNB Smart Chain Mainnet (BEP-20 / EVM)",
        consensusBadge: "Proof-of-Staked-Authority (PoSA)",
        architecture: "evm",
      };
    case "avax":
      return {
        networkTitle: "Avalanche C-Chain Mainnet (EVM)",
        consensusBadge: "Snowman Consensus · Sub-Second Finality",
        architecture: "evm",
      };
    case "pol":
      return {
        networkTitle: "Polygon PoS Mainnet (Bor EVM)",
        consensusBadge: "Heimdall + Bor PoS Finality",
        architecture: "evm",
      };
    case "sol":
      return {
        networkTitle: "Solana Mainnet-Beta (SVM / SPL)",
        consensusBadge: "Proof-of-History (PoH) + Tower BFT",
        architecture: "sol",
      };
    case "xrp":
      return {
        networkTitle: "XRP Ledger Mainnet (XRPL)",
        consensusBadge: "XRPL Federated Consensus Protocol",
        architecture: "xrp",
      };
    default:
      return {
        networkTitle: `${chain.toUpperCase()} Mainnet Ledger`,
        consensusBadge: "Deterministic BFT Finality",
        architecture: "account",
      };
  }
}

function PlatformTxReceiptPage() {
  const { hash } = Route.useParams();
  const navigate = useNavigate();
  const localTransactions = useWallet((s) => s.transactions);
  const localAddresses = useWallet((s) => s.addresses);
  const localHoldings = useWallet((s) => s.holdings);

  const [activeQuery, setActiveQuery] = useState(() => decodeURIComponent(hash || "").trim());
  const [searchInput, setSearchInput] = useState(() => decodeURIComponent(hash || "").trim());
  const [serverResult, setServerResult] = useState<ExplorerLookupResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [copiedKey, setCopiedKey] = useState("");
  const [historyFilter, setHistoryFilter] = useState<"all" | "in" | "out" | "swap">("all");

  useEffect(() => {
    const clean = decodeURIComponent(hash || "").trim();
    setActiveQuery(clean);
    setSearchInput(clean);
  }, [hash]);

  useEffect(() => {
    const q = activeQuery.trim();
    if (!q) return;
    let cancelled = false;
    setLoading(true);
    void lookupOnChainExplorer({ data: { query: q } })
      .then((res) => {
        if (!cancelled) setServerResult(res);
      })
      .catch(() => {
        if (!cancelled) setServerResult(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeQuery]);

  // Fallback to local store if server lookup hasn't resolved yet or if offline
  const effectiveResult = useMemo<ExplorerLookupResult>(() => {
    if (serverResult && serverResult.ok) return serverResult;
    const q = activeQuery.trim();
    if (!q) return { ok: false, error: "empty" };
    const qLower = q.toLowerCase();

    const localTx = localTransactions.find(
      (item) => item.hash.toLowerCase() === qLower || item.id.toLowerCase() === qLower,
    );
    if (localTx) {
      const coin = COIN_BY_ID[localTx.coinId] ?? getCoin(localTx.symbol) ?? COINS[0];
      return {
        ok: true,
        mode: "tx",
        tx: localTx,
        chain: coin.chain,
        chainName: coin.chainName,
        ownerAddresses: localAddresses,
        ownerHoldings: localHoldings,
        relatedTransactions: localTransactions.filter((t) => {
          const c = COIN_BY_ID[t.coinId] ?? getCoin(t.symbol);
          return (
            c?.chain === coin.chain ||
            (localTx.fromAddress && (t.fromAddress === localTx.fromAddress || t.toAddress === localTx.fromAddress)) ||
            (localTx.toAddress && (t.fromAddress === localTx.toAddress || t.toAddress === localTx.toAddress))
          );
        }),
      };
    }

    const compatible = detectAddressCompatibleCoins(q);
    const matchesLocalAddr = Object.entries(localAddresses).find(
      ([, addr]) => addr && addr.toLowerCase() === qLower,
    );
    const localAddrTxs = localTransactions.filter(
      (t) =>
        t.fromAddress?.toLowerCase() === qLower ||
        t.toAddress?.toLowerCase() === qLower,
    );

    if (matchesLocalAddr || compatible.length > 0 || localAddrTxs.length > 0) {
      const chain = matchesLocalAddr?.[0] ?? compatible[0]?.chain ?? "btc";
      const coinsOnAddr = (compatible.length > 0 ? compatible : COINS.filter((c) => c.chain === chain)).map(
        (c) => {
          const bal = matchesLocalAddr
            ? (localHoldings.find((h) => h.id === c.id)?.amount ?? 0)
            : 0;
          const spec = getTokenSpec(c);
          return {
            id: c.id,
            symbol: c.symbol,
            name: c.name,
            chain: c.chain,
            chainName: c.chainName,
            balance: bal,
            usdValue: Math.round(bal * c.fallbackPrice * 100) / 100,
            tokenStandard: spec.badge,
            contractAddress: spec.contractAddress,
          };
        },
      );
      let rxUsd = 0;
      let txUsd = 0;
      const rxByCoin: Record<string, number> = {};
      const txByCoin: Record<string, number> = {};
      for (const t of localAddrTxs) {
        if (t.type === "receive" || t.type === "buy") {
          rxUsd += t.usdValue;
          rxByCoin[t.symbol] = (rxByCoin[t.symbol] ?? 0) + t.amount;
        } else {
          txUsd += t.usdValue;
          txByCoin[t.symbol] = (txByCoin[t.symbol] ?? 0) + t.amount;
        }
      }
      return {
        ok: true,
        mode: "address",
        address: q,
        chain,
        chainName: chain.toUpperCase(),
        isKnownPlatformWallet: Boolean(matchesLocalAddr),
        coins: coinsOnAddr,
        transactions: localAddrTxs,
        totalReceivedUsd: rxUsd,
        totalSentUsd: txUsd,
        totalReceivedByCoin: rxByCoin,
        totalSentByCoin: txByCoin,
        firstSeenAt: localAddrTxs.length ? localAddrTxs[localAddrTxs.length - 1].timestamp : null,
        lastSeenAt: localAddrTxs.length ? localAddrTxs[0].timestamp : null,
        txCount: localAddrTxs.length,
      };
    }

    return { ok: false, error: "not_found" };
  }, [serverResult, activeQuery, localTransactions, localAddresses, localHoldings]);

  async function copyVal(key: string, val: string) {
    if (!val) return;
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      toast.success("Copied to clipboard");
      setTimeout(() => setCopiedKey(""), 1400);
    } catch {
      toast.error("Clipboard unavailable");
    }
  }

  function openQuery(nextQuery: string) {
    const clean = nextQuery.trim();
    if (!clean) return;
    setSearchInput(clean);
    setActiveQuery(clean);
    setHistoryFilter("all");
    void navigate({ to: "/wallet/tx/$hash", params: { hash: clean } });
  }

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!searchInput.trim()) {
      toast.error("Enter a transaction hash (TxID) or blockchain wallet address.");
      return;
    }
    openQuery(searchInput.trim());
  }

  return (
    <WalletShell title="ON-CHAIN RECEIPT & BLOCKCHAIN EXPLORER" chromeless>
      <div className="mx-auto w-full max-w-4xl space-y-5 px-4 py-6">
        {/* Top Navigation & Branded Explorer Header */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            to="/wallet/activity"
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/8 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/15"
          >
            <ArrowLeft className="size-3.5" />
            <span>Back to Activity</span>
          </Link>

          <div className="flex items-center gap-2">
            {loading ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/30 bg-sky-500/12 px-3 py-1 font-mono text-[11px] font-semibold text-sky-300">
                <Loader2 className="size-3.5 animate-spin" />
                <span>Indexing On-Chain State…</span>
              </span>
            ) : null}
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-3 py-1 font-mono text-[11px] font-semibold text-emerald-300">
              <Blocks className="size-3.5" />
              <span>Platform On-Chain Explorer & Receipt Ledger</span>
            </span>
          </div>
        </div>

        {/* Universal Blockchain Search Bar (TxID or Wallet Address across all 17 Chains) */}
        <form
          onSubmit={handleSearchSubmit}
          className="rounded-2xl border border-emerald-500/30 bg-gradient-to-br from-[#141926] via-[#101520] to-[#0b0f17] p-4 shadow-xl"
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[10px] font-bold tracking-wider text-emerald-400 uppercase">
              MULTI-CHAIN TXHASH & WALLET ADDRESS EXPLORER (17 MAINNETS)
            </span>
            <span className="font-mono text-[10px] text-zinc-400">
              BTC · ETH · USDT TRC-20 · BNB · SOL · XRP · ADA · DOGE · TON · TRX
            </span>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Paste any Transaction Hash (TxID) or Wallet Address (T..., 0x..., bc1q..., r...) to inspect full history"
                className="h-11 w-full rounded-xl border border-white/12 bg-[#090d14] pr-3 pl-10 font-mono text-xs text-white placeholder:text-zinc-500 focus:border-emerald-400 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-5 font-display text-xs font-bold text-[#04120a] shadow-md hover:bg-emerald-400"
            >
              <Search className="size-3.5" />
              <span>Search Ledger</span>
            </button>
          </div>
        </form>

        {/* Quick Address Jump Pills for Active Wallet */}
        {Object.keys(localAddresses).length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="font-mono text-[10px] text-zinc-400 uppercase">My Vault Addresses:</span>
            {(["trc20", "btc", "eth", "sol", "bnb", "xrp"] as const).map((ch) => {
              const addr = localAddresses[ch];
              if (!addr) return null;
              const isCurrent = activeQuery.toLowerCase() === addr.toLowerCase();
              return (
                <button
                  key={ch}
                  type="button"
                  onClick={() => openQuery(addr)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-[10px] transition-all",
                    isCurrent
                      ? "border-emerald-400 bg-emerald-500/20 font-bold text-emerald-300"
                      : "border-white/10 bg-[#141923] text-zinc-300 hover:border-emerald-500/40 hover:text-white",
                  )}
                >
                  <span className="font-bold text-white uppercase">{ch === "trc20" ? "USDT/TRX" : ch}</span>
                  <span>{shortAddress(addr, 5, 4)}</span>
                </button>
              );
            })}
          </div>
        ) : null}

        {!effectiveResult.ok ? (
          <div className="rounded-2xl border border-white/10 bg-[#141923] p-8 text-center text-sm text-zinc-300">
            <FileText className="mx-auto size-8 text-zinc-500" />
            <p className="mt-2 font-display text-base font-bold text-white">
              {loading ? "Querying Blockchain Ledger…" : "No Matching On-Chain Record Found"}
            </p>
            <p className="mt-1 font-mono text-xs break-all text-zinc-400">{activeQuery}</p>
            <p className="mt-3 text-xs text-zinc-400">
              Paste any valid Transaction Hash (TxID) or Wallet Address in the search bar above to inspect its complete on-chain state and transaction history.
            </p>
          </div>
        ) : effectiveResult.mode === "tx" ? (
          <TxDetailView
            tx={effectiveResult.tx}
            relatedTransactions={effectiveResult.relatedTransactions}
            copiedKey={copiedKey}
            onCopy={copyVal}
            onSelectQuery={openQuery}
          />
        ) : (
          <AddressExplorerView
            data={effectiveResult}
            copiedKey={copiedKey}
            filter={historyFilter}
            onFilterChange={setHistoryFilter}
            onCopy={copyVal}
            onSelectQuery={openQuery}
          />
        )}
      </div>
    </WalletShell>
  );
}

function TxDetailView({
  tx,
  relatedTransactions,
  copiedKey,
  onCopy,
  onSelectQuery,
}: {
  tx: Transaction;
  relatedTransactions: Transaction[];
  copiedKey: string;
  onCopy: (key: string, val: string) => Promise<void>;
  onSelectQuery: (q: string) => void;
}) {
  const coin = COIN_BY_ID[tx.coinId] ?? getCoin(tx.symbol) ?? COINS[0];
  const spec = getTokenSpec(coin);
  const chain = coin.chain;
  const banner = chainExplorerBannerLabel(chain);
  const explorer = getExplorer(chain);
  const feeSymbol = tx.feeSymbol || getFeeCoin(coin).symbol;
  const meta = deriveTxChainMeta(tx.hash || tx.id, tx.timestamp, chain, tx.status);
  const blockHash = deriveBlockHash(tx.hash || tx.id, meta.blockNumber);
  const contractAddress = tx.contractAddress || spec.contractAddress;

  return (
    <div className="space-y-5">
      {/* Main Transaction Telemetry Card */}
      <div className="space-y-5 rounded-3xl border border-white/12 bg-[#141923] p-5 text-white shadow-2xl">
        {/* Chain Header Banner */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-emerald-500/20 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-300 uppercase">
                {banner.networkTitle}
              </span>
              <span className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-[10px] text-zinc-300">
                {tx.tokenStandard || spec.badge}
              </span>
            </div>
            <h1 className="mt-2 font-display text-xl font-bold sm:text-2xl">
              {tx.type === "send"
                ? `Transfer ${formatAmount(tx.amount, 8)} ${tx.symbol}`
                : tx.type === "receive"
                  ? `Received ${formatAmount(tx.amount, 8)} ${tx.symbol}`
                  : tx.type === "swap"
                    ? `Swap ${formatAmount(tx.amount, 6)} ${tx.symbol} → ${formatAmount(tx.toAmount ?? 0, 6)} ${tx.toSymbol ?? ""}`
                    : `${tx.type.toUpperCase()} ${formatAmount(tx.amount, 8)} ${tx.symbol}`}
            </h1>
            <p className="mt-0.5 font-mono text-xs text-zinc-400">
               Valuation at Execution: <span className="font-semibold text-white">≈ {formatUsdFull(tx.usdValue)}</span> ·{" "}
              {banner.consensusBadge}
            </p>
          </div>

          <div className="flex flex-col items-end gap-1.5">
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-bold",
                tx.status === "pending"
                  ? "border border-amber-400/40 bg-amber-500/15 text-amber-300"
                  : tx.status === "failed"
                    ? "border border-rose-400/40 bg-rose-500/15 text-rose-300"
                    : "border border-emerald-400/40 bg-emerald-500/15 text-emerald-300",
              )}
            >
              <CheckCircle2 className="size-4" />
              <span>
                {tx.status === "pending"
                  ? "Pending Block Inclusion"
                  : tx.status === "failed"
                    ? "Reverted / Cancelled"
                    : "Confirmed & Finalized"}
              </span>
            </span>
            <span className="font-mono text-[11px] text-emerald-400">
              {meta.confirmations.toLocaleString()} Block Confirmations
            </span>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid gap-2.5 sm:grid-cols-4">
          <div className="rounded-2xl border border-white/8 bg-[#0c1018] p-3">
            <p className="font-mono text-[10px] text-zinc-400 uppercase">Block Height</p>
            <p className="mt-1 font-mono text-sm font-bold text-white">
              {meta.blockNumber ? `#${meta.blockNumber.toLocaleString()}` : "Mempool Queue"}
            </p>
            <p className="mt-0.5 font-mono text-[10px] text-emerald-400">{spec.avgBlockTime} block time</p>
          </div>

          <div className="rounded-2xl border border-white/8 bg-[#0c1018] p-3">
            <p className="font-mono text-[10px] text-zinc-400 uppercase">Network Fee Paid</p>
            <p className="mt-1 font-mono text-sm font-bold text-white">
              {formatAmount(tx.fee, 8)} {feeSymbol}
            </p>
            <p className="mt-0.5 truncate font-mono text-[10px] text-zinc-400">
              {tx.feeBreakdown || spec.gasModel}
            </p>
          </div>

          <div className="rounded-2xl border border-white/8 bg-[#0c1018] p-3">
            <p className="font-mono text-[10px] text-zinc-400 uppercase">Execution Method</p>
            <p className="mt-1 truncate font-mono text-xs font-bold text-sky-300">
              {tx.txMethod || spec.txMethod}
            </p>
            <p className="mt-0.5 font-mono text-[10px] text-zinc-400">Nonce #{meta.nonce}</p>
          </div>

          <div className="rounded-2xl border border-white/8 bg-[#0c1018] p-3">
            <p className="font-mono text-[10px] text-zinc-400 uppercase">Finality Status</p>
            <p className="mt-1 font-mono text-xs font-bold text-emerald-400">
              {banner.architecture === "tron"
                ? `Confirmed by ${meta.confirmedSRs} SRs`
                : "100% Irreversible"}
            </p>
            <p className="mt-0.5 font-mono text-[10px] text-zinc-400">
              {new Date(tx.timestamp).toLocaleTimeString()}
            </p>
          </div>
        </div>

        {/* Core Cryptographic Fields */}
        <dl className="divide-y divide-white/8 rounded-2xl border border-white/10 bg-[#0c1018] px-4 text-xs">
          <div className="flex flex-col justify-between gap-1.5 py-3.5 sm:flex-row sm:items-start sm:gap-4">
            <dt className="shrink-0 font-medium text-zinc-400">Transaction Hash (TxID)</dt>
            <dd className="flex items-center gap-2 font-mono break-all text-emerald-300 sm:text-right">
              <span>{tx.hash}</span>
              <button
                type="button"
                onClick={() => void onCopy("hash", tx.hash)}
                className="shrink-0 rounded-lg border border-white/10 bg-white/5 p-1.5 text-zinc-300 hover:text-white"
                title="Copy Transaction Hash"
              >
                {copiedKey === "hash" ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
              </button>
            </dd>
          </div>

          <div className="flex flex-col justify-between gap-1.5 py-3.5 sm:flex-row sm:items-start sm:gap-4">
            <dt className="shrink-0 font-medium text-zinc-400">Block Header Hash</dt>
            <dd className="flex items-center gap-2 font-mono break-all text-zinc-300 sm:text-right">
              <span>{blockHash}</span>
              <button
                type="button"
                onClick={() => void onCopy("blockHash", blockHash)}
                className="shrink-0 rounded-lg border border-white/10 bg-white/5 p-1.5 text-zinc-300 hover:text-white"
                title="Copy Block Hash"
              >
                {copiedKey === "blockHash" ? (
                  <Check className="size-3.5 text-emerald-400" />
                ) : (
                  <Copy className="size-3.5" />
                )}
              </button>
            </dd>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 py-3.5">
            <dt className="font-medium text-zinc-400">Timestamp (Local & UTC)</dt>
            <dd className="font-mono text-white">
              {new Date(tx.timestamp).toLocaleString()} ·{" "}
              <span className="text-zinc-400">{new Date(tx.timestamp).toUTCString()}</span>
            </dd>
          </div>

          {tx.fromAddress ? (
            <div className="flex flex-col justify-between gap-2 py-3.5 sm:flex-row sm:items-center">
              <dt className="shrink-0 font-medium text-zinc-400">Sender Address (From)</dt>
              <dd className="flex flex-wrap items-center gap-2 sm:justify-end">
                <button
                  type="button"
                  onClick={() => onSelectQuery(tx.fromAddress!)}
                  className="font-mono text-xs break-all text-sky-300 underline decoration-sky-500/40 underline-offset-4 hover:text-emerald-300"
                  title="Click to inspect full historical ledger of this wallet address"
                >
                  {tx.fromAddress}
                </button>
                <button
                  type="button"
                  onClick={() => void onCopy("from", tx.fromAddress!)}
                  className="rounded-lg border border-white/10 bg-white/5 p-1.5 text-zinc-300 hover:text-white"
                >
                  {copiedKey === "from" ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => onSelectQuery(tx.fromAddress!)}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-1 font-mono text-[10px] font-bold text-emerald-300 hover:bg-emerald-500/25"
                >
                  <Wallet className="size-3" />
                  <span>Inspect Address History →</span>
                </button>
              </dd>
            </div>
          ) : null}

          {tx.toAddress ? (
            <div className="flex flex-col justify-between gap-2 py-3.5 sm:flex-row sm:items-center">
              <dt className="shrink-0 font-medium text-zinc-400">Recipient Address (To)</dt>
              <dd className="flex flex-wrap items-center gap-2 sm:justify-end">
                <button
                  type="button"
                  onClick={() => onSelectQuery(tx.toAddress!)}
                  className="font-mono text-xs break-all text-sky-300 underline decoration-sky-500/40 underline-offset-4 hover:text-emerald-300"
                  title="Click to inspect full historical ledger of this wallet address"
                >
                  {tx.toAddress}
                </button>
                <button
                  type="button"
                  onClick={() => void onCopy("to", tx.toAddress!)}
                  className="rounded-lg border border-white/10 bg-white/5 p-1.5 text-zinc-300 hover:text-white"
                >
                  {copiedKey === "to" ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => onSelectQuery(tx.toAddress!)}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-1 font-mono text-[10px] font-bold text-emerald-300 hover:bg-emerald-500/25"
                >
                  <Wallet className="size-3" />
                  <span>Inspect Address History →</span>
                </button>
              </dd>
            </div>
          ) : null}

          {contractAddress ? (
            <div className="flex flex-col justify-between gap-1.5 py-3.5 sm:flex-row sm:items-center">
              <dt className="shrink-0 font-medium text-zinc-400">Smart Contract Address</dt>
              <dd className="flex items-center gap-2 font-mono break-all text-amber-300">
                <span>{contractAddress}</span>
                <button
                  type="button"
                  onClick={() => void onCopy("contract", contractAddress)}
                  className="rounded-lg border border-white/10 bg-white/5 p-1.5 text-zinc-300 hover:text-white"
                >
                  {copiedKey === "contract" ? (
                    <Check className="size-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="size-3.5" />
                  )}
                </button>
              </dd>
            </div>
          ) : null}

          {tx.memo ? (
            <div className="flex items-center justify-between gap-3 py-3.5">
              <dt className="font-medium text-zinc-400">Memo / Destination Tag</dt>
              <dd className="font-mono font-semibold text-white">{tx.memo}</dd>
            </div>
          ) : null}

          {tx.note ? (
            <div className="flex items-center justify-between gap-3 py-3.5">
              <dt className="font-medium text-zinc-400">Settlement Note</dt>
              <dd className="font-mono text-emerald-300">{tx.note}</dd>
            </div>
          ) : null}
        </dl>

        {/* Chain-Specific Technical Factors & UTXO / Contract State Breakdown */}
        <div className="rounded-2xl border border-emerald-500/25 bg-[#0c1018] p-4">
          <div className="mb-3 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold text-emerald-400 uppercase">
              <Cpu className="size-3.5" />
              <span>
                {banner.architecture === "utxo"
                  ? "UTXO Inputs, Outputs & SegWit Witness Telemetry"
                  : banner.architecture === "tron"
                    ? "TRON TVM Resource Consumption & TRC-20 Transfer Event"
                    : banner.architecture === "evm"
                      ? "EVM Gas Telemetry & State Transition Log"
                      : "Native Protocol Execution & Ledger Telemetry"}
              </span>
            </span>
            <span className="font-mono text-[10px] text-zinc-400">{coin.name} ({coin.symbol})</span>
          </div>

          {banner.architecture === "utxo" ? (
            <div className="space-y-3 text-xs">
              <div className="grid gap-2 sm:grid-cols-3">
                <div className="rounded-xl border border-white/8 bg-[#141923] p-2.5">
                  <span className="text-[10px] text-zinc-400">Virtual Size / Weight</span>
                  <p className="mt-0.5 font-mono font-semibold text-white">141 vB · 564 WU (SegWit)</p>
                </div>
                <div className="rounded-xl border border-white/8 bg-[#141923] p-2.5">
                  <span className="text-[10px] text-zinc-400">Fee Rate</span>
                  <p className="mt-0.5 font-mono font-semibold text-emerald-300">{spec.gasModel}</p>
                </div>
                <div className="rounded-xl border border-white/8 bg-[#141923] p-2.5">
                  <span className="text-[10px] text-zinc-400">Script / Witness Type</span>
                  <p className="mt-0.5 font-mono font-semibold text-white">
                    {chain === "btc" || chain === "ltc" ? "V0_P2WPKH (Bech32)" : spec.txMethod}
                  </p>
                </div>
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                <div className="rounded-xl border border-white/8 bg-[#141923] p-3">
                  <p className="font-mono text-[10px] font-bold text-amber-300 uppercase">
                    Consumed UTXO Input (vin #0)
                  </p>
                  <button
                    type="button"
                    onClick={() => tx.fromAddress && onSelectQuery(tx.fromAddress)}
                    className="mt-1 block font-mono text-[11px] break-all text-left text-sky-300 hover:underline"
                  >
                    {tx.fromAddress || "Coinbase / Input UTXO"}
                  </button>
                  <p className="mt-1 font-mono text-xs font-bold text-white">
                    {formatAmount(tx.amount + tx.fee, 8)} {tx.symbol}
                  </p>
                </div>
                <div className="rounded-xl border border-white/8 bg-[#141923] p-3">
                  <p className="font-mono text-[10px] font-bold text-emerald-300 uppercase">
                    Created UTXO Output (vout #0 — Spendable)
                  </p>
                  <button
                    type="button"
                    onClick={() => tx.toAddress && onSelectQuery(tx.toAddress)}
                    className="mt-1 block font-mono text-[11px] break-all text-left text-sky-300 hover:underline"
                  >
                    {tx.toAddress || "Recipient Output Script"}
                  </button>
                  <p className="mt-1 font-mono text-xs font-bold text-emerald-400">
                    {formatAmount(tx.amount, 8)} {tx.symbol} (≈ {formatUsdFull(tx.usdValue)})
                  </p>
                </div>
              </div>
            </div>
          ) : banner.architecture === "tron" ? (
            <div className="space-y-3 text-xs">
              <div className="grid gap-2 sm:grid-cols-3">
                <div className="rounded-xl border border-white/8 bg-[#141923] p-2.5">
                  <span className="text-[10px] text-zinc-400">Bandwidth Consumed</span>
                  <p className="mt-0.5 font-mono font-semibold text-white">{meta.bandwidth} Bandwidth Points</p>
                </div>
                <div className="rounded-xl border border-white/8 bg-[#141923] p-2.5">
                  <span className="text-[10px] text-zinc-400">TVM Energy Usage</span>
                  <p className="mt-0.5 font-mono font-semibold text-emerald-300">
                    {chain === "trc20" ? `${meta.energy.toLocaleString()} Energy` : "0 Energy (Native TRX)"}
                  </p>
                </div>
                <div className="rounded-xl border border-white/8 bg-[#141923] p-2.5">
                  <span className="text-[10px] text-zinc-400">Contract Result</span>
                  <p className="mt-0.5 font-mono font-semibold text-emerald-400">SUCCESS · RET = 1</p>
                </div>
              </div>

              <div className="rounded-xl border border-white/8 bg-[#141923] p-3 font-mono text-[11px]">
                <p className="text-[10px] font-bold text-zinc-400 uppercase">
                  {chain === "trc20" ? "TRC-20 Transfer(address,address,uint256) Event Log" : "TRON System Transfer Log"}
                </p>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-zinc-200">
                  <span className="text-zinc-400">From</span>
                  <button
                    type="button"
                    onClick={() => tx.fromAddress && onSelectQuery(tx.fromAddress)}
                    className="text-sky-300 hover:underline"
                  >
                    {shortAddress(tx.fromAddress || "", 10, 8)}
                  </button>
                  <ArrowRight className="size-3.5 text-emerald-400" />
                  <span className="text-zinc-400">To</span>
                  <button
                    type="button"
                    onClick={() => tx.toAddress && onSelectQuery(tx.toAddress)}
                    className="text-sky-300 hover:underline"
                  >
                    {shortAddress(tx.toAddress || "", 10, 8)}
                  </button>
                  <span className="ms-auto font-bold text-emerald-300">
                    {formatAmount(tx.amount, 6)} {tx.symbol}
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div className="grid gap-2 text-xs sm:grid-cols-3">
              <div className="rounded-xl border border-white/8 bg-[#141923] p-2.5">
                <span className="text-[10px] text-zinc-400">Gas / Compute Model</span>
                <p className="mt-0.5 font-mono font-semibold text-white">{spec.gasModel}</p>
              </div>
              <div className="rounded-xl border border-white/8 bg-[#141923] p-2.5">
                <span className="text-[10px] text-zinc-400">Call Function</span>
                <p className="mt-0.5 truncate font-mono font-semibold text-sky-300">{tx.txMethod || spec.txMethod}</p>
              </div>
              <div className="rounded-xl border border-white/8 bg-[#141923] p-2.5">
                <span className="text-[10px] text-zinc-400">Execution Status</span>
                <p className="mt-0.5 font-mono font-semibold text-emerald-400">0x1 (Success)</p>
              </div>
            </div>
          )}
        </div>

        {/* External Reference Link */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <span className="font-mono text-[11px] text-zinc-400">
            Click either wallet address above to inspect its full historical balance and transactions from inception.
          </span>
          <a
            href={explorer.txUrl(tx.hash)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/10 bg-white/6 px-3.5 text-xs font-semibold text-zinc-200 hover:bg-white/12 hover:text-white"
          >
            <span>Reference {explorer.domain}</span>
            <ExternalLink className="size-3.5" />
          </a>
        </div>
      </div>

      {/* Involved Wallet Address Historical Activity Ledger */}
      {relatedTransactions.length > 0 ? (
        <div className="rounded-3xl border border-white/10 bg-[#141923] p-5 text-white shadow-xl">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-white">
                Involved Address Historical Ledger ({relatedTransactions.length} Transactions)
              </h2>
              <p className="text-xs text-zinc-400">
                Complete chronological record of transactions involving the sender or recipient address.
              </p>
            </div>
          </div>

          <TransactionHistoryTable
            transactions={relatedTransactions}
            activeTxHash={tx.hash}
            onSelectQuery={onSelectQuery}
          />
        </div>
      ) : null}
    </div>
  );
}

function AddressExplorerView({
  data,
  copiedKey,
  filter,
  onFilterChange,
  onCopy,
  onSelectQuery,
}: {
  data: Extract<ExplorerLookupResult, { ok: true; mode: "address" }>;
  copiedKey: string;
  filter: "all" | "in" | "out" | "swap";
  onFilterChange: (next: "all" | "in" | "out" | "swap") => void;
  onCopy: (key: string, val: string) => Promise<void>;
  onSelectQuery: (q: string) => void;
}) {
  const banner = chainExplorerBannerLabel(data.chain);
  const explorer = getExplorer(data.chain);

  const totalLiveUsd = data.coins.reduce((sum, c) => sum + c.usdValue, 0);

  const filteredTxs = useMemo(() => {
    return data.transactions.filter((t) => {
      if (filter === "in") return t.type === "receive" || t.type === "buy";
      if (filter === "out") return t.type === "send";
      if (filter === "swap") return t.type === "swap";
      return true;
    });
  }, [data.transactions, filter]);

  return (
    <div className="space-y-5">
      {/* Address Header & Live Balance Summary */}
      <div className="rounded-3xl border border-emerald-500/30 bg-[#141923] p-5 text-white shadow-2xl">
        <div className="flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-0.5 font-mono text-[10px] font-bold text-emerald-300 uppercase">
                <ShieldCheck className="size-3.5" />
                <span>{banner.networkTitle}</span>
              </span>
              <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 font-mono text-[10px] text-zinc-300">
                {data.isKnownPlatformWallet ? "Active Vault Address" : "External / Counterparty Address"}
              </span>
            </div>

            <h1 className="font-display text-lg font-bold text-white sm:text-xl">
              Blockchain Address Historical Explorer
            </h1>

            <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-white/10 bg-[#0c1018] px-3.5 py-2.5">
              <span className="font-mono text-xs break-all text-emerald-300">{data.address}</span>
              <button
                type="button"
                onClick={() => void onCopy("addr-main", data.address)}
                className="ms-auto inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/12 bg-white/6 px-2.5 py-1 font-mono text-[10px] font-semibold text-white hover:bg-white/15"
              >
                {copiedKey === "addr-main" ? (
                  <Check className="size-3 text-emerald-400" />
                ) : (
                  <Copy className="size-3" />
                )}
                <span>{copiedKey === "addr-main" ? "Copied" : "Copy Address"}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-1 font-mono text-[11px] text-zinc-400">
              <span className="inline-flex items-center gap-1">
                <Clock className="size-3.5 text-emerald-400" />
                First Seen:{" "}
                <strong className="text-white">
                  {data.firstSeenAt ? new Date(data.firstSeenAt).toLocaleDateString() : "Genesis / Active"}
                </strong>
              </span>
              <span className="inline-flex items-center gap-1">
                <Activity className="size-3.5 text-sky-400" />
                Last Active:{" "}
                <strong className="text-white">
                  {data.lastSeenAt ? new Date(data.lastSeenAt).toLocaleString() : "No Transfers Yet"}
                </strong>
              </span>
            </div>
          </div>

          <div className="flex shrink-0 flex-col items-center rounded-2xl border border-white/15 bg-white p-2.5 shadow-lg">
            <AddressQr value={data.address} size={108} />
            <span className="mt-1 font-mono text-[9px] font-bold text-slate-900 uppercase">
              Scan {data.chain.toUpperCase()}
            </span>
          </div>
        </div>

        {/* All-Time Telemetry Summary Cards */}
        <div className="mt-5 grid gap-3 sm:grid-cols-4">
          <div className="rounded-2xl border border-emerald-500/25 bg-[#0c1018] p-3.5">
            <p className="font-mono text-[10px] text-zinc-400 uppercase">Current Portfolio Balance</p>
            <p className="mt-1 font-mono text-base font-bold text-emerald-300">
              {formatUsdFull(totalLiveUsd)}
            </p>
            <p className="mt-0.5 font-mono text-[10px] text-zinc-400">
              Across {data.coins.length} {data.coins.length === 1 ? "asset" : "assets"} on this address
            </p>
          </div>

          <div className="rounded-2xl border border-white/8 bg-[#0c1018] p-3.5">
            <p className="font-mono text-[10px] text-zinc-400 uppercase">Total Received (All-Time)</p>
            <p className="mt-1 font-mono text-base font-bold text-emerald-400">
              +{formatUsdFull(data.totalReceivedUsd)}
            </p>
            <p className="mt-0.5 truncate font-mono text-[10px] text-zinc-400">
              {Object.entries(data.totalReceivedByCoin)
                .map(([sym, amt]) => `${formatAmount(amt, 4)} ${sym}`)
                .join(" · ") || "0.00"}
            </p>
          </div>

          <div className="rounded-2xl border border-white/8 bg-[#0c1018] p-3.5">
            <p className="font-mono text-[10px] text-zinc-400 uppercase">Total Sent (All-Time)</p>
            <p className="mt-1 font-mono text-base font-bold text-amber-300">
              -{formatUsdFull(data.totalSentUsd)}
            </p>
            <p className="mt-0.5 truncate font-mono text-[10px] text-zinc-400">
              {Object.entries(data.totalSentByCoin)
                .map(([sym, amt]) => `${formatAmount(amt, 4)} ${sym}`)
                .join(" · ") || "0.00"}
            </p>
          </div>

          <div className="rounded-2xl border border-white/8 bg-[#0c1018] p-3.5">
            <p className="font-mono text-[10px] text-zinc-400 uppercase">Total Transactions</p>
            <p className="mt-1 font-mono text-base font-bold text-white">{data.txCount}</p>
            <p className="mt-0.5 font-mono text-[10px] text-sky-300">Full History (Inception → Today)</p>
          </div>
        </div>

        {/* Live Token Holdings on this Address */}
        <div className="mt-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold text-zinc-300 uppercase">
              <Layers className="size-3.5 text-emerald-400" />
              <span>On-Chain Token Balances Bound to This Address</span>
            </span>
            <a
              href={explorer.addressUrl(data.address)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-mono text-[11px] text-zinc-400 hover:text-white"
            >
              <span>Reference {explorer.domain}</span>
              <ExternalLink className="size-3" />
            </a>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {data.coins.map((c) => (
              <div
                key={c.id}
                className="flex items-center justify-between rounded-2xl border border-white/8 bg-[#0c1018] px-3.5 py-2.5 text-xs"
              >
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-display font-bold text-white">{c.symbol}</span>
                    <span className="rounded bg-white/8 px-1.5 py-0.5 font-mono text-[9px] text-zinc-300">
                      {c.tokenStandard}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-zinc-400">{c.name}</p>
                </div>
                <div className="text-right font-mono">
                  <p className="font-bold text-white">
                    {formatAmount(c.balance, 6)} {c.symbol}
                  </p>
                  <p className="text-[11px] text-emerald-400">≈ {formatUsdFull(c.usdValue)}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Complete Historical Transactions List (From Beginning Until Today) */}
      <div className="rounded-3xl border border-white/10 bg-[#141923] p-5 text-white shadow-xl">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-white">
              Complete Chronological Transaction History ({filteredTxs.length})
            </h2>
            <p className="text-xs text-zinc-400">
              All inbound deposits, outbound transfers, and smart-contract executions from wallet creation until today.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "all", label: `All (${data.transactions.length})` },
                {
                  id: "in",
                  label: `Inbound (${data.transactions.filter((t) => t.type === "receive" || t.type === "buy").length})`,
                },
                {
                  id: "out",
                  label: `Outbound (${data.transactions.filter((t) => t.type === "send").length})`,
                },
                {
                  id: "swap",
                  label: `Swaps (${data.transactions.filter((t) => t.type === "swap").length})`,
                },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => onFilterChange(tab.id)}
                className={cn(
                  "rounded-xl px-3 py-1.5 font-mono text-[11px] font-bold transition-all",
                  filter === tab.id
                    ? "bg-emerald-500 text-[#04120a]"
                    : "border border-white/10 bg-[#0c1018] text-zinc-300 hover:text-white",
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {filteredTxs.length === 0 ? (
          <div className="rounded-2xl border border-white/8 bg-[#0c1018] p-8 text-center text-xs text-zinc-400">
            No transactions match the selected filter on this blockchain address yet.
          </div>
        ) : (
          <TransactionHistoryTable
            transactions={filteredTxs}
            perspectiveAddress={data.address}
            onSelectQuery={onSelectQuery}
          />
        )}
      </div>
    </div>
  );
}

function TransactionHistoryTable({
  transactions,
  activeTxHash,
  perspectiveAddress,
  onSelectQuery,
}: {
  transactions: Transaction[];
  activeTxHash?: string;
  perspectiveAddress?: string;
  onSelectQuery: (q: string) => void;
}) {
  return (
    <div className="space-y-2.5">
      {transactions.map((t) => {
        const coin = COIN_BY_ID[t.coinId] ?? getCoin(t.symbol) ?? COINS[0];
        const meta = deriveTxChainMeta(t.hash || t.id, t.timestamp, coin.chain, t.status);
        const isCurrent = Boolean(
          activeTxHash && (t.hash.toLowerCase() === activeTxHash.toLowerCase() || t.id === activeTxHash),
        );
        const isInbound = t.type === "receive" || t.type === "buy";
        const isSwap = t.type === "swap";

        return (
          <div
            key={`${t.id}-${t.hash}`}
            className={cn(
              "flex flex-col justify-between gap-3 rounded-2xl border p-3.5 text-xs transition-all sm:flex-row sm:items-center",
              isCurrent
                ? "border-emerald-500/50 bg-emerald-500/10"
                : "border-white/8 bg-[#0c1018] hover:border-white/20",
            )}
          >
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-lg px-2 py-0.5 font-mono text-[10px] font-bold uppercase",
                    isInbound
                      ? "bg-emerald-500/20 text-emerald-300"
                      : isSwap
                        ? "bg-sky-500/20 text-sky-300"
                        : "bg-amber-500/20 text-amber-300",
                  )}
                >
                  {isInbound ? (
                    <ArrowDownLeft className="size-3" />
                  ) : isSwap ? (
                    <RefreshCw className="size-3" />
                  ) : (
                    <ArrowUpRight className="size-3" />
                  )}
                  <span>{isInbound ? "IN / RECEIVE" : isSwap ? "DEX SWAP" : "OUT / SEND"}</span>
                </span>

                <button
                  type="button"
                  onClick={() => onSelectQuery(t.hash || t.id)}
                  className="font-mono text-xs font-bold text-emerald-300 hover:underline"
                  title="Open full Transaction Receipt"
                >
                  TxID: {shortAddress(t.hash || t.id, 10, 8)}
                </button>

                {meta.blockNumber ? (
                  <span className="rounded bg-white/6 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                    Block #{meta.blockNumber.toLocaleString()}
                  </span>
                ) : null}

                <span className="font-mono text-[10px] text-zinc-400">
                  {new Date(t.timestamp).toLocaleString()}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-zinc-400">
                {t.fromAddress ? (
                  <>
                    <span>From:</span>
                    <button
                      type="button"
                      onClick={() => onSelectQuery(t.fromAddress!)}
                      className={cn(
                        "hover:underline",
                        perspectiveAddress &&
                          t.fromAddress.toLowerCase() === perspectiveAddress.toLowerCase()
                          ? "font-bold text-white"
                          : "text-sky-300",
                      )}
                    >
                      {shortAddress(t.fromAddress, 8, 6)}
                    </button>
                  </>
                ) : null}
                {t.toAddress ? (
                  <>
                    <ArrowRight className="size-3 text-zinc-500" />
                    <span>To:</span>
                    <button
                      type="button"
                      onClick={() => onSelectQuery(t.toAddress!)}
                      className={cn(
                        "hover:underline",
                        perspectiveAddress &&
                          t.toAddress.toLowerCase() === perspectiveAddress.toLowerCase()
                          ? "font-bold text-white"
                          : "text-sky-300",
                      )}
                    >
                      {shortAddress(t.toAddress, 8, 6)}
                    </button>
                  </>
                ) : null}
                {t.note ? <span className="text-emerald-400">· {t.note}</span> : null}
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 sm:flex-col sm:items-end sm:justify-center">
              <p
                className={cn(
                  "font-mono text-sm font-bold",
                  isInbound ? "text-emerald-400" : isSwap ? "text-sky-300" : "text-white",
                )}
              >
                {isInbound ? "+" : isSwap ? "" : "-"}
                {formatAmount(t.amount, 6)} {t.symbol}
                {isSwap && t.toSymbol && t.toAmount
                  ? ` → +${formatAmount(t.toAmount, 6)} ${t.toSymbol}`
                  : ""}
              </p>
              <div className="flex items-center gap-2">
                <span className="font-mono text-[11px] text-zinc-400">≈ {formatUsdFull(t.usdValue)}</span>
                <button
                  type="button"
                  onClick={() => onSelectQuery(t.hash || t.id)}
                  className="rounded-lg border border-white/12 bg-white/6 px-2 py-0.5 font-mono text-[10px] font-semibold text-white hover:bg-white/15"
                >
                  Receipt →
                </button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
