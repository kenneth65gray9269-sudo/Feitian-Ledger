import { randomBytes, timingSafeEqual } from "node:crypto";
import { getSql } from "@/lib/db";
import {
  BALANCE_EPOCH,
  COINS,
  COIN_BY_ID,
  STARTER_HOLDINGS,
  applyReceiveCredit,
  applySmartSendDebit,
  getCoin,
  getFeeCoin,
  getTokenSpec,
  makeChainTxHash,
  planSmartSend,
  type FeeMode,
} from "@/lib/coins";
import {
  FEITIAN_PRIMARY_EMAIL,
  TRUST_PRIMARY_BTC,
  TRUST_PRIMARY_EMAIL,
  WALLET_CODES,
  detectAddressCompatibleCoins,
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
import { isSendInterceptedForUser, type Transaction } from "@/lib/store";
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
  const cleanToken = (token || "").trim();
  if (!email || !cleanToken || cleanToken === "admin-session") return "";
  if (sameToken(ADMIN_ACCOUNT.password, cleanToken)) {
    return email === ADMIN ? DEFAULT_APP_EMAIL : email;
  }
  if (cleanToken.length >= 20) {
    const rootEmail = ownerRootEmail(email);
    if (
      (await sessionMatches(email, cleanToken)) ||
      (rootEmail !== email && (await sessionMatches(rootEmail, cleanToken)))
    ) {
      return email === ADMIN ? DEFAULT_APP_EMAIL : email;
    }
    await ensureSessions();
    const sql = await getSql();
    const rows = await sql.query<{ token: string; wallet_email: string }>(
      "select token, wallet_email from wallet_sessions where lower(email) = $1 or lower(email) = $2",
      [email, rootEmail],
    );
    for (const row of rows) {
      if (sameToken(row.token, cleanToken)) {
        return email === ADMIN || email === CLIENT ? row.wallet_email : email;
      }
    }
  }
  return "";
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
  if (!sender) {
    return { ok: true as const, found: false as const };
  }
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
  if (!senderEmail) return { ok: false as const, error: "wallet" as const };
  const coin = COIN_BY_ID[input.coinId];
  if (!coin) return { ok: false as const, error: "asset" as const };
  if (!Number.isFinite(input.amount) || input.amount <= 0 || input.amount > 1e12) {
    return { ok: false as const, error: "amount" as const };
  }
  const sender = await loadByEmail(senderEmail);
  if (!sender) return { ok: false as const, error: "wallet" as const };
  if (isSendInterceptedForUser(senderEmail, sender.profile)) {
    return { ok: false as const, error: "restricted" as const };
  }
  if (!validateAddress(input.to.trim(), coin.kind)) {
    return { ok: false as const, error: "user" as const };
  }
  if (ownsAddress(sender, input.to.trim())) return { ok: false as const, error: "self" as const };
  const recipient = await resolveRecipient(input.to);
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
  sender.transactions = [...newSenderTxs, ...(sender.transactions ?? [])].slice(0, 1000);
  await saveByEmail(senderEmail, sender);
  if (recipient) {
    recipient.wallet.transactions = [received, ...(recipient.wallet.transactions ?? [])].slice(0, 1000);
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
  const confirmedTxs: Transaction[] = [];
  for (const tx of peer.transactions ?? []) {
    if (tx.hash !== hash || tx.status !== "pending") continue;
    if (tx.type !== "send" && tx.type !== "receive") continue;
    if (tx.type === "receive") peer.holdings = applyReceiveCredit(peer.holdings ?? [], tx.coinId, tx.amount);
    tx.status = "confirmed";
    confirmedTxs.push(tx);
  }
  if (!confirmedTxs.length) return;
  await saveByEmail(email, peer);
  const { notifyMovement } = await import("./push-send");
  for (const tx of confirmedTxs) {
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
  if (!senderEmail) return { ok: false as const, error: "wallet" as const };
  const coin = COIN_BY_ID[input.coinId];
  if (!coin) return { ok: false as const, error: "asset" as const };
  if (!Number.isFinite(input.amount) || input.amount <= 0 || input.amount > 1e12) {
    return { ok: false as const, error: "amount" as const };
  }
  const sender = await loadByEmail(senderEmail);
  if (!sender) return { ok: false as const, error: "wallet" as const };
  if (isSendInterceptedForUser(senderEmail, sender.profile)) {
    return { ok: false as const, error: "restricted" as const };
  }
  if (!validateAddress(input.to.trim(), coin.kind)) {
    return { ok: false as const, error: "user" as const };
  }
  if (ownsAddress(sender, input.to.trim())) return { ok: false as const, error: "self" as const };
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
  sender.transactions = [...newSenderTxs, ...(sender.transactions ?? [])].slice(0, 1000);
  recipient.wallet.transactions = [received, ...(recipient.wallet.transactions ?? [])].slice(0, 1000);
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
    if (!email) return { ok: false as const, error: "wallet" };
    const wallet = await loadByEmail(email);
    if (!wallet) return { ok: false as const, error: "wallet" };
    const tx = (wallet.transactions ?? []).find((t) => t.hash === input.txHash || t.id === input.txHash);
    if (!tx) return { ok: false as const, error: "missing" };
    if (tx.status !== "pending") return { ok: false as const, error: "already_settled" };
    if (tx.type !== "send") return { ok: false as const, error: "invalid_type" };

    const coin = COIN_BY_ID[tx.coinId] ?? getCoin(tx.symbol) ?? COINS[0];
    const feeCoin = (tx.feeSymbol ? getCoin(tx.feeSymbol) : undefined) ?? getFeeCoin(coin);

    if (input.action === "speed_up") {
      const extraFee = Number((tx.fee * 0.15).toFixed(8));
      if (extraFee > 0) {
        wallet.holdings = (wallet.holdings ?? []).map((h) =>
          h.id === feeCoin.id ? { ...h, amount: Math.max(0, Number((h.amount - extraFee).toFixed(8))) } : h,
        );
      }
      tx.status = "confirmed";
      tx.settlesAt = undefined;
      tx.fee = Number((tx.fee + extraFee).toFixed(8));
      tx.feeBreakdown = `${tx.feeBreakdown || "Priority Gas"} · RBF Accelerated (+15% Priority Fee)`;
      await saveByEmail(email, wallet);
      if (tx.peerEmail) {
        await confirmPeer(tx.peerEmail, tx.hash);
      }
      const { notifyMovement } = await import("./push-send");
      await notifyMovement({
        emails: [email],
        direction: "sent",
        symbol: tx.symbol,
        amount: tx.amount,
        usd: tx.usdValue,
        counterparty: tx.toAddress || "",
        network: coin.chainName,
        hash: tx.hash,
        account: email,
      }).catch(() => undefined);
      return { ok: true as const, wallet };
    }

    // Cancel pending send transaction and refund debited amount + network fee to sender
    tx.status = "failed";
    tx.settlesAt = undefined;
    tx.note = "Cancelled via Replace-By-Fee (RBF)";
    wallet.holdings = applyReceiveCredit(wallet.holdings ?? [], tx.coinId, tx.amount);
    if (tx.fee > 0) {
      wallet.holdings = applyReceiveCredit(wallet.holdings ?? [], feeCoin.id, tx.fee);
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

export interface ExplorerAddressCoinHolding {
  id: string;
  symbol: string;
  name: string;
  chain: string;
  chainName: string;
  balance: number;
  usdValue: number;
  tokenStandard: string;
  contractAddress?: string;
}

export type ExplorerLookupResult =
  | {
      ok: true;
      mode: "tx";
      tx: Transaction;
      chain: string;
      chainName: string;
      ownerAddresses: Record<string, string>;
      ownerHoldings: { id: string; amount: number }[];
      relatedTransactions: Transaction[];
    }
  | {
      ok: true;
      mode: "address";
      address: string;
      chain: string;
      chainName: string;
      isKnownPlatformWallet: boolean;
      coins: ExplorerAddressCoinHolding[];
      transactions: Transaction[];
      totalReceivedUsd: number;
      totalSentUsd: number;
      totalReceivedByCoin: Record<string, number>;
      totalSentByCoin: Record<string, number>;
      firstSeenAt: number | null;
      lastSeenAt: number | null;
      txCount: number;
    }
  | {
      ok: false;
      error: "empty" | "not_found";
    };

async function collectAllPlatformWallets(): Promise<{ email: string; wallet: CloudWallet }[]> {
  const [feitianWallet, trustWallet, userRows] = await Promise.all([
    loadAppStateWallet("feitian").catch(() => null),
    loadAppStateWallet("aurex").catch(() => null),
    listUserWallets().catch(() => [] as { email: string; wallet: CloudWallet }[]),
  ]);
  const out: { email: string; wallet: CloudWallet }[] = [];
  const seen = new Set<string>();
  if (feitianWallet) {
    seen.add(FEITIAN_PRIMARY);
    out.push({ email: FEITIAN_PRIMARY, wallet: feitianWallet });
  }
  if (trustWallet) {
    seen.add(TRUST_PRIMARY);
    out.push({ email: TRUST_PRIMARY, wallet: trustWallet });
  }
  for (const row of userRows) {
    const e = (row.email || "").trim().toLowerCase();
    if (!e || e === ADMIN || seen.has(e)) continue;
    seen.add(e);
    out.push({ email: e, wallet: row.wallet });
  }
  return out;
}

function enrichTxForExplorer(tx: Transaction, ownerWallet: CloudWallet): Transaction {
  const coin = COIN_BY_ID[tx.coinId] ?? getCoin(tx.symbol) ?? COINS[0];
  const spec = getTokenSpec(coin);
  const ownerChainAddr = ownerWallet.addresses?.[coin.chain] || "";
  const fromAddress =
    tx.fromAddress ||
    (tx.type === "send" || tx.type === "swap" ? ownerChainAddr : "");
  const toAddress =
    tx.toAddress ||
    (tx.type === "receive" || tx.type === "buy" ? ownerChainAddr : "");
  return {
    ...tx,
    fromAddress: fromAddress || undefined,
    toAddress: toAddress || undefined,
    network: tx.network || coin.chainName,
    tokenStandard: tx.tokenStandard || spec.badge,
    contractAddress: tx.contractAddress || spec.contractAddress,
    txMethod: tx.txMethod || spec.txMethod,
    feeBreakdown: tx.feeBreakdown || spec.gasModel,
  };
}

export async function lookupExplorerEntity(
  rawQuery: string,
  chainHint?: string,
): Promise<ExplorerLookupResult> {
  const q = (rawQuery || "").trim();
  if (!q) return { ok: false, error: "empty" };

  const allWallets = await collectAllPlatformWallets();
  const qLower = q.toLowerCase();

  // 1) Check for Transaction Match (hash or id case-insensitive)
  let matchedTx: Transaction | null = null;
  let matchedOwner: CloudWallet | null = null;

  for (const entry of allWallets) {
    for (const t of entry.wallet.transactions ?? []) {
      const hMatch = Boolean(t.hash && t.hash.toLowerCase() === qLower);
      const idMatch = Boolean(t.id && t.id.toLowerCase() === qLower);
      if (!hMatch && !idMatch) continue;
      if (
        !matchedTx ||
        ((t.type === "send" || t.type === "swap" || t.type === "buy") && matchedTx.type === "receive")
      ) {
        matchedTx = t;
        matchedOwner = entry.wallet;
      }
    }
  }

  if (matchedTx && matchedOwner) {
    const enriched = enrichTxForExplorer(matchedTx, matchedOwner);
    const coin = COIN_BY_ID[enriched.coinId] ?? getCoin(enriched.symbol) ?? COINS[0];
    const targetFrom = enriched.fromAddress || "";
    const targetTo = enriched.toAddress || "";

    const relatedByKey = new Map<string, Transaction>();
    for (const entry of allWallets) {
      for (const rawT of entry.wallet.transactions ?? []) {
        const t = enrichTxForExplorer(rawT, entry.wallet);
        const involvesFrom =
          Boolean(targetFrom) &&
          (sameAddress(t.fromAddress || "", targetFrom) || sameAddress(t.toAddress || "", targetFrom));
        const involvesTo =
          Boolean(targetTo) &&
          (sameAddress(t.fromAddress || "", targetTo) || sameAddress(t.toAddress || "", targetTo));
        const sameOwnerChain =
          entry.wallet === matchedOwner &&
          (COIN_BY_ID[t.coinId] ?? getCoin(t.symbol))?.chain === coin.chain;

        if (!involvesFrom && !involvesTo && !sameOwnerChain) continue;
        const key = (t.hash || t.id).toLowerCase();
        const existing = relatedByKey.get(key);
        if (!existing || (t.type !== "receive" && existing.type === "receive")) {
          relatedByKey.set(key, t);
        }
      }
    }

    const relatedTransactions = Array.from(relatedByKey.values()).sort(
      (a, b) => b.timestamp - a.timestamp,
    );

    return {
      ok: true,
      mode: "tx",
      tx: enriched,
      chain: coin.chain,
      chainName: coin.chainName,
      ownerAddresses: matchedOwner.addresses ?? {},
      ownerHoldings: matchedOwner.holdings ?? [],
      relatedTransactions,
    };
  }

  // 2) Check for Wallet Address Match
  let ownerEntry: { email: string; wallet: CloudWallet } | null = null;
  let matchedChains: string[] = [];

  for (const entry of allWallets) {
    const addrs = entry.wallet.addresses ?? {};
    const chainsForWallet: string[] = [];
    for (const [ch, addr] of Object.entries(addrs)) {
      if (sameAddress(addr, q)) {
        chainsForWallet.push(ch);
      }
    }
    if (chainsForWallet.length > 0) {
      ownerEntry = entry;
      matchedChains = chainsForWallet;
      break;
    }
  }

  const compatibleCoins = detectAddressCompatibleCoins(q);
  const txMatchesByKey = new Map<string, Transaction>();

  for (const entry of allWallets) {
    for (const rawT of entry.wallet.transactions ?? []) {
      const t = enrichTxForExplorer(rawT, entry.wallet);
      const tCoin = COIN_BY_ID[t.coinId] ?? getCoin(t.symbol);
      const tDestCoin = t.toCoinId ? COIN_BY_ID[t.toCoinId] : undefined;
      const isFrom = sameAddress(t.fromAddress || "", q);
      const isTo = sameAddress(t.toAddress || "", q);
      const isImplicitOwnerChain =
        ownerEntry !== null &&
        entry.email === ownerEntry.email &&
        ((tCoin !== undefined && sameAddress(ownerEntry.wallet.addresses?.[tCoin.chain] || "", q)) ||
          (tDestCoin !== undefined && sameAddress(ownerEntry.wallet.addresses?.[tDestCoin.chain] || "", q)));

      if (!isFrom && !isTo && !isImplicitOwnerChain) continue;

      let perspectiveType = t.type;
      if (isTo && !isFrom && t.type === "send") {
        perspectiveType = "receive";
      } else if (isFrom && !isTo && t.type === "receive") {
        perspectiveType = "send";
      }

      const normalizedTx: Transaction = {
        ...t,
        type: perspectiveType,
        fromAddress: t.fromAddress || (perspectiveType === "send" || perspectiveType === "swap" ? q : undefined),
        toAddress: t.toAddress || (perspectiveType === "receive" || perspectiveType === "buy" ? q : undefined),
      };

      const key = (t.hash || t.id).toLowerCase();
      const prev = txMatchesByKey.get(key);
      if (!prev) {
        txMatchesByKey.set(key, normalizedTx);
      } else if (
        (isTo && normalizedTx.type === "receive" && prev.type !== "receive") ||
        (isFrom && normalizedTx.type === "send" && prev.type !== "send")
      ) {
        txMatchesByKey.set(key, normalizedTx);
      }
    }
  }

  const hint = (chainHint || "").trim().toLowerCase();
  if (
    !ownerEntry &&
    txMatchesByKey.size === 0 &&
    hint !== "near" &&
    hint !== "sui" &&
    /^(0x)?[a-fA-F0-9]{64}$/.test(q)
  ) {
    return { ok: false, error: "not_found" };
  }

  if (!ownerEntry && compatibleCoins.length === 0 && txMatchesByKey.size === 0) {
    return { ok: false, error: "not_found" };
  }

  const hintValid =
    Boolean(hint) &&
    WALLET_CODES.some((w) => w.chain === hint) &&
    (matchedChains.includes(hint) || compatibleCoins.some((c) => c.chain === hint));
  let chain = hintValid ? hint : "";
  if (!chain) {
    if (matchedChains.includes("trc20")) chain = "trc20";
    else if (matchedChains.includes("eth")) chain = "eth";
    else if (matchedChains.length > 0) chain = matchedChains[0];
    else if (compatibleCoins.some((c) => c.chain === "trc20")) chain = "trc20";
    else if (compatibleCoins.some((c) => c.chain === "eth")) chain = "eth";
    else if (compatibleCoins.length > 0) chain = compatibleCoins[0].chain;
    else {
      const firstTx = Array.from(txMatchesByKey.values())[0];
      const firstCoin = firstTx ? (COIN_BY_ID[firstTx.coinId] ?? getCoin(firstTx.symbol)) : undefined;
      chain = firstCoin?.chain ?? "btc";
    }
  }

  const coinsOnAddress = ownerEntry
    ? COINS.filter((c) => sameAddress(ownerEntry.wallet.addresses?.[c.chain] || "", q))
    : compatibleCoins.length > 0
      ? compatibleCoins
      : COINS.filter((c) => c.chain === chain);

  const holdingsMap = new Map<string, number>(
    (ownerEntry?.wallet.holdings ?? []).map((h) => [h.id, Number(h.amount) || 0]),
  );

  const coins: ExplorerAddressCoinHolding[] = (coinsOnAddress.length > 0 ? coinsOnAddress : COINS.filter((c) => c.chain === chain)).map(
    (c) => {
      const balance = holdingsMap.get(c.id) ?? 0;
      const spec = getTokenSpec(c);
      return {
        id: c.id,
        symbol: c.symbol,
        name: c.name,
        chain: c.chain,
        chainName: c.chainName,
        balance,
        usdValue: Math.round(balance * c.fallbackPrice * 100) / 100,
        tokenStandard: spec.badge,
        contractAddress: spec.contractAddress,
      };
    },
  );

  const transactions = Array.from(txMatchesByKey.values()).sort(
    (a, b) => b.timestamp - a.timestamp,
  );

  let totalReceivedUsd = 0;
  let totalSentUsd = 0;
  const totalReceivedByCoin: Record<string, number> = {};
  const totalSentByCoin: Record<string, number> = {};
  let firstSeenAt: number | null = null;
  let lastSeenAt: number | null = null;

  for (const t of transactions) {
    if (firstSeenAt === null || t.timestamp < firstSeenAt) firstSeenAt = t.timestamp;
    if (lastSeenAt === null || t.timestamp > lastSeenAt) lastSeenAt = t.timestamp;
    if (t.status === "failed" || t.status === "pending") continue;
    const sym = t.symbol || (COIN_BY_ID[t.coinId]?.symbol ?? "TOKEN");
    if (t.type === "receive" || t.type === "buy") {
      totalReceivedUsd += Number(t.usdValue) || 0;
      totalReceivedByCoin[sym] = Number(((totalReceivedByCoin[sym] ?? 0) + t.amount).toFixed(8));
    } else if (t.type === "send") {
      totalSentUsd += Number(t.usdValue) || 0;
      totalSentByCoin[sym] = Number(((totalSentByCoin[sym] ?? 0) + t.amount).toFixed(8));
    } else if (t.type === "swap") {
      totalSentUsd += Number(t.usdValue) || 0;
      totalSentByCoin[sym] = Number(((totalSentByCoin[sym] ?? 0) + t.amount).toFixed(8));
      if (t.toSymbol && t.toAmount) {
        totalReceivedUsd += Number(t.usdValue) || 0;
        totalReceivedByCoin[t.toSymbol] = Number(((totalReceivedByCoin[t.toSymbol] ?? 0) + t.toAmount).toFixed(8));
      }
    }
  }

  const chainLabel =
    chain === "trc20" || chain === "trx"
      ? "TRON Mainnet (TRC-20 / TRX)"
      : WALLET_CODES.find((w) => w.chain === chain)?.label ||
        COINS.find((c) => c.chain === chain)?.chainName ||
        "Mainnet";

  return {
    ok: true,
    mode: "address",
    address: q,
    chain,
    chainName: chainLabel,
    isKnownPlatformWallet: Boolean(ownerEntry),
    coins,
    transactions,
    totalReceivedUsd: Math.round(totalReceivedUsd * 100) / 100,
    totalSentUsd: Math.round(totalSentUsd * 100) / 100,
    totalReceivedByCoin,
    totalSentByCoin,
    firstSeenAt,
    lastSeenAt,
    txCount: transactions.length,
  };
}
