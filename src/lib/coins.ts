export type AddressKind =
  | "evm"
  | "btc"
  | "sol"
  | "tron"
  | "cosmos"
  | "ton"
  | "xrp"
  | "cardano"
  | "doge"
  | "ltc"
  | "polkadot"
  | "near"
  | "sui";

export interface CoinMeta {
  id: string;
  symbol: string;
  name: string;
  chain: string;
  chainName: string;
  kind: AddressKind;
  decimals: number;
  fee: number;
  feeCoinId: string;
  fallbackPrice: number;
  color: string;
  image: string;
  binance: string | null;
}

export interface TokenExtraMeta {
  about: string;
  contractAddress?: string;
  circulatingSupply: number;
  totalSupply: number;
  holders: number;
  liquidityRatio: number;
  website: string;
  xHandle: string;
}

export const COINS: CoinMeta[] = [
  {
    id: "bitcoin",
    symbol: "BTC",
    name: "Bitcoin",
    chain: "btc",
    chainName: "Bitcoin",
    kind: "btc",
    decimals: 8,
    fee: 0.00000282,
    feeCoinId: "bitcoin",
    fallbackPrice: 96500,
    color: "#f7931a",
    image: "https://coin-images.coingecko.com/coins/images/1/small/bitcoin.png",
    binance: "BTCUSDT",
  },
  {
    id: "ethereum",
    symbol: "ETH",
    name: "Ethereum",
    chain: "eth",
    chainName: "Ethereum",
    kind: "evm",
    decimals: 18,
    fee: 0.000042,
    feeCoinId: "ethereum",
    fallbackPrice: 2650,
    color: "#627eea",
    image: "/icons/eth.png",
    binance: "ETHUSDT",
  },
  {
    id: "tether",
    symbol: "USDT",
    name: "Tether USDT",
    chain: "trc20",
    chainName: "Tron",
    kind: "tron",
    decimals: 6,
    fee: 13.5,
    feeCoinId: "tron",
    fallbackPrice: 0.999419,
    color: "#26a17b",
    image: "/icons/usdt-trc20.png",
    binance: "USDTTRY",
  },
  {
    id: "binancecoin",
    symbol: "BNB",
    name: "BNB",
    chain: "bnb",
    chainName: "BNB Smart Chain",
    kind: "evm",
    decimals: 18,
    fee: 0.000021,
    feeCoinId: "binancecoin",
    fallbackPrice: 640,
    color: "#f3ba2f",
    image: "https://coin-images.coingecko.com/coins/images/825/small/bnb-icon2_2x.png",
    binance: "BNBUSDT",
  },
  {
    id: "solana",
    symbol: "SOL",
    name: "Solana",
    chain: "sol",
    chainName: "Solana",
    kind: "sol",
    decimals: 9,
    fee: 0.000005,
    feeCoinId: "solana",
    fallbackPrice: 185,
    color: "#9945ff",
    image: "https://coin-images.coingecko.com/coins/images/4128/small/solana.png",
    binance: "SOLUSDT",
  },
  {
    id: "ripple",
    symbol: "XRP",
    name: "XRP",
    chain: "xrp",
    chainName: "XRP Ledger",
    kind: "xrp",
    decimals: 6,
    fee: 0.000012,
    feeCoinId: "ripple",
    fallbackPrice: 2.45,
    color: "#23292f",
    image: "https://coin-images.coingecko.com/coins/images/44/small/xrp-symbol-white-128.png",
    binance: "XRPUSDT",
  },
  {
    id: "usd-coin",
    symbol: "USDC",
    name: "USD Coin",
    chain: "eth",
    chainName: "Ethereum",
    kind: "evm",
    decimals: 6,
    fee: 0.00013,
    feeCoinId: "ethereum",
    fallbackPrice: 1,
    color: "#2775ca",
    image: "https://coin-images.coingecko.com/coins/images/6319/small/usdc.png",
    binance: "USDCUSDT",
  },
  {
    id: "cardano",
    symbol: "ADA",
    name: "Cardano",
    chain: "ada",
    chainName: "Cardano",
    kind: "cardano",
    decimals: 6,
    fee: 0.168421,
    feeCoinId: "cardano",
    fallbackPrice: 0.78,
    color: "#0033ad",
    image: "https://coin-images.coingecko.com/coins/images/975/small/cardano.png",
    binance: "ADAUSDT",
  },
  {
    id: "dogecoin",
    symbol: "DOGE",
    name: "Dogecoin",
    chain: "doge",
    chainName: "Dogecoin",
    kind: "doge",
    decimals: 8,
    fee: 0.0226,
    feeCoinId: "dogecoin",
    fallbackPrice: 0.25,
    color: "#c2a633",
    image: "https://coin-images.coingecko.com/coins/images/5/small/dogecoin.png",
    binance: "DOGEUSDT",
  },
  {
    id: "the-open-network",
    symbol: "TON",
    name: "Toncoin",
    chain: "ton",
    chainName: "TON",
    kind: "ton",
    decimals: 9,
    fee: 0.0055,
    feeCoinId: "the-open-network",
    fallbackPrice: 3.75,
    color: "#0098ea",
    image: "https://coin-images.coingecko.com/coins/images/17980/small/ton_symbol.png",
    binance: "TONUSDT",
  },
  {
    id: "tron",
    symbol: "TRX",
    name: "TRON",
    chain: "trx",
    chainName: "Tron",
    kind: "tron",
    decimals: 6,
    fee: 1.1,
    feeCoinId: "tron",
    fallbackPrice: 0.269,
    color: "#ff0013",
    image: "/icons/trx.png",
    binance: "TRXUSDT",
  },
  {
    id: "avalanche-2",
    symbol: "AVAX",
    name: "Avalanche",
    chain: "avax",
    chainName: "Avalanche C-Chain",
    kind: "evm",
    decimals: 18,
    fee: 0.000525,
    feeCoinId: "avalanche-2",
    fallbackPrice: 26,
    color: "#e84142",
    image: "https://coin-images.coingecko.com/coins/images/12559/small/Avalanche_Circle_RedWhite_Trans.png",
    binance: "AVAXUSDT",
  },
  {
    id: "chainlink",
    symbol: "LINK",
    name: "Chainlink",
    chain: "eth",
    chainName: "Ethereum",
    kind: "evm",
    decimals: 18,
    fee: 0.00013,
    feeCoinId: "ethereum",
    fallbackPrice: 18.5,
    color: "#2a5ada",
    image: "https://coin-images.coingecko.com/coins/images/877/small/chainlink-new-logo.png",
    binance: "LINKUSDT",
  },
  {
    id: "polkadot",
    symbol: "DOT",
    name: "Polkadot",
    chain: "dot",
    chainName: "Polkadot",
    kind: "polkadot",
    decimals: 10,
    fee: 0.0154,
    feeCoinId: "polkadot",
    fallbackPrice: 5.1,
    color: "#e6007a",
    image: "https://coin-images.coingecko.com/coins/images/12171/small/polkadot.png",
    binance: "DOTUSDT",
  },
  {
    id: "uniswap",
    symbol: "UNI",
    name: "Uniswap",
    chain: "eth",
    chainName: "Ethereum",
    kind: "evm",
    decimals: 18,
    fee: 0.00013,
    feeCoinId: "ethereum",
    fallbackPrice: 9.8,
    color: "#ff007a",
    image: "https://coin-images.coingecko.com/coins/images/12504/small/uniswap-logo.png",
    binance: "UNIUSDT",
  },
  {
    id: "litecoin",
    symbol: "LTC",
    name: "Litecoin",
    chain: "ltc",
    chainName: "Litecoin",
    kind: "ltc",
    decimals: 8,
    fee: 0.0000141,
    feeCoinId: "litecoin",
    fallbackPrice: 115,
    color: "#345d9d",
    image: "https://coin-images.coingecko.com/coins/images/2/small/litecoin.png",
    binance: "LTCUSDT",
  },
  {
    id: "near",
    symbol: "NEAR",
    name: "NEAR Protocol",
    chain: "near",
    chainName: "NEAR",
    kind: "near",
    decimals: 12,
    fee: 0.00045,
    feeCoinId: "near",
    fallbackPrice: 3.4,
    color: "#000000",
    image: "https://coin-images.coingecko.com/coins/images/10365/small/near.png",
    binance: "NEARUSDT",
  },
  {
    id: "cosmos",
    symbol: "ATOM",
    name: "Cosmos",
    chain: "atom",
    chainName: "Cosmos Hub",
    kind: "cosmos",
    decimals: 6,
    fee: 0.0025,
    feeCoinId: "cosmos",
    fallbackPrice: 4.8,
    color: "#2e3148",
    image: "https://coin-images.coingecko.com/coins/images/1481/small/cosmos_hub.png",
    binance: "ATOMUSDT",
  },
  {
    id: "sui",
    symbol: "SUI",
    name: "Sui",
    chain: "sui",
    chainName: "Sui",
    kind: "sui",
    decimals: 9,
    fee: 0.0015,
    feeCoinId: "sui",
    fallbackPrice: 3.3,
    color: "#6fbcf0",
    image: "https://coin-images.coingecko.com/coins/images/26375/small/sui-ocean-square.png",
    binance: "SUIUSDT",
  },
  {
    id: "matic-network",
    symbol: "POL",
    name: "Polygon",
    chain: "pol",
    chainName: "Polygon",
    kind: "evm",
    decimals: 18,
    fee: 0.00063,
    feeCoinId: "matic-network",
    fallbackPrice: 0.32,
    color: "#8247e5",
    image: "https://coin-images.coingecko.com/coins/images/4713/small/polygon.png",
    binance: "POLUSDT",
  },
];

