import { COIN_BY_ID, type CoinMeta } from "@/lib/coins";

export interface ExplorerInfo {
  name: string;
  domain: string;
  txUrl: (hash: string) => string;
  addressUrl: (address: string) => string;
}

const EXPLORERS: Record<string, ExplorerInfo> = {
  btc: {
    name: "Mempool",
    domain: "mempool.space",
    txUrl: (h) => `https://mempool.space/tx/${h.replace(/^0x/, "")}`,
    addressUrl: (a) => `https://mempool.space/address/${a}`,
  },
  eth: {
    name: "Etherscan",
    domain: "etherscan.io",
    txUrl: (h) => `https://etherscan.io/tx/${h}`,
    addressUrl: (a) => `https://etherscan.io/address/${a}`,
  },
  trc20: {
    name: "Tronscan",
    domain: "tronscan.org",
    txUrl: (h) => `https://tronscan.org/#/transaction/${h.replace(/^0x/, "")}`,
    addressUrl: (a) => `https://tronscan.org/#/address/${a}`,
  },
  trx: {
    name: "Tronscan",
    domain: "tronscan.org",
    txUrl: (h) => `https://tronscan.org/#/transaction/${h.replace(/^0x/, "")}`,
    addressUrl: (a) => `https://tronscan.org/#/address/${a}`,
  },
  bnb: {
    name: "BscScan",
    domain: "bscscan.com",
    txUrl: (h) => `https://bscscan.com/tx/${h}`,
    addressUrl: (a) => `https://bscscan.com/address/${a}`,
  },
  sol: {
    name: "Solscan",
    domain: "solscan.io",
    txUrl: (h) => `https://solscan.io/tx/${h}`,
    addressUrl: (a) => `https://solscan.io/account/${a}`,
  },
  xrp: {
    name: "XRPSCAN",
    domain: "xrpscan.com",
    txUrl: (h) => `https://xrpscan.com/tx/${h.replace(/^0x/, "")}`,
    addressUrl: (a) => `https://xrpscan.com/account/${a}`,
  },
  ada: {
    name: "Cardanoscan",
    domain: "cardanoscan.io",
    txUrl: (h) => `https://cardanoscan.io/transaction/${h.replace(/^0x/, "")}`,
    addressUrl: (a) => `https://cardanoscan.io/address/${a}`,
  },
  doge: {
    name: "Blockchair",
    domain: "blockchair.com",
    txUrl: (h) => `https://blockchair.com/dogecoin/transaction/${h.replace(/^0x/, "")}`,
    addressUrl: (a) => `https://blockchair.com/dogecoin/address/${a}`,
  },
  ton: {
    name: "Tonviewer",
    domain: "tonviewer.com",
    txUrl: (h) => `https://tonviewer.com/transaction/${h.replace(/^0x/, "")}`,
    addressUrl: (a) => `https://tonviewer.com/${a}`,
  },
  avax: {
    name: "Snowtrace",
    domain: "snowtrace.io",
    txUrl: (h) => `https://snowtrace.io/tx/${h}`,
    addressUrl: (a) => `https://snowtrace.io/address/${a}`,
  },
  dot: {
    name: "Subscan",
    domain: "polkadot.subscan.io",
    txUrl: (h) => `https://polkadot.subscan.io/extrinsic/${h}`,
    addressUrl: (a) => `https://polkadot.subscan.io/account/${a}`,
  },
  ltc: {
    name: "Litecoin Space",
    domain: "litecoinspace.org",
    txUrl: (h) => `https://litecoinspace.org/tx/${h.replace(/^0x/, "")}`,
    addressUrl: (a) => `https://litecoinspace.org/address/${a}`,
  },
  near: {
    name: "NearBlocks",
    domain: "nearblocks.io",
    txUrl: (h) => `https://nearblocks.io/txns/${h.replace(/^0x/, "")}`,
    addressUrl: (a) => `https://nearblocks.io/address/${a}`,
  },
  atom: {
    name: "Mintscan",
    domain: "mintscan.io",
    txUrl: (h) => `https://www.mintscan.io/cosmos/tx/${h.replace(/^0x/, "")}`,
    addressUrl: (a) => `https://www.mintscan.io/cosmos/address/${a}`,
  },
  sui: {
    name: "Suiscan",
    domain: "suiscan.xyz",
    txUrl: (h) => `https://suiscan.xyz/mainnet/tx/${h}`,
    addressUrl: (a) => `https://suiscan.xyz/mainnet/account/${a}`,
  },
  pol: {
    name: "PolygonScan",
    domain: "polygonscan.com",
    txUrl: (h) => `https://polygonscan.com/tx/${h}`,
    addressUrl: (a) => `https://polygonscan.com/address/${a}`,
  },
};

