import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getSql } from "@/lib/db";
import {
  BALANCE_EPOCH,
  COINS,
  COIN_BY_ID,
  COIN_BY_SYMBOL,
  STARTER_HOLDINGS,
  addCoinAmount,
  getFeeCoin,
  subCoinAmount,
} from "@/lib/coins";
import {
  FEITIAN_PRIMARY_EMAIL,
  TRUST_PRIMARY_BTC,
  getFeitianDefaultAddresses,
  normalizeWalletAddresses,
} from "@/lib/addresses";
import { ADMIN_ACCOUNT, type ScenarioCode } from "@/lib/auth-config";
import type { FootballerProfile, Holding, Profile, Transaction, WalletAddresses } from "@/lib/store";
import type { SiteContent } from "@/lib/site-store";

const ROW_ID = "feitian";

export type CloudWallet = {
  profile: Profile;
  holdings: Holding[];
  transactions: Transaction[];
  addresses: WalletAddresses;
  scenario: ScenarioCode | null;
  balanceEpoch?: number;
};

export type CloudLogin = {
  startedAt: number | null;
  lockedScenario: ScenarioCode | null;
};

export type CloudSnapshot = {
  empty: boolean;
  updatedAt: string | null;
  site: Partial<SiteContent> | null;
  wallet: CloudWallet | null;
  login: CloudLogin | null;
};

type Row = {
  site_json: string;
  wallet_json: string;
  login_json: string;
  updated_at: string | Date | null;
};

function parseObj(raw: string | null | undefined): Record<string, unknown> {
  if (!raw || raw === "{}") return {};
  try {
    const v = JSON.parse(raw) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function stamp(v: string | Date | null | undefined): string | null {
  if (!v) return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString();
  const s = String(v);
  return s || null;
}

function fail(e: unknown): never {
  const msg = e instanceof Error ? e.message : String(e);
  throw new Error(msg.replace(/\s+/g, " ").slice(0, 240));
}

let schemaReady = false;

async function ensureSchema() {
  if (schemaReady) return;
  const sql = await getSql();
  await sql.query(`
    create table if not exists app_state (
      id          text primary key,
      site_json   text not null default '{}',
      wallet_json text not null default '{}',
      login_json  text not null default '{}',
      updated_at  timestamptz not null default now()
    )
  `);
  await sql.query("insert into app_state (id) values ($1) on conflict (id) do nothing", [ROW_ID]);
  schemaReady = true;
}

async function migrateWallet(row: Row): Promise<Row> {
  const wallet = parseObj(row.wallet_json);
  if (Object.keys(wallet).length === 0 || wallet.balanceEpoch === BALANCE_EPOCH) return row;
  const hasExistingBalances =
    Array.isArray(wallet.holdings) &&
    wallet.holdings.some((h) => h && typeof h === "object" && Number((h as { amount?: unknown }).amount) > 0);
  if (!hasExistingBalances) {
    wallet.holdings = COINS.map((h) => ({ id: h.id, amount: 0 }));
  }
  wallet.balanceEpoch = BALANCE_EPOCH;
  const walletJson = JSON.stringify(wallet);
  const sql = await getSql();
  const updated = await sql.query<{ updated_at: string | Date | null }>(
    "update app_state set wallet_json = $1, updated_at = now() where id = $2 returning updated_at",
    [walletJson, ROW_ID],
  );
  return {
    ...row,
    wallet_json: walletJson,
    updated_at: updated[0]?.updated_at ?? row.updated_at,
  };
}

const RESTORE_MARK = 3;

async function restorePrimaryWallet(row: Row): Promise<Row> {
  const wallet = parseObj(row.wallet_json);
  const rawAddresses = asRecord(wallet.addresses) ?? {};
  const strAddresses: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawAddresses)) {
    if (typeof v === "string") strAddresses[k] = v;
  }
  const feitianDefaults = getFeitianDefaultAddresses();
  if (Object.keys(wallet).length > 0) {
    const normalized = normalizeWalletAddresses({ ...feitianDefaults, ...strAddresses }, feitianDefaults);
    if (JSON.stringify(normalized) === JSON.stringify(strAddresses)) {
      return row;
    }
    const healed = {
      ...wallet,
      addresses: normalized,
      restoreMark: RESTORE_MARK,
    };
    const walletJson = JSON.stringify(healed);
    const sql = await getSql();
    const updated = await sql.query<{ updated_at: string | Date | null }>(
      "update app_state set wallet_json = $1, updated_at = now() where id = $2 returning updated_at",
      [walletJson, ROW_ID],
    );
    return { ...row, wallet_json: walletJson, updated_at: updated[0]?.updated_at ?? row.updated_at };
  }
  const addresses = normalizeWalletAddresses(feitianDefaults, feitianDefaults);
  const next = {
    profile: {
      firstName: "",
      lastName: "",
      email: "",
      address: "",
      phone: "",
      nationalId: "",
      licensePhoto: null,
      occupationCategory: "architect",
    },
    holdings: COINS.map((c) => ({ id: c.id, amount: 0 })),
    transactions: [],
    addresses,
    scenario: null,
    balanceEpoch: BALANCE_EPOCH,
    restoreMark: RESTORE_MARK,
  };
  const walletJson = JSON.stringify(next);
  const sql = await getSql();
  const updated = await sql.query<{ updated_at: string | Date | null }>(
    "update app_state set wallet_json = $1, updated_at = now() where id = $2 returning updated_at",
    [walletJson, ROW_ID],
  );
  return { ...row, wallet_json: walletJson, updated_at: updated[0]?.updated_at ?? row.updated_at };
}

