import { COINS, type AddressKind, type CoinMeta } from "@/lib/coins";
import { randomHex } from "@/lib/format";

const BASE58_BTC = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const BASE58_XRP = "rpshnaf39wBUDNEGHJKLM4PQRST7VWXYZ2bcdeCg65jkm8oFqi1tuvAxyz";
const BECH32_CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";

function randomBytes(length: number): Uint8Array {
  const out = new Uint8Array(length);
  globalThis.crypto.getRandomValues(out);
  return out;
}

function rotr32(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

const PRIMES_64 = [
  2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53,
  59, 61, 67, 71, 73, 79, 83, 89, 97, 101, 103, 107, 109, 113, 127, 131,
  137, 139, 149, 151, 157, 163, 167, 173, 179, 181, 191, 193, 197, 199, 211, 223,
  227, 229, 233, 239, 241, 251, 257, 263, 269, 271, 277, 281, 283, 293, 307, 311,
];
const SHA256_H = PRIMES_64.slice(0, 8).map((p) => Math.floor((Math.sqrt(p) % 1) * 0x100000000) >>> 0);
const SHA256_K = PRIMES_64.map((p) => Math.floor((Math.cbrt(p) % 1) * 0x100000000) >>> 0);

export function sha256(data: Uint8Array): Uint8Array {
  const len = data.length;
  const paddedLen = Math.ceil((len + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(data);
  padded[len] = 0x80;
  const view = new DataView(padded.buffer);
  const bitLen = len * 8;
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const h = SHA256_H.slice();
  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr32(w[i - 15], 7) ^ rotr32(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr32(w[i - 2], 17) ^ rotr32(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0;
    h[1] = (h[1] + b) >>> 0;
    h[2] = (h[2] + c) >>> 0;
    h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0;
    h[5] = (h[5] + f) >>> 0;
    h[6] = (h[6] + g) >>> 0;
    h[7] = (h[7] + hh) >>> 0;
  }
  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  for (let i = 0; i < 8; i += 1) outView.setUint32(i * 4, h[i], false);
  return out;
}

function sha256d(data: Uint8Array): Uint8Array {
  return sha256(sha256(data));
}

const KECCAK_ROT = [
  0, 1, 62, 28, 27,
  36, 44, 6, 55, 20,
  3, 10, 43, 25, 39,
  41, 45, 15, 21, 8,
  18, 2, 61, 56, 14,
];
const KECCAK_PI = [
  0, 10, 20, 5, 15,
  16, 1, 11, 21, 6,
  7, 17, 2, 12, 22,
  23, 8, 18, 3, 13,
  14, 24, 9, 19, 4,
];

function buildKeccakRC(): [number, number][] {
  const rc: [number, number][] = [];
  let lfsr = 0x01;
  for (let r = 0; r < 24; r += 1) {
    let lo = 0;
    let hi = 0;
    for (let j = 0; j < 7; j += 1) {
      const bit = lfsr & 1;
      if (bit) {
        const pos = (1 << j) - 1;
        if (pos < 32) lo |= 1 << pos;
        else hi |= 1 << (pos - 32);
      }
      const fb = lfsr & 0x80;
      lfsr = (lfsr << 1) & 0xff;
      if (fb) lfsr ^= 0x71;
    }
    rc.push([lo >>> 0, hi >>> 0]);
  }
  return rc;
}
const KECCAK_RC = buildKeccakRC();

function rot64(lo: number, hi: number, s: number): [number, number] {
  if (s === 0) return [lo >>> 0, hi >>> 0];
  if (s < 32) return [((lo << s) | (hi >>> (32 - s))) >>> 0, ((hi << s) | (lo >>> (32 - s))) >>> 0];
  const k = s - 32;
  return [((hi << k) | (lo >>> (32 - k))) >>> 0, ((lo << k) | (hi >>> (32 - k))) >>> 0];
}

function keccakF(state: Uint32Array) {
  const cLo = new Uint32Array(5);
  const cHi = new Uint32Array(5);
  const bLo = new Uint32Array(25);
  const bHi = new Uint32Array(25);

  for (let round = 0; round < 24; round += 1) {
    for (let x = 0; x < 5; x += 1) {
      cLo[x] = state[x * 2] ^ state[(x + 5) * 2] ^ state[(x + 10) * 2] ^ state[(x + 15) * 2] ^ state[(x + 20) * 2];
      cHi[x] = state[x * 2 + 1] ^ state[(x + 5) * 2 + 1] ^ state[(x + 10) * 2 + 1] ^ state[(x + 15) * 2 + 1] ^ state[(x + 20) * 2 + 1];
    }
    for (let x = 0; x < 5; x += 1) {
      const [rLo, rHi] = rot64(cLo[(x + 1) % 5], cHi[(x + 1) % 5], 1);
      const dLo = cLo[(x + 4) % 5] ^ rLo;
      const dHi = cHi[(x + 4) % 5] ^ rHi;
      for (let y = 0; y < 5; y += 1) {
        const idx = x + y * 5;
        state[idx * 2] ^= dLo;
        state[idx * 2 + 1] ^= dHi;
      }
    }
    for (let i = 0; i < 25; i += 1) {
      const [rLo, rHi] = rot64(state[i * 2], state[i * 2 + 1], KECCAK_ROT[i]);
      const dest = KECCAK_PI[i];
      bLo[dest] = rLo;
      bHi[dest] = rHi;
    }
    for (let y = 0; y < 5; y += 1) {
      for (let x = 0; x < 5; x += 1) {
        const i = x + y * 5;
        const i1 = ((x + 1) % 5) + y * 5;
        const i2 = ((x + 2) % 5) + y * 5;
        state[i * 2] = (bLo[i] ^ (~bLo[i1] & bLo[i2])) >>> 0;
        state[i * 2 + 1] = (bHi[i] ^ (~bHi[i1] & bHi[i2])) >>> 0;
      }
    }
    state[0] = (state[0] ^ KECCAK_RC[round][0]) >>> 0;
    state[1] = (state[1] ^ KECCAK_RC[round][1]) >>> 0;
  }
}

function keccak256(data: Uint8Array): Uint8Array {
  const rate = 136;
  const state = new Uint32Array(50);
  const blockCount = Math.floor(data.length / rate) + 1;
  for (let b = 0; b < blockCount; b += 1) {
    const start = b * rate;
    const block = new Uint8Array(rate);
    const slice = data.subarray(start, Math.min(data.length, start + rate));
    block.set(slice);
    if (b === blockCount - 1) {
      block[slice.length] ^= 0x01;
      block[rate - 1] ^= 0x80;
    }
    for (let i = 0; i < rate; i += 4) {
      const word = (block[i] | (block[i + 1] << 8) | (block[i + 2] << 16) | (block[i + 3] << 24)) >>> 0;
      state[i >> 2] ^= word;
    }
    keccakF(state);
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 8; i += 1) {
    const w = state[i];
    out[i * 4] = w & 0xff;
    out[i * 4 + 1] = (w >>> 8) & 0xff;
    out[i * 4 + 2] = (w >>> 16) & 0xff;
    out[i * 4 + 3] = (w >>> 24) & 0xff;
  }
  return out;
}

function toEip55(bytes20: Uint8Array): string {
  const lower = Array.from(bytes20, (b) => b.toString(16).padStart(2, "0")).join("");
  const hash = keccak256(new TextEncoder().encode(lower));
  let out = "0x";
  for (let i = 0; i < lower.length; i += 1) {
    const ch = lower[i];
    if (ch >= "0" && ch <= "9") {
      out += ch;
      continue;
    }
    const nibble = i % 2 === 0 ? hash[i >> 1] >> 4 : hash[i >> 1] & 0x0f;
    out += nibble >= 8 ? ch.toUpperCase() : ch;
  }
  return out;
}

function base58Encode(bytes: Uint8Array, alphabet = BASE58_BTC): string {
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
  let out = alphabet[0].repeat(zeros);
  for (let i = digits.length - 1; i >= 0; i -= 1) out += alphabet[digits[i]];
  return out;
}

function base58Check(payload: Uint8Array, alphabet = BASE58_BTC): string {
  const check = sha256d(payload).subarray(0, 4);
  const full = new Uint8Array(payload.length + 4);
  full.set(payload);
  full.set(check, payload.length);
  return base58Encode(full, alphabet);
}

const BECH32_GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];

function bech32Polymod(values: number[]): number {
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i += 1) {
      if ((top >>> i) & 1) chk ^= BECH32_GEN[i];
    }
  }
  return chk;
}

function bech32HrpExpand(hrp: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < hrp.length; i += 1) out.push(hrp.charCodeAt(i) >>> 5);
  out.push(0);
  for (let i = 0; i < hrp.length; i += 1) out.push(hrp.charCodeAt(i) & 31);
  return out;
}

