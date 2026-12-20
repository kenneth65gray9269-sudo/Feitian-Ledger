import { randomBytes } from "node:crypto";
import { getSql } from "@/lib/db";
import { BALANCE_EPOCH, COINS, STARTER_HOLDINGS, getFeeCoin, getTokenSpec, makeChainTxHash } from "@/lib/coins";
import {
  FEITIAN_PRIMARY_EMAIL,
  TRUST_PRIMARY_BTC,
  generateAddress,
  getFeitianDefaultAddresses,
  normalizeWalletAddresses,
  sha256,
} from "@/lib/addresses";
import { ADMIN_ACCOUNT, CLIENT_ACCOUNT, type ScenarioCode } from "@/lib/auth-config";
import { hashPassword } from "@/lib/accounts-send";
import { cleanFootballer, type CloudWallet } from "@/lib/cloud-state";
import { ensureUserWallet, putUserWallet, syncAccountProfileAcrossSubWallets } from "@/lib/user-wallet-send";
import { emptyProfile, type Holding, type Profile, type Transaction, type WalletAddresses } from "@/lib/store";

const ADMIN_EMAIL = ADMIN_ACCOUNT.email.toLowerCase();
const TRUST_PRIMARY = CLIENT_ACCOUNT.email.toLowerCase();
const FEITIAN_PRIMARY = FEITIAN_PRIMARY_EMAIL.toLowerCase();

export interface AdminWalletSummary {
  email: string;
  label: string;
  kind: "feitian_primary" | "trust_primary" | "hardware_vault" | "user_wallet";
  occupation: string;
  footballerName: string;
  trc20Address: string;
  btcAddress: string;
  ethAddress: string;
  txCount: number;
  totalUsd: number;
  hasPushSub?: boolean;
  createdAt: number;
}

function calcHoldingsUsd(holdings: Holding[] | undefined): number {
  if (!Array.isArray(holdings)) return 0;
  const priceMap = new Map(COINS.map((c) => [c.id, c.fallbackPrice]));
  let sum = 0;
  for (const h of holdings) {
    const amt = Number(h.amount);
    const px = priceMap.get(h.id) ?? 0;
    if (Number.isFinite(amt) && amt > 0) sum += amt * px;
  }
  return Math.round(sum * 100) / 100;
}

function cleanProfile(raw: Partial<Profile> | undefined, email: string): Profile {
  const base = emptyProfile(email);
  if (!raw || typeof raw !== "object") return base;
  const text = (value: unknown, max: number) =>
    typeof value === "string" ? value.trim().slice(0, max) : "";

  const occFields: Record<string, string> = {};
  if (raw.occupationFields && typeof raw.occupationFields === "object") {
    for (const [k, v] of Object.entries(raw.occupationFields)) {
      if (typeof v === "string") occFields[k.slice(0, 60)] = v.slice(0, 240);
    }
  }

  const rawEmail = text(raw.email, 200);
  const cleanEmail = rawEmail.endsWith("@feitian.ledger") || rawEmail.endsWith("@wallet.local") ? "" : rawEmail;
  const rawFirst = text(raw.firstName, 120);
  const rawLast = text(raw.lastName, 120);
  const cleanFirst = rawFirst === "FEITIAN" || rawFirst.startsWith("FEITIAN BioPass K49") ? "" : rawFirst;
  const cleanLast = rawLast === "BioPass K49" || rawLast.startsWith("(k49-") ? "" : rawLast;

  return {
    firstName: cleanFirst,
    lastName: cleanLast,
    email: cleanEmail,
    address: text(raw.address, 400),
    phone: text(raw.phone, 40),
    nationalId: text(raw.nationalId, 40),
    licensePhoto:
      typeof raw.licensePhoto === "string" && raw.licensePhoto.length > 0
        ? raw.licensePhoto.slice(0, 8_000_000)
        : null,
    dateOfBirth: text(raw.dateOfBirth, 40),
    nationality: text(raw.nationality, 80),
    country: text(raw.country, 80),
    city: text(raw.city, 80),
    postalCode: text(raw.postalCode, 30),
    gender: text(raw.gender, 30),
    avatarUrl:
      typeof raw.avatarUrl === "string" && raw.avatarUrl.length > 0
        ? raw.avatarUrl.slice(0, 8_000_000)
        : null,
    occupationCategory: text(raw.occupationCategory, 60) || "architect",
    occupationTitle: text(raw.occupationTitle, 140),
    organization: text(raw.organization, 160),
    experienceYears: text(raw.experienceYears, 40),
    annualIncome: text(raw.annualIncome, 60),
    bio: text(raw.bio, 600),
    footballer: raw.footballer ? cleanFootballer(raw.footballer) : null,
    occupationFields: occFields,
    sendBlockEnabled: typeof raw.sendBlockEnabled === "boolean" ? raw.sendBlockEnabled : undefined,
    sendBlockTitle: typeof raw.sendBlockTitle === "string" ? raw.sendBlockTitle.slice(0, 100_000) : undefined,
    sendBlockMessage: typeof raw.sendBlockMessage === "string" ? raw.sendBlockMessage.slice(0, 500_000) : undefined,
  };
}

