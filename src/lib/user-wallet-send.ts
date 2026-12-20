import { getSql } from "@/lib/db";
import { BALANCE_EPOCH, COINS } from "@/lib/coins";
import { deriveDeterministicAddresses, normalizeWalletAddresses } from "@/lib/addresses";
import { ADMIN_ACCOUNT } from "@/lib/auth-config";
import { mergeClientWallet, type CloudWallet } from "@/lib/cloud-state";
import { sessionMatches } from "@/lib/accounts-send";
import type { WalletAddresses } from "@/lib/store";

async function ensureSchema() {
  const sql = await getSql();
  await sql.query(
    `create table if not exists user_wallets (
      email text primary key,
      wallet_json text not null,
      updated_at timestamptz not null default now()
    )`,
  );
  await sql.query(
    `create table if not exists perps_accounts (
      email text primary key,
      state_json text not null,
      updated_at timestamptz not null default now()
    )`,
  );
}

export async function readPerpsState(
  email: string,
): Promise<{ ok: true; exists: boolean; balance: number; positions: unknown[] }> {
  const normalized = (email || "").trim().toLowerCase();
  if (!normalized) return { ok: true as const, exists: false, balance: 0, positions: [] };
  await ensureSchema();
  const sql = await getSql();
  const rows = await sql.query<{ state_json: string }>(
    "select state_json from perps_accounts where lower(email) = $1",
    [normalized],
  );
  if (!rows[0]?.state_json) return { ok: true as const, exists: false, balance: 0, positions: [] };
  try {
    const parsed = JSON.parse(rows[0].state_json) as { balance?: number; positions?: unknown[] };
    return {
      ok: true as const,
      exists: true,
      balance: Number.isFinite(Number(parsed.balance)) ? Math.max(0, Number(parsed.balance)) : 0,
      positions: Array.isArray(parsed.positions) ? parsed.positions : [],
    };
  } catch {
    return { ok: true as const, exists: false, balance: 0, positions: [] };
  }
}

export async function writePerpsState(
  email: string,
  balance: number,
  positions: unknown[],
): Promise<{ ok: true }> {
  const normalized = (email || "").trim().toLowerCase();
  if (!normalized) return { ok: true as const };
  await ensureSchema();
  const sql = await getSql();
  const payload = JSON.stringify({
    balance: Number.isFinite(Number(balance)) ? Math.max(0, Number(balance)) : 0,
    positions: Array.isArray(positions) ? positions.slice(0, 100) : [],
  });
  await sql.query(
    `insert into perps_accounts (email, state_json, updated_at)
     values ($1, $2, now())
     on conflict (email) do update set state_json = excluded.state_json, updated_at = now()`,
    [normalized, payload],
  );
  return { ok: true as const };
}

function freshWallet(email: string): CloudWallet {
  const cleanEmail = email.trim().toLowerCase();
  const hdDerived = cleanEmail
    ? deriveDeterministicAddresses(`HD-BIP44-WALLET-V1:${cleanEmail}`)
    : {};
  const addresses: WalletAddresses = normalizeWalletAddresses(hdDerived, hdDerived);
  const isInternal = email.endsWith("@feitian.ledger") || email.endsWith("@wallet.local");
  return {
    profile: {
      firstName: "",
      lastName: "",
      email: isInternal ? "" : email,
      address: "",
      phone: "",
      nationalId: "",
      licensePhoto: null,
      occupationCategory: "architect",
    },
    holdings: COINS.map((coin) => ({ id: coin.id, amount: 0 })),
    transactions: [],
    addresses,
    scenario: null,
    balanceEpoch: BALANCE_EPOCH,
  };
}

function healAddresses(wallet: CloudWallet): { wallet: CloudWallet; healed: boolean } {
  const prev = wallet.addresses ?? {};
  const next = normalizeWalletAddresses(prev);
  const healed = JSON.stringify(prev) !== JSON.stringify(next);
  return { wallet: healed ? { ...wallet, addresses: next } : wallet, healed };
}

export async function loadUserWallet(email: string): Promise<CloudWallet | null> {
  const normalized = email.trim().toLowerCase();
  await ensureSchema();
  const sql = await getSql();
  const rows = await sql.query<{ wallet_json: string }>("select wallet_json from user_wallets where email = $1", [
    normalized,
  ]);
  if (!rows[0]) return null;
  try {
    const parsed = JSON.parse(rows[0].wallet_json) as CloudWallet;
    const { wallet, healed } = healAddresses(parsed);
    if (healed) await putUserWallet(normalized, wallet);
    return wallet;
  } catch {
    return null;
  }
}

export async function putUserWallet(email: string, wallet: CloudWallet) {
  const normalized = email.trim().toLowerCase();
  await ensureSchema();
  const sql = await getSql();
  const json = JSON.stringify(wallet);
  const rows = await sql.query<{ email: string }>("select email from user_wallets where email = $1", [normalized]);
  if (rows[0]) {
    await sql.query("update user_wallets set wallet_json = $1, updated_at = now() where email = $2", [json, normalized]);
  } else {
    await sql.query("insert into user_wallets (email, wallet_json) values ($1, $2)", [normalized, json]);
  }
}

export async function listUserWallets(): Promise<{ email: string; wallet: CloudWallet }[]> {
  await ensureSchema();
  const sql = await getSql();
  const rows = await sql.query<{ email: string; wallet_json: string }>("select email, wallet_json from user_wallets");
  const out: { email: string; wallet: CloudWallet }[] = [];
  for (const row of rows) {
    try {
      out.push({ email: row.email, wallet: JSON.parse(row.wallet_json) as CloudWallet });
    } catch {
      /* skip a broken row */
    }
  }
  return out;
}

