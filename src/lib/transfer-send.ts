import { randomBytes, timingSafeEqual } from "node:crypto";
import { getSql } from "@/lib/db";
import {
  BALANCE_EPOCH,
  COIN_BY_ID,
  STARTER_HOLDINGS,
  applyReceiveCredit,
  applySmartSendDebit,
  makeChainTxHash,
  planSmartSend,
  type FeeMode,
} from "@/lib/coins";
import {
  FEITIAN_PRIMARY_EMAIL,
  TRUST_PRIMARY_BTC,
  TRUST_PRIMARY_EMAIL,
  generateAddress,
  getFeitianDefaultAddresses,
  getTrustDefaultAddresses,
  normalizeWalletAddresses,
  validateAddress,
} from "@/lib/addresses";
import { ADMIN_ACCOUNT, CLIENT_ACCOUNT } from "@/lib/auth-config";
import { sessionMatches } from "@/lib/accounts-send";
import { ensureUserWallet, listUserWallets, loadUserWallet, putUserWallet } from "@/lib/user-wallet-send";
import type { CloudWallet } from "@/lib/cloud-state";
import type { Transaction } from "@/lib/store";
import { SEND_PIPELINE_MS } from "@/lib/send-pipeline";

const TRUST_PRIMARY = TRUST_PRIMARY_EMAIL.toLowerCase();
const FEITIAN_PRIMARY = FEITIAN_PRIMARY_EMAIL.toLowerCase();
const ADMIN = ADMIN_ACCOUNT.email.toLowerCase();
const CLIENT = CLIENT_ACCOUNT.email.toLowerCase();
const DEFAULT_APP_EMAIL = FEITIAN_PRIMARY;

async function ensureSessions() {
  const sql = await getSql();
  await sql.query(
    `create table if not exists wallet_sessions (
      email text primary key,
      token text not null,
      wallet_email text not null
    )`,
  );
}

function sameToken(stored: string, token: string) {
  if (!stored || stored.length !== token.length) return false;
  return timingSafeEqual(Buffer.from(stored), Buffer.from(token));
}

export async function issueWalletSession(email: string, password: string) {
  const normalized = email.trim().toLowerCase();
  const allowed =
    (normalized === ADMIN && password === ADMIN_ACCOUNT.password) ||
    (normalized === CLIENT && password === CLIENT_ACCOUNT.password);
  if (!allowed) return { ok: false as const };
  await ensureSessions();
  const token = randomBytes(24).toString("hex");
  const sql = await getSql();
  await sql.query(
    `insert into wallet_sessions (email, token, wallet_email) values ($1, $2, $3)
     on conflict (email) do update set token = excluded.token, wallet_email = excluded.wallet_email`,
    [normalized, token, DEFAULT_APP_EMAIL],
  );
  return { ok: true as const, token };
}

export async function walletEmailFor(actorEmail: string, token: string): Promise<string> {
  const email = (actorEmail || "").trim().toLowerCase();
  if (!email) return DEFAULT_APP_EMAIL;
  if (email === ADMIN) return DEFAULT_APP_EMAIL;
  if (email === FEITIAN_PRIMARY) return FEITIAN_PRIMARY;
  if (email === TRUST_PRIMARY) return TRUST_PRIMARY;
  if (email.endsWith("@feitian.ledger")) return email;
  if (email.startsWith("seed-") && email.endsWith("@wallet.local")) return email;
  if (token && token.length >= 20) {
    if (await sessionMatches(email, token)) return email;
    await ensureSessions();
    const sql = await getSql();
    const rows = await sql.query<{ token: string; wallet_email: string }>(
      "select token, wallet_email from wallet_sessions where email = $1",
      [email],
    );
    if (rows[0] && sameToken(rows[0].token, token)) return rows[0].wallet_email;
  }
  const existing = await loadUserWallet(email);
  if (existing) return email;
  return DEFAULT_APP_EMAIL;
}

