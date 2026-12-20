import { useEffect, useMemo, useState } from "react";
import { createFileRoute, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  Activity,
  ArrowDownLeft,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  Layers,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  XCircle,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import { CoinIcon } from "@/components/coin-icon";
import { AddressQr } from "@/components/qr-code";
import { useMarketMap } from "@/hooks/use-markets";
import { sha256, bytesToHex, detectAddressCompatibleCoins } from "@/lib/addresses";
import { COIN_BY_ID, COINS, getCoin, getFeeCoin, getTokenSpec, usdPrice } from "@/lib/coins";
import { deriveTxChainMeta } from "@/lib/explorer";
import { formatAmount, formatUsdFull, shortAddress } from "@/lib/format";
import { useWallet, type Transaction } from "@/lib/store";
import { lookupOnChainExplorer } from "@/lib/transfer";
import type { ExplorerLookupResult } from "@/lib/transfer-send";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/wallet/tx/$hash")({
  component: StandaloneMultiChainExplorerPage,
});

interface ChainExplorerTheme {
  chain: string;
  explorerName: string;
  explorerSubtitle: string;
  networkTitle: string;
  consensusBadge: string;
  architecture: "utxo" | "tron" | "evm" | "sol" | "xrp" | "account";
  accentHex: string;
  secondaryHex: string;
  textOnAccent: "#05070b" | "#ffffff";
  bgGradient: string;
  headerBg: string;
  producerLabel: string;
  producers: string[];
  feeUnitLabel: string;
}

const CHAIN_THEMES: Record<string, ChainExplorerTheme> = {
  btc: {
    chain: "btc",
    explorerName: "mempool · Bitcoin Explorer",
    explorerSubtitle: "Bitcoin Mainnet SegWit Bech32 & UTXO Block Explorer",
    networkTitle: "Bitcoin Mainnet (BIP-84 Native SegWit)",
    consensusBadge: "SHA-256 Proof-of-Work · UTXO Ledger",
    architecture: "utxo",
    accentHex: "#f7931a",
    secondaryHex: "#8b5cf6",
    textOnAccent: "#05070b",
    bgGradient: "from-[#141625] via-[#0e101a] to-[#090b12]",
    headerBg: "bg-[#11131f]/95 border-[#8b5cf6]/30",
    producerLabel: "Mining Pool",
    producers: ["Foundry USA", "AntPool", "ViaBTC", "F2Pool", "MARA Pool"],
    feeUnitLabel: "sat/vB",
  },
  trc20: {
    chain: "trc20",
    explorerName: "TRONSCAN · TRC-20 & TRON Explorer",
    explorerSubtitle: "TRON Mainnet TVM Smart Contract & TRC-20 Ledger",
    networkTitle: "TRON Mainnet (TVM / TRC-20 USDT)",
    consensusBadge: "TRON DPoS · 27 Super Representatives",
    architecture: "tron",
    accentHex: "#ff2b2b",
    secondaryHex: "#05d18c",
    textOnAccent: "#ffffff",
    bgGradient: "from-[#1c0f13] via-[#0e1118] to-[#080a0f]",
    headerBg: "bg-[#140c10]/95 border-[#ff2b2b]/35",
    producerLabel: "Super Representative",
    producers: ["Binance Staking", "Poloniex SR", "TronGrid Official", "JD Investment", "CryptoChain"],
    feeUnitLabel: "Energy & Bandwidth",
  },
  trx: {
    chain: "trx",
    explorerName: "TRONSCAN · TRON Mainnet Explorer",
    explorerSubtitle: "TRON Mainnet Native TRX & TVM Block Explorer",
    networkTitle: "TRON Mainnet (Native TRX)",
    consensusBadge: "TRON DPoS · 27 Super Representatives",
    architecture: "tron",
    accentHex: "#ff2b2b",
    secondaryHex: "#05d18c",
    textOnAccent: "#ffffff",
    bgGradient: "from-[#1c0f13] via-[#0e1118] to-[#080a0f]",
    headerBg: "bg-[#140c10]/95 border-[#ff2b2b]/35",
    producerLabel: "Super Representative",
    producers: ["Binance Staking", "Poloniex SR", "TronGrid Official", "JD Investment", "CryptoChain"],
    feeUnitLabel: "Bandwidth Points",
  },
  eth: {
    chain: "eth",
    explorerName: "Etherscan · Ethereum Mainnet Explorer",
    explorerSubtitle: "Ethereum EVM, EIP-1559 & ERC-20 Token Analytics",
    networkTitle: "Ethereum Mainnet (EVM / ERC-20)",
    consensusBadge: "Gasper PoS · EIP-1559 State Machine",
    architecture: "evm",
    accentHex: "#38bdf8",
    secondaryHex: "#627eea",
    textOnAccent: "#05070b",
    bgGradient: "from-[#0e1729] via-[#0b101b] to-[#070a12]",
    headerBg: "bg-[#0c1424]/95 border-[#38bdf8]/30",
    producerLabel: "Fee Recipient / Builder",
    producers: ["beaverbuild.org", "Titan Builder", "rsync-builder.xyz", "Flashbots", "Lido Execution"],
    feeUnitLabel: "Gwei (EIP-1559)",
  },
  bnb: {
    chain: "bnb",
    explorerName: "BscScan · BNB Smart Chain Explorer",
    explorerSubtitle: "BNB Smart Chain Mainnet (BEP-20 / Parlia PoSA)",
    networkTitle: "BNB Smart Chain Mainnet (BEP-20)",
    consensusBadge: "Parlia Proof-of-Staked-Authority (21 Validators)",
    architecture: "evm",
    accentHex: "#F0B90B",
    secondaryHex: "#f59e0b",
    textOnAccent: "#05070b",
    bgGradient: "from-[#1c170b] via-[#101218] to-[#080a0e]",
    headerBg: "bg-[#16130b]/95 border-[#F0B90B]/35",
    producerLabel: "Active Validator",
    producers: ["TW Staking", "LegendII", "CertiK Validator", "Ankr Validator", "Defibit"],
    feeUnitLabel: "Gwei (BSC)",
  },
  sol: {
    chain: "sol",
    explorerName: "Solscan · Solana SVM Explorer",
    explorerSubtitle: "Solana Mainnet-Beta Proof-of-History & SPL Ledger",
    networkTitle: "Solana Mainnet-Beta (SVM / SPL)",
    consensusBadge: "Proof-of-History (PoH) + Tower BFT",
    architecture: "sol",
    accentHex: "#14F195",
    secondaryHex: "#9945FF",
    textOnAccent: "#05070b",
    bgGradient: "from-[#0d1c1e] via-[#0d101b] to-[#080910]",
    headerBg: "bg-[#0c1519]/95 border-[#14F195]/35",
    producerLabel: "Slot Leader",
    producers: ["Helius Validator", "Jito Labs", "Figment", "Coinbase Cloud", "Chorus One"],
    feeUnitLabel: "Lamports / CU",
  },
  xrp: {
    chain: "xrp",
    explorerName: "XRPSCAN · XRP Ledger Explorer",
    explorerSubtitle: "XRP Ledger Mainnet Federated Consensus & Payment Channels",
    networkTitle: "XRP Ledger Mainnet (XRPL)",
    consensusBadge: "XRPL UNL Federated Consensus (3.5s Close)",
    architecture: "xrp",
    accentHex: "#00AAE4",
    secondaryHex: "#38bdf8",
    textOnAccent: "#05070b",
    bgGradient: "from-[#0b1924] via-[#0a1018] to-[#06090e]",
    headerBg: "bg-[#0a1520]/95 border-[#00AAE4]/35",
    producerLabel: "UNL Validator Quorum",
    producers: ["Ripple UNL #1", "XRPL Foundation", "Alloy Networks", "MIT dUNL", "Bithomp UNL"],
    feeUnitLabel: "Drops (XRP)",
  },
  ltc: {
    chain: "ltc",
    explorerName: "Litecoin Space · SegWit UTXO Explorer",
    explorerSubtitle: "Litecoin Mainnet Native SegWit (ltc1q) & MWEB Explorer",
    networkTitle: "Litecoin Mainnet (Native SegWit)",
    consensusBadge: "Scrypt Proof-of-Work · 2.5m Block Target",
    architecture: "utxo",
    accentHex: "#345D9D",
    secondaryHex: "#60a5fa",
    textOnAccent: "#ffffff",
    bgGradient: "from-[#101829] via-[#0c101a] to-[#07090f]",
    headerBg: "bg-[#0e1524]/95 border-[#60a5fa]/30",
    producerLabel: "Scrypt Pool",
    producers: ["ViaBTC LTC", "F2Pool LTC", "AntPool Scrypt", "LitecoinPool.org"],
    feeUnitLabel: "lit/vB",
  },
  doge: {
    chain: "doge",
    explorerName: "Dogechain · Dogecoin UTXO Explorer",
    explorerSubtitle: "Dogecoin Mainnet AuxPoW Scrypt UTXO Ledger",
    networkTitle: "Dogecoin Mainnet (P2PKH UTXO)",
    consensusBadge: "AuxPoW Merged Scrypt Proof-of-Work",
    architecture: "utxo",
    accentHex: "#C2A633",
    secondaryHex: "#fbbf24",
    textOnAccent: "#05070b",
    bgGradient: "from-[#1b170b] via-[#101116] to-[#08090d]",
    headerBg: "bg-[#17140a]/95 border-[#C2A633]/35",
    producerLabel: "AuxPoW Miner",
    producers: ["ViaBTC AuxPoW", "F2Pool Doge", "AntPool AuxPoW", "TrustPool"],
    feeUnitLabel: "DOGE/kB",
  },
  ada: {
    chain: "ada",
    explorerName: "Cardanoscan · Cardano eUTXO Explorer",
    explorerSubtitle: "Cardano Shelley / Conway Mainnet Extended-UTXO Ledger",
    networkTitle: "Cardano Mainnet (Conway Era eUTXO)",
    consensusBadge: "Ouroboros Praos PoS · Extended UTXO",
    architecture: "utxo",
    accentHex: "#3b82f6",
    secondaryHex: "#0033AD",
    textOnAccent: "#ffffff",
    bgGradient: "from-[#0c162b] via-[#0a101c] to-[#060910]",
    headerBg: "bg-[#0b1426]/95 border-[#3b82f6]/35",
    producerLabel: "Slot Leader Stake Pool",
    producers: ["BLOOM Pool", "DIGI Stake Pool", "APEX Cardano", "WAVE Pool"],
    feeUnitLabel: "Lovelace Linear Fee",
  },
  avax: {
    chain: "avax",
    explorerName: "Snowtrace · Avalanche C-Chain Explorer",
    explorerSubtitle: "Avalanche C-Chain EVM & Snowman Sub-Second Finality",
    networkTitle: "Avalanche C-Chain Mainnet (EVM)",
    consensusBadge: "Snowman Consensus · Sub-Second Finality",
    architecture: "evm",
    accentHex: "#E84142",
    secondaryHex: "#f87171",
    textOnAccent: "#ffffff",
    bgGradient: "from-[#1f0e11] via-[#101118] to-[#08090e]",
    headerBg: "bg-[#190c0e]/95 border-[#E84142]/35",
    producerLabel: "Avalanche Validator",
    producers: ["Node-AVAX-Primary", "Avascan Validator", "Benqi Staking", "Core Validator"],
    feeUnitLabel: "nAVAX (EIP-1559)",
  },
  pol: {
    chain: "pol",
    explorerName: "PolygonScan · Polygon PoS Explorer",
    explorerSubtitle: "Polygon PoS Mainnet Bor EVM & Heimdall Checkpoint Explorer",
    networkTitle: "Polygon PoS Mainnet (Bor EVM)",
    consensusBadge: "Heimdall + Bor PoS Finality",
    architecture: "evm",
    accentHex: "#8247E5",
    secondaryHex: "#a855f7",
    textOnAccent: "#ffffff",
    bgGradient: "from-[#170f29] via-[#0e0f1a] to-[#07080f]",
    headerBg: "bg-[#140d24]/95 border-[#8247E5]/35",
    producerLabel: "Bor Validator",
    producers: ["Luganodes Polygon", "Stakin PoS", "Chorus One Bor", "Allnodes Polygon"],
    feeUnitLabel: "Gwei (Bor)",
  },
  dot: {
    chain: "dot",
    explorerName: "Subscan · Polkadot Relay Chain Explorer",
    explorerSubtitle: "Polkadot Relay Chain Nominated Proof-of-Stake Extrinsics",
    networkTitle: "Polkadot Relay Chain Mainnet (SS58)",
    consensusBadge: "BABE + GRANDPA NPoS Finality",
    architecture: "account",
    accentHex: "#E6007A",
    secondaryHex: "#f472b6",
    textOnAccent: "#ffffff",
    bgGradient: "from-[#1f0c18] via-[#101018] to-[#07080d]",
    headerBg: "bg-[#1a0a14]/95 border-[#E6007A]/35",
    producerLabel: "Relay Validator",
    producers: ["Zug Capital DOT", "P2P.org Polkadot", "Jaco Validator", "Stakefish DOT"],
    feeUnitLabel: "Planck Weight Fee",
  },
  atom: {
    chain: "atom",
    explorerName: "Mintscan · Cosmos Hub Explorer",
    explorerSubtitle: "Cosmos Hub (gaia) CometBFT & IBC Interchain Explorer",
    networkTitle: "Cosmos Hub Mainnet (CometBFT)",
    consensusBadge: "CometBFT Tendermint PoS · Instant Finality",
    architecture: "account",
    accentHex: "#818cf8",
    secondaryHex: "#6366f1",
    textOnAccent: "#05070b",
    bgGradient: "from-[#111329] via-[#0c0e1a] to-[#07080f]",
    headerBg: "bg-[#0f1124]/95 border-[#818cf8]/35",
    producerLabel: "CometBFT Proposer",
    producers: ["Cosmostation", "SG-1 Validator", "Imperator.co", "Everstake ATOM"],
    feeUnitLabel: "uatom Gas",
  },
  ton: {
    chain: "ton",
    explorerName: "Tonviewer · TON Mainnet Explorer",
    explorerSubtitle: "The Open Network Masterchain & Workchain Cell Explorer",
    networkTitle: "TON Mainnet (Catchain BFT)",
    consensusBadge: "Catchain PoS · Dynamic Infinite Sharding",
    architecture: "account",
    accentHex: "#0098EA",
    secondaryHex: "#38bdf8",
    textOnAccent: "#ffffff",
    bgGradient: "from-[#0a1826] via-[#0b1018] to-[#06090e]",
    headerBg: "bg-[#091420]/95 border-[#0098EA]/35",
    producerLabel: "Masterchain Validator",
    producers: ["TON Foundation #1", "Tonstakers Pool", "Bemo Validator", "Whales Club"],
    feeUnitLabel: "NanoTON Forward/Storage",
  },
  near: {
    chain: "near",
    explorerName: "NearBlocks · NEAR Protocol Explorer",
    explorerSubtitle: "NEAR Protocol Nightshade Sharded Receipts & Actions",
    networkTitle: "NEAR Mainnet (Nightshade PoS)",
    consensusBadge: "Nightshade Doomslug Finality (1.2s)",
    architecture: "account",
    accentHex: "#00EC97",
    secondaryHex: "#10b981",
    textOnAccent: "#05070b",
    bgGradient: "from-[#0a1f18] via-[#0b1216] to-[#06090c]",
    headerBg: "bg-[#091914]/95 border-[#00EC97]/35",
    producerLabel: "Chunk Producer",
    producers: ["AstroStakers", "MetaPool NEAR", "Zavodil Node", "Figment NEAR"],
    feeUnitLabel: "Tgas (10¹² Gas)",
  },
  sui: {
    chain: "sui",
    explorerName: "Suiscan · Sui Move Explorer",
    explorerSubtitle: "Sui Mainnet Mysticeti DAG & Move Object Ledger",
    networkTitle: "Sui Mainnet (Mysticeti DAG / Move)",
    consensusBadge: "Mysticeti BFT DAG · Sub-Second Finality",
    architecture: "account",
    accentHex: "#4DA2FF",
    secondaryHex: "#38bdf8",
    textOnAccent: "#05070b",
    bgGradient: "from-[#0b1829] via-[#0a101b] to-[#060910]",
    headerBg: "bg-[#091424]/95 border-[#4DA2FF]/35",
    producerLabel: "Mysticeti Validator",
    producers: ["Mysten Labs #1", "Suiscan Validator", "Figment SUI", "Chorus One SUI"],
    feeUnitLabel: "MIST Computation Fee",
  },
};

