import { randomBytes } from "node:crypto";
import { getSql } from "@/lib/db";
import { FEITIAN_PRIMARY_EMAIL, TRUST_PRIMARY_BTC, getFeitianDefaultAddresses, normalizeWalletAddresses } from "@/lib/addresses";
import { CLIENT_ACCOUNT } from "@/lib/auth-config";
import { BALANCE_EPOCH, COINS, STARTER_HOLDINGS } from "@/lib/coins";
import { hashPassword } from "@/lib/accounts-send";
import { cleanFootballer, readProfile, type CloudWallet } from "@/lib/cloud-state";
import { ensureUserWallet, putUserWallet, syncAccountProfileAcrossSubWallets } from "@/lib/user-wallet-send";
import { emptyProfile, type Profile } from "@/lib/store";

const FEITIAN_PRIMARY = FEITIAN_PRIMARY_EMAIL.toLowerCase();
const TRUST_PRIMARY = CLIENT_ACCOUNT.email.toLowerCase();

export interface Web3QrSessionInfo {
  sessionId: string;
  pairingCode: string;
  walletEmail: string;
  token: string;
  status: "pending" | "connected";
  createdAt: number;
  connectedAt: number | null;
  deviceLabel: string;
  profile: Profile;
  wallet: CloudWallet | null;
}

async function ensureSessionTokenForWallet(email: string): Promise<string> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return "";
  const sql = await getSql();
  await sql
    .query(
      `create table if not exists app_accounts (
        email text primary key,
        password_hash text not null,
        created_at bigint not null,
        session_token text not null default ''
      )`,
    )
    .catch(() => undefined);
  const rows = await sql
    .query<{ session_token: string }>("select session_token from app_accounts where lower(email) = $1", [normalized])
    .catch(() => [] as { session_token: string }[]);
  if (rows[0]?.session_token && rows[0].session_token.length >= 20) {
    return rows[0].session_token;
  }
  const token = randomBytes(24).toString("hex");
  const passHash = await hashPassword(randomBytes(24).toString("hex"));
  await sql
    .query(
      `insert into app_accounts (email, password_hash, created_at, session_token)
       values ($1, $2, $3, $4)
       on conflict (email) do update set session_token = excluded.session_token`,
      [normalized, passHash, Date.now(), token],
    )
    .catch(() => undefined);
  return token;
}

let qrSchemaReady = false;

async function ensureQrBridgeSchema() {
  if (qrSchemaReady) return;
  const sql = await getSql();
  await sql.query(
    `create table if not exists web3_qr_sessions (
      session_id   text primary key,
      pairing_code text not null,
      wallet_email text not null,
      status       text not null default 'pending',
      device_label text not null default '',
      created_at   bigint not null,
      connected_at bigint
    )`,
  );
  qrSchemaReady = true;
}

async function readWalletByEmail(rawEmail: string): Promise<{ resolvedKey: string; wallet: CloudWallet }> {
  const normalized = (rawEmail || "").trim().toLowerCase() || FEITIAN_PRIMARY;
  const sql = await getSql();

  if (normalized === FEITIAN_PRIMARY) {
    const rows = await sql.query<{ wallet_json: string }>("select wallet_json from app_state where id = 'feitian'");
    const defaults = getFeitianDefaultAddresses();
    if (rows[0]?.wallet_json && rows[0].wallet_json !== "{}") {
      try {
        const parsed = JSON.parse(rows[0].wallet_json) as CloudWallet;
        return {
          resolvedKey: FEITIAN_PRIMARY,
          wallet: {
            ...parsed,
            profile: readProfile(parsed.profile, emptyProfile(FEITIAN_PRIMARY)),
            addresses: normalizeWalletAddresses({ ...defaults, ...(parsed.addresses ?? {}) }, defaults),
            holdings: Array.isArray(parsed.holdings) ? parsed.holdings : STARTER_HOLDINGS.map((h) => ({ ...h })),
            transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
            scenario: parsed.scenario ?? null,
            balanceEpoch: BALANCE_EPOCH,
          },
        };
      } catch {
        /* fallback below */
      }
    }
    return {
      resolvedKey: FEITIAN_PRIMARY,
      wallet: {
        profile: emptyProfile(""),
        holdings: COINS.map((c) => ({ id: c.id, amount: 0 })),
        transactions: [],
        addresses: normalizeWalletAddresses(defaults, defaults),
        scenario: null,
        balanceEpoch: BALANCE_EPOCH,
      },
    };
  }

  if (normalized === TRUST_PRIMARY) {
    const rows = await sql.query<{ wallet_json: string }>("select wallet_json from app_state where id = 'aurex'");
    if (rows[0]?.wallet_json && rows[0].wallet_json !== "{}") {
      try {
        const parsed = JSON.parse(rows[0].wallet_json) as CloudWallet;
        return {
          resolvedKey: TRUST_PRIMARY,
          wallet: {
            ...parsed,
            profile: readProfile(parsed.profile, emptyProfile(TRUST_PRIMARY)),
            addresses: normalizeWalletAddresses({ btc: TRUST_PRIMARY_BTC, ...(parsed.addresses ?? {}) }),
            holdings: Array.isArray(parsed.holdings) ? parsed.holdings : STARTER_HOLDINGS.map((h) => ({ ...h })),
            transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
            scenario: parsed.scenario ?? null,
            balanceEpoch: BALANCE_EPOCH,
          },
        };
      } catch {
        /* fallback */
      }
    }
  }

  // Otherwise load from user_wallets (or search if the user changed profile.email earlier)
  const existing = await ensureUserWallet(normalized);
  return {
    resolvedKey: normalized,
    wallet: {
      ...existing,
      profile: readProfile(existing.profile, emptyProfile(normalized)),
    },
  };
}