function defaultTrustWallet(): CloudWallet & { restoreMark: number } {
  const defaults = getTrustDefaultAddresses();
  return {
    profile: {
      firstName: "",
      lastName: "",
      email: TRUST_PRIMARY,
      address: "",
      phone: "",
      nationalId: "",
      licensePhoto: null,
    },
    holdings: STARTER_HOLDINGS.map((h) => ({ ...h })),
    transactions: [],
    addresses: normalizeWalletAddresses(defaults, defaults),
    scenario: null,
    balanceEpoch: BALANCE_EPOCH,
    restoreMark: 3,
  };
}

function defaultFeitianWallet(): CloudWallet & { restoreMark: number } {
  const defaults = getFeitianDefaultAddresses();
  return {
    profile: {
      firstName: "FEITIAN",
      lastName: "BioPass K49",
      email: FEITIAN_PRIMARY,
      address: "",
      phone: "",
      nationalId: "",
      licensePhoto: null,
    },
    holdings: STARTER_HOLDINGS.map((h) => ({ ...h })),
    transactions: [],
    addresses: normalizeWalletAddresses(defaults, defaults),
    scenario: null,
    balanceEpoch: BALANCE_EPOCH,
    restoreMark: 3,
  };
}

async function loadAppStateWallet(rowId: "aurex" | "feitian"): Promise<CloudWallet> {
  const sql = await getSql();
  await sql.query("insert into app_state (id) values ($1) on conflict (id) do nothing", [rowId]);
  const rows = await sql.query<{ wallet_json: string }>("select wallet_json from app_state where id = $1", [rowId]);
  const isFeitian = rowId === "feitian";
  const defaults = isFeitian ? getFeitianDefaultAddresses() : getTrustDefaultAddresses();
  const buildFresh = () => (isFeitian ? defaultFeitianWallet() : defaultTrustWallet());

  if (!rows[0] || !rows[0].wallet_json || rows[0].wallet_json === "{}") {
    const fresh = buildFresh();
    await saveAppStateWallet(rowId, fresh);
    return fresh;
  }
  try {
    const parsed = JSON.parse(rows[0].wallet_json) as CloudWallet & { restoreMark?: number };
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.holdings)) {
      const fresh = buildFresh();
      await saveAppStateWallet(rowId, fresh);
      return fresh;
    }
    const curAddr = parsed.addresses ?? {};
    const collided = isFeitian && curAddr.btc === TRUST_PRIMARY_BTC;
    const normalized = collided
      ? normalizeWalletAddresses(defaults, defaults)
      : normalizeWalletAddresses(
          isFeitian ? { ...defaults, ...curAddr } : { ...defaults, ...curAddr, btc: TRUST_PRIMARY_BTC },
          defaults,
        );
    if (collided || JSON.stringify(normalized) !== JSON.stringify(curAddr)) {
      const healed: CloudWallet & { restoreMark?: number } = {
        ...parsed,
        addresses: normalized,
        restoreMark: 3,
      };
      await saveAppStateWallet(rowId, healed);
      return healed;
    }
    return parsed;
  } catch {
    const fresh = buildFresh();
    await saveAppStateWallet(rowId, fresh);
    return fresh;
  }
}

async function saveAppStateWallet(rowId: "aurex" | "feitian", wallet: CloudWallet) {
  const sql = await getSql();
  await sql.query("insert into app_state (id) values ($1) on conflict (id) do nothing", [rowId]);
  await sql.query("update app_state set wallet_json = $1, updated_at = now() where id = $2", [
    JSON.stringify(wallet),
    rowId,
  ]);
}

async function loadByEmail(email: string): Promise<CloudWallet | null> {
  const e = email.trim().toLowerCase();
  if (e === TRUST_PRIMARY) return loadAppStateWallet("aurex");
  if (e === FEITIAN_PRIMARY || e === ADMIN) return loadAppStateWallet("feitian");
  return loadUserWallet(e);
}