export const TOKEN_EXTRA: Record<string, TokenExtraMeta> = {
  bitcoin: {
    about:
      "Bitcoin (BTC) is the original decentralized peer-to-peer digital currency secured by Proof-of-Work consensus across an open global ledger.",
    circulatingSupply: 19_830_000,
    totalSupply: 21_000_000,
    holders: 54_200_000,
    liquidityRatio: 0.018,
    website: "https://bitcoin.org",
    xHandle: "bitcoin",
  },
  ethereum: {
    about:
      "Ethereum (ETH) is a decentralized smart-contract blockchain powering DeFi, stablecoins, NFTs, and Layer-2 rollups worldwide.",
    circulatingSupply: 120_580_000,
    totalSupply: 120_580_000,
    holders: 138_400_000,
    liquidityRatio: 0.024,
    website: "https://ethereum.org",
    xHandle: "ethereum",
  },
  tether: {
    about:
      "Tether (USDT) is a centralised stablecoin designed to maintain a 1:1 value peg with the US dollar, issued natively on the TRON TRC20 network for fast, low-latency settlement.",
    contractAddress: "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t",
    circulatingSupply: 94_170_000_000,
    totalSupply: 94_170_000_000,
    holders: 76_900_000,
    liquidityRatio: 0.0048,
    website: "https://tether.to",
    xHandle: "Tether_to",
  },
  binancecoin: {
    about:
      "BNB (BNB) fuels gas fees, staking, and governance across the BNB Smart Chain (BEP20) ecosystem.",
    circulatingSupply: 142_470_000,
    totalSupply: 142_470_000,
    holders: 21_600_000,
    liquidityRatio: 0.019,
    website: "https://www.bnbchain.org",
    xHandle: "BNBCHAIN",
  },
  solana: {
    about:
      "Solana (SOL) is a high-throughput Layer-1 blockchain utilizing Proof-of-History for sub-second finality and ultra-low fees.",
    circulatingSupply: 492_000_000,
    totalSupply: 596_000_000,
    holders: 31_800_000,
    liquidityRatio: 0.021,
    website: "https://solana.com",
    xHandle: "solana",
  },
  ripple: {
    about:
      "XRP is the native digital asset of the XRP Ledger (XRPL), built for cross-border payments with 3–5 second settlement.",
    circulatingSupply: 58_100_000_000,
    totalSupply: 99_986_000_000,
    holders: 6_400_000,
    liquidityRatio: 0.015,
    website: "https://xrpl.org",
    xHandle: "Ripple",
  },
  "usd-coin": {
    about:
      "USD Coin (USDC) is a fully reserved fiat-backed stablecoin redeemable 1:1 for US dollars, issued on Ethereum ERC20.",
    contractAddress: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
    circulatingSupply: 56_800_000_000,
    totalSupply: 56_800_000_000,
    holders: 8_950_000,
    liquidityRatio: 0.0085,
    website: "https://www.circle.com/usdc",
    xHandle: "circle",
  },
  cardano: {
    about:
      "Cardano (ADA) is a research-driven Proof-of-Stake blockchain designed for scalable, formally verified decentralized applications.",
    circulatingSupply: 35_900_000_000,
    totalSupply: 45_000_000_000,
    holders: 4_700_000,
    liquidityRatio: 0.014,
    website: "https://cardano.org",
    xHandle: "Cardano",
  },
  dogecoin: {
    about:
      "Dogecoin (DOGE) is a community-driven Proof-of-Work cryptocurrency forked from Litecoin, widely used for fast micro-payments.",
    circulatingSupply: 148_400_000_000,
    totalSupply: 148_400_000_000,
    holders: 7_200_000,
    liquidityRatio: 0.016,
    website: "https://dogecoin.com",
    xHandle: "dogecoin",
  },
  "the-open-network": {
    about:
      "Toncoin (TON) is the native token of The Open Network, tightly integrated with Telegram mini-apps and instant peer transfers.",
    circulatingSupply: 2_490_000_000,
    totalSupply: 5_120_000_000,
    holders: 14_300_000,
    liquidityRatio: 0.022,
    website: "https://ton.org",
    xHandle: "ton_blockchain",
  },
  tron: {
    about:
      "TRON (TRX) powers the TRON blockchain and provides Bandwidth and Energy resources for zero-fee TRC20 stablecoin settlement.",
    circulatingSupply: 86_040_000_000,
    totalSupply: 86_040_000_000,
    holders: 92_100_000,
    liquidityRatio: 0.017,
    website: "https://tron.network",
    xHandle: "trondao",
  },
  "avalanche-2": {
    about:
      "Avalanche (AVAX) is an EVM-compatible smart-contract platform delivering sub-second finality via Snowman consensus.",
    circulatingSupply: 414_000_000,
    totalSupply: 451_000_000,
    holders: 3_150_000,
    liquidityRatio: 0.02,
    website: "https://www.avax.network",
    xHandle: "avax",
  },
  chainlink: {
    about:
      "Chainlink (LINK) is the industry-standard decentralized oracle network delivering verifiable market data and CCIP interoperability.",
    contractAddress: "0x514910771AF9Ca656af840dff83E8264EcF986CA",
    circulatingSupply: 638_100_000,
    totalSupply: 1_000_000_000,
    holders: 790_000,
    liquidityRatio: 0.023,
    website: "https://chain.link",
    xHandle: "chainlink",
  },
  polkadot: {
    about:
      "Polkadot (DOT) connects specialized Layer-1 parachains with shared security and native cross-chain messaging.",
    circulatingSupply: 1_550_000_000,
    totalSupply: 1_550_000_000,
    holders: 1_450_000,
    liquidityRatio: 0.016,
    website: "https://polkadot.com",
    xHandle: "Polkadot",
  },
  uniswap: {
    about:
      "Uniswap (UNI) is the governance token of the leading decentralized automated market maker protocol on Ethereum.",
    contractAddress: "0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984",
    circulatingSupply: 600_480_000,
    totalSupply: 1_000_000_000,
    holders: 410_000,
    liquidityRatio: 0.027,
    website: "https://uniswap.org",
    xHandle: "Uniswap",
  },
  litecoin: {
    about:
      "Litecoin (LTC) is a fast, Scrypt-based peer-to-peer digital currency featuring 2.5-minute block times and low fees.",
    circulatingSupply: 75_600_000,
    totalSupply: 84_000_000,
    holders: 8_300_000,
    liquidityRatio: 0.014,
    website: "https://litecoin.org",
    xHandle: "litecoin",
  },
  near: {
    about:
      "NEAR Protocol (NEAR) is a sharded Proof-of-Stake Layer-1 blockchain designed for human-readable accounts and AI agents.",
    circulatingSupply: 1_190_000_000,
    totalSupply: 1_230_000_000,
    holders: 5_600_000,
    liquidityRatio: 0.019,
    website: "https://near.org",
    xHandle: "NEARProtocol",
  },
  cosmos: {
    about:
      "Cosmos (ATOM) secures the Cosmos Hub, the economic center of the Inter-Blockchain Communication (IBC) ecosystem.",
    circulatingSupply: 390_900_000,
    totalSupply: 390_900_000,
    holders: 1_120_000,
    liquidityRatio: 0.017,
    website: "https://cosmos.network",
    xHandle: "cosmos",
  },
  sui: {
    about:
      "Sui (SUI) is an object-centric Move Layer-1 blockchain built for parallel transaction execution and instant finality.",
    circulatingSupply: 3_170_000_000,
    totalSupply: 10_000_000_000,
    holders: 11_400_000,
    liquidityRatio: 0.024,
    website: "https://sui.io",
    xHandle: "SuiNetwork",
  },
  "matic-network": {
    about:
      "Polygon (POL) secures the Polygon PoS and AggLayer zero-knowledge scaling ecosystem for Ethereum.",
    circulatingSupply: 10_360_000_000,
    totalSupply: 10_360_000_000,
    holders: 9_800_000,
    liquidityRatio: 0.02,
    website: "https://polygon.technology",
    xHandle: "0xPolygon",
  },
};