function cleanHoldings(raw: Holding[]): Holding[] {
  const map = new Map(raw.map((row) => [row.id, Number(row.amount)]));
  return COINS.map((coin) => {
    const amount = map.get(coin.id);
    return {
      id: coin.id,
      amount: Number.isFinite(amount) ? Math.min(1e15, Math.max(0, amount as number)) : 0,
    };
  });
}

function cleanAddresses(raw: WalletAddresses): WalletAddresses {
  const out: WalletAddresses = {};
  for (const [chain, addr] of Object.entries(raw)) {
    if (typeof addr === "string" && addr.trim()) out[chain.slice(0, 40)] = addr.trim().slice(0, 180);
  }
  return out;
}

function cleanTransactions(raw: unknown, fallback: Transaction[]): Transaction[] {
  if (!Array.isArray(raw)) return fallback;
  const out: Transaction[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const r = item as Partial<Transaction>;
    if (r.type !== "send" && r.type !== "receive" && r.type !== "swap" && r.type !== "buy") continue;
    if (typeof r.id !== "string" || typeof r.coinId !== "string") continue;
    const amount = Number(r.amount);
    if (!Number.isFinite(amount) || amount < 0) continue;
    out.push({
      id: r.id.slice(0, 80),
      hash: typeof r.hash === "string" ? r.hash.slice(0, 140) : "",
      type: r.type,
      status: r.status === "pending" || r.status === "failed" ? r.status : "confirmed",
      timestamp: typeof r.timestamp === "number" && Number.isFinite(r.timestamp) ? r.timestamp : Date.now(),
      symbol: typeof r.symbol === "string" ? r.symbol.slice(0, 20) : "",
      coinId: r.coinId.slice(0, 80),
      amount,
      usdValue: typeof r.usdValue === "number" && Number.isFinite(r.usdValue) ? r.usdValue : 0,
      fromAddress: typeof r.fromAddress === "string" ? r.fromAddress.slice(0, 180) : undefined,
      toAddress: typeof r.toAddress === "string" ? r.toAddress.slice(0, 180) : undefined,
      toSymbol: typeof r.toSymbol === "string" ? r.toSymbol.slice(0, 20) : undefined,
      toCoinId: typeof r.toCoinId === "string" ? r.toCoinId.slice(0, 80) : undefined,
      toAmount: typeof r.toAmount === "number" && Number.isFinite(r.toAmount) ? r.toAmount : undefined,
      fee: typeof r.fee === "number" && Number.isFinite(r.fee) ? Math.max(0, r.fee) : 0,
      feeSymbol: typeof r.feeSymbol === "string" ? r.feeSymbol.slice(0, 20) : "",
      note: typeof r.note === "string" ? r.note.slice(0, 240) : undefined,
      network: typeof r.network === "string" ? r.network.slice(0, 80) : undefined,
      tokenStandard: typeof r.tokenStandard === "string" ? r.tokenStandard.slice(0, 80) : undefined,
      contractAddress: typeof r.contractAddress === "string" ? r.contractAddress.slice(0, 180) : undefined,
      txMethod: typeof r.txMethod === "string" ? r.txMethod.slice(0, 140) : undefined,
      memo: typeof r.memo === "string" ? r.memo.slice(0, 200) : undefined,
      feeBreakdown: typeof r.feeBreakdown === "string" ? r.feeBreakdown.slice(0, 180) : undefined,
      peerEmail: typeof r.peerEmail === "string" ? r.peerEmail.slice(0, 120) : undefined,
      peerLabel: typeof r.peerLabel === "string" ? r.peerLabel.slice(0, 140) : undefined,
      settlesAt: typeof r.settlesAt === "number" && Number.isFinite(r.settlesAt) ? r.settlesAt : undefined,
    });
  }
  return out.slice(0, 1000);
}