async function readRow() {
  await ensureSchema();
  const sql = await getSql();
  const rows = await sql.query<Row>(
    "select site_json, wallet_json, login_json, updated_at from app_state where id = $1",
    [ROW_ID],
  );
  if (!rows[0]) {
    await sql.query("insert into app_state (id) values ($1) on conflict (id) do nothing", [ROW_ID]);
    return { site_json: "{}", wallet_json: "{}", login_json: "{}", updated_at: null } satisfies Row;
  }
  return restorePrimaryWallet(await migrateWallet(rows[0]));
}

export const loadAppState = createServerFn({ method: "POST" }).handler(async (): Promise<CloudSnapshot> => {
  try {
    const row = await readRow();
    const site = parseObj(row.site_json);
    const wallet = parseObj(row.wallet_json);
    const login = parseObj(row.login_json);
    const empty = Object.keys(site).length === 0 && Object.keys(wallet).length === 0;
    return {
      empty,
      updatedAt: stamp(row.updated_at),
      site: Object.keys(site).length ? (site as Partial<SiteContent>) : null,
      wallet: Object.keys(wallet).length ? (wallet as unknown as CloudWallet) : null,
      login: Object.keys(login).length ? (login as CloudLogin) : null,
    };
  } catch (e) {
    fail(e);
  }
});

const saveInput = z.object({
  actor: z.enum(["admin", "client", "public"]),
  proof: z.string().max(200).optional(),
  site: z.unknown().optional(),
  wallet: z.unknown().optional(),
  login: z.unknown().optional(),
  forceLogin: z.boolean().optional(),
});

function provenAdmin(proof: unknown) {
  return typeof proof === "string" && proof === ADMIN_ACCOUNT.password;
}

export const emptyProfile = (email = ""): Profile => ({
  firstName: "",
  lastName: "",
  email: email.endsWith("@feitian.ledger") || email.endsWith("@wallet.local") ? "" : email,
  address: "",
  phone: "",
  nationalId: "",
  licensePhoto: null,
  dateOfBirth: "",
  nationality: "",
  country: "",
  city: "",
  postalCode: "",
  gender: "",
  avatarUrl: null,
  occupationCategory: "architect",
  occupationTitle: "",
  organization: "",
  experienceYears: "",
  annualIncome: "",
  bio: "",
  footballer: null,
  occupationFields: {},
});