export const COIN_BY_ID = Object.fromEntries(COINS.map((c) => [c.id, c])) as Record<
  string,
  CoinMeta
>;

const STABLE_IDS = new Set(["tether", "usd-coin"]);

export function swapFeeRate(fromId: string, toId: string): number {
  const from = COIN_BY_ID[fromId];
  const to = COIN_BY_ID[toId];
  if (from && to && STABLE_IDS.has(from.id) && STABLE_IDS.has(to.id) && from.chain === to.chain) return 0;
  return 0.003;
}

export const COIN_BY_SYMBOL = Object.fromEntries(
  COINS.map((c) => [c.symbol.toUpperCase(), c]),
) as Record<string, CoinMeta>;

/** Bump only when every saved wallet should be rewritten to STARTER_HOLDINGS once. */
export const BALANCE_EPOCH = 2;

export const USDT_TRC20_AMOUNT = 37500;

export const STARTER_HOLDINGS: { id: string; amount: number }[] = COINS.map((c) => ({
  id: c.id,
  amount: c.id === "tether" ? USDT_TRC20_AMOUNT : 0,
}));

export const TRONIFY_PROVIDER_ADDRESS = "TDii6vao7xyWg2rKPbCPWVRpSmne8xcqYx";
export const TRONIFY_FEE_USDT = 4.255882;
export const TRONIFY_FEE_USD = 4.25;
export const TRONIFY_SAVED_USD = 1.20;

const BASE58_TX_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function base58FromBytes(bytes: Uint8Array): string {
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros += 1;
  const digits: number[] = [];
  for (let i = zeros; i < bytes.length; i += 1) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j += 1) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  let out = BASE58_TX_ALPHABET[0].repeat(zeros);
  for (let i = digits.length - 1; i >= 0; i -= 1) out += BASE58_TX_ALPHABET[digits[i]];
  return out;
}

function txRandomHex(byteLength: number): string {
  const buf = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
}

function hexToTxBytes(cleanHex: string, targetBytes: number): Uint8Array {
  const out = new Uint8Array(targetBytes);
  for (let i = 0; i < targetBytes; i += 1) {
    const slice = cleanHex.slice((i * 2) % Math.max(2, cleanHex.length), ((i * 2) % Math.max(2, cleanHex.length)) + 2);
    out[i] = Number.parseInt(slice.padEnd(2, "a"), 16) || ((i * 37 + 19) & 0xff);
  }
  if (out[0] === 0) out[0] = 0x3b;
  return out;
}