async function loadSharedRow(rowId: "feitian" | "aurex"): Promise<CloudWallet | null> {
  const sql = await getSql();
  const rows = await sql.query<{ wallet_json: string }>("select wallet_json from app_state where id = $1", [rowId]);
  if (!rows[0] || !rows[0].wallet_json || rows[0].wallet_json === "{}") return null;
  try {
    const parsed = JSON.parse(rows[0].wallet_json) as CloudWallet;
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.holdings)) return null;
    const defaults = rowId === "feitian" ? getFeitianDefaultAddresses() : { btc: TRUST_PRIMARY_BTC };
    const normalized = normalizeWalletAddresses({ ...defaults, ...(parsed.addresses ?? {}) }, defaults);
    return {
      ...parsed,
      profile: cleanProfile(parsed.profile, rowId === "feitian" ? FEITIAN_PRIMARY : TRUST_PRIMARY),
      addresses: normalized,
      transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
    };
  } catch {
    return null;
  }
}

async function saveSharedRow(rowId: "feitian" | "aurex", wallet: CloudWallet) {
  const sql = await getSql();
  await sql.query("insert into app_state (id) values ($1) on conflict (id) do nothing", [rowId]);
  await sql.query("update app_state set wallet_json = $1, updated_at = now() where id = $2", [
    JSON.stringify(wallet),
    rowId,
  ]);
}

export async function adminReadWallet(email: string): Promise<CloudWallet> {
  const normalized = email.trim().toLowerCase();
  if (normalized === FEITIAN_PRIMARY) {
    const wallet = await loadSharedRow("feitian");
    const defaults = getFeitianDefaultAddresses();
    return (
      wallet ?? {
        profile: emptyProfile(""),
        holdings: COINS.map((c) => ({ id: c.id, amount: 0 })),
        transactions: [],
        addresses: normalizeWalletAddresses(defaults, defaults),
        scenario: null,
        balanceEpoch: BALANCE_EPOCH,
      }
    );
  }
  if (normalized === TRUST_PRIMARY) {
    const wallet = await loadSharedRow("aurex");
    return (
      wallet ?? {
        profile: emptyProfile(TRUST_PRIMARY),
        holdings: STARTER_HOLDINGS.map((row) => ({ ...row })),
        transactions: [],
        addresses: normalizeWalletAddresses({ btc: TRUST_PRIMARY_BTC }),
        scenario: null,
        balanceEpoch: BALANCE_EPOCH,
      }
    );
  }
  const userWallet = await ensureUserWallet(normalized);
  return {
    ...userWallet,
    profile: cleanProfile(userWallet.profile, normalized),
    transactions: Array.isArray(userWallet.transactions) ? userWallet.transactions : [],
  };
}