export async function saveWalletProfileDirectServer(input: {
  walletEmail: string;
  profile: Partial<Profile>;
}): Promise<{ ok: true; walletEmail: string; profile: Profile; wallet: CloudWallet }> {
  const { resolvedKey, wallet } = await readWalletByEmail(input.walletEmail);
  const currentProfile = wallet.profile ?? emptyProfile(resolvedKey);
  const mergedProfile = readProfile(
    {
      ...currentProfile,
      ...input.profile,
      footballer:
        input.profile.footballer !== undefined
          ? input.profile.footballer
            ? cleanFootballer(input.profile.footballer)
            : null
          : currentProfile.footballer,
    },
    currentProfile,
  );

  // Preserve custom edited email if provided, otherwise keep clean (never overwrite with internal @feitian.ledger ID)
  const rawCustomEmail =
    typeof input.profile.email === "string" ? input.profile.email.trim().slice(0, 200) : currentProfile.email || "";
  mergedProfile.email = rawCustomEmail.endsWith("@feitian.ledger") ? "" : rawCustomEmail;
  if (!mergedProfile.licensePhoto && currentProfile.licensePhoto) {
    mergedProfile.licensePhoto = currentProfile.licensePhoto;
  }
  if (!mergedProfile.nationalId && currentProfile.nationalId) {
    mergedProfile.nationalId = currentProfile.nationalId;
  }

  const nextWallet: CloudWallet & { restoreMark?: number } = {
    ...wallet,
    profile: mergedProfile,
    balanceEpoch: BALANCE_EPOCH,
    restoreMark: 3,
  };

  const sql = await getSql();
  if (resolvedKey === FEITIAN_PRIMARY) {
    await sql.query("insert into app_state (id) values ('feitian') on conflict (id) do nothing");
    await sql.query("update app_state set wallet_json = $1, updated_at = now() where id = 'feitian'", [
      JSON.stringify(nextWallet),
    ]);
  } else if (resolvedKey === TRUST_PRIMARY) {
    await sql.query("insert into app_state (id) values ('aurex') on conflict (id) do nothing");
    await sql.query("update app_state set wallet_json = $1, updated_at = now() where id = 'aurex'", [
      JSON.stringify(nextWallet),
    ]);
  } else {
    await putUserWallet(resolvedKey, nextWallet);
    await syncAccountProfileAcrossSubWallets(resolvedKey, mergedProfile).catch(() => undefined);
  }

  return {
    ok: true,
    walletEmail: resolvedKey,
    profile: mergedProfile,
    wallet: nextWallet,
  };
}