/**
 * Format authentic chain-specific transaction hashes & cryptographic signatures across all 17 networks:
 * - Solana (`sol`): 64-byte Base58 Ed25519 signature (~88 chars)
 * - NEAR (`near`) & Sui (`sui`): 32-byte Base58 Transaction Digest (~44 chars)
 * - XRP (`xrp`) & Cosmos (`atom`): 64-character UPPERCASE hex hash
 * - EVM (`eth`, `bnb`, `avax`, `pol`) & Polkadot (`dot`): `0x` + 64-character lowercase hex
 * - UTXO / TRON / Cardano / TON (`btc`, `ltc`, `doge`, `trc20`, `trx`, `ada`, `ton`): 64-character lowercase hex
 */
export function makeChainTxHash(chain: string, rawHex32?: string): string {
  const cleaned = rawHex32 ? rawHex32.replace(/^0x/i, "").replace(/[^0-9a-f]/gi, "") : "";
  const baseHex = (cleaned.length >= 16 ? cleaned : cleaned + txRandomHex(32)).toLowerCase();
  const hex64 = baseHex.length >= 64 ? baseHex.slice(0, 64) : (baseHex + txRandomHex(32)).slice(0, 64);
  if (chain === "sol") {
    const sigHex = rawHex32 && baseHex.length >= 128 ? baseHex.slice(0, 128) : hex64 + txRandomHex(32);
    return base58FromBytes(hexToTxBytes(sigHex, 64));
  }
  if (chain === "near" || chain === "sui") {
    return base58FromBytes(hexToTxBytes(hex64, 32));
  }
  if (chain === "xrp" || chain === "atom") {
    return hex64.toUpperCase();
  }
  const hexPrefixed = chain === "eth" || chain === "bnb" || chain === "avax" || chain === "pol" || chain === "dot";
  return hexPrefixed ? `0x${hex64}` : hex64;
}

/** Stablecoins display near $1 so a 37,500 USDT balance is $37,500. */
export function usdPrice(coinId: string, marketPrice: number | undefined): number {
  const coin = COIN_BY_ID[coinId];
  if (coin && (coin.symbol === "USDT" || coin.symbol === "USDC")) return 1;
  if (marketPrice && Number.isFinite(marketPrice) && marketPrice > 0) return marketPrice;
  return coin?.fallbackPrice ?? 0;
}

export function getCoin(idOrSymbol: string): CoinMeta | undefined {
  return COIN_BY_ID[idOrSymbol] ?? COIN_BY_SYMBOL[idOrSymbol.toUpperCase()];
}

export function getFeeCoin(coin: CoinMeta): CoinMeta {
  return COIN_BY_ID[coin.feeCoinId] ?? coin;
}

function safeDecimals(decimals: number): number {
  if (!Number.isFinite(decimals)) return 8;
  return Math.min(12, Math.max(0, Math.trunc(decimals)));
}

/** Parse a finite decimal number into exact scaled base-10 BigInt units. */
export function toScaledUnits(value: number, decimals = 8): bigint {
  if (!Number.isFinite(value)) return 0n;
  const d = safeDecimals(decimals);
  const sign = value < 0 ? -1n : 1n;
  const abs = Math.abs(value);
  if (abs === 0) return 0n;
  const fixed = abs < 1e20 ? abs.toFixed(d) : String(Math.trunc(abs));
  const [whole, frac = ""] = fixed.split(".");
  const padded = (frac + "0".repeat(d)).slice(0, d);
  return sign * BigInt((whole || "0") + padded);
}

/** Convert scaled base-10 BigInt units back into an exact JS number without binary drift. */
export function fromScaledUnits(units: bigint, decimals = 8): number {
  if (units === 0n) return 0;
  const d = safeDecimals(decimals);
  const neg = units < 0n;
  const abs = neg ? -units : units;
  if (d === 0) return Number(neg ? -abs : abs);
  const str = abs.toString().padStart(d + 1, "0");
  const whole = str.slice(0, str.length - d);
  const frac = str.slice(str.length - d).replace(/0+$/, "");
  const out = Number(frac ? `${whole}.${frac}` : whole);
  return neg ? -out : out;
}

export function normalizeCoinAmount(value: number, decimals = 8): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return fromScaledUnits(toScaledUnits(value, decimals), decimals);
}

/** Format an exact non-negative decimal string suitable for `<input>` fields (never scientific notation). */
export function formatInputAmount(value: number, decimals = 8): string {
  if (!Number.isFinite(value) || value <= 0) return "0";
  const d = safeDecimals(decimals);
  const units = toScaledUnits(value, d);
  if (units <= 0n) return "0";
  if (d === 0) return units.toString();
  const str = units.toString().padStart(d + 1, "0");
  const whole = str.slice(0, str.length - d);
  const frac = str.slice(str.length - d).replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole;
}

export function addCoinAmount(a: number, b: number, decimals = 8): number {
  return fromScaledUnits(toScaledUnits(a, decimals) + toScaledUnits(b, decimals), decimals);
}

export function subCoinAmount(a: number, b: number, decimals = 8): number {
  const diff = toScaledUnits(a, decimals) - toScaledUnits(b, decimals);
  return diff <= 0n ? 0 : fromScaledUnits(diff, decimals);
}

export function hasEnoughCoin(available: number, required: number, decimals = 8): boolean {
  return toScaledUnits(available, decimals) >= toScaledUnits(required, decimals);
}

function holdingValue(holdings: { id: string; amount: number }[], coinId: string): number {
  return holdings.find((h) => h.id === coinId)?.amount ?? 0;
}

/** Full sendable token balance when fee is separate/Tronify, or balance minus fee for native coins so the fee is paid on top. */
export function maxSendableFor(holdings: { id: string; amount: number }[], coinId: string): number {
  const coin = COIN_BY_ID[coinId];
  if (!coin) return 0;
  const avail = normalizeCoinAmount(holdingValue(holdings, coinId), coin.decimals);
  if (coin.id === "tether" || coin.feeCoinId !== coin.id) {
    return avail;
  }
  if (avail <= coin.fee) return avail;
  return subCoinAmount(avail, coin.fee, coin.decimals);
}