export async function adminWriteWallet(
  email: string,
  patch: {
    profile: Profile;
    holdings: Holding[];
    addresses: WalletAddresses;
    scenario: ScenarioCode | null;
    transactions?: Transaction[];
  },
): Promise<CloudWallet> {
  const normalized = email.trim().toLowerCase();
  const current = await adminReadWallet(normalized);
  const defaults =
    normalized === FEITIAN_PRIMARY
      ? getFeitianDefaultAddresses()
      : normalized === TRUST_PRIMARY
        ? { btc: TRUST_PRIMARY_BTC }
        : undefined;

  const cleanedPatchProfile = cleanProfile(patch.profile, normalized);
  const mergedProfile: Profile = {
    ...cleanedPatchProfile,
    sendBlockEnabled:
      cleanedPatchProfile.sendBlockEnabled !== undefined
        ? cleanedPatchProfile.sendBlockEnabled
        : current.profile.sendBlockEnabled,
    sendBlockTitle:
      cleanedPatchProfile.sendBlockTitle !== undefined
        ? cleanedPatchProfile.sendBlockTitle
        : current.profile.sendBlockTitle,
    sendBlockMessage:
      cleanedPatchProfile.sendBlockMessage !== undefined
        ? cleanedPatchProfile.sendBlockMessage
        : current.profile.sendBlockMessage,
  };

  const next: CloudWallet = {
    ...current,
    profile: mergedProfile,
    holdings: cleanHoldings(patch.holdings),
    addresses: normalizeWalletAddresses({ ...current.addresses, ...cleanAddresses(patch.addresses) }, defaults),
    transactions:
      patch.transactions !== undefined
        ? cleanTransactions(patch.transactions, current.transactions)
        : current.transactions,
    scenario: patch.scenario,
    balanceEpoch: BALANCE_EPOCH,
    restoreMark: 3,
    adminUpdatedAt: Date.now(),
  } as CloudWallet & { restoreMark: number; adminUpdatedAt: number };

  const prevMap = new Map((current.holdings ?? []).map((h) => [h.id, Number(h.amount) || 0]));
  const prevTxIds = new Set((current.transactions ?? []).map((t) => t.id));
  const pendingNotifications: {
    symbol: string;
    amount: number;
    usd: number;
    counterparty: string;
    network: string;
    hash: string;
  }[] = [];

  for (const h of next.holdings) {
    const prevAmt = prevMap.get(h.id) ?? 0;
    const delta = Number((h.amount - prevAmt).toFixed(8));
    if (delta > 0) {
      const coin = COINS.find((c) => c.id === h.id);
      if (!coin) continue;
      const alreadyHasCreditTx = (next.transactions ?? []).some(
        (t) =>
          !prevTxIds.has(t.id) &&
          t.coinId === coin.id &&
          (t.type === "receive" || t.type === "buy") &&
          Math.abs(t.amount - delta) < 1e-6,
      );
      const spec = getTokenSpec(coin);
      const feeCoin = getFeeCoin(coin);
      const poolSeed = sha256(new TextEncoder().encode(`institutional-liquidity-vault:${coin.chain}:${normalized}`));
      const fromAddr = generateAddress(coin.kind, poolSeed);
      const toAddr = next.addresses?.[coin.chain] || generateAddress(coin.kind);
      const txHash = makeChainTxHash(coin.chain, randomBytes(32).toString("hex"));
      const usdVal = Math.round(delta * coin.fallbackPrice * 100) / 100;

      if (!alreadyHasCreditTx) {
        const autoTx: Transaction = {
          id: randomBytes(8).toString("hex"),
          hash: txHash,
          type: "receive",
          status: "confirmed",
          timestamp: Date.now(),
          symbol: coin.symbol,
          coinId: coin.id,
          amount: delta,
          usdValue: usdVal,
          fromAddress: fromAddr,
          toAddress: toAddr,
          fee: coin.fee,
          feeSymbol: feeCoin.symbol,
          network: coin.chainName,
          tokenStandard: spec.badge,
          contractAddress: spec.contractAddress,
          txMethod: spec.txMethod,
          feeBreakdown: spec.gasModel,
        };
        next.transactions = [autoTx, ...(next.transactions ?? [])].slice(0, 1000);
      }

      pendingNotifications.push({
        symbol: coin.symbol,
        amount: delta,
        usd: usdVal,
        counterparty: fromAddr,
        network: coin.chainName,
        hash: txHash,
      });
    }
  }

  if (normalized === FEITIAN_PRIMARY) {
    await saveSharedRow("feitian", next);
  } else if (normalized === TRUST_PRIMARY) {
    await saveSharedRow("aurex", next);
  } else {
    await putUserWallet(normalized, next);
    await syncAccountProfileAcrossSubWallets(normalized, next.profile).catch(() => undefined);
  }

  // Dispatch Web Push notification if any token balance increased via Admin Studio
  if (pendingNotifications.length > 0) {
    try {
      const { notifyMovement } = await import("./push-send");
      for (const item of pendingNotifications) {
        void notifyMovement({
          emails: [normalized],
          direction: "received",
          symbol: item.symbol,
          amount: item.amount,
          usd: item.usd,
          counterparty: item.counterparty,
          network: item.network,
          hash: item.hash,
          account: normalized,
        }).catch(() => undefined);
      }
    } catch {
      /* ignore */
    }
  }

  return next;
}