export function getExplorer(chainOrCoinId: string): ExplorerInfo {
  const coin = COIN_BY_ID[chainOrCoinId];
  const chain = coin ? coin.chain : chainOrCoinId;
  return (
    EXPLORERS[chain] ?? {
      name: "Block Explorer",
      domain: "blockchair.com",
      txUrl: (h) => `https://blockchair.com/search?q=${encodeURIComponent(h)}`,
      addressUrl: (a) => `https://blockchair.com/search?q=${encodeURIComponent(a)}`,
    }
  );
}

/** Official Trust Wallet token standard / network badge */
export function tokenStandardBadge(coin: CoinMeta): string {
  if (coin.id === "tether" && coin.chain === "trc20") return "TRC20";
  if (coin.chain === "eth" && coin.id !== "ethereum") return "ERC20";
  if (coin.chain === "bnb" && coin.id === "binancecoin") return "BEP20";
  if (coin.chain === "avax") return "C-Chain";
  return "COIN";
}

/** Derive deterministic block height & confirmations from tx hash and timestamp */
export function deriveTxChainMeta(hash: string, timestamp: number, chain = "eth", status = "confirmed") {
  let seed = 0;
  for (let i = 0; i < hash.length; i++) {
    seed = (seed * 31 + hash.charCodeAt(i)) >>> 0;
  }
  const baseBlocks: Record<string, number> = {
    btc: 884_210,
    ltc: 2_861_400,
    doge: 5_612_800,
    eth: 21_890_400,
    trc20: 88_790_000,
    trx: 88_790_000,
    bnb: 46_810_200,
    sol: 318_500_900,
    xrp: 94_310_500,
    ada: 11_480_200,
    ton: 45_920_100,
    dot: 24_710_800,
    near: 141_620_000,
    atom: 24_590_300,
    sui: 112_840_000,
    pol: 68_120_000,
    avax: 57_400_100,
  };
  const base = baseBlocks[chain] ?? 19_500_000;
  const blockNumber = status === "pending" ? null : base + (seed % 45_000);
  const elapsedSec = Math.max(1, Math.floor((Date.now() - timestamp) / 1000));
  const blockTimeSec = chain === "btc" ? 600 : chain === "eth" ? 12 : 3;
  const confirmations =
    status === "pending"
      ? Math.min(2, Math.floor(elapsedSec / 8))
      : status === "failed"
        ? 0
        : Math.max(19, Math.min(4_800, Math.floor(elapsedSec / blockTimeSec) + 19 + (seed % 24)));
  const nonce = (seed % 140) + 1;
  const confirmedSRs = 19 + (seed % 8);
  const bandwidth = 310 + (seed % 90);
  const energy = 64_100 + (seed % 1_900);

  const isUtxo = chain === "btc" || chain === "ltc" || chain === "doge" || chain === "ada";
  const vsize =
    chain === "btc" || chain === "ltc"
      ? 141 + (seed % 18)
      : chain === "doge"
        ? 226 + (seed % 24)
        : chain === "ada"
          ? 297 + (seed % 32)
          : bandwidth;
  const weight = vsize * 4;
  const gasUsed = isUtxo
    ? 0
    : chain === "sol"
      ? 150 + (seed % 350)
      : chain === "trc20" || chain === "trx"
        ? energy
        : 46_109 + (seed % 4_200);
  const gasLimit = isUtxo
    ? 0
    : chain === "sol"
      ? 200_000
      : chain === "trc20" || chain === "trx"
        ? 100_000
        : 65_000;

  return {
    blockNumber,
    confirmations,
    nonce,
    confirmedSRs,
    bandwidth,
    energy,
    vsize,
    weight,
    gasUsed,
    gasLimit,
  };
}

/** Build standard BIP-21 / EIP-681 payment URI for QR codes */
export function buildPaymentUri(coin: CoinMeta, address: string, amount?: string | number): string {
  const amt = Number(amount);
  if (!address) return "";
  if (!Number.isFinite(amt) || amt <= 0) return address;
  const schemeMap: Record<string, string> = {
    btc: "bitcoin",
    eth: "ethereum",
    trc20: "tron",
    trx: "tron",
    sol: "solana",
    xrp: "ripple",
    doge: "dogecoin",
    ltc: "litecoin",
    bnb: "bnb",
    pol: "polygon",
    ton: "ton",
  };
  const scheme = schemeMap[coin.chain];
  if (!scheme) return `${address}?amount=${amt}`;
  return `${scheme}:${address}?amount=${amt}`;
}