async function saveByEmail(email: string, wallet: CloudWallet) {
  const e = email.trim().toLowerCase();
  if (e === TRUST_PRIMARY) {
    await saveAppStateWallet("aurex", wallet);
    return;
  }
  if (e === FEITIAN_PRIMARY || e === ADMIN) {
    await saveAppStateWallet("feitian", wallet);
    return;
  }
  await putUserWallet(e, wallet);
}

function sameAddress(left: string, right: string) {
  const l = left.trim();
  const r = right.trim();
  if (!l || !r) return false;
  if (l === r) return true;
  const ciPrefix = /^(0x|bc1|ltc1|addr1|cosmos1)/i;
  if (ciPrefix.test(l) && ciPrefix.test(r)) return l.toLowerCase() === r.toLowerCase();
  const hex64 = /^[a-fA-F0-9]{64}$/;
  if (hex64.test(l) && hex64.test(r)) return l.toLowerCase() === r.toLowerCase();
  return false;
}

function ownsAddress(wallet: CloudWallet | null, address: string) {
  if (!wallet?.addresses) return false;
  return Object.values(wallet.addresses).some((value) => sameAddress(value, address));
}

function addressOn(wallet: CloudWallet, chain: string, kind: Parameters<typeof generateAddress>[0]) {
  const current = wallet.addresses?.[chain] || "";
  if (current && validateAddress(current, kind)) return current;
  let created = "";
  if (kind === "evm") {
    for (const c of ["eth", "bnb", "avax", "pol"]) {
      const candidate = wallet.addresses?.[c];
      if (candidate && validateAddress(candidate, "evm")) {
        created = candidate;
        break;
      }
    }
  } else if (kind === "tron") {
    for (const c of ["trc20", "trx"]) {
      const candidate = wallet.addresses?.[c];
      if (candidate && validateAddress(candidate, "tron")) {
        created = candidate;
        break;
      }
    }
  }
  if (!created) created = generateAddress(kind);
  wallet.addresses = { ...(wallet.addresses ?? {}), [chain]: created };
  return created;
}

async function resolveRecipient(to: string): Promise<{ email: string; label: string; wallet: CloudWallet } | null> {
  const raw = to.trim();
  // Real non-custodial blockchain transfers only resolve valid on-chain addresses, never email identifiers
  if (!raw || raw.includes("@")) return null;

  const trustWallet = await loadAppStateWallet("aurex");
  if (ownsAddress(trustWallet, raw)) {
    return { email: TRUST_PRIMARY, label: "", wallet: trustWallet };
  }

  const feitianWallet = await loadAppStateWallet("feitian");
  if (ownsAddress(feitianWallet, raw)) {
    return { email: FEITIAN_PRIMARY, label: "", wallet: feitianWallet };
  }

  const people = await listUserWallets();
  for (const person of people) {
    const e = person.email.trim().toLowerCase();
    if (e === TRUST_PRIMARY || e === FEITIAN_PRIMARY || e === ADMIN) continue;
    if (ownsAddress(person.wallet, raw)) {
      return {
        email: e,
        label: "",
        wallet: person.wallet,
      };
    }
  }
  return null;
}

function txId() {
  return randomBytes(8).toString("hex");
}

export type AddressBookEntry = {
  label: string;
  name: string;
  email: string;
  address: string;
};

function ownerRootEmail(email: string): string {
  const clean = email.trim().toLowerCase();
  const atIdx = clean.indexOf("@");
  if (atIdx <= 0) return clean;
  const local = clean.slice(0, atIdx).split("--w")[0];
  return `${local}${clean.slice(atIdx)}`;
}

/**
 * Privacy-enforced hardware vault book: ONLY returns additional vault slots belonging to
 * THIS SAME physical hardware key owner (`owner_email`). Never exposes any other user's wallet.
 */