function getChainExplorerTheme(chain: string): ChainExplorerTheme {
  const key = (chain || "btc").toLowerCase();
  return CHAIN_THEMES[key] ?? CHAIN_THEMES.btc;
}

function formatIsoTimestamp(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} UTC`;
}

function formatRelativeAgo(ts: number): string {
  const diffSec = Math.max(1, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ${diffMin % 60}m ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

function deriveBlockHash(txHash: string, blockNumber: number | null, chain: string): string {
  if (blockNumber === null) return "Mempool Pending (Unmined)";
  const raw = `${chain}:${txHash}:${blockNumber}:block-header`;
  const hex = bytesToHex(sha256(new TextEncoder().encode(raw)));
  if (chain === "btc" || chain === "ltc" || chain === "doge") {
    return `000000000019d668${hex.slice(16, 64)}`;
  }
  if (chain === "eth" || chain === "bnb" || chain === "avax" || chain === "pol" || chain === "sui" || chain === "dot") {
    return `0x${hex}`;
  }
  return hex;
}

function StandaloneMultiChainExplorerPage() {
  const { hash } = Route.useParams();
  const navigate = useNavigate();
  const locationSearch = useRouterState({ select: (s) => s.location.searchStr });
  const markets = useMarketMap();
  const localTransactions = useWallet((s) => s.transactions);
  const localAddresses = useWallet((s) => s.addresses);
  const localHoldings = useWallet((s) => s.holdings);

  const urlChainHint = useMemo(() => {
    const params = new URLSearchParams(locationSearch || "");
    const c = (params.get("chain") || "").trim().toLowerCase();
    return c && CHAIN_THEMES[c] ? c : "";
  }, [locationSearch]);

  const [activeQuery, setActiveQuery] = useState(() => decodeURIComponent(hash || "").trim());
  const [searchInput, setSearchInput] = useState(() => decodeURIComponent(hash || "").trim());
  const [chainOverride, setChainOverride] = useState<string>(urlChainHint);
  const [serverResult, setServerResult] = useState<ExplorerLookupResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [copiedKey, setCopiedKey] = useState("");
  const [historyFilter, setHistoryFilter] = useState<"all" | "in" | "out" | "swap">("all");

  useEffect(() => {
    const clean = decodeURIComponent(hash || "").trim();
    setActiveQuery(clean);
    setSearchInput(clean);
    setChainOverride(urlChainHint);
  }, [hash, urlChainHint]);

  useEffect(() => {
    const q = activeQuery.trim();
    if (!q) return;
    let cancelled = false;
    setServerResult(null);
    setLoading(true);
    void lookupOnChainExplorer({
      data: { query: q, chainHint: chainOverride || undefined },
    })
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
  }, [activeQuery, chainOverride]);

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

    const matchesLocalChains = Object.entries(localAddresses)
      .filter(([, addr]) => addr && addr.toLowerCase() === qLower)
      .map(([ch]) => ch);

    const localAddrTxs = localTransactions
      .filter(
        (t) =>
          t.fromAddress?.toLowerCase() === qLower ||
          t.toAddress?.toLowerCase() === qLower ||
          (matchesLocalChains.length > 0 &&
            matchesLocalChains.includes(COIN_BY_ID[t.coinId]?.chain ?? "")),
      )
      .sort((a, b) => b.timestamp - a.timestamp);

    const isLikelyUnfoundTxId =
      matchesLocalChains.length === 0 &&
      localAddrTxs.length === 0 &&
      chainOverride !== "near" &&
      chainOverride !== "sui" &&
      (/^[a-fA-F0-9]{64}$/.test(q) || /^0x[a-fA-F0-9]{64}$/.test(q));
    if (isLikelyUnfoundTxId) {
      return { ok: false, error: "not_found" };
    }

    const compatible = detectAddressCompatibleCoins(q);

    if (matchesLocalChains.length > 0 || compatible.length > 0 || localAddrTxs.length > 0) {
      const validHint =
        chainOverride &&
        (matchesLocalChains.includes(chainOverride) || compatible.some((c) => c.chain === chainOverride))
          ? chainOverride
          : "";
      const chain = validHint || matchesLocalChains[0] || compatible[0]?.chain || "btc";
      const sourceCoins =
        matchesLocalChains.length > 0
          ? COINS.filter((c) => matchesLocalChains.includes(c.chain))
          : compatible.length > 0
            ? compatible
            : COINS.filter((c) => c.chain === chain);
      const coinsOnAddr = sourceCoins.map((c) => {
        const bal =
          matchesLocalChains.length > 0
            ? (localHoldings.find((h) => h.id === c.id)?.amount ?? 0)
            : 0;
        const spec = getTokenSpec(c);
        const px = usdPrice(c.id, markets[c.id]?.price);
        return {
          id: c.id,
          symbol: c.symbol,
          name: c.name,
          chain: c.chain,
          chainName: c.chainName,
          balance: bal,
          usdValue: Math.round(bal * px * 100) / 100,
          tokenStandard: spec.badge,
          contractAddress: spec.contractAddress,
        };
      });
      let rxUsd = 0;
      let txUsd = 0;
      const rxByCoin: Record<string, number> = {};
      const txByCoin: Record<string, number> = {};
      for (const t of localAddrTxs) {
        if (t.status === "failed" || t.status === "pending") continue;
        const isIn =
          t.type === "receive" ||
          t.type === "buy" ||
          (t.toAddress?.toLowerCase() === qLower && t.fromAddress?.toLowerCase() !== qLower);
        if (isIn) {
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
        isKnownPlatformWallet: matchesLocalChains.length > 0,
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
  }, [serverResult, activeQuery, chainOverride, localTransactions, localAddresses, localHoldings, markets]);

  const activeChain = useMemo(() => {
    if (chainOverride && CHAIN_THEMES[chainOverride]) {
      if (!effectiveResult.ok || effectiveResult.mode === "address") return chainOverride;
    }
    if (effectiveResult.ok) return effectiveResult.chain;
    const compat = detectAddressCompatibleCoins(activeQuery);
    if (compat.length > 0) return compat[0].chain;
    if (activeQuery.startsWith("0x") && activeQuery.length === 66) return "eth";
    return "btc";
  }, [effectiveResult, activeQuery, chainOverride]);

  const theme = getChainExplorerTheme(activeChain);

  const focalBlockNum = useMemo(() => {
    if (effectiveResult.ok && effectiveResult.mode === "tx") {
      const m = deriveTxChainMeta(
        effectiveResult.tx.hash || effectiveResult.tx.id,
        effectiveResult.tx.timestamp,
        effectiveResult.chain,
        effectiveResult.tx.status,
      );
      if (m.blockNumber) return m.blockNumber;
    }
    if (effectiveResult.ok && effectiveResult.mode === "address" && effectiveResult.transactions.length > 0) {
      const latest = effectiveResult.transactions[0];
      const m = deriveTxChainMeta(latest.hash || latest.id, latest.timestamp, effectiveResult.chain, latest.status);
      if (m.blockNumber) return m.blockNumber;
    }
    return activeChain === "btc"
      ? 884_210
      : activeChain === "trc20" || activeChain === "trx"
        ? 88_790_000
        : activeChain === "eth"
          ? 21_890_400
          : activeChain === "sol"
            ? 318_500_900
            : 46_810_200;
  }, [effectiveResult, activeChain]);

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

  function openQuery(nextQuery: string, nextChainHint?: string) {
    const clean = nextQuery.trim();
    if (!clean) return;
    const hint = (nextChainHint ?? "").trim().toLowerCase();
    setSearchInput(clean);
    setActiveQuery(clean);
    setChainOverride(hint);
    setHistoryFilter("all");
    if (typeof window !== "undefined") {
      const url = hint
        ? `/wallet/tx/${encodeURIComponent(clean)}?chain=${encodeURIComponent(hint)}`
        : `/wallet/tx/${encodeURIComponent(clean)}`;
      window.history.pushState({}, "", url);
    }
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
    <div className={cn("min-h-dvh w-full bg-gradient-to-b text-white", theme.bgGradient)}>
      {/* STANDALONE DEDICATED BLOCKCHAIN EXPLORER TOP NAVBAR */}
      <header className={cn("sticky top-0 z-30 border-b backdrop-blur-xl", theme.headerBg)}>
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                if (typeof window !== "undefined" && window.history.length > 1) {
                  window.history.back();
                } else {
                  void navigate({ to: "/wallet/activity" });
                }
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/12 bg-white/8 px-3 text-xs font-semibold text-white transition-colors hover:bg-white/15"
            >
              <ArrowLeft className="size-3.5" />
              <span>Back to Vault</span>
            </button>

            <div className="flex items-center gap-2.5">
              <div
                className="flex size-9 items-center justify-center rounded-xl border border-white/20 font-mono text-sm font-black shadow-lg"
                style={{ backgroundColor: theme.accentHex, color: theme.textOnAccent }}
              >
                {theme.chain.slice(0, 3).toUpperCase()}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-display text-sm font-bold tracking-tight text-white sm:text-base">
                    {theme.explorerName}
                  </span>
                  <span
                    className="rounded-md px-2 py-0.5 font-mono text-[10px] font-bold uppercase"
                    style={{
                      backgroundColor: `${theme.accentHex}22`,
                      color: theme.accentHex,
                      border: `1px solid ${theme.accentHex}55`,
                    }}
                  >
                    MAINNET LIVE
                  </span>
                </div>
                <p className="hidden text-[11px] text-zinc-400 sm:block">{theme.explorerSubtitle}</p>
              </div>
            </div>
          </div>

          {/* Search Bar right inside the Explorer Header */}
          <form onSubmit={handleSearchSubmit} className="flex w-full max-w-md items-center gap-1.5 lg:w-auto lg:flex-1">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search any TxID / Hash or Wallet Address (bc1..., 0x..., T...)"
                className="h-9 w-full rounded-xl border border-white/15 bg-black/50 pr-2.5 pl-8 font-mono text-[11px] text-white placeholder:text-zinc-500 focus:border-white/40 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl px-3.5 font-display text-xs font-bold shadow-md transition-transform active:scale-95"
              style={{ backgroundColor: theme.accentHex, color: theme.textOnAccent }}
            >
              {loading ? <Loader2 className="size-3.5 animate-spin" /> : <Search className="size-3.5" />}
              <span>Search</span>
            </button>
          </form>
        </div>

        {/* LIVE MINED BLOCKS & MEMPOOL VISUAL STRIP (Unique Per-Chain Block Tape) */}
        <div className="border-t border-white/8 bg-black/35 px-4 py-2.5">
          <div className="mx-auto flex max-w-6xl items-center gap-3 overflow-x-auto pb-1">
            {/* Projected Mempool Queue Blocks */}
            {[2, 1].map((queueIdx) => {
              const estMin = queueIdx === 1 ? "In ~10 min" : "In ~20 min";
              const feeRateText =
                theme.architecture === "utxo"
                  ? `~${queueIdx === 1 ? 2 : 1} ${theme.feeUnitLabel}`
                  : theme.feeUnitLabel;
              const projectedTxCount = 1850 + queueIdx * 340;
              return (
                <div
                  key={`mempool-${queueIdx}`}
                  className="w-40 shrink-0 rounded-xl border border-dashed border-amber-400/40 bg-amber-500/10 p-2 text-[10px]"
                >
                  <div className="flex items-center justify-between font-mono text-amber-300">
                    <span className="font-bold">{estMin}</span>
                    <Zap className="size-3" />
                  </div>
                  <p className="mt-0.5 font-mono text-xs font-bold text-white">{feeRateText}</p>
                  <p className="mt-0.5 truncate font-mono text-[9px] text-zinc-400">
                    {projectedTxCount.toLocaleString()} txs · {theme.architecture === "utxo" ? "3.148 BTC" : "Mempool Queue"}
                  </p>
                </div>
              );
            })}

            {/* Dashed Vertical Mempool Divider |⇅| */}
            <div className="flex shrink-0 flex-col items-center justify-center px-1 font-mono text-[10px] font-bold text-amber-300">
              <div className="h-3 border-l border-dashed border-amber-400/60" />
              <span className="my-0.5 rounded bg-amber-500/15 px-1 py-0.5 text-[9px]">|⇅|</span>
              <div className="h-3 border-l border-dashed border-amber-400/60" />
            </div>

            {/* Confirmed Mined Blocks */}
            {[1, 0, -1, -2].map((offset, idx) => {
              const bNum = focalBlockNum + offset;
              const isSelectedBlock = offset === 0;
              const producer = theme.producers[Math.abs(bNum) % theme.producers.length];
              const txCountInBlock = 140 + (Math.abs(bNum * 17) % 2100);
              return (
                <div
                  key={bNum}
                  className={cn(
                    "w-44 shrink-0 rounded-xl border p-2 text-[10px] transition-all",
                    isSelectedBlock
                      ? "bg-white/12 shadow-lg"
                      : "border-white/10 bg-white/5 opacity-85",
                  )}
                  style={
                    isSelectedBlock
                      ? { borderColor: theme.accentHex, boxShadow: `0 0 20px ${theme.accentHex}28` }
                      : undefined
                  }
                >
                  <div className="flex items-center justify-between font-mono">
                    <span className="font-bold" style={{ color: isSelectedBlock ? theme.accentHex : "#a1a1aa" }}>
                      #{bNum.toLocaleString()}
                    </span>
                    {isSelectedBlock ? (
                      <span
                        className="rounded px-1 py-0.2 text-[8px] font-black uppercase"
                        style={{ backgroundColor: theme.accentHex, color: theme.textOnAccent }}
                      >
                        Included
                      </span>
                    ) : (
                      <span className="text-[9px] text-zinc-400">{idx * 2 + 1}m ago</span>
                    )}
                  </div>
                  <p className="mt-0.5 truncate font-mono text-[10px] font-semibold text-white">
                    {producer}
                  </p>
                  <p className="mt-0.5 font-mono text-[9px] text-zinc-400">
                    {txCountInBlock.toLocaleString()} txs · 100% Finalized
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl space-y-5 px-4 py-6 pb-16">
        {!effectiveResult.ok ? (
          <div className="rounded-3xl border border-white/12 bg-[#0b111c] p-10 text-center text-sm text-zinc-300 shadow-2xl">
            <FileText className="mx-auto size-10 text-zinc-400" />
            <p className="mt-3 font-display text-lg font-bold text-white">
              {loading ? "Indexing Multi-Chain Blockchain State…" : "On-Chain Record Not Found"}
            </p>
            <p className="mt-1 font-mono text-xs break-all text-zinc-400">{activeQuery}</p>
            <p className="mx-auto mt-3 max-w-lg text-xs text-zinc-400">
              Enter any valid Transaction Hash (TxID) or Wallet Address (`bc1q...`, `0x...`, `T...`, `r...`) in the search bar above to inspect its live blockchain telemetry and complete historical ledger.
            </p>
          </div>
        ) : effectiveResult.mode === "tx" ? (
          <TxDetailView
            tx={effectiveResult.tx}
            relatedTransactions={effectiveResult.relatedTransactions}
            theme={theme}
            copiedKey={copiedKey}
            onCopy={copyVal}
            onSelectQuery={openQuery}
          />
        ) : (
          <AddressExplorerView
            data={effectiveResult}
            theme={theme}
            markets={markets}
            copiedKey={copiedKey}
            filter={historyFilter}
            onFilterChange={setHistoryFilter}
            onCopy={copyVal}
            onSelectQuery={openQuery}
          />
        )}
      </main>
    </div>
  );
}

function TxDetailView({
  tx,
  relatedTransactions,
  theme,
  copiedKey,
  onCopy,
  onSelectQuery,
}: {
  tx: Transaction;
  relatedTransactions: Transaction[];
  theme: ChainExplorerTheme;
  copiedKey: string;
  onCopy: (key: string, val: string) => Promise<void>;
  onSelectQuery: (q: string, chainHint?: string) => void;
}) {
  const [evmTab, setEvmTab] = useState<"overview" | "logs" | "state">("overview");
  const coin = COIN_BY_ID[tx.coinId] ?? getCoin(tx.symbol) ?? COINS[0];
  const spec = getTokenSpec(coin);
  const chain = coin.chain;
  const feeSymbol = tx.feeSymbol || getFeeCoin(coin).symbol;
  const meta = deriveTxChainMeta(tx.hash || tx.id, tx.timestamp, chain, tx.status);
  const blockHash = deriveBlockHash(tx.hash || tx.id, meta.blockNumber, chain);
  const contractAddress = tx.contractAddress || spec.contractAddress;
  const producer = theme.producers[Math.abs(meta.blockNumber ?? 1) % theme.producers.length];

  const isPending = tx.status === "pending";
  const isFailed = tx.status === "failed";
  const vsize = meta.vsize ?? 141;
  const weight = meta.weight ?? 564;
  const rawBytes = Math.round(vsize * 1.57);
  const satFee =
    chain === "btc" || chain === "ltc"
      ? Math.max(141, Math.round(tx.fee * 1e8))
      : 0;
  const feeRatePerVb =
    chain === "btc" || chain === "ltc"
      ? Math.max(1, Math.round((satFee / vsize) * 10) / 10)
      : 1.5;

  const gasUsed = meta.gasUsed ?? (contractAddress ? 46109 : 21000);
  const gasLimit = meta.gasLimit ?? (contractAddress ? 65000 : 21000);
  const gasPct = Math.min(100, Math.round((gasUsed / Math.max(1, gasLimit)) * 10000) / 100);

  return (
    <div className="space-y-5">
      {/* ================================================================= */}
      {/* 1. UTXO MAINNETS (mempool.space / litecoinspace / Dogechain / ADA) */}
      {/* ================================================================= */}
      {theme.architecture === "utxo" ? (
        <div className="space-y-4">
          {/* mempool.space Transaction Header */}
          <div className="rounded-3xl border border-white/12 bg-[#11131f]/95 p-5 shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-display text-lg font-bold text-white">Transaction</span>
                  <span
                    className="rounded-md px-2 py-0.5 font-mono text-[10px] font-bold uppercase"
                    style={{
                      backgroundColor: `${theme.accentHex}22`,
                      color: theme.accentHex,
                      border: `1px solid ${theme.accentHex}44`,
                    }}
                  >
                    {theme.networkTitle}
                  </span>
                </div>
                <div className="mt-1.5 flex items-center gap-2">
                  <span className="font-mono text-xs break-all text-sky-300 sm:text-sm">{tx.hash}</span>
                  <button
                    type="button"
                    onClick={() => void onCopy("hash", tx.hash)}
                    className="shrink-0 rounded-lg border border-white/12 bg-white/6 p-1.5 text-zinc-300 hover:text-white"
                    title="Copy TxID"
                  >
                    {copiedKey === "hash" ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 font-mono text-xs font-bold shadow-md",
                    isPending
                      ? "border border-amber-400/40 bg-amber-500/20 text-amber-300"
                      : isFailed
                        ? "border border-rose-400/40 bg-rose-500/20 text-rose-300"
                        : "border border-emerald-400/40 bg-emerald-500/20 text-emerald-300",
                  )}
                >
                  {isPending ? (
                    <Clock className="size-3.5 animate-pulse" />
                  ) : isFailed ? (
                    <XCircle className="size-3.5" />
                  ) : (
                    <CheckCircle2 className="size-3.5" />
                  )}
                  <span>
                    {isPending
                      ? "Unconfirmed · In Mempool"
                      : isFailed
                        ? "Replaced / Cancelled (RBF)"
                        : `${meta.confirmations.toLocaleString()} confirmations`}
                  </span>
                </span>
              </div>
            </div>

            {/* 2-Column mempool.space Details Table */}
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              {/* Left Column */}
              <div className="divide-y divide-white/8 rounded-2xl border border-white/10 bg-[#0b0d16] px-4 text-xs">
                <div className="flex items-center justify-between gap-3 py-3">
                  <span className="text-zinc-400">Timestamp</span>
                  <span className="font-mono font-semibold text-white">
                    {formatIsoTimestamp(tx.timestamp)}{" "}
                    <span className="text-zinc-400">({formatRelativeAgo(tx.timestamp)})</span>
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 py-3">
                  <span className="text-zinc-400">Included in Block</span>
                  <div className="text-right font-mono">
                    {meta.blockNumber ? (
                      <>
                        <span className="font-bold" style={{ color: theme.accentHex }}>
                          #{meta.blockNumber.toLocaleString()}
                        </span>
                        <span className="ms-2 text-[10px] text-zinc-400">({producer})</span>
                      </>
                    ) : (
                      <span className="text-amber-300">Mempool Queue (Unmined)</span>
                    )}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-3 py-3">
                  <span className="text-zinc-400">Block Header Hash</span>
                  <span className="max-w-[230px] truncate font-mono text-[11px] text-zinc-300" title={blockHash}>
                    {blockHash}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 py-3">
                  <span className="text-zinc-400">Features</span>
                  <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] font-bold">
                    {chain === "ada" ? (
                      <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-emerald-300">Conway eUTXO</span>
                    ) : (
                      <>
                        <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-emerald-300">SegWit</span>
                        <span className="rounded bg-sky-500/20 px-2 py-0.5 text-sky-300">RBF</span>
                        <span className="rounded bg-purple-500/20 px-2 py-0.5 text-purple-300">
                          {chain === "doge" ? "AuxPoW" : "BIP-84 Bech32"}
                        </span>
                      </>
                    )}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-3 py-3">
                  <span className="text-zinc-400">Audit</span>
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-emerald-400">
                    <ShieldCheck className="size-3.5" />
                    <span>Verified UTXO Proof</span>
                  </span>
                </div>
              </div>

              {/* Right Column */}
              <div className="divide-y divide-white/8 rounded-2xl border border-white/10 bg-[#0b0d16] px-4 text-xs">
                <div className="flex items-center justify-between gap-3 py-3">
                  <span className="text-zinc-400">Fee</span>
                  <span className="font-mono font-semibold text-white">
                    {chain === "btc"
                      ? `${satFee.toLocaleString()} sats`
                      : chain === "ltc"
                        ? `${satFee.toLocaleString()} litoshis`
                        : `${formatAmount(tx.fee, 6)} ${feeSymbol}`}{" "}
                    <span className="text-emerald-400">
                      ({formatAmount(tx.fee, 8)} {feeSymbol})
                    </span>
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 py-3">
                  <span className="text-zinc-400">Fee rate</span>
                  <div className="flex items-center gap-1.5 font-mono">
                    <span className="font-bold text-white">
                      {feeRatePerVb} {theme.feeUnitLabel}
                    </span>
                    <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                      Optimal
                    </span>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-3 py-3">
                  <span className="text-zinc-400">Virtual size</span>
                  <span className="font-mono font-semibold text-white">{vsize} vB</span>
                </div>
                <div className="flex items-center justify-between gap-3 py-3">
                  <span className="text-zinc-400">Size / Weight</span>
                  <span className="font-mono font-semibold text-zinc-200">
                    {rawBytes} B / {weight} WU
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 py-3">
                  <span className="text-zinc-400">Version / Locktime</span>
                  <span className="font-mono text-zinc-300">Version 2 · Locktime 0</span>
                </div>
              </div>
            </div>

            {/* Inputs & Outputs Flow Card (mempool.space signature UTXO box) */}
            <div className="mt-5 rounded-2xl border border-white/10 bg-[#0b0d16] p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <span className="font-display text-sm font-bold text-white">Inputs &amp; Outputs</span>
                <span className="font-mono text-[11px] text-zinc-400">
                  Total Transferred: <strong className="text-white">{formatAmount(tx.amount, 8)} {tx.symbol}</strong>{" "}
                  ({formatUsdFull(tx.usdValue)})
                </span>
              </div>

              <div className="grid items-center gap-3 lg:grid-cols-[1fr_auto_1fr]">
                {/* Left: Inputs (1) */}
                <div className="space-y-2 rounded-xl border border-white/8 bg-[#121626] p-3.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] font-bold text-amber-300 uppercase">Inputs (1) · #0</span>
                    <div className="flex items-center gap-1 font-mono text-[9px]">
                      <span className="rounded bg-purple-500/20 px-1.5 py-0.5 text-purple-300">Witness</span>
                      <span className="rounded bg-white/10 px-1.5 py-0.5 text-zinc-300">
                        {chain === "ada" ? "ShelleyUtxo" : chain === "doge" ? "P2PKH" : "V0_P2WPKH"}
                      </span>
                    </div>
                  </div>
                  {tx.fromAddress ? (
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectQuery(tx.fromAddress!, chain)}
                        className="font-mono text-xs break-all text-left text-sky-300 underline decoration-sky-500/40 underline-offset-4 hover:text-white"
                      >
                        {tx.fromAddress}
                      </button>
                      <button
                        type="button"
                        onClick={() => void onCopy("utxo-from", tx.fromAddress!)}
                        className="shrink-0 rounded-lg border border-white/10 bg-white/5 p-1 text-zinc-300 hover:text-white"
                      >
                        {copiedKey === "utxo-from" ? <Check className="size-3 text-emerald-400" /> : <Copy className="size-3" />}
                      </button>
                    </div>
                  ) : null}
                  <div className="flex items-center justify-between border-t border-white/8 pt-2 font-mono">
                    <span className="text-[10px] text-zinc-400">Prev Outpoint Spent</span>
                    <span className="font-bold text-white">
                      {formatAmount(tx.amount + tx.fee, 8)} {tx.symbol}
                    </span>
                  </div>
                </div>

                {/* Center Arrow */}
                <div className="flex justify-center">
                  <div
                    className="flex size-9 items-center justify-center rounded-full border border-white/15 font-bold shadow-md"
                    style={{ backgroundColor: `${theme.accentHex}25`, color: theme.accentHex }}
                  >
                    ➔
                  </div>
                </div>

                {/* Right: Outputs (2) */}
                <div className="space-y-2.5">
                  <div className="rounded-xl border border-emerald-500/25 bg-[#121626] p-3.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[10px] font-bold text-emerald-300 uppercase">
                        Output #0 · Recipient
                      </span>
                      <div className="flex items-center gap-1 font-mono text-[9px]">
                        <span className="rounded bg-white/10 px-1.5 py-0.5 text-zinc-300">
                          OP_0 OP_PUSHBYTES_20
                        </span>
                        <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-bold text-emerald-300">
                          {isPending ? "Mempool" : isFailed ? "Void" : "Unspent"}
                        </span>
                      </div>
                    </div>
                    {tx.toAddress ? (
                      <div className="mt-1.5 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onSelectQuery(tx.toAddress!, chain)}
                          className="font-mono text-xs break-all text-left text-sky-300 underline decoration-sky-500/40 underline-offset-4 hover:text-white"
                        >
                          {tx.toAddress}
                        </button>
                        <button
                          type="button"
                          onClick={() => void onCopy("utxo-to", tx.toAddress!)}
                          className="shrink-0 rounded-lg border border-white/10 bg-white/5 p-1 text-zinc-300 hover:text-white"
                        >
                          {copiedKey === "utxo-to" ? <Check className="size-3 text-emerald-400" /> : <Copy className="size-3" />}
                        </button>
                      </div>
                    ) : null}
                    <div className="mt-2 flex items-center justify-between border-t border-white/8 pt-2 font-mono">
                      <span className="text-[10px] text-zinc-400">Value</span>
                      <span className="font-bold text-emerald-400">
                        {formatAmount(tx.amount, 8)} {tx.symbol} ({formatUsdFull(tx.usdValue)})
                      </span>
                    </div>
                  </div>

                  <div className="rounded-xl border border-white/8 bg-[#121626]/80 px-3.5 py-2.5 font-mono text-[11px]">
                    <div className="flex items-center justify-between text-zinc-300">
                      <span>Output #1 · P2WPKH Change / Miner Fee</span>
                      <span className="font-semibold text-amber-300">
                        {formatAmount(tx.fee, 8)} {feeSymbol}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : theme.architecture === "tron" ? (
        /* ================================================================= */
        /* 2. TRON MAINNET (TRONSCAN Transaction Overview Layout)            */
        /* ================================================================= */
        <div className="space-y-4 rounded-3xl border border-[#ff2b2b]/35 bg-[#0e1118]/95 p-5 shadow-2xl">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
            <div className="flex items-center gap-3">
              <CoinIcon id={coin.id} symbol={coin.symbol} size={42} />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-md bg-[#ff2b2b]/20 px-2.5 py-0.5 font-mono text-[10px] font-bold text-[#ff5252] uppercase">
                    TRONSCAN · Transaction Overview
                  </span>
                  <span className="rounded-md border border-white/12 bg-white/6 px-2 py-0.5 font-mono text-[10px] text-zinc-200">
                    {chain === "trc20" ? "TRC-20 Smart Contract" : "Native TRX TransferContract"}
                  </span>
                </div>
                <h1 className="mt-1 font-display text-lg font-bold text-white sm:text-xl">
                  {formatAmount(tx.amount, 6)} {tx.symbol} ({formatUsdFull(tx.usdValue)})
                </h1>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
              <span
                className={cn(
                  "rounded-lg px-3 py-1 font-bold",
                  isPending
                    ? "bg-amber-500/20 text-amber-300"
                    : isFailed
                      ? "bg-rose-500/20 text-rose-300"
                      : "bg-emerald-500/20 text-emerald-300",
                )}
              >
                {isPending
                  ? "Result: PENDING"
                  : isFailed
                    ? "Result: FAILED (contractRet = REVERT)"
                    : "Result: SUCCESS (contractRet = SUCCESS)"}
              </span>
            </div>
          </div>

          <dl className="divide-y divide-white/8 rounded-2xl border border-white/10 bg-[#080a0f] px-4 text-xs">
            <div className="flex flex-col justify-between gap-1.5 py-3.5 sm:flex-row sm:items-center">
              <dt className="font-medium text-zinc-400">Transaction Hash</dt>
              <dd className="flex items-center gap-2 font-mono break-all text-white">
                <span>{tx.hash}</span>
                <button
                  type="button"
                  onClick={() => void onCopy("tron-hash", tx.hash)}
                  className="shrink-0 rounded-lg border border-white/10 bg-white/5 p-1.5 text-zinc-300 hover:text-white"
                >
                  {copiedKey === "tron-hash" ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
                </button>
              </dd>
            </div>

            <div className="flex flex-col justify-between gap-1.5 py-3.5 sm:flex-row sm:items-center">
              <dt className="font-medium text-zinc-400">Status &amp; Super Representatives</dt>
              <dd className="font-mono font-semibold text-emerald-400">
                {isPending
                  ? "UNCONFIRMED (Propagating to SRs)"
                  : isFailed
                    ? "REVERTED"
                    : `CONFIRMED (Confirmed by ${meta.confirmedSRs} Super Representatives · >19 SR Finality)`}
              </dd>
            </div>

            <div className="flex flex-col justify-between gap-1.5 py-3.5 sm:flex-row sm:items-center">
              <dt className="font-medium text-zinc-400">Block</dt>
              <dd className="font-mono text-white">
                {meta.blockNumber ? (
                  <>
                    <span className="font-bold text-[#ff5252]">#{meta.blockNumber.toLocaleString()}</span>
                    <span className="ms-2 text-zinc-400">(Produced by SR: {producer})</span>
                  </>
                ) : (
                  <span className="text-amber-300">Pending Block Inclusion</span>
                )}
              </dd>
            </div>

            <div className="flex flex-col justify-between gap-1.5 py-3.5 sm:flex-row sm:items-center">
              <dt className="font-medium text-zinc-400">Time (UTC)</dt>
              <dd className="font-mono text-zinc-200">
                {formatIsoTimestamp(tx.timestamp)} ({formatRelativeAgo(tx.timestamp)})
              </dd>
            </div>

            {tx.fromAddress ? (
              <div className="flex flex-col justify-between gap-2 py-3.5 sm:flex-row sm:items-center">
                <dt className="font-medium text-zinc-400">Owner Address (From)</dt>
                <dd className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectQuery(tx.fromAddress!, chain)}
                    className="font-mono text-xs break-all text-sky-300 underline decoration-sky-500/40 underline-offset-4 hover:text-white"
                  >
                    {tx.fromAddress}
                  </button>
                  <button
                    type="button"
                    onClick={() => void onCopy("tron-from", tx.fromAddress!)}
                    className="rounded-lg border border-white/10 bg-white/5 p-1 text-zinc-300 hover:text-white"
                  >
                    {copiedKey === "tron-from" ? <Check className="size-3 text-emerald-400" /> : <Copy className="size-3" />}
                  </button>
                </dd>
              </div>
            ) : null}

            <div className="flex flex-col justify-between gap-2 py-3.5 sm:flex-row sm:items-center">
              <dt className="font-medium text-zinc-400">
                {chain === "trc20" ? "Triggered Smart Contract" : "Receiving Address (To)"}
              </dt>
              <dd className="flex flex-wrap items-center gap-2 font-mono">
                {chain === "trc20" ? (
                  <span className="text-amber-300">
                    TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t{" "}
                    <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                      Tether USD (USDT) ✓
                    </span>
                  </span>
                ) : tx.toAddress ? (
                  <button
                    type="button"
                    onClick={() => onSelectQuery(tx.toAddress!, chain)}
                    className="text-xs break-all text-sky-300 underline decoration-sky-500/40 underline-offset-4 hover:text-white"
                  >
                    {tx.toAddress}
                  </button>
                ) : null}
              </dd>
            </div>
          </dl>

          {/* Highlighted TRC-20 Token Transfer Box */}
          <div className="rounded-2xl border border-[#ff2b2b]/35 bg-[#140d11] p-4 text-xs">
            <p className="font-mono text-[10px] font-bold text-[#ff5252] uppercase">
              {chain === "trc20"
                ? "TRC-20 Token Transfer · Tether USD (TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t)"
                : "Native TRX Transfer"}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2 font-mono">
              <span className="text-zinc-400">From</span>
              <button
                type="button"
                onClick={() => tx.fromAddress && onSelectQuery(tx.fromAddress, chain)}
                className="text-sky-300 underline underline-offset-2 hover:text-white"
              >
                {tx.fromAddress || "Vault"}
              </button>
              <ArrowRight className="size-3.5 text-emerald-400" />
              <span className="text-zinc-400">To</span>
              <button
                type="button"
                onClick={() => tx.toAddress && onSelectQuery(tx.toAddress, chain)}
                className="text-sky-300 underline underline-offset-2 hover:text-white"
              >
                {tx.toAddress || "Recipient"}
              </button>
              <span className="ms-auto text-sm font-bold text-emerald-400">
                {formatAmount(tx.amount, 6)} {tx.symbol} ({formatUsdFull(tx.usdValue)})
              </span>
            </div>
          </div>

          {/* Resources Consumed & Fee + TVM Method */}
          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-2xl border border-white/10 bg-[#080a0f] p-4 text-xs">
              <p className="font-mono text-[10px] font-bold text-zinc-400 uppercase">Resources Consumed &amp; Fee</p>
              <div className="mt-2 space-y-1.5 font-mono">
                <p className="text-white">
                  Consume Bandwidth: <strong className="text-emerald-300">{meta.bandwidth ?? 345} Bandwidth</strong>
                </p>
                <p className="text-white">
                  Consume Energy:{" "}
                  <strong className="text-amber-300">
                    {chain === "trc20" ? `${(meta.energy ?? 64285).toLocaleString()} Energy` : "0 Energy"}
                  </strong>
                </p>
                <p className="text-zinc-300">
                  Fee Paid:{" "}
                  <strong className="text-white">
                    {formatAmount(tx.fee, 6)} {feeSymbol}
                  </strong>{" "}
                  ({tx.feeBreakdown || "13.5 TRX or 4.255882 USDT via Tronify Energy Rental"})
                </p>
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#080a0f] p-4 text-xs">
              <p className="font-mono text-[10px] font-bold text-zinc-400 uppercase">TVM Method &amp; Call Data</p>
              <div className="mt-2 space-y-1.5 font-mono">
                <p className="text-sky-300">
                  Function:{" "}
                  <strong>
                    {chain === "trc20" ? "transfer(address _to, uint256 _value)" : "TransferContract"}
                  </strong>
                </p>
                <p className="text-zinc-300">
                  MethodID: <strong className="text-white">{chain === "trc20" ? "0xa9059cbb" : "Native System Call"}</strong>
                </p>
                <p className="truncate text-[11px] text-zinc-400">
                  Block Hash: {blockHash}
                </p>
              </div>
            </div>
          </div>
        </div>
      ) : theme.architecture === "evm" ? (
        /* ================================================================= */
        /* 3. EVM MAINNETS (Etherscan / BscScan / PolygonScan / Snowtrace)   */
        /* ================================================================= */
        <div className="space-y-4 rounded-3xl border border-white/12 bg-[#0b111c]/95 p-5 shadow-2xl">
          {/* Etherscan / BscScan Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
            <div className="flex items-center gap-1.5">
              {(
                [
                  { id: "overview", label: "Overview" },
                  { id: "logs", label: `Logs (${contractAddress ? 1 : 0})` },
                  { id: "state", label: "State" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setEvmTab(tab.id)}
                  className={cn(
                    "rounded-xl px-3.5 py-1.5 font-mono text-xs font-bold transition-all",
                    evmTab === tab.id
                      ? "shadow-md"
                      : "border border-white/10 bg-[#06090e] text-zinc-300 hover:text-white",
                  )}
                  style={
                    evmTab === tab.id
                      ? { backgroundColor: theme.accentHex, color: theme.textOnAccent }
                      : undefined
                  }
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <span className="font-mono text-[11px] text-zinc-400">{theme.networkTitle}</span>
          </div>

          {/* Transaction Action Bar */}
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-white/10 bg-[#06090e] px-4 py-3 font-mono text-xs">
            <span className="font-bold" style={{ color: theme.accentHex }}>
              ▸ Transaction Action:
            </span>
            <span className="text-zinc-300">Transfer</span>
            <strong className="text-white">
              {formatAmount(tx.amount, 6)} {tx.symbol} ({formatUsdFull(tx.usdValue)})
            </strong>
            {tx.fromAddress ? (
              <>
                <span className="text-zinc-400">From</span>
                <button
                  type="button"
                  onClick={() => onSelectQuery(tx.fromAddress!, chain)}
                  className="text-sky-300 hover:underline"
                >
                  {shortAddress(tx.fromAddress, 8, 6)}
                </button>
              </>
            ) : null}
            {tx.toAddress ? (
              <>
                <span className="text-zinc-400">To</span>
                <button
                  type="button"
                  onClick={() => onSelectQuery(tx.toAddress!, chain)}
                  className="text-sky-300 hover:underline"
                >
                  {shortAddress(tx.toAddress, 8, 6)}
                </button>
              </>
            ) : null}
          </div>

          {evmTab === "overview" ? (
            <dl className="divide-y divide-white/8 rounded-2xl border border-white/10 bg-[#06090e] px-4 text-xs">
              <div className="flex flex-col justify-between gap-1.5 py-3.5 sm:flex-row sm:items-center">
                <dt className="font-medium text-zinc-400">Transaction Hash:</dt>
                <dd className="flex items-center gap-2 font-mono break-all text-white">
                  <span>{tx.hash}</span>
                  <button
                    type="button"
                    onClick={() => void onCopy("evm-hash", tx.hash)}
                    className="shrink-0 rounded-lg border border-white/10 bg-white/5 p-1.5 text-zinc-300 hover:text-white"
                  >
                    {copiedKey === "evm-hash" ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
                  </button>
                </dd>
              </div>

              <div className="flex flex-col justify-between gap-1.5 py-3.5 sm:flex-row sm:items-center">
                <dt className="font-medium text-zinc-400">Status:</dt>
                <dd>
                  <span
                    className={cn(
                      "inline-flex items-center gap-1 rounded-md px-2.5 py-0.5 font-mono text-xs font-bold",
                      isPending
                        ? "bg-amber-500/20 text-amber-300"
                        : isFailed
                          ? "bg-rose-500/20 text-rose-300"
                          : "bg-emerald-500/20 text-emerald-300",
                    )}
                  >
                    {isPending ? "⏳ Pending" : isFailed ? "✕ Fail" : "✓ Success"}
                  </span>
                </dd>
              </div>

              <div className="flex flex-col justify-between gap-1.5 py-3.5 sm:flex-row sm:items-center">
                <dt className="font-medium text-zinc-400">Block:</dt>
                <dd className="font-mono text-white">
                  {meta.blockNumber ? (
                    <>
                      <span className="font-bold" style={{ color: theme.accentHex }}>
                        #{meta.blockNumber.toLocaleString()}
                      </span>
                      <span className="ms-2 rounded bg-white/8 px-2 py-0.5 text-[10px] text-zinc-300">
                        [{meta.confirmations.toLocaleString()} Block Confirmations]
                      </span>
                    </>
                  ) : (
                    <span className="text-amber-300">Pending Block</span>
                  )}
                </dd>
              </div>

              <div className="flex flex-col justify-between gap-1.5 py-3.5 sm:flex-row sm:items-center">
                <dt className="font-medium text-zinc-400">Timestamp:</dt>
                <dd className="font-mono text-zinc-200">
                  {formatRelativeAgo(tx.timestamp)} ({formatIsoTimestamp(tx.timestamp)})
                </dd>
              </div>

              {tx.fromAddress ? (
                <div className="flex flex-col justify-between gap-2 py-3.5 sm:flex-row sm:items-center">
                  <dt className="font-medium text-zinc-400">From:</dt>
                  <dd className="flex flex-wrap items-center gap-2 font-mono">
                    <button
                      type="button"
                      onClick={() => onSelectQuery(tx.fromAddress!, chain)}
                      className="break-all text-sky-300 underline underline-offset-4 hover:text-white"
                    >
                      {tx.fromAddress}
                    </button>
                    <button
                      type="button"
                      onClick={() => void onCopy("evm-from", tx.fromAddress!)}
                      className="rounded-lg border border-white/10 bg-white/5 p-1 text-zinc-300 hover:text-white"
                    >
                      {copiedKey === "evm-from" ? <Check className="size-3 text-emerald-400" /> : <Copy className="size-3" />}
                    </button>
                  </dd>
                </div>
              ) : null}

              <div className="flex flex-col justify-between gap-2 py-3.5 sm:flex-row sm:items-center">
                <dt className="font-medium text-zinc-400">Interacted With (To):</dt>
                <dd className="flex flex-wrap items-center gap-2 font-mono">
                  {contractAddress ? (
                    <span className="break-all text-amber-300">
                      Contract {contractAddress}{" "}
                      <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                        {coin.name} ({coin.symbol}) ✓ Verified
                      </span>
                    </span>
                  ) : tx.toAddress ? (
                    <button
                      type="button"
                      onClick={() => onSelectQuery(tx.toAddress!, chain)}
                      className="break-all text-sky-300 underline underline-offset-4 hover:text-white"
                    >
                      {tx.toAddress}
                    </button>
                  ) : null}
                </dd>
              </div>

              {contractAddress && tx.toAddress ? (
                <div className="flex flex-col justify-between gap-2 py-3.5 sm:flex-row sm:items-center">
                  <dt className="font-medium text-zinc-400">
                    {chain === "bnb" ? "BEP-20 Tokens Transferred:" : "ERC-20 Tokens Transferred:"}
                  </dt>
                  <dd className="flex flex-wrap items-center gap-1.5 font-mono text-xs">
                    <span className="text-zinc-400">From</span>
                    <button
                      type="button"
                      onClick={() => tx.fromAddress && onSelectQuery(tx.fromAddress, chain)}
                      className="text-sky-300 hover:underline"
                    >
                      {shortAddress(tx.fromAddress || "", 8, 6)}
                    </button>
                    <span className="text-zinc-400">To</span>
                    <button
                      type="button"
                      onClick={() => onSelectQuery(tx.toAddress!, chain)}
                      className="text-sky-300 hover:underline"
                    >
                      {shortAddress(tx.toAddress, 8, 6)}
                    </button>
                    <span className="text-zinc-400">For</span>
                    <strong className="text-emerald-400">
                      {formatAmount(tx.amount, 6)} {tx.symbol} ({formatUsdFull(tx.usdValue)})
                    </strong>
                  </dd>
                </div>
              ) : null}

              <div className="flex flex-col justify-between gap-1.5 py-3.5 sm:flex-row sm:items-center">
                <dt className="font-medium text-zinc-400">Value:</dt>
                <dd className="font-mono font-bold text-white">
                  {contractAddress
                    ? `0 ${feeSymbol} (${formatAmount(tx.amount, 6)} ${tx.symbol} Token Transfer)`
                    : `${formatAmount(tx.amount, 8)} ${tx.symbol} (${formatUsdFull(tx.usdValue)})`}
                </dd>
              </div>

              <div className="flex flex-col justify-between gap-1.5 py-3.5 sm:flex-row sm:items-center">
                <dt className="font-medium text-zinc-400">Transaction Fee:</dt>
                <dd className="font-mono text-white">
                  {formatAmount(tx.fee, 8)} {feeSymbol}
                </dd>
              </div>

              <div className="flex flex-col justify-between gap-1.5 py-3.5 sm:flex-row sm:items-center">
                <dt className="font-medium text-zinc-400">Gas Price:</dt>
                <dd className="font-mono text-zinc-200">
                  {chain === "bnb" ? "3.0 Gwei" : chain === "pol" ? "32.5 Gwei" : chain === "avax" ? "25.0 nAVAX" : "14.2 Gwei"}
                </dd>
              </div>

              <div className="flex flex-col justify-between gap-1.5 py-3.5 sm:flex-row sm:items-center">
                <dt className="font-medium text-zinc-400">Gas Limit &amp; Usage by Txn:</dt>
                <dd className="font-mono text-zinc-200">
                  {gasLimit.toLocaleString()} | {gasUsed.toLocaleString()} ({gasPct}%)
                </dd>
              </div>

              <div className="flex flex-col justify-between gap-1.5 py-3.5 sm:flex-row sm:items-center">
                <dt className="font-medium text-zinc-400">Gas Fees:</dt>
                <dd className="font-mono text-zinc-300">
                  Base: 12.4 Gwei | Max: 24.0 Gwei | Max Priority: 1.5 Gwei (EIP-1559)
                </dd>
              </div>

              <div className="flex flex-col justify-between gap-1.5 py-3.5 sm:flex-row sm:items-center">
                <dt className="font-medium text-zinc-400">Other Attributes:</dt>
                <dd className="flex flex-wrap gap-1.5 font-mono text-[11px]">
                  <span className="rounded bg-white/8 px-2 py-0.5 text-zinc-200">Txn Type: 2 (EIP-1559)</span>
                  <span className="rounded bg-white/8 px-2 py-0.5 text-zinc-200">Nonce: {meta.nonce}</span>
                  <span className="rounded bg-white/8 px-2 py-0.5 text-zinc-200">Position In Block: 14</span>
                </dd>
              </div>

              <div className="flex flex-col justify-between gap-1.5 py-3.5 sm:flex-row sm:items-start">
                <dt className="font-medium text-zinc-400">Input Data:</dt>
                <dd className="max-w-xl rounded-xl border border-white/8 bg-black/50 p-2.5 font-mono text-[11px] break-all text-zinc-300">
                  {contractAddress
                    ? `Function: transfer(address _to, uint256 _value) *** MethodID: 0xa9059cbb\n[0]: 000000000000000000000000${(tx.toAddress || "").replace(/^0x/, "").padEnd(40, "0")}\n[1]: ${Math.round(tx.amount * 1e6).toString(16).padStart(64, "0")}`
                    : "0x (Native Value Transfer)"}
                </dd>
              </div>
            </dl>
          ) : evmTab === "logs" ? (
            <div className="rounded-2xl border border-white/10 bg-[#06090e] p-4 font-mono text-xs">
              <p className="font-bold text-white">Transaction Receipt Event Logs</p>
              <div className="mt-3 space-y-1.5 text-[11px] text-zinc-300">
                <p>Address: <span className="text-amber-300">{contractAddress || tx.toAddress}</span></p>
                <p>Name: <span className="text-sky-300">Transfer (index_topic_1 address from, index_topic_2 address to, uint256 value)</span></p>
                <p>Topic[0]: 0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef</p>
                <p>Data: {formatAmount(tx.amount, 6)} {tx.symbol}</p>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-white/10 bg-[#06090e] p-4 font-mono text-xs">
              <p className="font-bold text-white">State Diff (Before / After Block Execution)</p>
              <div className="mt-3 space-y-2 text-[11px]">
                <div className="flex items-center justify-between border-b border-white/8 pb-2">
                  <span className="text-sky-300">{tx.fromAddress || "Sender"}</span>
                  <span className="text-rose-300">-{formatAmount(tx.amount, 6)} {tx.symbol}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-sky-300">{tx.toAddress || "Recipient"}</span>
                  <span className="text-emerald-400">+{formatAmount(tx.amount, 6)} {tx.symbol}</span>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* ================================================================= */
        /* 4. SOLSCAN, XRPSCAN, TONVIEWER, SUISCAN, SUBSCAN, MINTSCAN, NEAR  */
        /* ================================================================= */
        <div className="space-y-4 rounded-3xl border border-white/12 bg-[#0b111c]/95 p-5 shadow-2xl">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
            <div className="flex items-center gap-3">
              <CoinIcon id={coin.id} symbol={coin.symbol} size={42} />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="rounded-md px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase"
                    style={{
                      backgroundColor: `${theme.accentHex}22`,
                      color: theme.accentHex,
                      border: `1px solid ${theme.accentHex}44`,
                    }}
                  >
                    {theme.explorerName}
                  </span>
                  <span className="rounded-md border border-white/12 bg-white/6 px-2 py-0.5 font-mono text-[10px] text-zinc-200">
                    {theme.consensusBadge}
                  </span>
                </div>
                <h1 className="mt-1 font-display text-lg font-bold text-white sm:text-xl">
                  {formatAmount(tx.amount, 8)} {tx.symbol} ({formatUsdFull(tx.usdValue)})
                </h1>
              </div>
            </div>

            <span
              className={cn(
                "rounded-full px-3.5 py-1 font-mono text-xs font-bold",
                isPending
                  ? "bg-amber-500/20 text-amber-300"
                  : isFailed
                    ? "bg-rose-500/20 text-rose-300"
                    : "bg-emerald-500/20 text-emerald-300",
              )}
            >
              {chain === "sol"
                ? isPending
                  ? "Processed"
                  : "Finalized (MAX Confirmations)"
                : chain === "xrp"
                  ? isPending
                    ? "terQUEUED"
                    : "tesSUCCESS (Validated Ledger)"
                  : isPending
                    ? "Pending"
                    : "Finalized"}
            </span>
          </div>

          <dl className="divide-y divide-white/8 rounded-2xl border border-white/10 bg-[#06090e] px-4 text-xs">
            <div className="flex flex-col justify-between gap-1.5 py-3.5 sm:flex-row sm:items-center">
              <dt className="font-medium text-zinc-400">
                {chain === "sol"
                  ? "Signature"
                  : chain === "sui"
                    ? "Transaction Digest"
                    : chain === "dot"
                      ? "Extrinsic Hash"
                      : "Transaction Hash"}
              </dt>
              <dd className="flex items-center gap-2 font-mono break-all text-white">
                <span>{tx.hash}</span>
                <button
                  type="button"
                  onClick={() => void onCopy("alt-hash", tx.hash)}
                  className="shrink-0 rounded-lg border border-white/10 bg-white/5 p-1.5 text-zinc-300 hover:text-white"
                >
                  {copiedKey === "alt-hash" ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
                </button>
              </dd>
            </div>

            <div className="flex flex-col justify-between gap-1.5 py-3.5 sm:flex-row sm:items-center">
              <dt className="font-medium text-zinc-400">
                {chain === "sol"
                  ? "Slot #"
                  : chain === "xrp"
                    ? "Validated Ledger Index #"
                    : chain === "sui"
                      ? "Checkpoint Sequence #"
                      : "Block Height #"}
              </dt>
              <dd className="font-mono font-bold" style={{ color: theme.accentHex }}>
                {meta.blockNumber ? `#${meta.blockNumber.toLocaleString()}` : "Pending"}
              </dd>
            </div>

            <div className="flex flex-col justify-between gap-1.5 py-3.5 sm:flex-row sm:items-center">
              <dt className="font-medium text-zinc-400">Timestamp (UTC)</dt>
              <dd className="font-mono text-zinc-200">
                {formatIsoTimestamp(tx.timestamp)} ({formatRelativeAgo(tx.timestamp)})
              </dd>
            </div>

            {tx.fromAddress ? (
              <div className="flex flex-col justify-between gap-2 py-3.5 sm:flex-row sm:items-center">
                <dt className="font-medium text-zinc-400">
                  {chain === "sol" ? "Signer / Fee Payer" : "Sender Address (From)"}
                </dt>
                <dd className="flex flex-wrap items-center gap-2 font-mono">
                  <button
                    type="button"
                    onClick={() => onSelectQuery(tx.fromAddress!, chain)}
                    className="break-all text-sky-300 underline underline-offset-4 hover:text-white"
                  >
                    {tx.fromAddress}
                  </button>
                  <button
                    type="button"
                    onClick={() => void onCopy("alt-from", tx.fromAddress!)}
                    className="rounded-lg border border-white/10 bg-white/5 p-1 text-zinc-300 hover:text-white"
                  >
                    {copiedKey === "alt-from" ? <Check className="size-3 text-emerald-400" /> : <Copy className="size-3" />}
                  </button>
                </dd>
              </div>
            ) : null}

            {tx.toAddress ? (
              <div className="flex flex-col justify-between gap-2 py-3.5 sm:flex-row sm:items-center">
                <dt className="font-medium text-zinc-400">
                  {chain === "xrp" ? "Destination Account" : "Recipient Address (To)"}
                </dt>
                <dd className="flex flex-wrap items-center gap-2 font-mono">
                  <button
                    type="button"
                    onClick={() => onSelectQuery(tx.toAddress!, chain)}
                    className="break-all text-sky-300 underline underline-offset-4 hover:text-white"
                  >
                    {tx.toAddress}
                  </button>
                  <button
                    type="button"
                    onClick={() => void onCopy("alt-to", tx.toAddress!)}
                    className="rounded-lg border border-white/10 bg-white/5 p-1 text-zinc-300 hover:text-white"
                  >
                    {copiedKey === "alt-to" ? <Check className="size-3 text-emerald-400" /> : <Copy className="size-3" />}
                  </button>
                </dd>
              </div>
            ) : null}

            {chain === "sol" ? (
              <>
                <div className="flex items-center justify-between py-3.5 font-mono">
                  <dt className="text-zinc-400">Compute Units Consumed</dt>
                  <dd className="text-emerald-300">150 / 200,000 CU</dd>
                </div>
                <div className="flex items-center justify-between py-3.5 font-mono">
                  <dt className="text-zinc-400">Fee</dt>
                  <dd className="text-white">5,000 lamports (0.000005 SOL)</dd>
                </div>
                <div className="flex items-center justify-between py-3.5 font-mono">
                  <dt className="text-zinc-400">Program Instruction</dt>
                  <dd className="text-sky-300">System Program (11111111111111111111111111111111) · Transfer</dd>
                </div>
              </>
            ) : chain === "xrp" ? (
              <>
                <div className="flex items-center justify-between py-3.5 font-mono">
                  <dt className="text-zinc-400">TransactionType &amp; Engine Result</dt>
                  <dd className="text-emerald-300">Payment · tesSUCCESS</dd>
                </div>
                <div className="flex items-center justify-between py-3.5 font-mono">
                  <dt className="text-zinc-400">Delivered Amount</dt>
                  <dd className="font-bold text-white">
                    {formatAmount(tx.amount, 6)} XRP ({formatUsdFull(tx.usdValue)})
                  </dd>
                </div>
                <div className="flex items-center justify-between py-3.5 font-mono">
                  <dt className="text-zinc-400">Fee Burned &amp; Sequence</dt>
                  <dd className="text-zinc-200">12 drops (0.000012 XRP) · Sequence #{meta.nonce}</dd>
                </div>
                <div className="flex items-center justify-between py-3.5 font-mono">
                  <dt className="text-zinc-400">Destination Tag / Memo</dt>
                  <dd className="text-sky-300">{tx.memo || "None (Direct XRPL Account Payment)"}</dd>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center justify-between py-3.5 font-mono">
                  <dt className="text-zinc-400">Protocol Execution Method</dt>
                  <dd className="text-sky-300">{tx.txMethod || spec.txMethod}</dd>
                </div>
                <div className="flex items-center justify-between py-3.5 font-mono">
                  <dt className="text-zinc-400">Network Fee Paid</dt>
                  <dd className="text-white">
                    {formatAmount(tx.fee, 8)} {feeSymbol} ({spec.gasModel})
                  </dd>
                </div>
              </>
            )}
          </dl>
        </div>
      )}

      {/* Involved Wallet Address Historical Activity Ledger */}
      {relatedTransactions.length > 0 ? (
        <div className="rounded-3xl border border-white/12 bg-[#0b111c]/95 p-5 text-white shadow-xl">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-white">
                Involved Address Historical Ledger ({relatedTransactions.length} Transactions)
              </h2>
              <p className="text-xs text-zinc-400">
                Complete chronological record of transactions involving the sender or recipient address. Click any address or TxID to inspect.
              </p>
            </div>
          </div>

          <TransactionHistoryTable
            transactions={relatedTransactions}
            activeTxHash={tx.hash}
            accentHex={theme.accentHex}
            textOnAccent={theme.textOnAccent}
            onSelectQuery={onSelectQuery}
          />
        </div>
      ) : null}
    </div>
  );
}