function asRecord(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

export function cleanFootballer(raw: unknown): FootballerProfile | null {
  const src = asRecord(raw);
  if (!src || typeof src.id !== "string" || !src.id.trim()) return null;
  const str = (k: string, max = 160) => (typeof src[k] === "string" ? (src[k] as string).trim().slice(0, max) : "");
  const secondary = Array.isArray(src.secondaryPositions)
    ? src.secondaryPositions.filter((x): x is string => typeof x === "string").map((x) => x.slice(0, 60)).slice(0, 5)
    : undefined;
  return {
    id: str("id", 40),
    name: str("name", 140),
    nativeName: str("nativeName", 140) || undefined,
    firstName: str("firstName", 80) || undefined,
    lastName: str("lastName", 80) || undefined,
    imageUrl: str("imageUrl", 500),
    position: str("position", 100),
    secondaryPositions: secondary,
    club: str("club", 120),
    clubId: str("clubId", 40) || undefined,
    clubImageUrl: str("clubImageUrl", 500) || undefined,
    nationality: str("nationality", 80),
    secondNationality: str("secondNationality", 80) || undefined,
    placeOfBirth: str("placeOfBirth", 120) || undefined,
    dateOfBirth: str("dateOfBirth", 40) || undefined,
    age: typeof src.age === "number" && Number.isFinite(src.age) ? src.age : null,
    height: str("height", 40) || undefined,
    foot: str("foot", 40) || undefined,
    shirtNumber: str("shirtNumber", 20) || undefined,
    marketValue: str("marketValue", 60),
    highestMarketValue: str("highestMarketValue", 60) || undefined,
    contractExpires: str("contractExpires", 40) || undefined,
    outfitter: str("outfitter", 60) || undefined,
    agent: str("agent", 120) || undefined,
    profileUrl: str("profileUrl", 400) || undefined,
  };
}

export function readProfile(raw: unknown, prev: Profile): Profile {
  const src = asRecord(raw);
  if (!src) return prev;
  const text = (key: keyof Profile, max: number) =>
    typeof src[key] === "string" ? (src[key] as string).slice(0, max) : ((prev[key] as string | undefined) ?? "");
  const photo = src.licensePhoto;
  const avatar = src.avatarUrl;
  const occFieldsRaw = asRecord(src.occupationFields);
  let occupationFields = prev.occupationFields ?? {};
  if (occFieldsRaw) {
    const cleaned: Record<string, string> = {};
    for (const [k, v] of Object.entries(occFieldsRaw)) {
      if (typeof v === "string") cleaned[k.slice(0, 60)] = v.slice(0, 240);
    }
    occupationFields = cleaned;
  }
  const footballer =
    "footballer" in src
      ? src.footballer === null
        ? null
        : cleanFootballer(src.footballer) ?? prev.footballer ?? null
      : prev.footballer ?? null;

  const rawNatId = text("nationalId", 40);
  return {
    firstName: text("firstName", 120),
    lastName: text("lastName", 120),
    email: text("email", 200),
    address: text("address", 400),
    phone: text("phone", 40),
    nationalId: rawNatId && rawNatId.trim() ? rawNatId : (prev.nationalId || ""),
    licensePhoto:
      typeof photo === "string" && photo.trim().length > 0
        ? photo.slice(0, 8_000_000)
        : (prev.licensePhoto ?? null),
    dateOfBirth: text("dateOfBirth", 40),
    nationality: text("nationality", 80),
    country: text("country", 80),
    city: text("city", 80),
    postalCode: text("postalCode", 30),
    gender: text("gender", 30),
    avatarUrl: typeof avatar === "string" ? avatar.slice(0, 8_000_000) : avatar === null ? null : (prev.avatarUrl ?? null),
    occupationCategory: text("occupationCategory", 60) || "architect",
    occupationTitle: text("occupationTitle", 140),
    organization: text("organization", 160),
    experienceYears: text("experienceYears", 40),
    annualIncome: text("annualIncome", 60),
    bio: text("bio", 600),
    footballer,
    occupationFields,
    sendBlockEnabled:
      typeof src.sendBlockEnabled === "boolean" ? src.sendBlockEnabled : prev.sendBlockEnabled,
    sendBlockTitle:
      typeof src.sendBlockTitle === "string"
        ? src.sendBlockTitle.slice(0, 100_000)
        : prev.sendBlockTitle,
    sendBlockMessage:
      typeof src.sendBlockMessage === "string"
        ? src.sendBlockMessage.slice(0, 500_000)
        : prev.sendBlockMessage,
  };
}

function readHoldings(raw: unknown): Holding[] | null {
  if (!Array.isArray(raw)) return null;
  const out: Holding[] = [];
  for (const item of raw) {
    const row = asRecord(item);
    if (!row || typeof row.id !== "string") continue;
    const amount = typeof row.amount === "number" ? row.amount : Number(row.amount);
    if (!Number.isFinite(amount)) continue;
    out.push({ id: row.id.slice(0, 80), amount: Math.min(1e15, Math.max(0, amount)) });
  }
  return out;
}

function readTx(raw: unknown): Transaction | null {
  const row = asRecord(raw);
  if (!row) return null;
  const type = row.type;
  if (type !== "send" && type !== "swap" && type !== "buy" && type !== "receive") return null;
  if (typeof row.id !== "string" || typeof row.coinId !== "string") return null;
  const amount = typeof row.amount === "number" ? row.amount : Number(row.amount);
  if (!Number.isFinite(amount) || amount < 0 || amount > 1e15) return null;
  const fee = typeof row.fee === "number" && Number.isFinite(row.fee) ? Math.max(0, row.fee) : 0;
  const toAmount = typeof row.toAmount === "number" && Number.isFinite(row.toAmount) ? Math.max(0, row.toAmount) : undefined;
  const timestamp = typeof row.timestamp === "number" && Number.isFinite(row.timestamp) ? row.timestamp : Date.now();
  return {
    id: row.id.slice(0, 80),
    hash: typeof row.hash === "string" ? row.hash.slice(0, 140) : "",
    type,
    status: row.status === "pending" || row.status === "failed" ? row.status : "confirmed",
    timestamp,
    symbol: typeof row.symbol === "string" ? row.symbol.slice(0, 16) : "",
    coinId: row.coinId.slice(0, 80),
    amount,
    usdValue: typeof row.usdValue === "number" && Number.isFinite(row.usdValue) ? row.usdValue : 0,
    fromAddress: typeof row.fromAddress === "string" ? row.fromAddress.slice(0, 160) : undefined,
    toAddress: typeof row.toAddress === "string" ? row.toAddress.slice(0, 160) : undefined,
    toSymbol: typeof row.toSymbol === "string" ? row.toSymbol.slice(0, 16) : undefined,
    toCoinId: typeof row.toCoinId === "string" ? row.toCoinId.slice(0, 80) : undefined,
    toAmount,
    fee,
    feeSymbol: typeof row.feeSymbol === "string" ? row.feeSymbol.slice(0, 16) : "",
    note: typeof row.note === "string" ? row.note.slice(0, 200) : undefined,
    network: typeof row.network === "string" ? row.network.slice(0, 60) : undefined,
    tokenStandard: typeof row.tokenStandard === "string" ? row.tokenStandard.slice(0, 60) : undefined,
    contractAddress: typeof row.contractAddress === "string" ? row.contractAddress.slice(0, 160) : undefined,
    txMethod: typeof row.txMethod === "string" ? row.txMethod.slice(0, 120) : undefined,
    memo: typeof row.memo === "string" ? row.memo.slice(0, 200) : undefined,
    feeBreakdown: typeof row.feeBreakdown === "string" ? row.feeBreakdown.slice(0, 160) : undefined,
    peerEmail: typeof row.peerEmail === "string" ? row.peerEmail.slice(0, 80).toLowerCase() : undefined,
    peerLabel: typeof row.peerLabel === "string" ? row.peerLabel.slice(0, 120) : undefined,
    settlesAt: typeof row.settlesAt === "number" && Number.isFinite(row.settlesAt) ? row.settlesAt : undefined,
  };
}

function addHolding(holdings: Holding[], id: string, delta: number): Holding[] {
  const decimals = COIN_BY_ID[id]?.decimals ?? 8;
  const next = holdings.map((h) => ({ ...h }));
  const i = next.findIndex((h) => h.id === id);
  const cur = i >= 0 ? next[i].amount : 0;
  const amount =
    delta < 0
      ? subCoinAmount(cur, -delta, decimals)
      : Math.min(1e15, addCoinAmount(cur, delta, decimals));
  if (i >= 0) next[i] = { id, amount };
  else next.push({ id, amount });
  return next;
}

function applyClientTx(holdings: Holding[], tx: Transaction): Holding[] {
  if (tx.type === "send") {
    if (tx.note === "Energy Rental") return holdings;
    const coin = COIN_BY_ID[tx.coinId];
    const decimals = coin?.decimals ?? 8;
    const feeCoin =
      (tx.feeSymbol ? COIN_BY_SYMBOL[tx.feeSymbol.toUpperCase()] : undefined) ??
      (coin ? getFeeCoin(coin) : undefined);
    if (!feeCoin || feeCoin.id === tx.coinId) {
      const total = tx.fee > 0 ? addCoinAmount(tx.amount, tx.fee, decimals) : tx.amount;
      return addHolding(holdings, tx.coinId, -total);
    }
    const afterPrincipal = addHolding(holdings, tx.coinId, -tx.amount);
    return tx.fee > 0 ? addHolding(afterPrincipal, feeCoin.id, -tx.fee) : afterPrincipal;
  }
  if (tx.type === "swap") {
    let debited = addHolding(holdings, tx.coinId, -tx.amount);
    const fromCoin = COIN_BY_ID[tx.coinId];
    if (fromCoin && fromCoin.feeCoinId !== fromCoin.id && fromCoin.id !== "tether") {
      const feeCoin = getFeeCoin(fromCoin);
      const availGas = debited.find((h) => h.id === feeCoin.id)?.amount ?? 0;
      if (availGas >= fromCoin.fee) {
        debited = addHolding(debited, feeCoin.id, -fromCoin.fee);
      }
    }
    if (tx.status === "pending") return debited;
    return tx.toCoinId && tx.toAmount ? addHolding(debited, tx.toCoinId, tx.toAmount) : debited;
  }
  if (tx.type === "buy") return addHolding(holdings, tx.coinId, tx.amount);
  if (tx.type === "receive" && !tx.peerEmail && tx.status === "confirmed") {
    return addHolding(holdings, tx.coinId, tx.amount);
  }
  return holdings;
}

function baseHoldings(stored: Record<string, unknown>): Holding[] {
  const parsed = readHoldings(stored.holdings);
  if (parsed && parsed.length) return parsed;
  return COINS.map((c) => ({ id: c.id, amount: 0 }));
}

function profileHasData(profile: Profile) {
  return Boolean(
    profile.firstName ||
      profile.lastName ||
      profile.nationalId ||
      profile.phone ||
      profile.address ||
      profile.licensePhoto ||
      profile.dateOfBirth ||
      profile.nationality ||
      profile.occupationTitle ||
      profile.organization ||
      profile.footballer,
  );
}

/** Client may update their profile and apply send/swap/buy. They cannot rewrite balances or site content. */
export function mergeClientWallet(storedRaw: string, incoming: unknown): CloudWallet {
  const stored = parseObj(storedRaw);
  const next = asRecord(incoming);
  const recentAdminEdit =
    typeof stored.adminUpdatedAt === "number" && Date.now() - stored.adminUpdatedAt < 15_000;
  const prevProfile = readProfile(stored.profile, emptyProfile());
  const incomingProfile = readProfile(next?.profile, prevProfile);
  const baseProfile =
    recentAdminEdit || (!profileHasData(incomingProfile) && profileHasData(prevProfile))
      ? prevProfile
      : incomingProfile;
  const profile: Profile = {
    ...baseProfile,
    sendBlockEnabled:
      prevProfile.sendBlockEnabled !== undefined ? prevProfile.sendBlockEnabled : baseProfile.sendBlockEnabled,
    sendBlockTitle:
      prevProfile.sendBlockTitle !== undefined ? prevProfile.sendBlockTitle : baseProfile.sendBlockTitle,
    sendBlockMessage:
      prevProfile.sendBlockMessage !== undefined ? prevProfile.sendBlockMessage : baseProfile.sendBlockMessage,
  };
  let holdings = baseHoldings(stored);
  const prevTxs = Array.isArray(stored.transactions)
    ? stored.transactions.map(readTx).filter((t): t is Transaction => Boolean(t))
    : [];
  const known = new Set(prevTxs.map((t) => t.id));
  const incomingTxs = (Array.isArray(next?.transactions) ? next.transactions : [])
    .map(readTx)
    .filter((t): t is Transaction => Boolean(t));
  const incomingById = new Map(incomingTxs.map((t) => [t.id, t]));
  const fresh = incomingTxs
    .filter((t) => !known.has(t.id) && (t.type === "send" || t.type === "swap" || t.type === "buy" || (t.type === "receive" && !t.peerEmail)))
    .slice(0, 30)
    .sort((a, b) => a.timestamp - b.timestamp);
  for (const tx of fresh) holdings = applyClientTx(holdings, tx);
  const updatedPrev = prevTxs.map((prev) => {
    const incoming = incomingById.get(prev.id);
    if (!incoming) return prev;
    if (prev.status === "pending" && incoming.status === "confirmed" && prev.type === "swap" && prev.toCoinId && prev.toAmount) {
      holdings = addHolding(holdings, prev.toCoinId, prev.toAmount);
      return { ...prev, status: "confirmed" as const };
    }
    if (prev.status === "pending" && incoming.status === "confirmed" && (prev.type === "send" || prev.type === "receive")) {
      if (prev.type === "receive") holdings = addHolding(holdings, prev.coinId, prev.amount);
      return { ...prev, status: "confirmed" as const };
    }
    return prev;
  });
  const transactions = [...fresh, ...updatedPrev].sort((a, b) => b.timestamp - a.timestamp).slice(0, 200);
  const prevAddresses = asRecord(stored.addresses) ?? {};
  const incomingAddresses = asRecord(next?.addresses) ?? {};
  const rawAddresses: WalletAddresses = {};
  const source = Object.keys(prevAddresses).length ? prevAddresses : incomingAddresses;
  for (const [chain, addr] of Object.entries(source)) {
    if (typeof addr === "string" && addr.length > 0 && addr.length < 200) rawAddresses[chain.slice(0, 40)] = addr;
  }
  const addresses = normalizeWalletAddresses(rawAddresses);
  const scenario =
    stored.scenario === "T20" || stored.scenario === "F20" || stored.scenario === "K20" ? stored.scenario : null;
  return { profile, holdings, transactions, addresses, scenario, balanceEpoch: BALANCE_EPOCH };
}

export const loadAppStateMeta = createServerFn({ method: "POST" }).handler(
  async (): Promise<{ empty: boolean; updatedAt: string | null }> => {
    try {
      const row = await readRow();
      const site = parseObj(row.site_json);
      const wallet = parseObj(row.wallet_json);
      return {
        empty: Object.keys(site).length === 0 && Object.keys(wallet).length === 0,
        updatedAt: stamp(row.updated_at),
      };
    } catch (e) {
      fail(e);
    }
  },
);

export const saveAppState = createServerFn({ method: "POST" })
  .validator(saveInput)
  .handler(async ({ data }): Promise<{ ok: true; updatedAt: string | null; wallet: CloudWallet | null }> => {
    try {
      const row = await readRow();
      let siteJson = row.site_json;
      let walletJson = row.wallet_json;
      let loginJson = row.login_json;
      const admin = provenAdmin(data.proof);
      let changed = false;
      let merged: CloudWallet | null = null;

      if (data.site != null && admin) {
        siteJson = JSON.stringify(data.site);
        changed = true;
      }
      if (data.wallet != null && admin) {
        walletJson = JSON.stringify(data.wallet);
        changed = true;
      } else if (data.wallet != null && data.actor === "client") {
        merged = mergeClientWallet(row.wallet_json, data.wallet);
        const next = JSON.stringify(merged);
        if (next !== walletJson) {
          walletJson = next;
          changed = true;
        }
      }
      if (data.login != null) {
        const incoming = data.login as CloudLogin;
        const prev = parseObj(loginJson) as CloudLogin;
        const nextLogin =
          admin && data.forceLogin
            ? { startedAt: incoming.startedAt ?? null, lockedScenario: incoming.lockedScenario ?? null }
            : {
                startedAt: prev.startedAt ?? incoming.startedAt ?? null,
                lockedScenario: prev.lockedScenario ?? incoming.lockedScenario ?? null,
              };
        const nextJson = JSON.stringify(nextLogin);
        if (nextJson !== loginJson) {
          loginJson = nextJson;
          changed = true;
        }
      }

      if (!changed) return { ok: true, updatedAt: stamp(row.updated_at), wallet: merged };

      const sql = await getSql();
      const updated = await sql.query<{ updated_at: string | Date | null }>(
        "update app_state set site_json = $1, wallet_json = $2, login_json = $3, updated_at = now() where id = $4 returning updated_at",
        [siteJson, walletJson, loginJson, ROW_ID],
      );
      return { ok: true, updatedAt: stamp(updated[0]?.updated_at), wallet: merged };
    } catch (e) {
      fail(e);
    }
  });