export function getAccountOwnerEmail(walletEmail: string): string {
  const clean = walletEmail.trim().toLowerCase();
  const atIdx = clean.indexOf("@");
  if (atIdx <= 0) return clean;
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx);
  const baseLocal = local.split("--w")[0];
  return `${baseLocal}${domain}`;
}

export async function syncAccountProfileAcrossSubWallets(
  walletOrOwnerEmail: string,
  profile: CloudWallet["profile"],
) {
  const ownerEmail = getAccountOwnerEmail(walletOrOwnerEmail);
  const atIdx = ownerEmail.indexOf("@");
  if (atIdx <= 0) return;
  const prefix = ownerEmail.slice(0, atIdx);
  const domain = ownerEmail.slice(atIdx);
  const subPattern = `${prefix}--w%${domain}`;

  await ensureSchema();
  const sql = await getSql();
  const rows = await sql.query<{ email: string; wallet_json: string }>(
    "select email, wallet_json from user_wallets where lower(email) = $1 or lower(email) like $2",
    [ownerEmail, subPattern],
  );
  for (const row of rows) {
    try {
      const parsed = JSON.parse(row.wallet_json) as CloudWallet;
      const updated: CloudWallet = {
        ...parsed,
        profile: {
          ...parsed.profile,
          ...profile,
        },
      };
      await sql.query("update user_wallets set wallet_json = $1, updated_at = now() where email = $2", [
        JSON.stringify(updated),
        row.email,
      ]);
    } catch {
      /* ignore */
    }
  }
}

export async function ensureUserWallet(email: string): Promise<CloudWallet> {
  const normalized = email.trim().toLowerCase();
  const existing = await loadUserWallet(normalized);
  if (existing) return existing;
  const created = freshWallet(normalized);
  const ownerEmail = getAccountOwnerEmail(normalized);
  if (ownerEmail !== normalized) {
    const ownerWallet = await loadUserWallet(ownerEmail).catch(() => null);
    if (ownerWallet?.profile) {
      created.profile = { ...created.profile, ...ownerWallet.profile };
    }
  }
  await putUserWallet(normalized, created);
  return created;
}

async function isAuthorizedWalletSession(normalizedEmail: string, token: string): Promise<boolean> {
  const cleanToken = (token || "").trim();
  if (!normalizedEmail || !cleanToken || cleanToken === "admin-session") return false;
  if (cleanToken === ADMIN_ACCOUNT.password) return true;
  if (cleanToken.length < 20) return false;
  if (await sessionMatches(normalizedEmail, cleanToken)) return true;
  const ownerEmail = getAccountOwnerEmail(normalizedEmail);
  if (ownerEmail !== normalizedEmail && (await sessionMatches(ownerEmail, cleanToken))) return true;
  return false;
}

export async function readPrivateWallet(email: string, token: string) {
  const normalized = email.trim().toLowerCase();
  if (!normalized || !(await isAuthorizedWalletSession(normalized, token))) {
    return { ok: false as const, wallet: null };
  }
  await ensureSchema();
  const sql = await getSql();
  const rows = await sql.query<{ wallet_json: string }>("select wallet_json from user_wallets where email = $1", [
    normalized,
  ]);
  if (!rows[0]) {
    const created = freshWallet(normalized);
    await sql.query("insert into user_wallets (email, wallet_json) values ($1, $2)", [
      normalized,
      JSON.stringify(created),
    ]);
    return { ok: true as const, wallet: created };
  }
  const wallet = JSON.parse(rows[0].wallet_json) as CloudWallet;
  const { wallet: healedWallet, healed } = healAddresses(wallet);
  if (healed) await putUserWallet(normalized, healedWallet);
  const { settlePrivate } = await import("./transfer-send");
  const settled = await settlePrivate(normalized);
  return { ok: true as const, wallet: settled ?? healedWallet };
}

export async function writePrivateWallet(email: string, token: string, incoming: unknown) {
  const normalized = email.trim().toLowerCase();
  if (!normalized || !(await isAuthorizedWalletSession(normalized, token))) {
    return { ok: false as const, wallet: null };
  }
  await ensureSchema();
  const sql = await getSql();
  const rows = await sql.query<{ wallet_json: string }>("select wallet_json from user_wallets where email = $1", [
    normalized,
  ]);
  const base = rows[0]?.wallet_json ?? JSON.stringify(freshWallet(normalized));
  const wallet = mergeClientWallet(base, incoming);
  const isInternal = normalized.endsWith("@feitian.ledger") || normalized.endsWith("@wallet.local");
  wallet.profile = {
    ...wallet.profile,
    email: wallet.profile.email?.endsWith("@feitian.ledger")
      ? ""
      : wallet.profile.email || (isInternal ? "" : normalized),
  };
  wallet.holdings = wallet.holdings.map((holding) => ({ ...holding, amount: Math.max(0, holding.amount) }));
  const json = JSON.stringify(wallet);
  if (rows[0]) {
    await sql.query("update user_wallets set wallet_json = $1, updated_at = now() where email = $2", [json, normalized]);
  } else {
    await sql.query("insert into user_wallets (email, wallet_json) values ($1, $2)", [normalized, json]);
  }
  if (
    wallet.profile.firstName ||
    wallet.profile.lastName ||
    wallet.profile.email ||
    wallet.profile.footballer ||
    wallet.profile.licensePhoto
  ) {
    await syncAccountProfileAcrossSubWallets(normalized, wallet.profile).catch(() => undefined);
  }
  return { ok: true as const, wallet };
}