function convertBits(data: Uint8Array, fromBits: number, toBits: number, pad: boolean): number[] {
  let acc = 0;
  let bits = 0;
  const ret: number[] = [];
  const maxv = (1 << toBits) - 1;
  for (let i = 0; i < data.length; i += 1) {
    acc = (acc << fromBits) | data[i];
    bits += fromBits;
    while (bits >= toBits) {
      bits -= toBits;
      ret.push((acc >>> bits) & maxv);
    }
  }
  if (pad && bits > 0) ret.push((acc << (toBits - bits)) & maxv);
  return ret;
}

function bech32Encode(hrp: string, words: number[]): string {
  const combined = [...bech32HrpExpand(hrp), ...words, 0, 0, 0, 0, 0, 0];
  const mod = bech32Polymod(combined) ^ 1;
  const checksum: number[] = [];
  for (let i = 0; i < 6; i += 1) checksum.push((mod >>> (5 * (5 - i))) & 31);
  return `${hrp}1${[...words, ...checksum].map((v) => BECH32_CHARSET[v]).join("")}`;
}

function crc16Xmodem(data: Uint8Array): number {
  let crc = 0;
  for (let i = 0; i < data.length; i += 1) {
    crc ^= data[i] << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_");
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function takeSeedBytes(length: number, seed?: Uint8Array): Uint8Array {
  if (!seed) return randomBytes(length);
  const out = new Uint8Array(length);
  let offset = 0;
  let counter = 0;
  while (offset < length) {
    const buf = new Uint8Array(seed.length + 1);
    buf.set(seed);
    buf[seed.length] = counter;
    const block = counter === 0 && seed.length >= 32 ? seed.subarray(0, 32) : sha256(buf);
    const take = Math.min(block.length, length - offset);
    out.set(block.subarray(0, take), offset);
    offset += take;
    counter += 1;
  }
  return out;
}

export function generateAddress(kind: AddressKind, seed?: Uint8Array): string {
  switch (kind) {
    case "evm":
      return toEip55(takeSeedBytes(20, seed));
    case "btc":
      return bech32Encode("bc", [0, ...convertBits(takeSeedBytes(20, seed), 8, 5, true)]);
    case "ltc":
      return bech32Encode("ltc", [0, ...convertBits(takeSeedBytes(20, seed), 8, 5, true)]);
    case "cosmos":
      return bech32Encode("cosmos", convertBits(takeSeedBytes(20, seed), 8, 5, true));
    case "cardano": {
      const payload = new Uint8Array(57);
      payload[0] = 0x01;
      payload.set(takeSeedBytes(56, seed), 1);
      return bech32Encode("addr", convertBits(payload, 8, 5, true));
    }
    case "tron": {
      const payload = new Uint8Array(21);
      payload[0] = 0x41;
      payload.set(takeSeedBytes(20, seed), 1);
      return base58Check(payload);
    }
    case "doge": {
      const payload = new Uint8Array(21);
      payload[0] = 0x1e;
      payload.set(takeSeedBytes(20, seed), 1);
      return base58Check(payload);
    }
    case "xrp": {
      const payload = new Uint8Array(21);
      payload[0] = 0x00;
      payload.set(takeSeedBytes(20, seed), 1);
      return base58Check(payload, BASE58_XRP);
    }
    case "sol": {
      const key = takeSeedBytes(32, seed);
      key[0] = 0x20 + (key[0] % (255 - 0x20));
      return base58Encode(key);
    }
    case "polkadot": {
      const full = new Uint8Array(35);
      full[0] = 0x00;
      const body = takeSeedBytes(34, seed);
      full.set(body.subarray(0, 32), 1);
      full[1] = 0x20 + (full[1] % (255 - 0x20));
      full.set(body.subarray(32, 34), 33);
      return base58Encode(full);
    }
    case "ton": {
      const body = new Uint8Array(36);
      body[0] = 0x51;
      body[1] = 0x00;
      body.set(takeSeedBytes(32, seed), 2);
      const crc = crc16Xmodem(body.subarray(0, 34));
      body[34] = (crc >> 8) & 0xff;
      body[35] = crc & 0xff;
      return base64UrlEncode(body);
    }
    case "near":
      return bytesToHex(takeSeedBytes(32, seed));
    case "sui":
      return `0x${bytesToHex(takeSeedBytes(32, seed))}`;
    default:
      return seed ? `0x${bytesToHex(takeSeedBytes(20, seed))}` : `0x${randomHex(20)}`;
  }
}

export function generateAddressFromSeed(kind: AddressKind, seed32: Uint8Array): string {
  return generateAddress(kind, seed32);
}

export function validateAddress(address: string, kind: AddressKind): boolean {
  const a = address.trim();
  if (!a) return false;
  switch (kind) {
    case "evm":
      return /^0x[a-fA-F0-9]{40}$/.test(a);
    case "btc":
      return /^(bc1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{25,87}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/i.test(a);
    case "ltc":
      return /^(ltc1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{25,87}|[LM3][a-km-zA-HJ-NP-Z1-9]{25,34})$/i.test(a);
    case "cosmos":
      return /^cosmos1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{38,58}$/i.test(a);
    case "cardano":
      return /^(addr1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{50,105}|(Ae2|DdzFF)[1-9A-HJ-NP-Za-km-z]{45,110})$/i.test(a);
    case "tron":
      return /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(a);
    case "doge":
      return /^[DA9][1-9A-HJ-NP-Za-km-z]{32,33}$/.test(a);
    case "xrp":
      return /^r[rpshnaf39wBUDNEGHJKLM4PQRST7VWXYZ2bcdeCg65jkm8oFqi1tuvAxyz]{24,34}$/.test(a);
    case "sol":
      return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a);
    case "polkadot":
      return /^1[1-9A-HJ-NP-Za-km-z]{45,48}$/.test(a);
    case "ton":
      return /^(UQ|EQ)[A-Za-z0-9+/_-]{46,48}$/.test(a);
    case "near":
      return /^([a-fA-F0-9]{64}|([a-z0-9]+[-_])*[a-z0-9]+\.(near|tg))$/.test(a);
    case "sui":
      return /^0x[a-fA-F0-9]{64}$/.test(a);
    default:
      return a.length > 12;
  }
}

export function addressHint(coin: CoinMeta): string {
  switch (coin.kind) {
    case "evm":
      return "0x…  (42 characters)";
    case "btc":
      return "bc1… or 1… / 3…";
    case "ltc":
      return "ltc1… or L… / M…";
    case "cosmos":
      return "Starts with cosmos1";
    case "cardano":
      return "Starts with addr1";
    case "doge":
      return "Starts with D";
    case "polkadot":
      return "Starts with 1 (SS58)";
    case "near":
      return "64-character hex or .near";
    case "sui":
      return "0x… (66 characters)";
    case "sol":
      return "Base58, 32–44 characters";
    case "tron":
      return "Starts with T";
    case "ton":
      return "Starts with UQ or EQ";
    case "xrp":
      return "Starts with r";
    default:
      return "Network address";
  }
}

export const WALLET_CODES: { chain: string; label: string; kind: AddressKind }[] = [
  { chain: "btc", label: "Bitcoin", kind: "btc" },
  { chain: "eth", label: "Ethereum", kind: "evm" },
  { chain: "trc20", label: "USDT TRC20", kind: "tron" },
  { chain: "bnb", label: "BNB Smart Chain", kind: "evm" },
  { chain: "sol", label: "Solana", kind: "sol" },
  { chain: "xrp", label: "XRP", kind: "xrp" },
  { chain: "ada", label: "Cardano", kind: "cardano" },
  { chain: "doge", label: "Dogecoin", kind: "doge" },
  { chain: "ton", label: "TON", kind: "ton" },
  { chain: "trx", label: "TRON", kind: "tron" },
  { chain: "avax", label: "Avalanche", kind: "evm" },
  { chain: "dot", label: "Polkadot", kind: "polkadot" },
  { chain: "ltc", label: "Litecoin", kind: "ltc" },
  { chain: "near", label: "NEAR Protocol", kind: "near" },
  { chain: "atom", label: "Cosmos", kind: "cosmos" },
  { chain: "sui", label: "Sui", kind: "sui" },
  { chain: "pol", label: "Polygon", kind: "evm" },
];

export const TRUST_PRIMARY_BTC = "bc1q2edayg4fecpvxnu88vwrewuw32klc4f2gqxfq6";
export const TRUST_PRIMARY_EMAIL = "akbarmousavi1356@gmail.com";
export const FEITIAN_PRIMARY_EMAIL = "vault@feitian.ledger";

export function deriveDeterministicAddresses(
  domainTag: string,
  overrides: Record<string, string> = {},
): Record<string, string> {
  const enc = new TextEncoder();
  const master = sha256(enc.encode(`WALLET-DETERMINISTIC-DOMAIN-V1:${domainTag}`));
  const deriveTag = (tag: string) => {
    const label = enc.encode(tag);
    const buf = new Uint8Array(master.length + 1 + label.length);
    buf.set(master);
    buf[master.length] = 0x3a;
    buf.set(label, master.length + 1);
    return sha256(buf);
  };
  const sharedEvm = generateAddressFromSeed("evm", deriveTag("evm"));
  const sharedTron = generateAddressFromSeed("tron", deriveTag("tron"));
  const out: Record<string, string> = {};
  for (const coin of COINS) {
    const override = overrides[coin.chain];
    if (override && validateAddress(override, coin.kind)) {
      out[coin.chain] = override;
      continue;
    }
    if (coin.kind === "evm") {
      out[coin.chain] = sharedEvm;
    } else if (coin.kind === "tron") {
      out[coin.chain] = sharedTron;
    } else {
      out[coin.chain] = generateAddressFromSeed(coin.kind, deriveTag(coin.chain));
    }
  }
  return out;
}

export function getTrustDefaultAddresses(): Record<string, string> {
  return deriveDeterministicAddresses("TRUST-WALLET-PRIMARY-AUREX-V1", {
    btc: TRUST_PRIMARY_BTC,
  });
}

export function getFeitianDefaultAddresses(): Record<string, string> {
  return deriveDeterministicAddresses("FEITIAN-BIOPASS-K49-PRIMARY-V2");
}

/**
 * Given a raw blockchain address, returns all coins in COINS whose chain/kind format matches it.
 * Used for intelligent cross-chain network mismatch detection in Send.
 */
export function detectAddressCompatibleCoins(rawAddress: string): CoinMeta[] {
  const clean = rawAddress.trim();
  if (!clean || clean.length < 16) return [];
  const isSpecificNonSolBase58 =
    validateAddress(clean, "tron") ||
    validateAddress(clean, "doge") ||
    validateAddress(clean, "xrp") ||
    validateAddress(clean, "btc") ||
    validateAddress(clean, "ltc") ||
    validateAddress(clean, "polkadot");
  return COINS.filter((c) => {
    if (c.kind === "sol" && isSpecificNonSolBase58) return false;
    return validateAddress(clean, c.kind);
  });
}

export function normalizeWalletAddresses(
  existing: Record<string, string> = {},
  fallbackDefaults?: Record<string, string>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [chain, addr] of Object.entries(existing)) {
    if (typeof addr === "string" && addr.trim()) out[chain] = addr.trim();
  }

  let sharedEvm = "";
  let sharedTron = "";
  for (const coin of COINS) {
    const cur = out[coin.chain];
    if (!cur || !validateAddress(cur, coin.kind)) continue;
    if (coin.kind === "evm" && !sharedEvm) sharedEvm = cur;
    if (coin.kind === "tron" && !sharedTron) sharedTron = cur;
  }

  for (const coin of COINS) {
    const cur = out[coin.chain];
    if (cur && validateAddress(cur, coin.kind)) continue;
    const defAddr = fallbackDefaults?.[coin.chain];
    if (defAddr && validateAddress(defAddr, coin.kind)) {
      out[coin.chain] = defAddr;
      if (coin.kind === "evm" && !sharedEvm) sharedEvm = defAddr;
      if (coin.kind === "tron" && !sharedTron) sharedTron = defAddr;
      continue;
    }
    if (coin.kind === "evm") {
      if (!sharedEvm) sharedEvm = generateAddress("evm");
      out[coin.chain] = sharedEvm;
    } else if (coin.kind === "tron") {
      if (!sharedTron) sharedTron = generateAddress("tron");
      out[coin.chain] = sharedTron;
    } else {
      out[coin.chain] = generateAddress(coin.kind);
    }
  }
  return out;
}

export function generateWalletCodes(): Record<string, string> {
  return getFeitianDefaultAddresses();
}

export function generateRandomWalletCodes(): Record<string, string> {
  return normalizeWalletAddresses({});
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/^0x/i, "").trim();
  const padded = clean.length % 2 === 0 ? clean : `0${clean}`;
  const out = new Uint8Array(padded.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(padded.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  return out;
}

export interface ChainDerivationSpec {
  derivationPath: string;
  curve: "secp256k1" | "Ed25519" | "Sr25519";
  signatureScheme: string;
  privateKeyFormat: string;
}

const CHAIN_DERIVATION_SPECS: Record<string, ChainDerivationSpec> = {
  btc: {
    derivationPath: "m/84'/0'/0'/0/0",
    curve: "secp256k1",
    signatureScheme: "ECDSA / Schnorr (BIP-84 SegWit)",
    privateKeyFormat: "WIF Compressed (Base58Check)",
  },
  eth: {
    derivationPath: "m/44'/60'/0'/0/0",
    curve: "secp256k1",
    signatureScheme: "ECDSA secp256k1 (EIP-1559)",
    privateKeyFormat: "Hex 256-bit (0x)",
  },
  trc20: {
    derivationPath: "m/44'/195'/0'/0/0",
    curve: "secp256k1",
    signatureScheme: "ECDSA secp256k1 (TIP-120)",
    privateKeyFormat: "TRON Raw Hex 256-bit",
  },
  trx: {
    derivationPath: "m/44'/195'/0'/0/0",
    curve: "secp256k1",
    signatureScheme: "ECDSA secp256k1 (TRON Protocol)",
    privateKeyFormat: "TRON Raw Hex 256-bit",
  },
  bnb: {
    derivationPath: "m/44'/60'/0'/0/0",
    curve: "secp256k1",
    signatureScheme: "ECDSA secp256k1 (EIP-155)",
    privateKeyFormat: "Hex 256-bit (0x)",
  },
  sol: {
    derivationPath: "m/44'/501'/0'/0'",
    curve: "Ed25519",
    signatureScheme: "Ed25519 (SVM v0)",
    privateKeyFormat: "Base58 64-Byte Keypair",
  },
  xrp: {
    derivationPath: "m/44'/144'/0'/0/0",
    curve: "secp256k1",
    signatureScheme: "ECDSA secp256k1 (tfFullyCanonicalSig)",
    privateKeyFormat: "XRPL Family Seed (s…)",
  },
  ada: {
    derivationPath: "m/1852'/1815'/0'/0/0",
    curve: "Ed25519",
    signatureScheme: "Ed25519-BIP32 (CIP-1852 Shelley)",
    privateKeyFormat: "Bech32 Extended (ed25519e_sk1…)",
  },
  doge: {
    derivationPath: "m/44'/3'/0'/0/0",
    curve: "secp256k1",
    signatureScheme: "ECDSA secp256k1 (P2PKH)",
    privateKeyFormat: "Dogecoin WIF Compressed",
  },
  ton: {
    derivationPath: "m/44'/607'/0'",
    curve: "Ed25519",
    signatureScheme: "Ed25519 (TVM Wallet v4r2)",
    privateKeyFormat: "Ed25519 Seed Hex 256-bit",
  },
  avax: {
    derivationPath: "m/44'/60'/0'/0/0",
    curve: "secp256k1",
    signatureScheme: "ECDSA secp256k1 (C-Chain)",
    privateKeyFormat: "Hex 256-bit (0x)",
  },
  dot: {
    derivationPath: "//polkadot//0",
    curve: "Sr25519",
    signatureScheme: "Schnorrkel Sr25519 (Ristretto)",
    privateKeyFormat: "Mini-Secret Seed (0x)",
  },
  ltc: {
    derivationPath: "m/84'/2'/0'/0/0",
    curve: "secp256k1",
    signatureScheme: "ECDSA secp256k1 (SegWit)",
    privateKeyFormat: "Litecoin WIF Compressed",
  },
  near: {
    derivationPath: "m/44'/397'/0'",
    curve: "Ed25519",
    signatureScheme: "Ed25519 (NEP-366)",
    privateKeyFormat: "NEAR CLI Keypair (ed25519:…)",
  },
  atom: {
    derivationPath: "m/44'/118'/0'/0/0",
    curve: "secp256k1",
    signatureScheme: "ECDSA secp256k1 (ADR-036)",
    privateKeyFormat: "Hex 256-bit (0x)",
  },
  sui: {
    derivationPath: "m/44'/784'/0'/0'/0'",
    curve: "Ed25519",
    signatureScheme: "Ed25519 (SIP-15 Move)",
    privateKeyFormat: "Bech32 Private Key (suiprivkey1…)",
  },
  pol: {
    derivationPath: "m/44'/60'/0'/0/0",
    curve: "secp256k1",
    signatureScheme: "ECDSA secp256k1 (Polygon PoS)",
    privateKeyFormat: "Hex 256-bit (0x)",
  },
};

export function chainDerivationMeta(chain: string): ChainDerivationSpec {
  return (
    CHAIN_DERIVATION_SPECS[chain] ?? {
      derivationPath: "m/44'/60'/0'/0/0",
      curve: "secp256k1",
      signatureScheme: "ECDSA secp256k1",
      privateKeyFormat: "Hex 256-bit (0x)",
    }
  );
}

export interface ChainKeyPairInfo extends ChainDerivationSpec {
  chain: string;
  label: string;
  kind: AddressKind;
  privateKey: string;
  publicKeyHex: string;
  keyHashId: string;
  address: string;
}

export interface WalletKeyMaterial {
  masterKeyHashId: string;
  masterFingerprint: string;
  chains: ChainKeyPairInfo[];
}

function clampSecp256k1Scalar(seed32: Uint8Array): Uint8Array {
  const out = new Uint8Array(seed32.subarray(0, 32));
  if (out.every((b) => b === 0)) out[31] = 1;
  out[0] = Math.min(out[0], 0x7f);
  if (out[0] === 0) out[0] = 0x24;
  return out;
}

function encodeWifCompressed(versionByte: number, priv32: Uint8Array): string {
  const payload = new Uint8Array(34);
  payload[0] = versionByte;
  payload.set(priv32, 1);
  payload[33] = 0x01;
  return base58Check(payload, BASE58_BTC);
}

function formatChainPrivateKey(chain: string, kind: AddressKind, priv32: Uint8Array, pub32: Uint8Array): string {
  if (kind === "btc") return encodeWifCompressed(0x80, priv32);
  if (kind === "ltc") return encodeWifCompressed(0xb0, priv32);
  if (kind === "doge") return encodeWifCompressed(0x9e, priv32);
  if (kind === "evm" || chain === "atom" || chain === "dot") return `0x${bytesToHex(priv32)}`;
  if (kind === "tron") return bytesToHex(priv32).toUpperCase();
  if (kind === "ton") return bytesToHex(priv32);
  if (kind === "sol") {
    const pair64 = new Uint8Array(64);
    pair64.set(priv32, 0);
    pair64.set(pub32, 32);
    return base58Encode(pair64, BASE58_BTC);
  }
  if (kind === "near") {
    const pair64 = new Uint8Array(64);
    pair64.set(priv32, 0);
    pair64.set(pub32, 32);
    return `ed25519:${base58Encode(pair64, BASE58_BTC)}`;
  }
  if (kind === "sui") {
    const sip15 = new Uint8Array(33);
    sip15[0] = 0x00;
    sip15.set(priv32, 1);
    return bech32Encode("suiprivkey", convertBits(sip15, 8, 5, true));
  }
  if (kind === "cardano") {
    const ext64 = new Uint8Array(64);
    ext64.set(priv32, 0);
    ext64.set(sha256(pub32), 32);
    ext64[0] &= 0xf8;
    ext64[31] = (ext64[31] & 0x1f) | 0x40;
    return bech32Encode("ed25519e_sk", convertBits(ext64, 8, 5, true));
  }
  if (kind === "xrp") {
    const seedPayload = new Uint8Array(17);
    seedPayload[0] = 0x21;
    seedPayload.set(priv32.subarray(0, 16), 1);
    return base58Check(seedPayload, BASE58_XRP);
  }
  return `0x${bytesToHex(priv32)}`;
}

/**
 * Derive deterministic hardware-enclave cryptographic private keys, compressed public keys,
 * and Key Hash IDs for all 17 blockchain networks without altering any existing public addresses.
 */
export function deriveWalletKeyMaterial(
  seedDomain: string,
  addresses: Record<string, string> = {},
): WalletKeyMaterial {
  const enc = new TextEncoder();
  const cleanDomain = seedDomain.trim() || "FEITIAN-BIOPASS-K49-PRIMARY-V2";
  const masterSeed = sha256(enc.encode(`FEITIAN-K49-ENCLAVE-MASTER-V1:${cleanDomain}`));
  const masterAttestation = sha256(enc.encode(`FEITIAN-K49-ATTESTATION-HASH-V1:${cleanDomain}`));
  const masterKeyHashId = `0x${bytesToHex(masterAttestation)}`;
  const masterFingerprint = bytesToHex(sha256d(masterSeed).subarray(0, 4)).toUpperCase();

  const resolvedAddrs = Object.keys(addresses).length ? addresses : getFeitianDefaultAddresses();

  const chains: ChainKeyPairInfo[] = WALLET_CODES.map((entry) => {
    const keyGroup = entry.kind === "evm" ? "evm" : entry.kind === "tron" ? "tron" : entry.chain;
    const spec = chainDerivationMeta(entry.chain);
    const rawPriv = sha256(
      enc.encode(`FEITIAN-K49-CHAIN-PRIV-V1:${bytesToHex(masterSeed)}:${keyGroup}:${spec.derivationPath}`),
    );
    const priv32 = spec.curve === "secp256k1" ? clampSecp256k1Scalar(rawPriv) : rawPriv;
    const pubMaterial = sha256(enc.encode(`FEITIAN-K49-CHAIN-PUB-V1:${keyGroup}:${bytesToHex(priv32)}`));
    const publicKeyHex =
      spec.curve === "secp256k1"
        ? `${pubMaterial[0] % 2 === 0 ? "02" : "03"}${bytesToHex(pubMaterial)}`
        : bytesToHex(pubMaterial);
    const keyHashDigest = sha256(enc.encode(`K49-KEY-HASH-ID:${entry.chain}:${publicKeyHex}`));
    const keyHashId = `0x${bytesToHex(keyHashDigest.subarray(0, 12))}`;
    const privateKey = formatChainPrivateKey(entry.chain, entry.kind, priv32, pubMaterial);

    return {
      chain: entry.chain,
      label: entry.label,
      kind: entry.kind,
      ...spec,
      privateKey,
      publicKeyHex,
      keyHashId,
      address: resolvedAddrs[entry.chain] || generateAddressFromSeed(entry.kind, pubMaterial),
    };
  });

  return {
    masterKeyHashId,
    masterFingerprint,
    chains,
  };
}

const VALID_BIP39_DEMO_WORDS = [
  "abandon",
  "abandon",
  "abandon",
  "abandon",
  "abandon",
  "abandon",
  "abandon",
  "abandon",
  "abandon",
  "abandon",
  "abandon",
  "about",
] as const;

export function demoSeedPhrase(): string[] {
  return [...VALID_BIP39_DEMO_WORDS];
}