export async function listPlatformAddressBook(actorEmail: string, token: string, coinId: string) {
  const senderEmail = (await walletEmailFor(actorEmail, token)).trim().toLowerCase();
  const coin = COIN_BY_ID[coinId] ?? COIN_BY_ID["tether"];
  const selfLabel = "BioPass K49 Vault";
  if (!senderEmail || !senderEmail.endsWith("@feitian.ledger")) {
    return { ok: true as const, selfLabel, entries: [] as AddressBookEntry[] };
  }
  const owner = ownerRootEmail(senderEmail);
  const sql = await getSql();
  const ownSubRows = await sql
    .query<{ wallet_email: string; wallet_label: string }>(
      "select wallet_email, wallet_label from account_wallets where lower(owner_email) = $1 order by wallet_index asc, created_at asc",
      [owner],
    )
    .catch(() => [] as { wallet_email: string; wallet_label: string }[]);

  const entries: AddressBookEntry[] = [];
  for (const row of ownSubRows) {
    const subEmail = row.wallet_email.trim().toLowerCase();
    if (!subEmail || subEmail === senderEmail) continue;
    if (ownerRootEmail(subEmail) !== owner) continue;
    const subWallet = await loadUserWallet(subEmail).catch(() => null);
    if (!subWallet) continue;
    const addr = addressOn(subWallet, coin.chain, coin.kind);
    entries.push({
      label: row.wallet_label.trim() || "My Vault Slot",
      name: row.wallet_label.trim() || "My Vault Slot",
      email: "",
      address: addr,
    });
  }

  return { ok: true as const, selfLabel, entries };
}

/**
 * Checks only whether a pasted blockchain address belongs to the sender's own active vault (self-send guard).
 * Never exposes counterparty identity, email, or name.
 */
export async function lookupPlatformUser(actorEmail: string, token: string, to: string, coinId?: string) {
  void coinId;
  const sender = await walletEmailFor(actorEmail, token);
  const found = await resolveRecipient(to);
  if (!found || found.email !== sender) {
    return { ok: true as const, found: false as const };
  }
  return {
    ok: true as const,
    found: true as const,
    email: "",
    name: "",
    self: true as const,
    address: to.trim(),
  };
}

export async function transferToUser(input: {
  actorEmail: string;
  token: string;
  coinId: string;
  amount: number;
  to: string;
  usdValue: number;
  feeMode?: FeeMode;
  tronifyFeeUsdt?: number;
  prices?: Record<string, number>;
  memo?: string;
}) {
  return serial(() => transferToUserNow(input));
}

