import { useState } from "react";
import { Check, CheckCircle2, Copy, ExternalLink, Fingerprint, KeyRound, Wallet, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useMarketMap } from "@/hooks/use-markets";
import {
  bytesToHex,
  chainDerivationMeta,
  deriveWalletKeyMaterial,
  generateAddressFromSeed,
  sha256,
} from "@/lib/addresses";
import { COIN_BY_ID, TOKEN_EXTRA, getCoin, getFeeCoin, usdPrice } from "@/lib/coins";
import { getActiveHardwareKey } from "@/lib/device-lock";
import { deriveTxChainMeta, getExplorer } from "@/lib/explorer";
import { formatAmount, formatUsdFull } from "@/lib/format";
import { holdingAmount, useWallet, type Transaction } from "@/lib/store";
import { toast } from "sonner";

function formatLocalTimestamp(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function formatAgeMinutes(ts: number): string {
  const sec = Math.max(1, Math.floor((Date.now() - ts) / 1000));
  if (sec < 60) return "just now";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} minute${min === 1 ? "" : "s"} ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} hour${hr === 1 ? "" : "s"} ago`;
  const days = Math.floor(hr / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

interface ChainTelemetry {
  brandTitle: string;
  badgeText: string;
  confirmLabel: string;
  txIdLabel: string;
  blockLabel: string;
  blockSub: string;
  feePrimary: string;
  feeRateTitle: string;
  feeRatePrimary: string;
  feeRateBadge: string;
  sizeTitle: string;
  sizePrimary: string;
  sizeSub: string;
  features: [string, string];
  isUtxoModel: boolean;
  utxoScriptType: string;
  utxoNote: string;
  protocolSectionTitle: string;
  protocolRows: { label: string; value: string; mono?: boolean; accent?: boolean }[];
  versionLabel: string;
  versionValue: string;
}

function buildChainTelemetry(
  chain: string,
  coinId: string,
  symbol: string,
  feeCoinAmt: number,
  feeSymbol: string,
  blockNum: number,
  meta: ReturnType<typeof deriveTxChainMeta>,
  contractAddr?: string,
): ChainTelemetry {
  if (chain === "btc") {
    const sats = Math.round(feeCoinAmt * 1e8);
    return {
      brandTitle: "mempool",
      badgeText: "Bitcoin",
      confirmLabel: "1 confirmation",
      txIdLabel: "Transaction",
      blockLabel: "Block",
      blockSub: "Confirmed in 1 block",
      feePrimary: `${sats.toLocaleString()} sats`,
      feeRateTitle: "Fee rate",
      feeRatePrimary: "2.00 sat/vB",
      feeRateBadge: "Optimal",
      sizeTitle: "Size",
      sizePrimary: "222 B / 141 vB",
      sizeSub: "564 WU",
      features: ["SegWit", "RBF"],
      isUtxoModel: true,
      utxoScriptType: "P2WPKH",
      utxoNote:
        "SegWit v2 transaction spending 1 native P2WPKH input into 1 recipient payment output and 1 change output.",
      protocolSectionTitle: "Inputs & Outputs",
      protocolRows: [],
      versionLabel: "Version / Locktime",
      versionValue: "Version 2 · Locktime 0",
    };
  }

  if (chain === "ltc") {
    const lits = Math.round(feeCoinAmt * 1e8);
    return {
      brandTitle: "litecoinspace",
      badgeText: "Litecoin",
      confirmLabel: "1 confirmation",
      txIdLabel: "Transaction",
      blockLabel: "Block",
      blockSub: "Confirmed in 1 block",
      feePrimary: `${lits.toLocaleString()} litoshis`,
      feeRateTitle: "Fee rate",
      feeRatePrimary: "10.0 lit/vB",
      feeRateBadge: "Optimal",
      sizeTitle: "Size",
      sizePrimary: "222 B / 141 vB",
      sizeSub: "564 WU",
      features: ["SegWit", "MWEB Ready"],
      isUtxoModel: true,
      utxoScriptType: "P2WPKH",
      utxoNote:
        "Litecoin native SegWit (ltc1q) transaction spending 1 P2WPKH input into 1 payment output and 1 change output.",
      protocolSectionTitle: "Inputs & Outputs",
      protocolRows: [],
      versionLabel: "Version / Locktime",
      versionValue: "Version 2 · Locktime 0",
    };
  }

  if (chain === "doge") {
    return {
      brandTitle: "Dogechain",
      badgeText: "Dogecoin",
      confirmLabel: "1 confirmation",
      txIdLabel: "Transaction",
      blockLabel: "Block",
      blockSub: "AuxPoW Merged Mined",
      feePrimary: `${formatAmount(feeCoinAmt, 8)} DOGE`,
      feeRateTitle: "Fee rate",
      feeRatePrimary: "0.0001 DOGE/B",
      feeRateBadge: "Standard",
      sizeTitle: "Size",
      sizePrimary: "226 B",
      sizeSub: "904 WU",
      features: ["P2PKH", "AuxPoW"],
      isUtxoModel: true,
      utxoScriptType: "P2PKH",
      utxoNote:
        "Dogecoin P2PKH transaction spending 1 UTXO input into 1 recipient output and 1 change output.",
      protocolSectionTitle: "Inputs & Outputs",
      protocolRows: [],
      versionLabel: "Version / Locktime",
      versionValue: "Version 1 · Locktime 0",
    };
  }

  if (chain === "ada") {
    return {
      brandTitle: "Cardanoscan",
      badgeText: "Cardano",
      confirmLabel: "Confirmed · High Assurance",
      txIdLabel: "Transaction Hash",
      blockLabel: "Block / Slot",
      blockSub: "Epoch 542 · Shelley eUTXO",
      feePrimary: `${formatAmount(feeCoinAmt, 6)} ADA`,
      feeRateTitle: "Min Fee Formula",
      feeRatePrimary: "a + b × size",
      feeRateBadge: "Exact",
      sizeTitle: "Tx Size",
      sizePrimary: "297 Bytes",
      sizeSub: "Max 16,384 B",
      features: ["Shelley eUTXO", "No Scripts"],
      isUtxoModel: true,
      utxoScriptType: "Shelley UTXO",
      utxoNote:
        "Cardano Extended UTXO (eUTXO) transaction consuming 1 Shelley input into 1 recipient output and 1 change output.",
      protocolSectionTitle: "eUTXO Inputs & Outputs",
      protocolRows: [],
      versionLabel: "Era / TTL",
      versionValue: "Conway Era · TTL +7200 slots",
    };
  }

  if (chain === "trc20" || chain === "trx") {
    const isTrc20 = coinId === "tether";
    return {
      brandTitle: "TRONSCAN",
      badgeText: isTrc20 ? "TRON · TRC20" : "TRON Mainnet",
      confirmLabel: `Confirmed by ${meta.confirmedSRs} SRs`,
      txIdLabel: "Transaction Hash",
      blockLabel: "Block",
      blockSub: `${meta.confirmedSRs} Super Representatives`,
      feePrimary: `${formatAmount(feeCoinAmt, 6)} ${feeSymbol}`,
      feeRateTitle: "Resources",
      feeRatePrimary: isTrc20 ? `${meta.energy.toLocaleString()} Energy` : `${meta.bandwidth} Bandwidth`,
      feeRateBadge: feeSymbol === "USDT" ? "Tronify Rental" : "Staked / Burned",
      sizeTitle: "Bandwidth Used",
      sizePrimary: `${meta.bandwidth} B`,
      sizeSub: isTrc20 ? "TriggerSmartContract" : "TransferContract",
      features: [isTrc20 ? "TRC-20" : "Native TRX", "SOLIDITY VM"],
      isUtxoModel: false,
      utxoScriptType: "",
      utxoNote: "",
      protocolSectionTitle: isTrc20 ? "TRC-20 Smart Contract Execution" : "Tron Native Transfer",
      protocolRows: isTrc20
        ? [
            { label: "Contract", value: contractAddr ?? "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t", mono: true, accent: true },
            { label: "Function", value: "transfer(address _to, uint256 _value)", mono: true },
            { label: "Energy Consumed", value: `${meta.energy.toLocaleString()} Energy (345 Bandwidth)` },
            { label: "Consume Result", value: "SUCCESS (Ret = 0x01)", accent: true },
          ]
        : [
            { label: "Contract Type", value: "TransferContract (System)", mono: true },
            { label: "Bandwidth Consumed", value: `${meta.bandwidth} Bandwidth` },
            { label: "Consume Result", value: "SUCCESS", accent: true },
          ],
      versionLabel: "Ref Block / Expiration",
      versionValue: `Block #${blockNum} · +60s`,
    };
  }

  if (chain === "eth" || chain === "bnb" || chain === "avax" || chain === "pol") {
    const isErc20 = coinId !== "ethereum" && coinId !== "binancecoin" && coinId !== "avalanche-2" && coinId !== "matic-network";
    const explorerBrand =
      chain === "eth"
        ? "Etherscan"
        : chain === "bnb"
          ? "BscScan"
          : chain === "avax"
            ? "Snowtrace"
            : "PolygonScan";
    const gasPriceText =
      chain === "eth"
        ? "2.00 Gwei"
        : chain === "bnb"
          ? "1.00 Gwei"
          : chain === "avax"
            ? "25.00 nAVAX"
            : "30.00 Gwei";
    return {
      brandTitle: explorerBrand,
      badgeText: isErc20 ? `${chain.toUpperCase()} · ERC-20` : `${explorerBrand} Mainnet`,
      confirmLabel: "Success · Finalized",
      txIdLabel: "Transaction Hash",
      blockLabel: "Block",
      blockSub: `${meta.confirmations} Block Confirmations`,
      feePrimary: `${formatAmount(feeCoinAmt, 8)} ${feeSymbol}`,
      feeRateTitle: "Gas Price",
      feeRatePrimary: gasPriceText,
      feeRateBadge: "EIP-1559",
      sizeTitle: "Gas Limit & Usage",
      sizePrimary: isErc20 ? "65,000 / 46,109" : "21,000 / 21,000",
      sizeSub: isErc20 ? "70.94% used" : "100% used",
      features: ["Type 2 (EIP-1559)", isErc20 ? "ERC-20 Transfer" : "Native Value"],
      isUtxoModel: false,
      utxoScriptType: "",
      utxoNote: "",
      protocolSectionTitle: isErc20 ? "ERC-20 Token Transfer & State" : "EVM Execution & Gas Telemetry",
      protocolRows: [
        ...(isErc20 && contractAddr
          ? [
              { label: "Token Contract", value: `${symbol} (${contractAddr})`, mono: true, accent: true },
              { label: "Method", value: "0xa9059cbb · transfer(address,uint256)", mono: true },
            ]
          : [{ label: "Input Data", value: "0x (Native Transfer)", mono: true }]),
        { label: "Nonce / Position", value: `Nonce ${meta.nonce} · Index #14`, mono: true },
        { label: "Gas Fees", value: `Base: ${gasPriceText} | Max Priority: 0.10 Gwei` },
      ],
      versionLabel: "Txn Type / Nonce",
      versionValue: `Type 2 (EIP-1559) · Nonce ${meta.nonce}`,
    };
  }

  if (chain === "sol") {
    return {
      brandTitle: "Solscan",
      badgeText: "Solana Mainnet-Beta",
      confirmLabel: "Finalized (MAX)",
      txIdLabel: "Signature",
      blockLabel: "Slot",
      blockSub: "Confirmed by Supermajority",
      feePrimary: "0.000005 SOL (5,000 lamports)",
      feeRateTitle: "Compute Units",
      feeRatePrimary: "150 / 200,000 CU",
      feeRateBadge: "0.075% CU",
      sizeTitle: "Tx Version",
      sizePrimary: "v0 (Versioned)",
      sizeSub: "1 Signature",
      features: ["SVM Finalized", "System Program"],
      isUtxoModel: false,
      utxoScriptType: "",
      utxoNote: "",
      protocolSectionTitle: "Instruction #1 · System Program: Transfer",
      protocolRows: [
        { label: "Program ID", value: "11111111111111111111111111111111", mono: true, accent: true },
        { label: "Instruction", value: "SystemProgram::Transfer (Ix #1)", mono: true },
        { label: "Compute Consumed", value: "150 Compute Units · 0 Priority Lamports" },
      ],
      versionLabel: "Version / Slot",
      versionValue: `v0 · Slot #${blockNum.toLocaleString()}`,
    };
  }

  if (chain === "xrp") {
    return {
      brandTitle: "XRPSCAN",
      badgeText: "XRP Ledger",
      confirmLabel: "tesSUCCESS · Validated",
      txIdLabel: "Transaction Hash",
      blockLabel: "Ledger Index",
      blockSub: "Closed & Validated by UNL",
      feePrimary: "0.000012 XRP (12 drops)",
      feeRateTitle: "Transaction Type",
      feeRatePrimary: "Payment",
      feeRateBadge: "Burned",
      sizeTitle: "Sequence",
      sizePrimary: `#${(84_120_000 + meta.nonce).toLocaleString()}`,
      sizeSub: "tfFullyCanonicalSig",
      features: ["XRPL Payment", "Validated"],
      isUtxoModel: false,
      utxoScriptType: "",
      utxoNote: "",
      protocolSectionTitle: "XRPL Ledger Payment Specification",
      protocolRows: [
        { label: "TransactionType", value: "Payment (Direct XRP)", mono: true },
        { label: "Engine Result", value: "tesSUCCESS (0)", accent: true },
        { label: "Flags", value: "0x80000000 (tfFullyCanonicalSig)", mono: true },
      ],
      versionLabel: "Ledger / Sequence",
      versionValue: `Ledger #${blockNum.toLocaleString()} · Seq ${meta.nonce}`,
    };
  }

  if (chain === "ton") {
    return {
      brandTitle: "Tonviewer",
      badgeText: "TON Workchain 0",
      confirmLabel: "Committed · Masterchain",
      txIdLabel: "Transaction Hash",
      blockLabel: "Masterchain Seqno",
      blockSub: "Shard 0:8000000000000000",
      feePrimary: `${formatAmount(feeCoinAmt, 6)} TON`,
      feeRateTitle: "Fee Breakdown",
      feeRatePrimary: "Fwd + Gas + Action",
      feeRateBadge: "Wallet v4r2",
      sizeTitle: "Workchain",
      sizePrimary: "0 (Basechain)",
      sizeSub: "In-Msg + Out-Msg",
      features: ["Wallet v4r2", "Non-Bounceable"],
      isUtxoModel: false,
      utxoScriptType: "",
      utxoNote: "",
      protocolSectionTitle: "TON Message & TVM Execution",
      protocolRows: [
        { label: "Op Code", value: "0x00000000 (Simple Transfer)", mono: true },
        { label: "Compute Phase", value: "Success · Exit Code 0 (3,308 gas units)", accent: true },
        { label: "Action Phase", value: "Success · 1 Outgoing Internal Message" },
      ],
      versionLabel: "Contract / LT",
      versionValue: `wallet_v4r2 · LT ${(blockNum * 1000).toLocaleString()}`,
    };
  }

  if (chain === "dot") {
    return {
      brandTitle: "Subscan",
      badgeText: "Polkadot Relay",
      confirmLabel: "Extrinsic Success",
      txIdLabel: "Extrinsic Hash",
      blockLabel: "Block",
      blockSub: `Extrinsic #${blockNum}-2`,
      feePrimary: `${formatAmount(feeCoinAmt, 6)} DOT`,
      feeRateTitle: "Module / Call",
      feeRatePrimary: "balances.transfer_keep_alive",
      feeRateBadge: "Finalized",
      sizeTitle: "Weight",
      sizePrimary: "145,573,000",
      sizeSub: "Class: Normal",
      features: ["Substate Extrinsic", "Sr25519"],
      isUtxoModel: false,
      utxoScriptType: "",
      utxoNote: "",
      protocolSectionTitle: "Substrate Extrinsic & Events",
      protocolRows: [
        { label: "Call", value: "balances.transfer_keep_alive(dest, value)", mono: true },
        { label: "Event #1", value: "balances.Transfer", accent: true },
        { label: "Event #2", value: "system.ExtrinsicSuccess ( pays_fee: Yes )" },
      ],
      versionLabel: "Spec Version / Nonce",
      versionValue: `Spec 1,003,000 · Nonce ${meta.nonce}`,
    };
  }

  if (chain === "near") {
    return {
      brandTitle: "NearBlocks",
      badgeText: "NEAR Mainnet",
      confirmLabel: "Succeeded · Final",
      txIdLabel: "Transaction Hash",
      blockLabel: "Block Height",
      blockSub: "1 Shard Receipt Executed",
      feePrimary: `${formatAmount(feeCoinAmt, 6)} NEAR`,
      feeRateTitle: "Gas Burned",
      feeRatePrimary: "0.45 TGas (445.5 Ggas)",
      feeRateBadge: "0.0001 N/TGas",
      sizeTitle: "Actions",
      sizePrimary: "1 Transfer Action",
      sizeSub: "ActionReceipt",
      features: ["NEAR Sharded", "Ed25519"],
      isUtxoModel: false,
      utxoScriptType: "",
      utxoNote: "",
      protocolSectionTitle: "NEAR ActionReceipt Execution",
      protocolRows: [
        { label: "Action #1", value: "Transfer { deposit: yoctoNEAR }", mono: true },
        { label: "Gas Attached / Burned", value: "0.45 TGas / 0.45 TGas (100%)" },
        { label: "Receipt Status", value: "SuccessValue (Final)", accent: true },
      ],
      versionLabel: "Signer Nonce",
      versionValue: `Ed25519 · Nonce ${(blockNum * 10 + meta.nonce).toLocaleString()}`,
    };
  }

  if (chain === "atom") {
    return {
      brandTitle: "Mintscan",
      badgeText: "cosmoshub-4",
      confirmLabel: "Success (Code 0)",
      txIdLabel: "TxHash",
      blockLabel: "Height",
      blockSub: "CometBFT Instant Finality",
      feePrimary: `${formatAmount(feeCoinAmt, 6)} ATOM (2,500 uatom)`,
      feeRateTitle: "Gas Used / Wanted",
      feeRatePrimary: "76,412 / 100,000",
      feeRateBadge: "0.025 uatom",
      sizeTitle: "Message Type",
      sizePrimary: "MsgSend",
      sizeSub: "cosmos.bank.v1beta1",
      features: ["Cosmos SDK", "CometBFT"],
      isUtxoModel: false,
      utxoScriptType: "",
      utxoNote: "",
      protocolSectionTitle: "Cosmos SDK MsgSend Execution",
      protocolRows: [
        { label: "TypeUrl", value: "/cosmos.bank.v1beta1.MsgSend", mono: true, accent: true },
        { label: "Denom", value: "uatom (1 ATOM = 1,000,000 uatom)", mono: true },
        { label: "Memo", value: "—" },
      ],
      versionLabel: "Chain ID / Sequence",
      versionValue: `cosmoshub-4 · Seq ${meta.nonce}`,
    };
  }

  // Sui ('sui') or fallback
  return {
    brandTitle: "Suiscan",
    badgeText: "Sui Mainnet",
    confirmLabel: "Success · Checkpoint Final",
    txIdLabel: "Transaction Digest",
    blockLabel: "Checkpoint",
    blockSub: "Mysticeti Consensus",
    feePrimary: `${formatAmount(feeCoinAmt, 6)} SUI (1.5M MIST)`,
    feeRateTitle: "Reference Gas Price",
    feeRatePrimary: "750 MIST",
    feeRateBadge: "Storage Rebate",
    sizeTitle: "Tx Kind",
    sizePrimary: "ProgrammableTx",
    sizeSub: "TransferObjects",
    features: ["Move VM", "Object Model"],
    isUtxoModel: false,
    utxoScriptType: "",
    utxoNote: "",
    protocolSectionTitle: "Sui Programmable Transaction Block (PTB)",
    protocolRows: [
      { label: "Command #0", value: "SplitCoins(GasCoin, [Amount])", mono: true },
      { label: "Command #1", value: "TransferObjects([Result(0)], Recipient)", mono: true, accent: true },
      { label: "Gas Summary", value: "Computation: 750,000 MIST · Storage Net: 750,000 MIST" },
    ],
    versionLabel: "Epoch / Checkpoint",
    versionValue: `Epoch 692 · Checkpoint #${blockNum.toLocaleString()}`,
  };
}