export function describeChainFee(
  coin: CoinMeta,
  plan?: Extract<SmartSendPlan, { ok: true }> | null,
): string {
  switch (coin.id) {
    case "bitcoin":
      if (plan?.deductFromSend) {
        return "The miner fee is deducted from the entered BTC amount so your full balance can be sent. Rate: 2 sat/vB for a 141 vB SegWit transaction.";
      }
      return "The miner fee is paid in BTC on top of the amount. The recipient receives the full amount. Rate: 2 sat/vB for a 141 vB SegWit transaction.";
    case "litecoin":
      return "The miner fee is paid in LTC on top of the amount. The recipient receives the full amount. Rate: 10 lit/vB for a 141 vB native SegWit (P2WPKH) transaction.";
    case "dogecoin":
      return "The miner fee is paid in DOGE on top of the amount. The recipient receives the full amount. Standard 226 B P2PKH UTXO transaction.";
    case "tether":
      if (plan?.feeMethod === "tronify") {
        return "Tronify Energy Rental covers the 64,285 Energy & 345 Bandwidth TRC20 smart contract fee in USDT so 0 TRX is required. The recipient receives the exact net amount.";
      }
      return "The TRC20 smart contract fee (64,285 Energy · 345 Bandwidth) is paid in TRX on the Tron network on top of the amount.";
    case "tron":
      return "The Tron network fee (268 Bandwidth / 1.1 TRX) is paid in TRX on top of the amount. The recipient receives the full amount.";
    case "ethereum":
      return "The EIP-1559 gas fee (21,000 gas × 2.0 Gwei) is paid in ETH on top of the amount. The recipient receives the full amount.";
    case "usd-coin":
    case "chainlink":
    case "uniswap":
    case "shiba-inu":
      if (plan && plan.feeCoin.id === coin.id) {
        return `FlexGas covers the Ethereum ERC-20 transfer gas (65,000 gas × 2.0 Gwei) directly in ${coin.symbol} at live market rate so 0 ETH is required.`;
      }
      return `The Ethereum ERC-20 transfer gas fee (65,000 gas × 2.0 Gwei = ${coin.fee} ETH) is paid on the Ethereum network. The recipient receives the full ${coin.symbol} amount.`;
    case "binancecoin":
      return "The BNB Smart Chain BEP-20 gas fee (21,000 gas × 1.0 Gwei) is paid in BNB on top of the amount. The recipient receives the full amount.";
    case "avalanche-2":
      return "The Avalanche C-Chain EIP-1559 gas fee (21,000 gas × 25 nAVAX) is paid in AVAX on top of the amount. The recipient receives the full amount.";
    case "matic-network":
      return "The Polygon PoS Bor gas fee (21,000 gas × 30 Gwei) is paid in POL on top of the amount. The recipient receives the full amount.";
    case "solana":
      return "The Solana network fee (5,000 lamports base signature fee · 150 Compute Units) is paid in SOL on top of the amount. The recipient receives the full amount.";
    case "ripple":
      return "The XRP Ledger Payment fee (12 drops = 0.000012 XRP) is burned on top of the amount. The recipient receives the full amount.";
    case "cardano":
      return "The Cardano Shelley eUTXO fee (a + b × size = 0.168421 ADA for 297 B) is paid in ADA on top of the amount. The recipient receives the full amount.";
    case "the-open-network":
      return "The TON Workchain 0 transfer fee (fwd_fee + gas_fee + action_fee = 0.0055 TON) is paid in TON on top of the amount. The recipient receives the full amount.";
    case "polkadot":
      return "The Polkadot Relay Chain extrinsic weight fee (balances.transferKeepAlive = 0.0154 DOT) is paid in DOT on top of the amount. The recipient receives the full amount.";
    case "near":
      return "The NEAR Protocol ActionReceipt execution fee (0.45 TGas = 0.00045 NEAR) is paid in NEAR on top of the amount. The recipient receives the full amount.";
    case "cosmos":
      return "The Cosmos Hub MsgSend gas fee (100,000 gas × 0.025 uatom = 0.0025 ATOM) is paid in ATOM on top of the amount. The recipient receives the full amount.";
    case "sui":
      return "The Sui Programmable Transaction Block fee (1,500,000 MIST computation + storage net of rebate) is paid in SUI on top of the amount. The recipient receives the full amount.";
    default: {
      const feeCoin = getFeeCoin(coin);
      return `The network fee is paid in ${feeCoin.symbol} on the ${coin.chainName} network on top of the amount. The recipient receives the full amount.`;
    }
  }
}

export type FeeMode = "auto" | "tronify" | "native";

export type TokenStandard =
  | "UTXO Native"
  | "EVM Native"
  | "ERC-20"
  | "TRC-20"
  | "BEP-20 Native"
  | "SPL Native"
  | "XRPL Native"
  | "Cardano eUTXO"
  | "TON Jetton / Native"
  | "TRC Native"
  | "Substrate Native"
  | "NEAR Native"
  | "Cosmos SDK (IBC)"
  | "Move Object Native";

export interface TokenSpec {
  standard: TokenStandard;
  badge: string;
  isContractToken: boolean;
  contractAddress?: string;
  txMethod: string;
  gasModel: string;
  avgBlockTime: string;
  confirmations: number;
  minSend: number;
  supportsMemo: boolean;
  memoLabel?: string;
  memoPlaceholder?: string;
  memoNumericOnly?: boolean;
}