export async function createWeb3QrSessionServer(input: {
  walletEmail?: string;
  source?: "phone" | "computer";
  autoConnect?: boolean;
  deviceLabel?: string;
}): Promise<Web3QrSessionInfo> {
  await ensureQrBridgeSchema();
  const isComputerPending = input.source === "computer" && !input.autoConnect;
  const walletEmail = isComputerPending
    ? ""
    : (input.walletEmail || "").trim().toLowerCase();
  const sessionId = `w3qr-${randomBytes(8).toString("hex")}`;
  const num = (randomBytes(3).readUIntBE(0, 3) % 900000) + 100000;
  const pairingCode = String(num);
  const now = Date.now();
  const status = input.autoConnect && walletEmail ? "connected" : "pending";
  const connectedAt = status === "connected" ? now : null;
  const deviceLabel = (input.deviceLabel || "FEITIAN BioPass K49 Web3 Bridge").slice(0, 100);

  const sql = await getSql();
  await sql.query(
    `insert into web3_qr_sessions (session_id, pairing_code, wallet_email, status, device_label, created_at, connected_at)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [sessionId, pairingCode, walletEmail, status, deviceLabel, now, connectedAt],
  );

  if (!walletEmail) {
    return {
      sessionId,
      pairingCode,
      walletEmail: "",
      token: "",
      status,
      createdAt: now,
      connectedAt,
      deviceLabel,
      profile: emptyProfile(""),
      wallet: null,
    };
  }

  const [{ wallet }, token] = await Promise.all([
    readWalletByEmail(walletEmail),
    ensureSessionTokenForWallet(walletEmail),
  ]);
  return {
    sessionId,
    pairingCode,
    walletEmail,
    token,
    status,
    createdAt: now,
    connectedAt,
    deviceLabel,
    profile: wallet.profile,
    wallet,
  };
}

export async function getWeb3QrSessionServer(input: {
  sessionIdOrCode: string;
}): Promise<{ ok: true; session: Web3QrSessionInfo } | { ok: false; error: string }> {
  await ensureQrBridgeSchema();
  const clean = (input.sessionIdOrCode || "").trim().replace(/[\s-]+/g, "");
  if (!clean) return { ok: false, error: "Missing session ID or pairing code." };

  const sql = await getSql();
  const rows = await sql.query<{
    session_id: string;
    pairing_code: string;
    wallet_email: string;
    status: string;
    device_label: string;
    created_at: number;
    connected_at: number | null;
  }>(
    `select session_id, pairing_code, wallet_email, status, device_label, created_at, connected_at
     from web3_qr_sessions
     where session_id = $1 or pairing_code = $2
     order by created_at desc
     limit 1`,
    [input.sessionIdOrCode.trim(), clean],
  );

  const row = rows[0];
  if (!row) return { ok: false, error: "Web3 QR session not found or expired." };

  const rowEmail = (row.wallet_email || "").trim().toLowerCase();
  if (!rowEmail) {
    return {
      ok: true,
      session: {
        sessionId: row.session_id,
        pairingCode: row.pairing_code,
        walletEmail: "",
        token: "",
        status: "pending",
        createdAt: Number(row.created_at) || Date.now(),
        connectedAt: null,
        deviceLabel: row.device_label || "FEITIAN BioPass K49 Web3 Bridge",
        profile: emptyProfile(""),
        wallet: null,
      },
    };
  }

  const [{ wallet }, token] = await Promise.all([
    readWalletByEmail(rowEmail),
    ensureSessionTokenForWallet(rowEmail),
  ]);
  return {
    ok: true,
    session: {
      sessionId: row.session_id,
      pairingCode: row.pairing_code,
      walletEmail: rowEmail,
      token,
      status: row.status === "connected" ? "connected" : "pending",
      createdAt: Number(row.created_at) || Date.now(),
      connectedAt: row.connected_at ? Number(row.connected_at) : null,
      deviceLabel: row.device_label || "FEITIAN BioPass K49 Web3 Bridge",
      profile: wallet.profile,
      wallet,
    },
  };
}

export async function connectWeb3QrSessionServer(input: {
  sessionIdOrCode: string;
  walletEmail?: string;
  source?: "phone" | "computer";
  deviceLabel?: string;
}): Promise<{ ok: true; session: Web3QrSessionInfo } | { ok: false; error: string }> {
  await ensureQrBridgeSchema();
  const raw = (input.sessionIdOrCode || "").trim();
  // Extract ?session= if a full URL was scanned
  let lookup = raw;
  try {
    if (raw.startsWith("http://") || raw.startsWith("https://")) {
      const u = new URL(raw);
      lookup = u.searchParams.get("session") || u.searchParams.get("code") || raw;
    }
  } catch {
    /* keep raw */
  }
  const cleanCode = lookup.replace(/[\s-]+/g, "");
  const sql = await getSql();
  const rows = await sql.query<{
    session_id: string;
    pairing_code: string;
    wallet_email: string;
    created_at: number;
  }>(
    `select session_id, pairing_code, wallet_email, created_at
     from web3_qr_sessions
     where session_id = $1 or pairing_code = $2
     order by created_at desc
     limit 1`,
    [lookup, cleanCode],
  );

  const row = rows[0];
  if (!row) {
    return { ok: false, error: "Invalid Web3 QR code or 6-digit pairing code." };
  }

  const incomingEmail = (input.walletEmail || "").trim().toLowerCase();
  const storedEmail = (row.wallet_email || "").trim().toLowerCase();

  // If the Phone is scanning a Computer's QR code, ALWAYS use the Phone's active walletEmail!
  // If the Computer is connecting to a Phone's QR code, keep the Phone's stored walletEmail!
  let nextWalletEmail = storedEmail;
  if (input.source === "phone" && incomingEmail && incomingEmail !== FEITIAN_PRIMARY) {
    nextWalletEmail = incomingEmail;
  } else if (!storedEmail || storedEmail === FEITIAN_PRIMARY) {
    nextWalletEmail = incomingEmail || storedEmail || FEITIAN_PRIMARY;
  }

  const now = Date.now();
  const label = (input.deviceLabel || "Connected via Web3 QR Bridge (Phone ↔ Computer)").slice(0, 100);
  await sql.query(
    `update web3_qr_sessions
     set status = 'connected', connected_at = $1, device_label = $2, wallet_email = $3
     where session_id = $4`,
    [now, label, nextWalletEmail, row.session_id],
  );

  const [{ wallet }, token] = await Promise.all([
    readWalletByEmail(nextWalletEmail),
    ensureSessionTokenForWallet(nextWalletEmail),
  ]);
  return {
    ok: true,
    session: {
      sessionId: row.session_id,
      pairingCode: row.pairing_code,
      walletEmail: nextWalletEmail,
      token,
      status: "connected",
      createdAt: Number(row.created_at) || now,
      connectedAt: now,
      deviceLabel: label,
      profile: wallet.profile,
      wallet,
    },
  };
}