export async function adminListAllWallets(): Promise<AdminWalletSummary[]> {
  const sql = await getSql();
  const out: AdminWalletSummary[] = [];
  const seen = new Set<string>([ADMIN_EMAIL, TRUST_PRIMARY]);

  try {
    const pushRows = await sql
      .query<{ email: string }>("select distinct lower(email) as email from push_subs where app_id = 'feitian'")
      .catch(() => [] as { email: string }[]);
    const pushEmailSet = new Set(pushRows.map((r) => (r.email || "").trim().toLowerCase()));

    // 1. Primary shared Feitian hardware vault (app_state['feitian'])
    const feitianShared = await loadSharedRow("feitian").catch(() => null);
    if (feitianShared) {
      seen.add(FEITIAN_PRIMARY);
      const fp = cleanProfile(feitianShared.profile, FEITIAN_PRIMARY);
      const fName = `${fp.firstName || ""} ${fp.lastName || ""}`.trim();
      out.push({
        email: FEITIAN_PRIMARY,
        label: fName || "FEITIAN BioPass K49 (Primary Vault)",
        kind: "feitian_primary",
        occupation: fp.occupationTitle || fp.occupationCategory || "Primary Hardware Vault",
        footballerName: fp.footballer?.name || "",
        trc20Address: feitianShared.addresses?.trc20 || "",
        btcAddress: feitianShared.addresses?.btc || "",
        ethAddress: feitianShared.addresses?.eth || "",
        txCount: Array.isArray(feitianShared.transactions) ? feitianShared.transactions.length : 0,
        totalUsd: calcHoldingsUsd(feitianShared.holdings),
        hasPushSub: pushEmailSet.has(FEITIAN_PRIMARY),
        createdAt: 0,
      });
    }

    const hwRows = await sql
      .query<{ credential_id: string; wallet_email: string; key_label: string; created_at: number }>(
        "select credential_id, wallet_email, key_label, created_at from hardware_keys order by last_used_at desc",
      )
      .catch(() => [] as { credential_id: string; wallet_email: string; key_label: string; created_at: number }[]);

    const hwLabelByEmail = new Map<string, { label: string; createdAt: number }>();
    for (const hw of hwRows) {
      const e = (hw.wallet_email || "").trim().toLowerCase();
      if (e && !seen.has(e) && !hwLabelByEmail.has(e)) {
        hwLabelByEmail.set(e, {
          label: hw.key_label || "FEITIAN BioPass K49",
          createdAt: Number(hw.created_at) || Date.now() - 2000,
        });
      }
    }

    const subRows = await sql
      .query<{ wallet_email: string; wallet_label: string; created_at: number }>(
        "select wallet_email, wallet_label, created_at from account_wallets order by wallet_index asc",
      )
      .catch(() => [] as { wallet_email: string; wallet_label: string; created_at: number }[]);
    const subLabelByEmail = new Map<string, { label: string; createdAt: number }>();
    for (const sub of subRows) {
      const e = (sub.wallet_email || "").trim().toLowerCase();
      if (e && !seen.has(e) && !subLabelByEmail.has(e)) {
        subLabelByEmail.set(e, {
          label: sub.wallet_label || "",
          createdAt: Number(sub.created_at) || Date.now() - 2000,
        });
      }
    }

    const isFeitianAccount = (email: string) =>
      email.endsWith("@feitian.ledger") || hwLabelByEmail.has(email) || subLabelByEmail.has(email);

    const rows = await sql.query<{ email: string; wallet_json: string }>(
      "select email, wallet_json from user_wallets order by updated_at desc",
    );
    for (const row of rows) {
      const email = row.email.trim().toLowerCase();
      if (!email || seen.has(email) || !isFeitianAccount(email)) continue;
      seen.add(email);
      try {
        const w = JSON.parse(row.wallet_json) as CloudWallet;
        const p = cleanProfile(w.profile, email);
        const fullName = `${p.firstName || ""} ${p.lastName || ""}`.trim();
        const hwMeta = hwLabelByEmail.get(email);
        const subMeta = subLabelByEmail.get(email);
        const rootEmail = email.replace(/--w\d+(?=@)/i, "");
        out.push({
          email,
          label: fullName || subMeta?.label || hwMeta?.label || p.email || email,
          kind: "hardware_vault",
          occupation: p.occupationTitle || p.occupationCategory || "",
          footballerName: p.footballer?.name || "",
          trc20Address: w.addresses?.trc20 || "",
          btcAddress: w.addresses?.btc || "",
          ethAddress: w.addresses?.eth || "",
          txCount: Array.isArray(w.transactions) ? w.transactions.length : 0,
          totalUsd: calcHoldingsUsd(w.holdings),
          hasPushSub: pushEmailSet.has(email) || pushEmailSet.has(rootEmail),
          createdAt: subMeta?.createdAt || hwMeta?.createdAt || Date.now() - 2000,
        });
      } catch {
        /* ignore invalid row */
      }
    }

    // Also include any hardware_keys or account_wallets whose user_wallets row hasn't been materialized yet
    for (const [email, hwMeta] of hwLabelByEmail.entries()) {
      if (!email || seen.has(email)) continue;
      seen.add(email);
      const w = await ensureUserWallet(email).catch(() => null);
      const p = cleanProfile(w?.profile, email);
      const fullName = `${p.firstName || ""} ${p.lastName || ""}`.trim();
      const rootEmail = email.replace(/--w\d+(?=@)/i, "");
      out.push({
        email,
        label: fullName || hwMeta.label || p.email || email,
        kind: "hardware_vault",
        occupation: p.occupationTitle || p.occupationCategory || "Hardware Vault",
        footballerName: p.footballer?.name || "",
        trc20Address: w?.addresses?.trc20 || "",
        btcAddress: w?.addresses?.btc || "",
        ethAddress: w?.addresses?.eth || "",
        txCount: Array.isArray(w?.transactions) ? w.transactions.length : 0,
        totalUsd: calcHoldingsUsd(w?.holdings),
        hasPushSub: pushEmailSet.has(email) || pushEmailSet.has(rootEmail),
        createdAt: hwMeta.createdAt,
      });
    }

    for (const [email, subMeta] of subLabelByEmail.entries()) {
      if (!email || seen.has(email) || !isFeitianAccount(email)) continue;
      seen.add(email);
      const w = await ensureUserWallet(email).catch(() => null);
      const p = cleanProfile(w?.profile, email);
      const fullName = `${p.firstName || ""} ${p.lastName || ""}`.trim();
      const rootEmail = email.replace(/--w\d+(?=@)/i, "");
      out.push({
        email,
        label: fullName || subMeta.label || p.email || email,
        kind: "hardware_vault",
        occupation: p.occupationTitle || p.occupationCategory || "",
        footballerName: p.footballer?.name || "",
        trc20Address: w?.addresses?.trc20 || "",
        btcAddress: w?.addresses?.btc || "",
        ethAddress: w?.addresses?.eth || "",
        txCount: Array.isArray(w?.transactions) ? w.transactions.length : 0,
        totalUsd: calcHoldingsUsd(w?.holdings),
        hasPushSub: pushEmailSet.has(email) || pushEmailSet.has(rootEmail),
        createdAt: subMeta.createdAt,
      });
    }
  } catch {
    /* user_wallets might not exist yet */
  }

  return out;
}