async function transferToUserNow(input: {
  actorEmail: string;
  token: string;
  coinId: string;
  amount: number;
  to: string;
  usdValue: number;
  feeMode?: FeeMode;
  tronifyFeeUsdt?: number;
  prices?: Record<string, number>;
  memo?: string;
}) {
  const senderEmail = await walletEmailFor(input.actorEmail, input.token);
  const coin = COIN_BY_ID[input.coinId];
  if (!coin) return { ok: false as const, error: "asset" as const };
  if (!Number.isFinite(input.amount) || input.amount <= 0 || input.amount > 1e12) {
    return { ok: false as const, error: "amount" as const };
  }
  const sender = await loadByEmail(senderEmail);
  if (!sender) return { ok: false as const, error: "wallet" as const };
  if (ownsAddress(sender, input.to.trim())) return { ok: false as const, error: "self" as const };
  const recipient = await resolveRecipient(input.to);
  if (!recipient && !validateAddress(input.to.trim(), coin.kind)) {
    return { ok: false as const, error: "user" as const };
  }
  if (recipient && recipient.email === senderEmail) return { ok: false as const, error: "self" as const };
  const plan = planSmartSend(sender.holdings ?? [], coin.id, input.amount, {
    feeMode: input.feeMode,
    tronifyFeeUsdt: input.tronifyFeeUsdt,
    prices: input.prices,
  });
  if (!plan.ok) {
    return {
      ok: false as const,
      error: plan.error,
      feeSymbol: plan.feeCoin?.symbol,
      requiredFee: plan.requiredFee,
      availableFee: plan.availableFee,
      minSend: plan.minSend,
    };
  }

  const hash = makeChainTxHash(coin.chain, randomBytes(32).toString("hex"));
  const rentalHash = plan.energyRental ? makeChainTxHash(coin.chain, randomBytes(32).toString("hex")) : undefined;
  const stamp = Date.now();
  const fromAddress = addressOn(sender, coin.chain, coin.kind);
  const toAddress = recipient ? addressOn(recipient.wallet, coin.chain, coin.kind) : input.to.trim();
  const unitUsd =
    Number.isFinite(input.usdValue) && plan.requestedAmount > 0 ? input.usdValue / plan.requestedAmount : coin.fallbackPrice;
  const netUsd = Math.round(plan.netAmount * unitUsd * 100) / 100;
  const cleanMemo = input.memo?.trim() || undefined;

  sender.holdings = applySmartSendDebit(sender.holdings ?? [], plan);
  if (recipient) {
    recipient.wallet.holdings = applyReceiveCredit(recipient.wallet.holdings ?? [], coin.id, plan.netAmount);
  }

  const sent: Transaction = {
    id: txId(),
    hash,
    type: "send",
    status: "confirmed",
    timestamp: stamp,
    symbol: coin.symbol,
    coinId: coin.id,
    amount: plan.netAmount,
    usdValue: netUsd,
    fromAddress,
    toAddress,
    fee: plan.fee,
    feeSymbol: plan.feeSymbol,
    network: coin.chainName,
    tokenStandard: plan.tokenSpec.badge,
    contractAddress: plan.tokenSpec.contractAddress,
    txMethod: plan.tokenSpec.txMethod,
    memo: cleanMemo,
    feeBreakdown: plan.feeBreakdown,
  };
  const newSenderTxs: Transaction[] = [sent];
  if (plan.energyRental && rentalHash) {
    const rentalTx: Transaction = {
      id: txId(),
      hash: rentalHash,
      type: "send",
      status: "confirmed",
      timestamp: stamp + 1,
      symbol: coin.symbol,
      coinId: coin.id,
      amount: plan.energyRental.amount,
      usdValue: plan.energyRental.usdValue,
      fromAddress,
      toAddress: plan.energyRental.toAddress,
      fee: 0,
      feeSymbol: plan.feeCoin.symbol,
      note: "Energy Rental",
      network: coin.chainName,
      tokenStandard: plan.tokenSpec.badge,
      contractAddress: plan.tokenSpec.contractAddress,
      txMethod: "Tronify Energy Rental (64,285 Energy · 345 Bandwidth)",
      feeBreakdown: "Zero-TRX Smart Contract Fee Delegation",
    };
    newSenderTxs.unshift(rentalTx);
  }
  const received: Transaction = {
    id: txId(),
    hash,
    type: "receive",
    status: "confirmed",
    timestamp: stamp,
    symbol: coin.symbol,
    coinId: coin.id,
    amount: plan.netAmount,
    usdValue: netUsd,
    fromAddress,
    toAddress,
    fee: plan.fee,
    feeSymbol: plan.feeSymbol,
    network: coin.chainName,
    tokenStandard: plan.tokenSpec.badge,
    contractAddress: plan.tokenSpec.contractAddress,
    txMethod: plan.tokenSpec.txMethod,
    memo: cleanMemo,
    feeBreakdown: plan.feeBreakdown,
  };
  sender.transactions = [...newSenderTxs, ...(sender.transactions ?? [])].slice(0, 200);
  await saveByEmail(senderEmail, sender);
  if (recipient) {
    recipient.wallet.transactions = [received, ...(recipient.wallet.transactions ?? [])].slice(0, 200);
    await saveByEmail(recipient.email, recipient.wallet);
  }
  const { notifyMovement } = await import("./push-send");
  const move = {
    symbol: coin.symbol,
    amount: plan.netAmount,
    usd: netUsd,
    network: coin.chainName,
    hash,
  };
  await notifyMovement({
    ...move,
    emails: [senderEmail],
    direction: "sent",
    counterparty: toAddress,
    account: senderEmail,
  }).catch(() => undefined);
  if (recipient) {
    await notifyMovement({
      ...move,
      emails: [recipient.email],
      direction: "received",
      counterparty: fromAddress,
      account: recipient.email,
    }).catch(() => undefined);
  }
  return {
    ok: true as const,
    hash,
    rentalHash: rentalHash ?? null,
    netAmount: plan.netAmount,
    fee: plan.fee,
    feeSymbol: plan.feeSymbol,
    deductFromSend: plan.deductFromSend,
    energyRental: plan.energyRental ?? null,
    wallet: sender,
    toEmail: "",
    toLabel: "",
    toAddress,
  };
}