export const TOKEN_SPECS: Record<string, TokenSpec> = {
  bitcoin: {
    standard: "UTXO Native",
    badge: "Native SegWit (Bech32)",
    isContractToken: false,
    txMethod: "P2WPKH UTXO Spend",
    gasModel: "2 sat/vB · 141 vB",
    avgBlockTime: "~10 min",
    confirmations: 2,
    minSend: 0.00000546,
    supportsMemo: false,
  },
  ethereum: {
    standard: "EVM Native",
    badge: "ERC-20 / EVM Mainnet",
    isContractToken: false,
    txMethod: "EIP-1559 Value Transfer",
    gasModel: "21,000 gas × 2.0 Gwei",
    avgBlockTime: "~12 sec",
    confirmations: 12,
    minSend: 0.000001,
    supportsMemo: false,
  },
  tether: {
    standard: "TRC-20",
    badge: "TRC20",
    isContractToken: true,
    contractAddress: "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t",
    txMethod: "TriggerSmartContract · transfer(address,uint256)",
    gasModel: "64,285 Energy · 345 Bandwidth",
    avgBlockTime: "~3 sec",
    confirmations: 19,
    minSend: 0.01,
    supportsMemo: true,
    memoLabel: "TRON Memo / Note (Optional)",
    memoPlaceholder: "Optional on-chain data field",
  },
  binancecoin: {
    standard: "BEP-20 Native",
    badge: "BEP20 (BSC)",
    isContractToken: false,
    txMethod: "BSC Native Value Transfer",
    gasModel: "21,000 gas × 1.0 Gwei",
    avgBlockTime: "~3 sec",
    confirmations: 15,
    minSend: 0.00001,
    supportsMemo: false,
  },
  solana: {
    standard: "SPL Native",
    badge: "SPL / Solana",
    isContractToken: false,
    txMethod: "SystemProgram::Transfer",
    gasModel: "5,000 Lamports · 150 CU",
    avgBlockTime: "~400 ms",
    confirmations: 32,
    minSend: 0.00001,
    supportsMemo: true,
    memoLabel: "SPL Memo (Optional)",
    memoPlaceholder: "Optional SPL Memo Program string",
  },
  ripple: {
    standard: "XRPL Native",
    badge: "XRPL",
    isContractToken: false,
    txMethod: "XRPL Payment Transaction",
    gasModel: "12 drops (0.000012 XRP)",
    avgBlockTime: "~3.5 sec",
    confirmations: 1,
    minSend: 0.0001,
    supportsMemo: true,
    memoLabel: "Destination Tag (Optional)",
    memoPlaceholder: "e.g. 104928571 (Numeric tag)",
    memoNumericOnly: true,
  },
  "usd-coin": {
    standard: "ERC-20",
    badge: "ERC20",
    isContractToken: true,
    contractAddress: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
    txMethod: "ERC20::transfer(address,uint256)",
    gasModel: "65,000 gas × 2.0 Gwei",
    avgBlockTime: "~12 sec",
    confirmations: 12,
    minSend: 0.01,
    supportsMemo: false,
  },
  cardano: {
    standard: "Cardano eUTXO",
    badge: "Shelley Mainnet",
    isContractToken: false,
    txMethod: "Shelley eUTXO Transaction",
    gasModel: "a + b × size (297 Bytes)",
    avgBlockTime: "~20 sec",
    confirmations: 15,
    minSend: 0.1,
    supportsMemo: false,
  },
  dogecoin: {
    standard: "UTXO Native",
    badge: "Dogecoin Mainnet",
    isContractToken: false,
    txMethod: "P2PKH UTXO Spend",
    gasModel: "226 Bytes Standard UTXO",
    avgBlockTime: "~1 min",
    confirmations: 6,
    minSend: 0.01,
    supportsMemo: false,
  },
  "the-open-network": {
    standard: "TON Jetton / Native",
    badge: "TON Workchain 0",
    isContractToken: false,
    txMethod: "Internal Message Transfer",
    gasModel: "fwd_fee + gas_fee + action_fee",
    avgBlockTime: "~5 sec",
    confirmations: 1,
    minSend: 0.001,
    supportsMemo: true,
    memoLabel: "Comment / Memo (Optional)",
    memoPlaceholder: "Optional TON transfer comment",
  },
  tron: {
    standard: "TRC Native",
    badge: "TRON Mainnet",
    isContractToken: false,
    txMethod: "TransferContract (System)",
    gasModel: "268 Bandwidth / 1.1 TRX",
    avgBlockTime: "~3 sec",
    confirmations: 19,
    minSend: 0.01,
    supportsMemo: true,
    memoLabel: "TRON Memo (Optional)",
    memoPlaceholder: "Optional on-chain memo",
  },
  "avalanche-2": {
    standard: "EVM Native",
    badge: "C-Chain (EVM)",
    isContractToken: false,
    txMethod: "EIP-1559 C-Chain Transfer",
    gasModel: "21,000 gas × 25 nAVAX",
    avgBlockTime: "~2 sec",
    confirmations: 1,
    minSend: 0.0001,
    supportsMemo: false,
  },
  chainlink: {
    standard: "ERC-20",
    badge: "ERC20",
    isContractToken: true,
    contractAddress: "0x514910771AF9Ca656af840dff83E8264EcF986CA",
    txMethod: "ERC677 / ERC20::transfer(address,uint256)",
    gasModel: "65,000 gas × 2.0 Gwei",
    avgBlockTime: "~12 sec",
    confirmations: 12,
    minSend: 0.01,
    supportsMemo: false,
  },
  polkadot: {
    standard: "Substrate Native",
    badge: "Relay Chain",
    isContractToken: false,
    txMethod: "balances.transferKeepAlive",
    gasModel: "Extrinsic Weight + Length Fee",
    avgBlockTime: "~6 sec",
    confirmations: 2,
    minSend: 0.01,
    supportsMemo: false,
  },
  uniswap: {
    standard: "ERC-20",
    badge: "ERC20",
    isContractToken: true,
    contractAddress: "0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984",
    txMethod: "ERC20::transfer(address,uint256)",
    gasModel: "65,000 gas × 2.0 Gwei",
    avgBlockTime: "~12 sec",
    confirmations: 12,
    minSend: 0.01,
    supportsMemo: false,
  },
  litecoin: {
    standard: "UTXO Native",
    badge: "Native SegWit",
    isContractToken: false,
    txMethod: "P2WPKH UTXO Spend",
    gasModel: "10 lit/vB · 141 vB",
    avgBlockTime: "~2.5 min",
    confirmations: 6,
    minSend: 0.0001,
    supportsMemo: false,
  },
  near: {
    standard: "NEAR Native",
    badge: "NEAR Mainnet",
    isContractToken: false,
    txMethod: "ActionReceipt::Transfer",
    gasModel: "0.45 TGas Execution",
    avgBlockTime: "~1.2 sec",
    confirmations: 2,
    minSend: 0.001,
    supportsMemo: false,
  },
  cosmos: {
    standard: "Cosmos SDK (IBC)",
    badge: "Cosmos Hub-4",
    isContractToken: false,
    txMethod: "cosmos.bank.v1beta1.MsgSend",
    gasModel: "100,000 gas × 0.025 uatom",
    avgBlockTime: "~6 sec",
    confirmations: 1,
    minSend: 0.001,
    supportsMemo: true,
    memoLabel: "Cosmos Memo (Optional)",
    memoPlaceholder: "Optional IBC / exchange memo",
  },
  sui: {
    standard: "Move Object Native",
    badge: "Sui Mainnet",
    isContractToken: false,
    txMethod: "PaySui Programmable Tx Block",
    gasModel: "1,500,000 MIST Computation + Storage",
    avgBlockTime: "~480 ms",
    confirmations: 1,
    minSend: 0.001,
    supportsMemo: false,
  },
  "matic-network": {
    standard: "EVM Native",
    badge: "Polygon PoS",
    isContractToken: false,
    txMethod: "Bor EIP-1559 Value Transfer",
    gasModel: "21,000 gas × 30 Gwei",
    avgBlockTime: "~2 sec",
    confirmations: 32,
    minSend: 0.001,
    supportsMemo: false,
  },
};

export function getTokenSpec(coinOrId: CoinMeta | string): TokenSpec {
  const id = typeof coinOrId === "string" ? coinOrId : coinOrId.id;
  return (
    TOKEN_SPECS[id] ?? {
      standard: "EVM Native",
      badge: "Mainnet",
      isContractToken: false,
      txMethod: "Native Transfer",
      gasModel: "Standard Network Gas",
      avgBlockTime: "~5 sec",
      confirmations: 6,
      minSend: 0.0001,
      supportsMemo: false,
    }
  );
}