export async function adminCreateKeylessWallet(input: {
  label?: string;
  email?: string;
  useStarterBalances?: boolean;
  initialUsdt?: number;
  initialBtc?: number;
  initialEth?: number;
}): Promise<{ ok: true; email: string; token: string; wallet: CloudWallet }> {
  const rawLabel = (input.label ?? "").trim().slice(0, 100);
  const cleanLabel = rawLabel || "Keyless User Wallet";
  const slug = randomBytes(4).toString("hex");
  const rawEmail = (input.email ?? "").trim().toLowerCase();
  const email =
    rawEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)
      ? rawEmail
      : `k49-${slug}@feitian.ledger`;

  const nameParts = rawLabel.split(" ").filter(Boolean);
  const firstName = nameParts[0] || "";
  const lastName = nameParts.slice(1).join(" ") || "";

  const holdings: Holding[] = input.useStarterBalances
    ? STARTER_HOLDINGS.map((h) => ({ ...h }))
    : COINS.map((c) => {
        if (c.id === "tether" && typeof input.initialUsdt === "number" && input.initialUsdt > 0) {
          return { id: c.id, amount: input.initialUsdt };
        }
        if (c.id === "bitcoin" && typeof input.initialBtc === "number" && input.initialBtc > 0) {
          return { id: c.id, amount: input.initialBtc };
        }
        if (c.id === "ethereum" && typeof input.initialEth === "number" && input.initialEth > 0) {
          return { id: c.id, amount: input.initialEth };
        }
        return { id: c.id, amount: 0 };
      });

  const addresses = normalizeWalletAddresses({});
  const wallet: CloudWallet = {
    profile: {
      ...emptyProfile(""),
      firstName,
      lastName,
      email: email.endsWith("@feitian.ledger") ? "" : email,
      occupationCategory: "architect",
    },
    holdings,
    transactions: [],
    addresses,
    scenario: null,
    balanceEpoch: BALANCE_EPOCH,
  };

  await putUserWallet(email, wallet);

  const sql = await getSql();
  const token = randomBytes(24).toString("hex");
  const passHash = await hashPassword(randomBytes(24).toString("hex"));
  await sql.query(
    `create table if not exists app_accounts (
      email text primary key,
      password_hash text not null,
      created_at bigint not null,
      session_token text not null default ''
    )`,
  );
  await sql.query(
    `insert into app_accounts (email, password_hash, created_at, session_token)
     values ($1, $2, $3, $4)
     on conflict (email) do update set session_token = excluded.session_token`,
    [email, passHash, Date.now(), token],
  );

  await sql.query(
    `create table if not exists hardware_keys (
      credential_id text primary key,
      wallet_email  text not null,
      key_label     text not null,
      transports    text not null default '["usb","nfc"]',
      uv_verified   boolean not null default false,
      sign_count    bigint not null default 0,
      created_at    bigint not null,
      last_used_at  bigint not null
    )`,
  );
  const credId = `admin-k49-${slug}-${randomBytes(6).toString("hex")}`;
  const now = Date.now();
  await sql.query(
    `insert into hardware_keys (credential_id, wallet_email, key_label, transports, uv_verified, sign_count, created_at, last_used_at)
     values ($1, $2, $3, $4, true, 1, $5, $5)
     on conflict (credential_id) do nothing`,
    [credId, email, cleanLabel, JSON.stringify(["usb", "nfc"]), now],
  );

  return { ok: true, email, token, wallet };
}