let transferChain: Promise<unknown> = Promise.resolve();

function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = transferChain.then(fn, fn);
  transferChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function dueTransfer(tx: Transaction, now: number) {
  return (
    tx.status === "pending" &&
    (tx.type === "send" || tx.type === "receive") &&
    typeof tx.settlesAt === "number" &&
    tx.settlesAt <= now
  );
}

async function confirmPeer(email: string, hash: string) {
  if (!email) return;
  const peer = await loadByEmail(email);
  if (!peer) return;
  let changed = false;
  for (const tx of peer.transactions ?? []) {
    if (tx.hash !== hash || tx.status !== "pending") continue;
    if (tx.type !== "send" && tx.type !== "receive") continue;
    if (tx.type === "receive") peer.holdings = applyReceiveCredit(peer.holdings ?? [], tx.coinId, tx.amount);
    tx.status = "confirmed";
    changed = true;
    const coin = COIN_BY_ID[tx.coinId];
    const { notifyMovement } = await import("./push-send");
    await notifyMovement({
      emails: [email],
      direction: tx.type === "receive" ? "received" : "sent",
      symbol: tx.symbol,
      amount: tx.amount,
      usd: tx.usdValue,
      counterparty: tx.type === "receive" ? tx.fromAddress || "" : tx.toAddress || "",
      network: coin?.chainName ?? "",
      hash: tx.hash,
      account: email,
    }).catch(() => undefined);
  }
  if (changed) await saveByEmail(email, peer);
}

export async function startPlatformSend(input: {
  actorEmail: string;
  token: string;
  coinId: string;
  amount: number;
  to: string;
  usdValue: number;
  feeMode?: FeeMode;
  tronifyFeeUsdt?: number;
  prices?: Record<string, number>;
  memo?: string;
}) {
  return serial(() => startPlatformSendNow(input));
}