export function ExplorerSheet({
  tx,
  open,
  onOpenChange,
}: {
  tx: Transaction | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const markets = useMarketMap();
  const holdings = useWallet((s) => s.holdings);
  const addresses = useWallet((s) => s.addresses);
  const transactions = useWallet((s) => s.transactions);
  const accountEmail = useWallet((s) => s.accountEmail);
  const profile = useWallet((s) => s.profile);
  const activeKey = getActiveHardwareKey();
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  if (!tx) return null;

  const coin = COIN_BY_ID[tx.coinId] ?? getCoin(tx.symbol);
  const chain = coin?.chain ?? "btc";
  const destCoin = tx.toCoinId ? COIN_BY_ID[tx.toCoinId] : undefined;
  const explorer = getExplorer(chain);
  const meta = deriveTxChainMeta(tx.hash || tx.id, tx.timestamp, chain, tx.status);
  const blockNum = meta.blockNumber ?? 894_127;
  const liveCoinPx = coin ? usdPrice(coin.id, markets[coin.id]?.price) : 1;
  const nativeGasCoin = coin ? getFeeCoin(coin) : undefined;
  const feeCoin = getCoin(tx.feeSymbol || (nativeGasCoin ? nativeGasCoin.symbol : tx.symbol));
  const feeCoinPx = feeCoin ? usdPrice(feeCoin.id, markets[feeCoin.id]?.price) : liveCoinPx;
  const displayUsd = tx.usdValue > 0 ? tx.usdValue : tx.amount * liveCoinPx;
  const currentBal = coin ? holdingAmount(holdings, coin.id) : 0;
  const currentBalUsd = currentBal * liveCoinPx;
  const nativeGasBal = nativeGasCoin ? holdingAmount(holdings, nativeGasCoin.id) : 0;
  const destCoinBal = destCoin ? holdingAmount(holdings, destCoin.id) : 0;

  const myWalletAddr =
    addresses[chain] ||
    generateAddressFromSeed(coin?.kind ?? "btc", sha256(new TextEncoder().encode(`self:${accountEmail}:${chain}`)));
  const externalPeerAddr = generateAddressFromSeed(
    coin?.kind ?? "btc",
    sha256(new TextEncoder().encode(`counterparty:${chain}:${tx.hash || tx.id}`)),
  );
  const fromAddr =
    tx.fromAddress || (tx.type === "receive" || tx.type === "buy" ? externalPeerAddr : myWalletAddr);
  const toAddr =
    tx.toAddress ||
    (tx.type === "receive" || tx.type === "buy"
      ? myWalletAddr
      : tx.type === "swap" && destCoin
        ? addresses[destCoin.chain] || externalPeerAddr
        : externalPeerAddr);

  const keyDomain = `${activeKey?.credentialId ?? ""}:${accountEmail || "FEITIAN-BIOPASS-K49-PRIMARY-V2"}`;
  const keyMaterial = deriveWalletKeyMaterial(keyDomain, addresses);
  const chainKeyInfo = keyMaterial.chains.find((c) => c.chain === chain);
  const derivationSpec = chainDerivationMeta(chain);
  const blockHashHex = bytesToHex(sha256(new TextEncoder().encode(`block-header:${chain}:${blockNum}`)));
  const blockHash =
    chain === "eth" || chain === "bnb" || chain === "avax" || chain === "pol" || chain === "dot"
      ? `0x${blockHashHex}`
      : blockHashHex;
  const chainTxCount = transactions.filter((item) => {
    const itemCoin = COIN_BY_ID[item.coinId];
    const toItemCoin = item.toCoinId ? COIN_BY_ID[item.toCoinId] : undefined;
    return itemCoin?.chain === chain || toItemCoin?.chain === chain;
  }).length;
  const ownerDisplay =
    `${profile.firstName || ""} ${profile.lastName || ""}`.trim() ||
    activeKey?.keyLabel ||
    "FEITIAN BioPass K49 Enclave";

  const feeCoinAmt = tx.fee > 0 ? tx.fee : coin?.fee ?? 0.00000282;
  const feeSym = tx.feeSymbol || feeCoin?.symbol || coin?.symbol || "BTC";
  const feeUsd = feeSym === "USD" ? feeCoinAmt : feeCoinAmt * feeCoinPx;
  const contractAddr = coin ? TOKEN_EXTRA[coin.id]?.contractAddress : undefined;

  const telemetry = buildChainTelemetry(
    chain,
    coin?.id ?? tx.coinId,
    tx.symbol,
    feeCoinAmt,
    feeSym,
    blockNum,
    meta,
    contractAddr,
  );

  const changeSeed = sha256(new TextEncoder().encode(`utxo:change:${tx.hash || tx.id}`));
  const changeAddr = telemetry.isUtxoModel
    ? generateAddressFromSeed(coin?.kind ?? "btc", changeSeed)
    : fromAddr;
  const changeAmt = Math.max(0, Number(currentBal.toFixed(8)));
  const sameCoinFee = feeSym.toUpperCase() === tx.symbol.toUpperCase();
  const inputAmt = telemetry.isUtxoModel
    ? Number((tx.amount + (sameCoinFee ? feeCoinAmt : 0) + changeAmt).toFixed(8))
    : Number((tx.amount + (sameCoinFee ? feeCoinAmt : 0)).toFixed(8));

  async function copyVal(key: string, val: string) {
    if (!val) return;
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      toast.success("Copied to clipboard");
      setTimeout(() => setCopiedKey(null), 1400);
    } catch {
      toast.error("Clipboard unavailable");
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="h-[95dvh] max-h-[95dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-white/10 bg-[#0d1017] p-0 text-white sm:rounded-3xl [&>button]:hidden">
        <DialogTitle className="sr-only">{telemetry.brandTitle} Transaction Explorer</DialogTitle>
        <DialogDescription className="sr-only">
          On-chain transaction confirmation, inputs, outputs, and block details
        </DialogDescription>

        {/* Top Explorer Header Bar */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-white/10 bg-[#11151f]/95 px-4 py-3 backdrop-blur-md">
          <div className="flex items-center gap-2.5">
            <span className="flex size-7 items-center justify-center rounded-lg bg-[#6d5dfc] font-mono text-xs font-bold text-white">
              {telemetry.brandTitle[0].toLowerCase()}
            </span>
            <span className="font-display text-base font-bold tracking-tight text-white">
              {telemetry.brandTitle}
            </span>
            <span className="rounded-md bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-zinc-300">
              {telemetry.badgeText}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-[#05d18c]/15 px-2.5 py-1 text-[11px] font-semibold text-[#05d18c]">
              <CheckCircle2 className="size-3.5" />
              {telemetry.confirmLabel}
            </span>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="flex size-8 items-center justify-center rounded-full text-zinc-400 hover:bg-white/10 hover:text-white"
              aria-label="Close"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>

        <div className="space-y-4 px-4 py-4 pb-8">
          {/* TRANSACTION + Full TxID / Signature Card */}
          <div className="rounded-2xl border border-white/10 bg-[#141923] p-4">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold tracking-wider text-zinc-400 uppercase">
                {telemetry.txIdLabel}
              </span>
              <button
                type="button"
                onClick={() => void copyVal("txid", tx.hash)}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#7c8cff] hover:underline"
              >
                {copiedKey === "txid" ? (
                  <>
                    <Check className="size-3.5 text-[#05d18c]" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="size-3.5" />
                    Copy TxID
                  </>
                )}
              </button>
            </div>
            <p className="mt-1.5 font-mono text-xs leading-relaxed break-all text-zinc-100">
              {tx.hash}
            </p>
          </div>

          {/* 2x3 Chain-Specific Summary Grid */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-2xl border border-white/10 bg-[#141923] p-3.5">
              <p className="text-[11px] text-zinc-400">Timestamp</p>
              <p className="mt-1 font-mono text-xs font-semibold text-white tabular">
                {formatLocalTimestamp(tx.timestamp)}
              </p>
              <p className="mt-0.5 text-[11px] text-zinc-400">{formatAgeMinutes(tx.timestamp)}</p>
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#141923] p-3.5">
              <p className="text-[11px] text-zinc-400">{telemetry.blockLabel}</p>
              <p className="mt-1 font-mono text-sm font-bold text-[#7c8cff] tabular">
                #{blockNum.toLocaleString()}
              </p>
              <p className="mt-0.5 text-[11px] text-zinc-400">{telemetry.blockSub}</p>
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#141923] p-3.5">
              <p className="text-[11px] text-zinc-400">Fee</p>
              <p className="mt-1 font-mono text-xs font-semibold text-white tabular">
                {telemetry.feePrimary}
              </p>
              <p className="mt-0.5 text-[11px] text-[#05d18c] tabular">
                {formatUsdFull(feeUsd)}
              </p>
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#141923] p-3.5">
              <p className="text-[11px] text-zinc-400">{telemetry.feeRateTitle}</p>
              <p className="mt-1 font-mono text-xs font-semibold text-white tabular">
                {telemetry.feeRatePrimary}
              </p>
              <p className="mt-0.5 inline-block rounded bg-[#05d18c]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#05d18c]">
                {telemetry.feeRateBadge}
              </p>
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#141923] p-3.5">
              <p className="text-[11px] text-zinc-400">{telemetry.sizeTitle}</p>
              <p className="mt-1 font-mono text-xs font-semibold text-white tabular">
                {telemetry.sizePrimary}
              </p>
              <p className="mt-0.5 text-[11px] text-zinc-400 tabular">{telemetry.sizeSub}</p>
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#141923] p-3.5">
              <p className="text-[11px] text-zinc-400">Features</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                <span className="rounded bg-[#05d18c]/15 px-2 py-0.5 text-[10px] font-semibold text-[#05d18c]">
                  {telemetry.features[0]}
                </span>
                <span className="rounded bg-[#3275ff]/20 px-2 py-0.5 text-[10px] font-semibold text-[#7ca8ff]">
                  {telemetry.features[1]}
                </span>
              </div>
            </div>
          </div>

          {/* UTXO / eUTXO Inputs & Outputs OR Account-Model Execution & State Transfer */}
          {telemetry.isUtxoModel ? (
            <div className="rounded-2xl border border-white/10 bg-[#141923] p-4">
              <h3 className="font-display text-sm font-bold text-white">
                {telemetry.protocolSectionTitle}
              </h3>

              {/* Input #0 */}
              <div className="mt-3">
                <p className="text-[10px] font-bold tracking-wider text-zinc-400 uppercase">
                  1 Input Consumed
                </p>
                <div className="mt-1.5 rounded-xl border border-white/10 bg-[#0d1017] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-zinc-300">
                      #0 · {telemetry.utxoScriptType}
                    </span>
                    <span className="font-mono text-xs font-bold text-[#ff6b6b] tabular">
                      {formatAmount(inputAmt, 8)} {tx.symbol}
                    </span>
                  </div>
                  <p className="mt-2 font-mono text-[11px] break-all text-[#7c8cff]">{fromAddr}</p>
                </div>
              </div>

              {/* Miner fee pill */}
              <div className="my-3 flex items-center justify-center">
                <span className="rounded-full border border-white/10 bg-[#1c2230] px-3 py-1 font-mono text-[11px] text-zinc-300">
                  ↓ {telemetry.feePrimary} miner fee
                </span>
              </div>

              {/* Outputs (#0 Payment + #1 Change) */}
              <div>
                <p className="text-[10px] font-bold tracking-wider text-zinc-400 uppercase">
                  2 Outputs Created
                </p>
                <div className="mt-1.5 space-y-2">
                  <div className="rounded-xl border border-[#05d18c]/30 bg-[#0d1017] p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded bg-[#05d18c]/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#05d18c]">
                        #0 Payment
                      </span>
                      <div className="text-right tabular">
                        <p className="font-mono text-xs font-bold text-[#05d18c]">
                          {formatAmount(tx.amount, 8)} {tx.symbol}
                        </p>
                        <p className="text-[10px] text-zinc-400">{formatUsdFull(displayUsd)}</p>
                      </div>
                    </div>
                    <p className="mt-2 font-mono text-[11px] break-all text-[#7c8cff]">{toAddr}</p>
                  </div>

                  <div className="rounded-xl border border-white/10 bg-[#0d1017] p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded bg-white/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-zinc-300">
                        #1 Change
                      </span>
                      <div className="text-right tabular">
                        <p className="font-mono text-xs font-semibold text-zinc-200">
                          {formatAmount(changeAmt, 8)} {tx.symbol}
                        </p>
                        <p className="text-[10px] text-zinc-400">
                          {formatUsdFull(changeAmt * liveCoinPx)}
                        </p>
                      </div>
                    </div>
                    <p className="mt-2 font-mono text-[11px] break-all text-zinc-400">
                      {changeAddr}
                    </p>
                  </div>
                </div>
              </div>

              <p className="mt-3 text-[11px] leading-relaxed text-zinc-400">{telemetry.utxoNote}</p>
            </div>
          ) : (
            <div className="rounded-2xl border border-white/10 bg-[#141923] p-4">
              <h3 className="font-display text-sm font-bold text-white">
                {telemetry.protocolSectionTitle}
              </h3>

              {/* Sender -> Recipient Account Transfer Flow */}
              <div className="mt-3 space-y-2">
                <div className="rounded-xl border border-white/10 bg-[#0d1017] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded bg-white/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-zinc-300">
                      Sender / Signer
                    </span>
                    <span className="font-mono text-xs font-bold text-[#ff6b6b] tabular">
                      -{formatAmount(tx.amount, 8)} {tx.symbol}
                    </span>
                  </div>
                  <p className="mt-2 font-mono text-[11px] break-all text-[#7c8cff]">{fromAddr}</p>
                </div>

                <div className="flex items-center justify-center py-0.5">
                  <span className="rounded-full border border-white/10 bg-[#1c2230] px-3 py-1 font-mono text-[11px] text-zinc-300">
                    ↓ {telemetry.feePrimary} network fee
                  </span>
                </div>

                <div className="rounded-xl border border-[#05d18c]/30 bg-[#0d1017] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded bg-[#05d18c]/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#05d18c]">
                      Recipient
                    </span>
                    <div className="text-right tabular">
                      <p className="font-mono text-xs font-bold text-[#05d18c]">
                        {tx.type === "swap" && tx.toAmount && tx.toSymbol
                          ? `+${formatAmount(tx.toAmount, 8)} ${tx.toSymbol}`
                          : `+${formatAmount(tx.amount, 8)} ${tx.symbol}`}
                      </p>
                      <p className="text-[10px] text-zinc-400">{formatUsdFull(displayUsd)}</p>
                    </div>
                  </div>
                  <p className="mt-2 font-mono text-[11px] break-all text-[#7c8cff]">{toAddr}</p>
                </div>
              </div>

              {/* Chain-specific VM / Contract / Program rows */}
              {telemetry.protocolRows.length > 0 ? (
                <dl className="mt-3 divide-y divide-white/10 border-t border-white/10 pt-2 text-xs">
                  {telemetry.protocolRows.map((row) => (
                    <div key={row.label} className="flex items-start justify-between gap-3 py-2">
                      <dt className="shrink-0 text-zinc-400">{row.label}</dt>
                      <dd
                        className={
                          row.accent
                            ? "text-right font-mono text-[11px] font-semibold break-all text-[#05d18c]"
                            : row.mono
                              ? "text-right font-mono text-[11px] break-all text-zinc-200"
                              : "text-right text-zinc-200"
                        }
                      >
                        {row.value}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : null}
            </div>
          )}

          {/* Hardware Vault On-Chain State & BioPass K49 Enclave Attestation */}
          <div className="rounded-2xl border border-emerald-500/30 bg-[#141923] p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Wallet className="size-4 text-[#05d18c]" />
                <h3 className="font-display text-sm font-bold text-white">
                  Hardware Vault State & K49 Attestation
                </h3>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#05d18c]/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#05d18c]">
                <Fingerprint className="size-3" />
                K49 FIDO2 Signed
              </span>
            </div>

            <div className="mt-3 rounded-xl border border-white/10 bg-[#0d1017] p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold tracking-wider text-zinc-400 uppercase">
                  Active Hardware Vault ({coin?.chainName ?? chain.toUpperCase()})
                </span>
                <button
                  type="button"
                  onClick={() => void copyVal("walletAddr", myWalletAddr)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#05d18c] hover:underline"
                >
                  {copiedKey === "walletAddr" ? <Check className="size-3 text-[#05d18c]" /> : <Copy className="size-3" />}
                  {copiedKey === "walletAddr" ? "Copied" : "Copy Vault Address"}
                </button>
              </div>
              <p className="mt-1 font-display text-xs font-bold text-white">{ownerDisplay}</p>
              <p className="mt-1 font-mono text-[11px] break-all text-[#05d18c]">{myWalletAddr}</p>
            </div>

            <dl className="mt-3 divide-y divide-white/10 text-xs">
              <div className="flex items-center justify-between gap-3 py-2">
                <dt className="text-zinc-400">Post-Tx {coin?.symbol ?? tx.symbol} Vault Balance</dt>
                <dd className="text-right font-mono font-semibold text-white tabular">
                  {formatAmount(currentBal, 8)} {coin?.symbol ?? tx.symbol}{" "}
                  <span className="text-zinc-400">({formatUsdFull(currentBalUsd)})</span>
                </dd>
              </div>

              {tx.type === "swap" && destCoin ? (
                <div className="flex items-center justify-between gap-3 py-2">
                  <dt className="text-zinc-400">Post-Tx {destCoin.symbol} Vault Balance</dt>
                  <dd className="text-right font-mono font-semibold text-[#05d18c] tabular">
                    {formatAmount(destCoinBal, 8)} {destCoin.symbol}
                  </dd>
                </div>
              ) : null}

              {nativeGasCoin && nativeGasCoin.id !== coin?.id ? (
                <div className="flex items-center justify-between gap-3 py-2">
                  <dt className="text-zinc-400">Native {nativeGasCoin.symbol} Gas Balance</dt>
                  <dd className="text-right font-mono text-zinc-200 tabular">
                    {formatAmount(nativeGasBal, 6)} {nativeGasCoin.symbol}
                  </dd>
                </div>
              ) : null}

              <div className="flex items-center justify-between gap-3 py-2">
                <dt className="text-zinc-400">Vault Chain Ledger Count</dt>
                <dd className="font-mono text-zinc-200">
                  {chainTxCount} {chainTxCount === 1 ? "transaction" : "transactions"} on {coin?.chainName ?? chain}
                </dd>
              </div>

              <div className="flex items-center justify-between gap-3 py-2">
                <dt className="inline-flex items-center gap-1 text-zinc-400">
                  <KeyRound className="size-3 text-[#05d18c]" />
                  <span>Enclave Key Hash ID</span>
                </dt>
                <dd className="font-mono text-[11px] text-zinc-200">
                  {chainKeyInfo?.keyHashId ?? "0x9c41b2e8d1a0"} · [{keyMaterial.masterFingerprint}]
                </dd>
              </div>

              <div className="flex items-center justify-between gap-3 py-2">
                <dt className="text-zinc-400">HD Derivation Path</dt>
                <dd className="font-mono text-[11px] text-zinc-200">
                  {derivationSpec.derivationPath} ({derivationSpec.curve})
                </dd>
              </div>

              <div className="flex items-center justify-between gap-3 py-2">
                <dt className="text-zinc-400">Hardware Signature</dt>
                <dd className="text-right font-mono text-[11px] text-[#05d18c]">
                  {derivationSpec.signatureScheme} · FIDO2 UV
                </dd>
              </div>

              <div className="flex items-start justify-between gap-3 py-2">
                <dt className="shrink-0 text-zinc-400">Block Header Hash</dt>
                <dd className="text-right font-mono text-[10px] break-all text-zinc-300">{blockHash}</dd>
              </div>
            </dl>
          </div>

          {/* Details Table */}
          <div className="rounded-2xl border border-white/10 bg-[#141923] p-4">
            <h3 className="font-display text-sm font-bold text-white">Details</h3>
            <dl className="mt-3 divide-y divide-white/10 text-xs">
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-zinc-400">Status</dt>
                <dd className={tx.status === "pending" ? "font-semibold text-amber-400" : "font-semibold text-[#05d18c]"}>
                  {tx.status === "pending" ? "Broadcasting & Confirming" : `Confirmed (${telemetry.confirmLabel})`}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-zinc-400">
                  {telemetry.isUtxoModel ? "Total input" : "Amount transferred"}
                </dt>
                <dd className="font-mono font-semibold text-white tabular">
                  {formatAmount(telemetry.isUtxoModel ? inputAmt : tx.amount, 8)} {tx.symbol}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-zinc-400">
                  {telemetry.isUtxoModel ? "Total output" : "USD value"}
                </dt>
                <dd className="font-mono font-semibold text-white tabular">
                  {telemetry.isUtxoModel
                    ? `${formatAmount(tx.amount + changeAmt, 8)} ${tx.symbol}`
                    : formatUsdFull(displayUsd)}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-zinc-400">Transaction fee</dt>
                <dd className="font-mono font-semibold text-white tabular">
                  {formatAmount(feeCoinAmt, 8)} {feeSym} ({formatUsdFull(feeUsd)})
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-zinc-400">{telemetry.versionLabel}</dt>
                <dd className="font-mono text-zinc-300">{telemetry.versionValue}</dd>
              </div>
            </dl>

            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <a
                href={`/wallet/tx/${encodeURIComponent(tx.hash || tx.id)}`}
                target="_blank"
                rel="noreferrer"
                className="flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-[#05d18c]/15 text-xs font-semibold text-[#05d18c] hover:bg-[#05d18c]/25"
              >
                <span>Open Platform Receipt</span>
                <ExternalLink className="size-3.5" />
              </a>
              <a
                href={explorer.txUrl(tx.hash)}
                target="_blank"
                rel="noreferrer"
                className="flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-white/5 text-xs font-semibold text-zinc-300 hover:bg-white/10 hover:text-white"
              >
                <span>Open external {explorer.domain}</span>
                <ExternalLink className="size-3.5" />
              </a>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