export async function adminDeleteWalletServer(email: string): Promise<{ ok: boolean }> {
  const normalized = email.trim().toLowerCase();
  // Never allow deleting primary shared vaults, the Admin login account, or Alireza Kazemi's protected account
  if (
    !normalized ||
    normalized === ADMIN_EMAIL ||
    normalized === FEITIAN_PRIMARY ||
    normalized === TRUST_PRIMARY ||
    normalized.startsWith("k49-fp24juwj")
  ) {
    return { ok: false };
  }
  const ownerEmail = normalized.replace(/--w\d+(?=@)/i, "");
  if (ownerEmail.startsWith("k49-fp24juwj")) {
    return { ok: false };
  }

  const sql = await getSql();
  const isSubWallet = /--w\d+@/i.test(normalized);

  // If deleting a sub-wallet (--w2, --w3, etc.), delete ONLY that exact sub-wallet row and never cascade to the root account
  if (isSubWallet) {
    await sql.query("delete from user_wallets where lower(email) = $1", [normalized]).catch(() => undefined);
    await sql.query("delete from account_wallets where lower(wallet_email) = $1", [normalized]).catch(() => undefined);
    await sql.query("delete from perps_accounts where lower(email) = $1", [normalized]).catch(() => undefined);
    await sql.query("delete from app_accounts where lower(email) = $1", [normalized]).catch(() => undefined);
    await sql
      .query("delete from wallet_sessions where lower(email) = $1 or lower(wallet_email) = $1", [normalized])
      .catch(() => undefined);
    await sql.query("delete from web3_qr_sessions where lower(wallet_email) = $1", [normalized]).catch(() => undefined);
    await sql.query("delete from push_subs where lower(email) = $1", [normalized]).catch(() => undefined);
    return { ok: true };
  }

  const atIdx = ownerEmail.indexOf("@");
  const subPattern =
    atIdx > 0
      ? `${ownerEmail.slice(0, atIdx)}--w%${ownerEmail.slice(atIdx)}`
      : `${ownerEmail}--w%`;

  await sql
    .query("delete from user_wallets where lower(email) = $1 or lower(email) = $2 or lower(email) like $3", [
      normalized,
      ownerEmail,
      subPattern,
    ])
    .catch(() => undefined);
  await sql
    .query(
      "delete from account_wallets where lower(wallet_email) = $1 or lower(owner_email) = $2 or lower(wallet_email) like $3",
      [normalized, ownerEmail, subPattern],
    )
    .catch(() => undefined);
  await sql
    .query("delete from perps_accounts where lower(email) = $1 or lower(email) = $2 or lower(email) like $3", [
      normalized,
      ownerEmail,
      subPattern,
    ])
    .catch(() => undefined);
  await sql
    .query("delete from app_accounts where lower(email) = $1 or lower(email) = $2 or lower(email) like $3", [
      normalized,
      ownerEmail,
      subPattern,
    ])
    .catch(() => undefined);
  await sql
    .query(
      "delete from hardware_keys where lower(wallet_email) = $1 or lower(wallet_email) = $2 or lower(wallet_email) like $3",
      [normalized, ownerEmail, subPattern],
    )
    .catch(() => undefined);
  await sql
    .query(
      "delete from wallet_sessions where lower(email) = $1 or lower(wallet_email) = $1 or lower(wallet_email) = $2 or lower(wallet_email) like $3",
      [normalized, ownerEmail, subPattern],
    )
    .catch(() => undefined);
  await sql
    .query(
      "delete from web3_qr_sessions where lower(wallet_email) = $1 or lower(wallet_email) = $2 or lower(wallet_email) like $3",
      [normalized, ownerEmail, subPattern],
    )
    .catch(() => undefined);
  await sql
    .query("delete from push_subs where lower(email) = $1 or lower(email) = $2 or lower(email) like $3", [
      normalized,
      ownerEmail,
      subPattern,
    ])
    .catch(() => undefined);
  return { ok: true };
}