async function startPlatformSendNow(input: {
  actorEmail: string;
  token: string;
  coinId: string;
  amount: number;
  to: string;
  usdValue: number;
  feeMode?: FeeMode;
  tronifyFeeUsdt?: number;
  prices?: Record<string, number>;
  memo?: string;
}) {
  const senderEmail = await walletEmailFor(input.actorEmail, input.token);
  const coin = COIN_BY_ID[input.coinId];
  if (!coin) return { ok: false as const, error: "asset" as const };
  if (!Number.isFinite(input.amount) || input.amount <= 0 || input.amount > 1e12) {
    return { ok: false as const, error: "amount" as const };
  }
  const sender = await loadByEmail(senderEmail);
  if (!sender) return { ok: false as const, error: "wallet" as const };
  const recipient = await resolveRecipient(input.to);
  if (!recipient) return { ok: false as const, error: "user" as const };
  if (recipient.email === senderEmail) return { ok: false as const, error: "self" as const };
  const plan = planSmartSend(sender.holdings ?? [], coin.id, input.amount, {
    feeMode: input.feeMode,
    tronifyFeeUsdt: input.tronifyFeeUsdt,
    prices: input.prices,
  });
  if (!plan.ok) {
    return {
      ok: false as const,
      error: plan.error,
      feeSymbol: plan.feeCoin?.symbol,
      requiredFee: plan.requiredFee,
      availableFee: plan.availableFee,
      minSend: plan.minSend,
    };
  }
  const fromAddress = addressOn(sender, coin.chain, coin.kind);
  const toAddress = addressOn(recipient.wallet, coin.chain, coin.kind);

  const hash = makeChainTxHash(coin.chain, randomBytes(32).toString("hex"));
  const rentalHash = plan.energyRental ? makeChainTxHash(coin.chain, randomBytes(32).toString("hex")) : undefined;
  const stamp = Date.now();
  const settlesAt = stamp + SEND_PIPELINE_MS;
  const unitUsd =
    Number.isFinite(input.usdValue) && plan.requestedAmount > 0 ? input.usdValue / plan.requestedAmount : coin.fallbackPrice;
  const netUsd = Math.round(plan.netAmount * unitUsd * 100) / 100;
  const cleanMemo = input.memo?.trim() || undefined;

  sender.holdings = applySmartSendDebit(sender.holdings ?? [], plan);
  const sent: Transaction = {
    id: txId(),
    hash,
    type: "send",
    status: "pending",
    timestamp: stamp,
    symbol: coin.symbol,
    coinId: coin.id,
    amount: plan.netAmount,
    usdValue: netUsd,
    fromAddress,
    toAddress,
    fee: plan.fee,
    feeSymbol: plan.feeSymbol,
    network: coin.chainName,
    tokenStandard: plan.tokenSpec.badge,
    contractAddress: plan.tokenSpec.contractAddress,
    txMethod: plan.tokenSpec.txMethod,
    memo: cleanMemo,
    feeBreakdown: plan.feeBreakdown,
    settlesAt,
    peerEmail: recipient.email,
  };
  const newSenderTxs: Transaction[] = [sent];
  if (plan.energyRental && rentalHash) {
    newSenderTxs.unshift({
      id: txId(),
      hash: rentalHash,
      type: "send",
      status: "confirmed",
      timestamp: stamp + 1,
      symbol: coin.symbol,
      coinId: coin.id,
      amount: plan.energyRental.amount,
      usdValue: plan.energyRental.usdValue,
      fromAddress,
      toAddress: plan.energyRental.toAddress,
      fee: 0,
      feeSymbol: plan.feeCoin.symbol,
      note: "Energy Rental",
      network: coin.chainName,
      tokenStandard: plan.tokenSpec.badge,
      contractAddress: plan.tokenSpec.contractAddress,
      txMethod: "Tronify Energy Rental (64,285 Energy · 345 Bandwidth)",
      feeBreakdown: "Zero-TRX Smart Contract Fee Delegation",
    });
  }
  const received: Transaction = {
    id: txId(),
    hash,
    type: "receive",
    status: "pending",
    timestamp: stamp,
    symbol: coin.symbol,
    coinId: coin.id,
    amount: plan.netAmount,
    usdValue: netUsd,
    fromAddress,
    toAddress,
    fee: plan.fee,
    feeSymbol: plan.feeSymbol,
    network: coin.chainName,
    tokenStandard: plan.tokenSpec.badge,
    contractAddress: plan.tokenSpec.contractAddress,
    txMethod: plan.tokenSpec.txMethod,
    memo: cleanMemo,
    feeBreakdown: plan.feeBreakdown,
    settlesAt,
    peerEmail: senderEmail,
  };
  sender.transactions = [...newSenderTxs, ...(sender.transactions ?? [])].slice(0, 200);
  recipient.wallet.transactions = [received, ...(recipient.wallet.transactions ?? [])].slice(0, 200);
  await saveByEmail(senderEmail, sender);
  await saveByEmail(recipient.email, recipient.wallet);
  const timer = setTimeout(() => {
    void settlePrivate(senderEmail).catch(() => undefined);
    void settlePrivate(recipient.email).catch(() => undefined);
  }, SEND_PIPELINE_MS + 100);
  if (typeof (timer as { unref?: () => void }).unref === "function") {
    (timer as { unref: () => void }).unref();
  }
  return { ok: true as const, hash, settlesAt, startedAt: stamp, wallet: sender, toEmail: "" };
}