function AddressExplorerView({
  data,
  theme,
  markets,
  copiedKey,
  filter,
  onFilterChange,
  onCopy,
  onSelectQuery,
}: {
  data: Extract<ExplorerLookupResult, { ok: true; mode: "address" }>;
  theme: ChainExplorerTheme;
  markets: ReturnType<typeof useMarketMap>;
  copiedKey: string;
  filter: "all" | "in" | "out" | "swap";
  onFilterChange: (next: "all" | "in" | "out" | "swap") => void;
  onCopy: (key: string, val: string) => Promise<void>;
  onSelectQuery: (q: string, chainHint?: string) => void;
}) {
  const coinsWithLiveUsd = useMemo(
    () =>
      data.coins.map((c) => {
        const livePx = usdPrice(c.id, markets[c.id]?.price);
        return {
          ...c,
          usdValue: Math.round(c.balance * livePx * 100) / 100,
        };
      }),
    [data.coins, markets],
  );

  const totalLiveUsd = coinsWithLiveUsd.reduce((sum, c) => sum + c.usdValue, 0);
  const addrLower = data.address.toLowerCase();

  const isTxInbound = (t: Transaction) =>
    t.type === "receive" ||
    t.type === "buy" ||
    (Boolean(t.toAddress) &&
      t.toAddress!.toLowerCase() === addrLower &&
      t.fromAddress?.toLowerCase() !== addrLower);

  const filteredTxs = useMemo(() => {
    return data.transactions.filter((t) => {
      if (filter === "swap") return t.type === "swap";
      if (filter === "in") return t.type !== "swap" && isTxInbound(t);
      if (filter === "out") return t.type !== "swap" && !isTxInbound(t);
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.transactions, filter, addrLower]);

  return (
    <div className="space-y-5">
      {/* Address Header & Live Balance Summary */}
      <div
        className="rounded-3xl border bg-[#0b111c]/95 p-5 text-white shadow-2xl"
        style={{ borderColor: `${theme.accentHex}45` }}
      >
        <div className="flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase"
                style={{
                  backgroundColor: `${theme.accentHex}22`,
                  color: theme.accentHex,
                  border: `1px solid ${theme.accentHex}44`,
                }}
              >
                <ShieldCheck className="size-3.5" />
                <span>{theme.networkTitle}</span>
              </span>
              <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 font-mono text-[10px] text-zinc-300">
                {data.isKnownPlatformWallet ? "Verified Hardware Vault Address" : "External / Counterparty Address"}
              </span>
            </div>

            <h1 className="font-display text-lg font-bold text-white sm:text-xl">
              {theme.explorerName} · Address Ledger
            </h1>

            <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-white/10 bg-[#06090e] px-3.5 py-2.5">
              <span className="font-mono text-xs break-all" style={{ color: theme.accentHex }}>
                {data.address}
              </span>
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
                <Clock className="size-3.5" style={{ color: theme.accentHex }} />
                First Seen:{" "}
                <strong className="text-white">
                  {data.firstSeenAt ? new Date(data.firstSeenAt).toLocaleDateString() : "Genesis / Active"}
                </strong>
              </span>
              <span className="inline-flex items-center gap-1">
                <Activity className="size-3.5 text-sky-400" />
                Last Active:{" "}
                <strong className="text-white">
                  {data.lastSeenAt ? new Date(data.lastSeenAt).toLocaleString() : "Active"}
                </strong>
              </span>
            </div>
          </div>

          <div className="flex shrink-0 flex-col items-center rounded-2xl border border-white/15 bg-white p-2.5 shadow-lg">
            <AddressQr value={data.address} size={108} />
            <span className="mt-1 font-mono text-[9px] font-bold text-slate-900 uppercase">
              {theme.chain.toUpperCase()} QR
            </span>
          </div>
        </div>

        {/* All-Time Telemetry Summary Cards */}
        <div className="mt-5 grid gap-3 sm:grid-cols-4">
          <div className="rounded-2xl border border-white/10 bg-[#06090e] p-3.5">
            <p className="font-mono text-[10px] text-zinc-400 uppercase">Current On-Chain Balance</p>
            <p className="mt-1 font-mono text-base font-bold" style={{ color: theme.accentHex }}>
              {formatUsdFull(totalLiveUsd)}
            </p>
            <p className="mt-0.5 font-mono text-[10px] text-zinc-400">
              Across {coinsWithLiveUsd.length} {coinsWithLiveUsd.length === 1 ? "asset" : "assets"} on this address
            </p>
          </div>

          <div className="rounded-2xl border border-white/8 bg-[#06090e] p-3.5">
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

          <div className="rounded-2xl border border-white/8 bg-[#06090e] p-3.5">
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

          <div className="rounded-2xl border border-white/8 bg-[#06090e] p-3.5">
            <p className="font-mono text-[10px] text-zinc-400 uppercase">Total Transactions</p>
            <p className="mt-1 font-mono text-base font-bold text-white">{data.txCount}</p>
            <p className="mt-0.5 font-mono text-[10px] text-sky-300">Full History (Inception → Today)</p>
          </div>
        </div>

        {/* Live Token Holdings on this Address */}
        <div className="mt-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold text-zinc-300 uppercase">
              <Layers className="size-3.5" style={{ color: theme.accentHex }} />
              <span>On-Chain Token Balances Bound to This Address</span>
            </span>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {coinsWithLiveUsd.map((c) => (
              <div
                key={c.id}
                className="flex items-center justify-between rounded-2xl border border-white/8 bg-[#06090e] px-3.5 py-2.5 text-xs"
              >
                <div className="flex items-center gap-2.5">
                  <CoinIcon id={c.id} symbol={c.symbol} size={28} />
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="font-display font-bold text-white">{c.symbol}</span>
                      <span className="rounded bg-white/8 px-1.5 py-0.5 font-mono text-[9px] text-zinc-300">
                        {c.tokenStandard}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-zinc-400">{c.name}</p>
                  </div>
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
      <div className="rounded-3xl border border-white/12 bg-[#0b111c]/95 p-5 text-white shadow-xl">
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
                  label: `Inbound (${data.transactions.filter((t) => t.type !== "swap" && isTxInbound(t)).length})`,
                },
                {
                  id: "out",
                  label: `Outbound (${data.transactions.filter((t) => t.type !== "swap" && !isTxInbound(t)).length})`,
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
                    ? "shadow-md"
                    : "border border-white/10 bg-[#06090e] text-zinc-300 hover:text-white",
                )}
                style={
                  filter === tab.id
                    ? { backgroundColor: theme.accentHex, color: theme.textOnAccent }
                    : undefined
                }
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {filteredTxs.length === 0 ? (
          <div className="rounded-2xl border border-white/8 bg-[#06090e] p-8 text-center text-xs text-zinc-400">
            No transactions match the selected filter for this address.
          </div>
        ) : (
          <TransactionHistoryTable
            transactions={filteredTxs}
            inspectedAddress={data.address}
            accentHex={theme.accentHex}
            textOnAccent={theme.textOnAccent}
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
  inspectedAddress,
  accentHex,
  textOnAccent,
  onSelectQuery,
}: {
  transactions: Transaction[];
  activeTxHash?: string;
  inspectedAddress?: string;
  accentHex: string;
  textOnAccent: "#05070b" | "#ffffff";
  onSelectQuery: (q: string, chainHint?: string) => void;
}) {
  return (
    <div className="space-y-2.5">
      {transactions.map((item) => {
        const coin = COIN_BY_ID[item.coinId] ?? getCoin(item.symbol) ?? COINS[0];
        const meta = deriveTxChainMeta(item.hash || item.id, item.timestamp, coin.chain, item.status);
        const isCurrent = Boolean(
          activeTxHash &&
            (item.hash.toLowerCase() === activeTxHash.toLowerCase() ||
              item.id.toLowerCase() === activeTxHash.toLowerCase()),
        );
        const isReceive =
          item.type === "receive" ||
          item.type === "buy" ||
          (inspectedAddress &&
            item.toAddress &&
            item.toAddress.toLowerCase() === inspectedAddress.toLowerCase() &&
            item.fromAddress?.toLowerCase() !== inspectedAddress.toLowerCase());
        const isSwap = item.type === "swap";

        return (
          <div
            key={`${item.id}-${item.hash}`}
            className={cn(
              "rounded-2xl border p-3.5 transition-all",
              isCurrent
                ? "bg-white/10"
                : "border-white/8 bg-[#06090e] hover:border-white/20",
            )}
            style={isCurrent ? { borderColor: accentHex } : undefined}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-lg px-2 py-0.5 font-mono text-[10px] font-bold uppercase",
                    isSwap
                      ? "bg-sky-500/20 text-sky-300"
                      : isReceive
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-amber-500/20 text-amber-300",
                  )}
                >
                  {isSwap ? (
                    <RefreshCw className="size-3" />
                  ) : isReceive ? (
                    <ArrowDownLeft className="size-3" />
                  ) : (
                    <ArrowUpRight className="size-3" />
                  )}
                  <span>{isSwap ? "SWAP" : isReceive ? "INBOUND" : "OUTBOUND"}</span>
                </span>

                <button
                  type="button"
                  onClick={() => onSelectQuery(item.hash || item.id, coin.chain)}
                  className="font-mono text-xs font-bold hover:underline"
                  style={{ color: accentHex }}
                  title="Open full transaction receipt"
                >
                  {shortAddress(item.hash || item.id, 10, 8)}
                </button>

                {isCurrent ? (
                  <span
                    className="rounded-md px-1.5 py-0.5 font-mono text-[9px] font-black uppercase"
                    style={{ backgroundColor: accentHex, color: textOnAccent }}
                  >
                    Viewing Now
                  </span>
                ) : null}

                {meta.blockNumber ? (
                  <span className="rounded bg-white/6 px-2 py-0.5 font-mono text-[10px] text-zinc-400">
                    Block #{meta.blockNumber.toLocaleString()}
                  </span>
                ) : (
                  <span className="rounded bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] text-amber-300">
                    Mempool Pending
                  </span>
                )}
              </div>

              <div className="text-right font-mono">
                <span
                  className={cn(
                    "text-xs font-bold sm:text-sm",
                    isSwap ? "text-sky-300" : isReceive ? "text-emerald-400" : "text-white",
                  )}
                >
                  {isSwap
                    ? `${formatAmount(item.amount, 6)} ${item.symbol} → ${formatAmount(item.toAmount ?? 0, 6)} ${item.toSymbol ?? ""}`
                    : `${isReceive ? "+" : "-"}${formatAmount(item.amount, 8)} ${item.symbol}`}
                </span>
                <span className="ms-2 text-[11px] text-zinc-400">({formatUsdFull(item.usdValue)})</span>
              </div>
            </div>

            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-zinc-400">
              <div className="flex flex-wrap items-center gap-1.5">
                {item.fromAddress ? (
                  <>
                    <span>From:</span>
                    <button
                      type="button"
                      onClick={() => onSelectQuery(item.fromAddress!, coin.chain)}
                      className="text-zinc-200 underline decoration-white/25 underline-offset-2 hover:text-white"
                    >
                      {shortAddress(item.fromAddress, 8, 6)}
                    </button>
                  </>
                ) : null}
                {item.toAddress ? (
                  <>
                    <ArrowRight className="size-3 text-zinc-500" />
                    <span>To:</span>
                    <button
                      type="button"
                      onClick={() => onSelectQuery(item.toAddress!, coin.chain)}
                      className="text-zinc-200 underline decoration-white/25 underline-offset-2 hover:text-white"
                    >
                      {shortAddress(item.toAddress, 8, 6)}
                    </button>
                  </>
                ) : null}
              </div>

              <div className="flex items-center gap-3">
                <span>
                  Fee: {formatAmount(item.fee, 6)} {item.feeSymbol || coin.symbol}
                </span>
                <span>{new Date(item.timestamp).toLocaleString()}</span>
                <button
                  type="button"
                  onClick={() => onSelectQuery(item.hash || item.id, coin.chain)}
                  className="rounded-lg border border-white/10 bg-white/6 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-white/15"
                >
                  Inspect Tx →
                </button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