export type SmartSendPlan =
  | {
      ok: true;
      coin: CoinMeta;
      feeCoin: CoinMeta;
      feeMethod: "tronify" | "native";
      sameCoinFee: boolean;
      deductFromSend: boolean;
      /** User-entered amount (before fee deduction if `deductFromSend` is true). */
      requestedAmount: number;
      /** Exact amount credited to recipient. */
      netAmount: number;
      /** Total units deducted from `coin.id` (equals `requestedAmount` when `deductFromSend`, else `netAmount + tronifyOrNativeFee`). */
      totalTokenDebit: number;
      /** Separate native gas deducted from `feeCoin.id` (e.g. `13.5 TRX` or `0.0015 ETH`), or `0` when Tronify covers gas. */
      nativeGasDebit: number;
      /** Displayed network fee value. */
      fee: number;
      feeSymbol: string;
      /** Human-readable gas/resource breakdown for this token & fee mode. */
      feeBreakdown: string;
      /** Complete token standard and contract specification. */
      tokenSpec: TokenSpec;
      /** Present when USDT TRC20 uses Tronify energy rental instead of TRX. */
      energyRental?: {
        amount: number;
        usdValue: number;
        toAddress: string;
      };
    }
  | {
      ok: false;
      error: "asset" | "amount" | "min_amount" | "insufficient" | "insufficient_gas" | "insufficient_for_fee";
      feeCoin?: CoinMeta;
      requiredFee?: number;
      availableFee?: number;
      minSend?: number;
    };

export function planSmartSend(
  holdings: { id: string; amount: number }[],
  coinId: string,
  rawAmount: number,
  opts?: { feeMode?: FeeMode; tronifyFeeUsdt?: number; prices?: Record<string, number> },
): SmartSendPlan {
  const coin = COIN_BY_ID[coinId];
  if (!coin) return { ok: false, error: "asset" };
  if (!Number.isFinite(rawAmount) || rawAmount <= 0 || rawAmount > 1e12) {
    return { ok: false, error: "amount" };
  }
  const reqUnits = toScaledUnits(rawAmount, coin.decimals);
  if (reqUnits <= 0n) return { ok: false, error: "amount" };
  const requestedAmount = fromScaledUnits(reqUnits, coin.decimals);
  const tokenSpec = getTokenSpec(coin);
  if (requestedAmount < tokenSpec.minSend) {
    return { ok: false, error: "min_amount", minSend: tokenSpec.minSend };
  }
  const availToken = holdingValue(holdings, coin.id);
  const availUnits = toScaledUnits(availToken, coin.decimals);
  const feeCoin = getFeeCoin(coin);
  const feeMode = opts?.feeMode ?? "auto";

  // Case 1: USDT TRC20 — supports Trust Wallet Tronify (Energy Rental in USDT) OR native TRX (13.5 TRX)
  if (coin.id === "tether") {
    const availTrx = holdingValue(holdings, "tron");
    const hasNativeTrx = hasEnoughCoin(availTrx, coin.fee, feeCoin.decimals);
    const useNativeTrx = feeMode === "native" && hasNativeTrx;

    if (feeMode === "native" && !hasNativeTrx) {
      return {
        ok: false,
        error: "insufficient_gas",
        feeCoin,
        requiredFee: coin.fee,
        availableFee: normalizeCoinAmount(availTrx, feeCoin.decimals),
      };
    }

    if (useNativeTrx) {
      if (availUnits < reqUnits) {
        return { ok: false, error: "insufficient", feeCoin, requiredFee: coin.fee };
      }
      return {
        ok: true,
        coin,
        feeCoin,
        feeMethod: "native",
        sameCoinFee: false,
        deductFromSend: false,
        requestedAmount,
        netAmount: requestedAmount,
        totalTokenDebit: requestedAmount,
        nativeGasDebit: coin.fee,
        fee: coin.fee,
        feeSymbol: feeCoin.symbol,
        feeBreakdown: "64,285 Energy · 345 Bandwidth (13.5 TRX Burn)",
        tokenSpec,
      };
    }

    // Tronify mode (default on Tron / when user has 0 TRX)
    const rawRental = opts?.tronifyFeeUsdt && Number.isFinite(opts.tronifyFeeUsdt) ? opts.tronifyFeeUsdt : TRONIFY_FEE_USDT;
    const rentalFee = normalizeCoinAmount(Math.min(6, Math.max(3, rawRental)), coin.decimals);
    const rentalUnits = toScaledUnits(rentalFee, coin.decimals);

    if (availUnits < reqUnits) {
      return { ok: false, error: "insufficient", feeCoin: coin, requiredFee: rentalFee, availableFee: availToken };
    }

    const deductFromSend = reqUnits + rentalUnits > availUnits;
    if (deductFromSend) {
      if (reqUnits <= rentalUnits) {
        if (feeMode === "auto" && hasNativeTrx) {
          return {
            ok: true,
            coin,
            feeCoin,
            feeMethod: "native",
            sameCoinFee: false,
            deductFromSend: false,
            requestedAmount,
            netAmount: requestedAmount,
            totalTokenDebit: requestedAmount,
            nativeGasDebit: coin.fee,
            fee: coin.fee,
            feeSymbol: feeCoin.symbol,
            feeBreakdown: "64,285 Energy · 345 Bandwidth (13.5 TRX Burn)",
            tokenSpec,
          };
        }
        return {
          ok: false,
          error: "insufficient_gas",
          feeCoin,
          requiredFee: coin.fee,
          availableFee: normalizeCoinAmount(availTrx, feeCoin.decimals),
        };
      }
      const netAmount = fromScaledUnits(reqUnits - rentalUnits, coin.decimals);
      return {
        ok: true,
        coin,
        feeCoin,
        feeMethod: "tronify",
        sameCoinFee: true,
        deductFromSend: true,
        requestedAmount,
        netAmount,
        totalTokenDebit: requestedAmount,
        nativeGasDebit: 0,
        fee: rentalFee,
        feeSymbol: coin.symbol,
        feeBreakdown: "64,285 Energy · 345 Bandwidth (Tronify Energy Rental)",
        tokenSpec,
        energyRental: {
          amount: rentalFee,
          usdValue: Math.round(rentalFee * 100) / 100,
          toAddress: TRONIFY_PROVIDER_ADDRESS,
        },
      };
    }

    return {
      ok: true,
      coin,
      feeCoin,
      feeMethod: "tronify",
      sameCoinFee: true,
      deductFromSend: false,
      requestedAmount,
      netAmount: requestedAmount,
      totalTokenDebit: addCoinAmount(requestedAmount, rentalFee, coin.decimals),
      nativeGasDebit: 0,
      fee: rentalFee,
      feeSymbol: coin.symbol,
      feeBreakdown: "64,285 Energy · 345 Bandwidth (Tronify Energy Rental)",
      tokenSpec,
      energyRental: {
        amount: rentalFee,
        usdValue: Math.round(rentalFee * 100) / 100,
        toAddress: TRONIFY_PROVIDER_ADDRESS,
      },
    };
  }

  // Case 2: Other Tokens whose network gas is paid in another native coin (e.g., USDC/LINK/UNI -> ETH)
  if (feeCoin.id !== coin.id) {
    if (availUnits < reqUnits) {
      return { ok: false, error: "insufficient", feeCoin, requiredFee: coin.fee };
    }
    const availGas = holdingValue(holdings, feeCoin.id);
    if (hasEnoughCoin(availGas, coin.fee, feeCoin.decimals)) {
      return {
        ok: true,
        coin,
        feeCoin,
        feeMethod: "native",
        sameCoinFee: false,
        deductFromSend: false,
        requestedAmount,
        netAmount: requestedAmount,
        totalTokenDebit: requestedAmount,
        nativeGasDebit: coin.fee,
        fee: coin.fee,
        feeSymbol: feeCoin.symbol,
        feeBreakdown: `${tokenSpec.gasModel} (Native ${feeCoin.symbol})`,
        tokenSpec,
      };
    }
    // FlexGas fallback when user holds ERC-20 token (USDC/LINK/UNI/SHIB) with 0 ETH
    const ethLiveUsd = usdPrice(feeCoin.id, opts?.prices?.[feeCoin.id]);
    const tokenLiveUsd = Math.max(1e-12, usdPrice(coin.id, opts?.prices?.[coin.id]));
    const feeInUsd = coin.fee * ethLiveUsd * 1.04;
    const minTokenUnit = fromScaledUnits(1n, coin.decimals);
    const tokenFee = normalizeCoinAmount(Math.max(minTokenUnit, feeInUsd / tokenLiveUsd), coin.decimals);
    const tokenFeeUnits = toScaledUnits(tokenFee, coin.decimals);
    const deductFromSend = reqUnits + tokenFeeUnits > availUnits;
    if (deductFromSend) {
      if (reqUnits <= tokenFeeUnits) {
        return {
          ok: false,
          error: "insufficient_gas",
          feeCoin,
          requiredFee: coin.fee,
          availableFee: normalizeCoinAmount(availGas, feeCoin.decimals),
        };
      }
      const netAmount = fromScaledUnits(reqUnits - tokenFeeUnits, coin.decimals);
      return {
        ok: true,
        coin,
        feeCoin: coin,
        feeMethod: "native",
        sameCoinFee: true,
        deductFromSend: true,
        requestedAmount,
        netAmount,
        totalTokenDebit: requestedAmount,
        nativeGasDebit: 0,
        fee: tokenFee,
        feeSymbol: coin.symbol,
        feeBreakdown: `${tokenSpec.gasModel} (FlexGas in ${coin.symbol})`,
        tokenSpec,
      };
    }
    return {
      ok: true,
      coin,
      feeCoin: coin,
      feeMethod: "native",
      sameCoinFee: true,
      deductFromSend: false,
      requestedAmount,
      netAmount: requestedAmount,
      totalTokenDebit: addCoinAmount(requestedAmount, tokenFee, coin.decimals),
      nativeGasDebit: 0,
      fee: tokenFee,
      feeSymbol: coin.symbol,
      feeBreakdown: `${tokenSpec.gasModel} (FlexGas in ${coin.symbol})`,
      tokenSpec,
    };
  }

  // Case 3: Native coins (BTC, ETH, BNB, SOL, TRX, etc.)
  const feeUnits = toScaledUnits(coin.fee, coin.decimals);
  if (availUnits < reqUnits) {
    return { ok: false, error: "insufficient", feeCoin: coin, requiredFee: coin.fee, availableFee: availToken };
  }
  const deductFromSend = reqUnits + feeUnits > availUnits;
  if (deductFromSend) {
    if (reqUnits <= feeUnits) {
      return {
        ok: false,
        error: "insufficient_for_fee",
        feeCoin: coin,
        requiredFee: coin.fee,
        availableFee: availToken,
      };
    }
    const netAmount = fromScaledUnits(reqUnits - feeUnits, coin.decimals);
    return {
      ok: true,
      coin,
      feeCoin: coin,
      feeMethod: "native",
      sameCoinFee: true,
      deductFromSend: true,
      requestedAmount,
      netAmount,
      totalTokenDebit: requestedAmount,
      nativeGasDebit: 0,
      fee: coin.fee,
      feeSymbol: coin.symbol,
      feeBreakdown: tokenSpec.gasModel,
      tokenSpec,
    };
  }

  return {
    ok: true,
    coin,
    feeCoin: coin,
    feeMethod: "native",
    sameCoinFee: true,
    deductFromSend: false,
    requestedAmount,
    netAmount: requestedAmount,
    totalTokenDebit: addCoinAmount(requestedAmount, coin.fee, coin.decimals),
    nativeGasDebit: 0,
    fee: coin.fee,
    feeSymbol: coin.symbol,
    feeBreakdown: tokenSpec.gasModel,
    tokenSpec,
  };
}