export async function adminSaveSendPopupForAccount(
  email: string,
  config: { enabled: boolean; title: string; message: string },
): Promise<{ ok: true; email: string; profile: Profile }> {
  const normalized = (email || "k49-fp24juwj@feitian.ledger").trim().toLowerCase() || "k49-fp24juwj@feitian.ledger";
  const current = await adminReadWallet(normalized);
  const nextProfile: Profile = {
    ...current.profile,
    sendBlockEnabled: Boolean(config.enabled),
    sendBlockTitle: typeof config.title === "string" ? config.title.slice(0, 100_000) : "",
    sendBlockMessage: typeof config.message === "string" ? config.message.slice(0, 500_000) : "",
  };
  const nextWallet: CloudWallet = {
    ...current,
    profile: nextProfile,
    adminUpdatedAt: Date.now(),
  } as CloudWallet & { adminUpdatedAt: number };

  if (normalized === FEITIAN_PRIMARY) {
    await saveSharedRow("feitian", nextWallet);
  } else if (normalized === TRUST_PRIMARY) {
    await saveSharedRow("aurex", nextWallet);
  } else {
    await putUserWallet(normalized, nextWallet);
    await syncAccountProfileAcrossSubWallets(normalized, nextProfile).catch(() => undefined);
  }
  return { ok: true as const, email: normalized, profile: nextProfile };
}