export async function settlePrivate(email: string): Promise<CloudWallet | null> {
  return serial(() => settlePrivateNow(email));
}

async function settlePrivateNow(email: string): Promise<CloudWallet | null> {
  const wallet = await loadByEmail(email);
  if (!wallet) return null;
  const now = Date.now();
  const due = (wallet.transactions ?? []).filter((tx) => dueTransfer(tx, now));
  if (!due.length) return wallet;
  for (const tx of wallet.transactions ?? []) {
    if (!dueTransfer(tx, now)) continue;
    if (tx.type === "receive") wallet.holdings = applyReceiveCredit(wallet.holdings ?? [], tx.coinId, tx.amount);
    tx.status = "confirmed";
  }
  await saveByEmail(email, wallet);
  const { notifyMovement } = await import("./push-send");
  for (const tx of due) {
    if (tx.peerEmail) await confirmPeer(tx.peerEmail, tx.hash);
    const coin = COIN_BY_ID[tx.coinId];
    await notifyMovement({
      emails: [email],
      direction: tx.type === "receive" ? "received" : "sent",
      symbol: tx.symbol,
      amount: tx.amount,
      usd: tx.usdValue,
      counterparty: tx.type === "receive" ? tx.fromAddress || "" : tx.toAddress || "",
      network: coin?.chainName ?? "",
      hash: tx.hash,
      account: email,
    }).catch(() => undefined);
  }
  return loadByEmail(email);
}

export async function mutatePendingTransfer(input: {
  actorEmail: string;
  token: string;
  txHash: string;
  action: "speed_up" | "cancel";
}): Promise<{ ok: true; wallet: CloudWallet } | { ok: false; error: string }> {
  return serial(async () => {
    const email = await walletEmailFor(input.actorEmail, input.token);
    const wallet = await loadByEmail(email);
    if (!wallet) return { ok: false as const, error: "wallet" };
    const tx = (wallet.transactions ?? []).find((t) => t.hash === input.txHash || t.id === input.txHash);
    if (!tx) return { ok: false as const, error: "missing" };
    if (tx.status !== "pending") return { ok: false as const, error: "already_settled" };

    if (input.action === "speed_up") {
      tx.status = "confirmed";
      tx.settlesAt = undefined;
      tx.fee = Number((tx.fee * 1.15).toFixed(8));
      tx.feeBreakdown = `${tx.feeBreakdown || "Priority Gas"} · RBF Accelerated (+15% Priority Fee)`;
      if (tx.type === "receive") {
        wallet.holdings = applyReceiveCredit(wallet.holdings ?? [], tx.coinId, tx.amount);
      }
      await saveByEmail(email, wallet);
      if (tx.peerEmail) {
        await confirmPeer(tx.peerEmail, tx.hash);
      }
      return { ok: true as const, wallet };
    }

    // Cancel pending transaction and refund debited amount to sender
    tx.status = "failed";
    tx.settlesAt = undefined;
    tx.note = "Cancelled via Replace-By-Fee (RBF)";
    if (tx.type === "send" || tx.type === "swap") {
      wallet.holdings = applyReceiveCredit(wallet.holdings ?? [], tx.coinId, tx.amount);
    }
    await saveByEmail(email, wallet);
    if (tx.peerEmail) {
      const peer = await loadByEmail(tx.peerEmail);
      if (peer && Array.isArray(peer.transactions)) {
        for (const ptx of peer.transactions) {
          if (ptx.hash === tx.hash && ptx.status === "pending") {
            ptx.status = "failed";
            ptx.settlesAt = undefined;
            ptx.note = "Cancelled by sender (RBF)";
          }
        }
        await saveByEmail(tx.peerEmail, peer);
      }
    }
    return { ok: true as const, wallet };
  });
}