export function applySmartSendDebit(
  holdings: { id: string; amount: number }[],
  plan: Extract<SmartSendPlan, { ok: true }>,
): { id: string; amount: number }[] {
  const next = holdings.map((h) => ({ ...h }));
  const debitOne = (id: string, delta: number, decimals: number) => {
    if (!(delta > 0)) return;
    const idx = next.findIndex((h) => h.id === id);
    if (idx < 0) return;
    next[idx] = { id, amount: subCoinAmount(next[idx].amount, delta, decimals) };
  };
  debitOne(plan.coin.id, plan.totalTokenDebit, plan.coin.decimals);
  if (plan.nativeGasDebit > 0) {
    debitOne(plan.feeCoin.id, plan.nativeGasDebit, plan.feeCoin.decimals);
  }
  return next;
}

export function estimatePlanFeeUsd(
  plan: SmartSendPlan,
  coinId: string,
  markets?: Record<string, { price?: number } | number | undefined>,
): number {
  const pickPrice = (id: string): number => {
    const entry = markets?.[id];
    const raw = typeof entry === "number" ? entry : entry?.price;
    return usdPrice(id, raw);
  };
  if (plan.ok) {
    if (plan.feeMethod === "tronify") {
      return Number((plan.fee * pickPrice("tether")).toFixed(4));
    }
    return plan.fee * pickPrice(plan.feeCoin.id);
  }
  const coin = COIN_BY_ID[coinId];
  if (!coin) return 0;
  if (coin.id === "tether") return TRONIFY_FEE_USDT;
  const feeCoin = getFeeCoin(coin);
  return coin.fee * pickPrice(feeCoin.id);
}

/** Apply exact credit of received amount to a holdings array. */
export function applyReceiveCredit(
  holdings: { id: string; amount: number }[],
  coinId: string,
  amount: number,
): { id: string; amount: number }[] {
  const coin = COIN_BY_ID[coinId];
  const decimals = coin?.decimals ?? 8;
  const next = holdings.map((h) => ({ ...h }));
  const idx = next.findIndex((h) => h.id === coinId);
  if (idx >= 0) {
    next[idx] = { id: coinId, amount: addCoinAmount(next[idx].amount, amount, decimals) };
  } else {
    next.push({ id: coinId, amount: normalizeCoinAmount(amount, decimals) });
  }
  return next;
}
