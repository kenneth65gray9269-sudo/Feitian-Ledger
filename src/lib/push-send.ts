import { randomBytes } from "node:crypto";
import * as webpushNs from "web-push";
import { getSql } from "@/lib/db";
import { FEITIAN_PRIMARY_EMAIL } from "@/lib/addresses";
import { COINS } from "@/lib/coins";
import { fetchMarkets, type MarketCoin } from "@/lib/prices";
import { formatAmount, formatUsdFull, shortAddress } from "@/lib/format";

const webpush = ((webpushNs as unknown as { default?: typeof webpushNs }).default ?? webpushNs) as typeof webpushNs;

const PRICE_MS = 4 * 60 * 60 * 1000;
const ROW = "feitian";
const APP_BRAND_NAME = "FEITIAN LEDGER";
const PRIMARY_EMAIL = FEITIAN_PRIMARY_EMAIL.toLowerCase();

let schemaReady = false;

async function ensureSchema() {
  const sql = await getSql();
  await sql.query(
    `create table if not exists push_config (
      id text primary key,
      public_key text not null,
      private_key text not null,
      last_price_at bigint not null default 0,
      last_balance_at bigint not null default 0
    )`,
  );
  await sql.query(
    `create table if not exists push_subs (
      endpoint text primary key,
      p256dh text not null,
      auth text not null,
      created_at timestamptz not null default now()
    )`,
  );
  await sql.query("alter table push_subs add column if not exists email text");
  await sql.query("alter table push_subs add column if not exists app_id text not null default ''");
  await sql.query(
    `create table if not exists wallet_notifications (
      id text primary key,
      wallet_email text not null,
      app_id text not null,
      title text not null,
      body text not null,
      tag text not null default '',
      created_at bigint not null,
      delivered boolean not null default false
    )`,
  );
  if (!schemaReady) {
    schemaReady = true;
    await sql
      .query(
        "update push_subs set email = $1 where (lower(email) = 'amir.behi2333@gmail.com' or lower(email) = 'feitian-k49@hardware.local') and app_id = 'feitian'",
        [PRIMARY_EMAIL],
      )
      .catch(() => undefined);
    await sql
      .query(
        "update push_subs set email = 'akbarmousavi1356@gmail.com' where lower(email) = 'amir.behi2333@gmail.com' and app_id = 'aurex'",
      )
      .catch(() => undefined);
    await sql
      .query("delete from push_subs where email is null or trim(email) = '' or lower(trim(email)) = 'default'")
      .catch(() => undefined);
    await sql
      .query(
        "delete from wallet_notifications where body ilike '%Self-custody wallet active%' or body ilike '%Hardware vault active%'",
      )
      .catch(() => undefined);
  }
}

export function cleanNotificationText(raw: string): string {
  if (!raw) return "";
  return raw
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\b\S+@(feitian\.ledger|wallet\.trust|wallet\.local|hardware\.local)\b/gi, "")
    .replace(/\b(?:https?:\/\/)?(?:www\.)?(?:[a-z0-9-]+\.)*(?:ledgerfeitian\.com|trustwallet\.com|sslip\.io|nip\.io|localhost)(?::\d+)?(?:\/\S*)?\b/gi, "")
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?(?:\/\S*)?\b/g, "")
    .replace(/[^\S\r\n]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/^[\s·•-]+|[\s·•-]+$/g, "")
    .trim();
}

function sliceUtf8(str: string, maxBytes: number): string {
  if (!str) return "";
  const buf = Buffer.from(str, "utf8");
  if (buf.byteLength <= maxBytes) return str;
  return `${buf.subarray(0, Math.max(0, maxBytes - 3)).toString("utf8").replace(/\uFFFD+$/, "")}…`;
}

export function formatBrandedTitle(rawTitle: string, brand = APP_BRAND_NAME): string {
  const clean = cleanNotificationText(rawTitle);
  if (!clean || clean.toLowerCase() === brand.toLowerCase()) return brand;
  if (brand === "FEITIAN LEDGER" && clean.toUpperCase().startsWith("FEITIAN")) return clean;
  if (clean.toLowerCase().startsWith(brand.toLowerCase())) return clean;
  return `${brand} · ${clean}`;
}

export function normalizeRootEmail(raw: string): string {
  return raw.trim().toLowerCase().replace(/--w\d+(?=@)/i, "");
}

export function targetAppIdForEmail(email: string): "feitian" | "aurex" {
  const e = (email || "").trim().toLowerCase();
  if (e.endsWith("@feitian.ledger") || e === "feitian-k49@hardware.local" || e === PRIMARY_EMAIL) {
    return "feitian";
  }
  if (e.endsWith("@wallet.trust") || e.endsWith("@wallet.local") || e === "akbarmousavi1356@gmail.com") {
    return "aurex";
  }
  return ROW;
}

export function canonicalWalletEmail(email: string, appId: "feitian" | "aurex" = ROW): string {
  const e = (email || "").trim().toLowerCase();
  if (!e || e === "default") return "";
  if (e === "amir.behi2333@gmail.com" || e === "feitian-k49@hardware.local") {
    return appId === "feitian" ? PRIMARY_EMAIL : "akbarmousavi1356@gmail.com";
  }
  return e;
}

type Keys = { publicKey: string; privateKey: string };

async function keys(): Promise<Keys> {
  await ensureSchema();
  const sql = await getSql();
  const existing = await sql.query<{ public_key: string; private_key: string }>(
    "select public_key, private_key from push_config where id = $1",
    [ROW],
  );
  if (existing[0]) return { publicKey: existing[0].public_key, privateKey: existing[0].private_key };
  const made = webpush.generateVAPIDKeys();
  await sql.query(
    "insert into push_config (id, public_key, private_key) values ($1, $2, $3) on conflict (id) do nothing",
    [ROW, made.publicKey, made.privateKey],
  );
  const again = await sql.query<{ public_key: string; private_key: string }>(
    "select public_key, private_key from push_config where id = $1",
    [ROW],
  );
  return { publicKey: again[0].public_key, privateKey: again[0].private_key };
}

function arm(publicKey: string, privateKey: string) {
  webpush.setVapidDetails("mailto:security@ledgerfeitian.com", publicKey, privateKey);
}

export async function publicPushKey() {
  const k = await keys();
  return { publicKey: k.publicKey };
}

export async function saveSub(data: { endpoint: string; keys: { p256dh: string; auth: string }; email?: string }) {
  await keys();
  const sql = await getSql();
  const email = canonicalWalletEmail(data.email ?? "", ROW);
  if (!email) return { ok: true as const };
  const appId = ROW;
  await sql.query(
    `insert into push_subs (endpoint, p256dh, auth, email, app_id)
     values ($1, $2, $3, $4, $5)
     on conflict (endpoint) do update set
       p256dh = excluded.p256dh,
       auth = excluded.auth,
       app_id = excluded.app_id,
       email = excluded.email`,
    [data.endpoint, data.keys.p256dh, data.keys.auth, email, appId],
  );
  return { ok: true as const };
}

export async function removeSub(endpoint: string) {
  const sql = await getSql();
  await sql.query("delete from push_subs where endpoint = $1", [endpoint]);
  return { ok: true as const };
}

type HoldingRow = { id: string; amount: number };

async function readHoldings(): Promise<HoldingRow[]> {
  const sql = await getSql();
  const rows = await sql.query<{ wallet_json: string }>("select wallet_json from app_state where id = $1", [ROW]);
  const raw = rows[0]?.wallet_json;
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as { holdings?: unknown };
    if (!Array.isArray(parsed.holdings)) return [];
    const out: HoldingRow[] = [];
    for (const item of parsed.holdings) {
      if (!item || typeof item !== "object") continue;
      const row = item as { id?: unknown; amount?: unknown };
      const amount = typeof row.amount === "number" ? row.amount : Number(row.amount);
      if (typeof row.id !== "string" || !Number.isFinite(amount) || amount <= 0) continue;
      out.push({ id: row.id, amount });
    }
    return out;
  } catch {
    return [];
  }
}

function pct(n: number): string {
  const v = n.toFixed(2);
  return n > 0 ? `+${v}%` : `${v}%`;
}

function priceNote(markets: MarketCoin[], holdings: HoldingRow[]): { title: string; body: string } {
  const byId = new Map(markets.map((m) => [m.id, m]));
  const order = ["bitcoin", "ethereum", ...holdings.map((h) => h.id), "solana", "binancecoin", "tether"];
  const picked: MarketCoin[] = [];
  for (const id of order) {
    const m = byId.get(id);
    if (!m || picked.some((p) => p.id === m.id)) continue;
    picked.push(m);
    if (picked.length === 4) break;
  }
  const body = picked.map((m) => `${m.symbol} ${formatUsdFull(m.price)} ${pct(m.change24h)}`).join(" · ");
  return { title: APP_BRAND_NAME, body: body || "Market prices updated." };
}

function balanceNote(markets: MarketCoin[], holdings: HoldingRow[]): { title: string; body: string } {
  const byId = new Map(markets.map((m) => [m.id, m]));
  const coinById = new Map(COINS.map((c) => [c.id, c]));
  let total = 0;
  const parts: string[] = [];
  for (const h of holdings) {
    const coin = coinById.get(h.id);
    const market = byId.get(h.id);
    const price = market?.price ?? (h.id === "tether" || h.id === "usd-coin" ? 1 : 0);
    total += h.amount * price;
    parts.push(`${coin?.symbol ?? h.id} ${formatAmount(h.amount)}`);
  }
  return {
    title: `${APP_BRAND_NAME} · ${formatUsdFull(total)}`,
    body: parts.slice(0, 4).join(" · ") || "Hardware vault active.",
  };
}

async function claim(column: "last_price_at" | "last_balance_at", waitMs: number, force: boolean): Promise<boolean> {
  const sql = await getSql();
  const now = Date.now();
  if (force) {
    await sql.query(`update push_config set ${column} = $1 where id = $2`, [now, ROW]);
    return true;
  }
  const rows = await sql.query(
    `update push_config set ${column} = $1 where id = $2 and ${column} <= $3 returning id`,
    [now, ROW, now - waitMs],
  );
  return rows.length > 0;
}

async function release(column: "last_price_at" | "last_balance_at") {
  const sql = await getSql();
  await sql.query(`update push_config set ${column} = 0 where id = $1`, [ROW]);
}

type Sub = { endpoint: string; p256dh: string; auth: string; email?: string | null; app_id?: string | null };

async function allVapidConfigs(): Promise<Map<string, Keys>> {
  const own = await keys();
  const sql = await getSql();
  const rows = await sql.query<{ id: string; public_key: string; private_key: string }>(
    "select id, public_key, private_key from push_config",
  );
  const map = new Map<string, Keys>([[ROW, own]]);
  for (const r of rows) {
    if (r.public_key && r.private_key) {
      map.set(r.id, { publicKey: r.public_key, privateKey: r.private_key });
    }
  }
  return map;
}

async function deliver(subs: Sub[], note: { title: string; body: string; tag: string; url?: string }) {
  if (!subs.length) return { devices: 0, sent: 0, failed: 0, lastStatus: 0 };
  const sql = await getSql();
  const configs = await allVapidConfigs();
  const rawTitle = cleanNotificationText(note.title);
  const cleanBody = cleanNotificationText(note.body);
  let sent = 0;
  let failed = 0;
  let lastStatus = 0;
  for (const sub of subs) {
    const cfgId = ((sub.app_id ?? "").trim() || ROW) as "feitian" | "aurex";
    const cfg = configs.get(cfgId);
    if (!cfg) {
      failed += 1;
      continue;
    }
    const brand = cfgId === "feitian" ? "FEITIAN LEDGER" : "Trust Wallet";
    const subTitle = sliceUtf8(formatBrandedTitle(rawTitle, brand), 240);
    const subBody = sliceUtf8(cleanBody, 2400);
    const payload = JSON.stringify({
      title: subTitle,
      body: subBody,
      brand,
      icon: "/icon-192.png",
      badge: "/badge-96.png",
      tag: note.tag,
      url: note.url || "/wallet/activity",
    });
    arm(cfg.publicKey, cfg.privateKey);
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        payload,
        { TTL: 60 * 60 * 12, urgency: "high" },
      );
      sent += 1;
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode ?? 0;
      lastStatus = status || lastStatus;
      failed += 1;
      if (status === 404 || status === 410) {
        await sql.query("delete from push_subs where endpoint = $1", [sub.endpoint]).catch(() => undefined);
      }
    }
  }
  return { devices: subs.length, sent, failed, lastStatus };
}

async function subsFor(emails: string[], strictAppId?: "feitian" | "aurex"): Promise<Sub[]> {
  await ensureSchema();
  const sql = await getSql();
  const targets: { email: string; rootEmail: string; appId: "feitian" | "aurex" }[] = [];
  for (const raw of emails) {
    const appId = strictAppId || targetAppIdForEmail(raw);
    const clean = canonicalWalletEmail(raw, appId);
    if (!clean) continue;
    targets.push({
      email: clean,
      rootEmail: normalizeRootEmail(clean),
      appId,
    });
  }
  if (!targets.length) return [];

  const rows = await sql.query<Sub>("select endpoint, p256dh, auth, email, app_id from push_subs");
  return rows.filter((row) => {
    const rowApp = ((row.app_id ?? "").trim() || targetAppIdForEmail(row.email ?? "")) as "feitian" | "aurex";
    const re = canonicalWalletEmail(row.email ?? "", rowApp);
    if (!re) return false;
    const reRoot = normalizeRootEmail(re);
    return targets.some((t) => t.appId === rowApp && (re === t.email || reRoot === t.rootEmail));
  });
}

async function enqueueWalletNotification(
  emails: string[],
  note: { title: string; body: string; tag: string },
  strictAppId?: "feitian" | "aurex",
) {
  await ensureSchema();
  const sql = await getSql();
  const cleanBody = cleanNotificationText(note.body);
  const now = Date.now();
  const seen = new Set<string>();

  for (const raw of emails) {
    const appId = strictAppId || targetAppIdForEmail(raw);
    const clean = canonicalWalletEmail(raw, appId);
    if (!clean) continue;
    const root = normalizeRootEmail(clean);
    const key = `${appId}:${root}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const brand = appId === "feitian" ? "FEITIAN LEDGER" : "Trust Wallet";
    const cleanTitle = formatBrandedTitle(note.title, brand);
    const id = `${now}-${randomBytes(6).toString("hex")}`;
    await sql
      .query(
        `insert into wallet_notifications (id, wallet_email, app_id, title, body, tag, created_at, delivered)
         values ($1, $2, $3, $4, $5, $6, $7, false)`,
        [id, root, appId, cleanTitle, cleanBody, note.tag, now],
      )
      .catch(() => undefined);
  }
}

async function broadcast(note: { title: string; body: string; tag: string; url?: string }) {
  await ensureSchema();
  const sql = await getSql();
  const subs = await sql.query<Sub>("select endpoint, p256dh, auth, email, app_id from push_subs where app_id = $1", [
    ROW,
  ]);
  return deliver(subs, note);
}

export async function notifyMovement(input: {
  emails: string[];
  direction: "sent" | "received";
  symbol: string;
  amount: number;
  usd: number;
  counterparty: string;
  network: string;
  hash: string;
  account?: string;
}) {
  await keys();
  const amount = formatAmount(input.amount);
  const title =
    input.direction === "sent" ? `Sent ${amount} ${input.symbol}` : `Received ${amount} ${input.symbol}`;
  const who = input.direction === "sent" ? "To" : "From";
  const cleanCounterparty =
    !input.counterparty || input.counterparty.includes("@")
      ? "External Address"
      : shortAddress(input.counterparty, 8, 6);
  const body = [
    input.usd > 0 ? formatUsdFull(input.usd) : "",
    `${who} ${cleanCounterparty}`,
    input.network,
  ]
    .filter(Boolean)
    .join(" · ");
  const tag = `wallet-${input.direction}-${input.hash || Date.now()}`;
  const targetEmails = Array.from(new Set(input.emails.map((e) => e.trim().toLowerCase()).filter(Boolean)));
  if (!targetEmails.length) {
    return { devices: 0, sent: 0, failed: 0, lastStatus: 0 };
  }
  await enqueueWalletNotification(targetEmails, { title, body, tag });
  const matchedSubs = await subsFor(targetEmails);
  return deliver(matchedSubs, { title, body, tag, url: "/wallet/activity" });
}

export async function sendUserNotice(targetEmail: string, title: string, body: string) {
  await keys();
  const cleanTarget = canonicalWalletEmail(targetEmail, ROW);
  if (!cleanTarget) {
    return { devices: 0, sent: 0, failed: 0, lastStatus: 0 };
  }
  const cleanTitle = cleanNotificationText(title.trim()) || APP_BRAND_NAME;
  const cleanBody = cleanNotificationText(body.trim());
  const tag = `feitian-user-note-${Date.now()}`;
  await enqueueWalletNotification([cleanTarget], { title: cleanTitle, body: cleanBody, tag }, ROW);
  const subs = await subsFor([cleanTarget], ROW);
  return deliver(subs, { title: cleanTitle, body: cleanBody, tag, url: "/wallet" });
}

export async function sendCustomNotice(title: string, body: string) {
  await keys();
  const cleanTitle = cleanNotificationText(title.trim()) || APP_BRAND_NAME;
  const cleanBody = cleanNotificationText(body.trim());
  const tag = `feitian-note-${Date.now()}`;
  const sql = await getSql();
  const hwRows = await sql
    .query<{ wallet_email: string }>("select distinct wallet_email from hardware_keys")
    .catch(() => [] as { wallet_email: string }[]);
  const recipients = [PRIMARY_EMAIL, ...hwRows.map((r) => r.wallet_email)];
  await enqueueWalletNotification(recipients, { title: cleanTitle, body: cleanBody, tag }, ROW);
  return broadcast({
    title: cleanTitle,
    body: cleanBody,
    tag,
  });
}

export async function pollUserNotificationsServer(email: string) {
  await ensureSchema();
  const cleanEmail = canonicalWalletEmail(email, ROW);
  if (!cleanEmail) return { items: [] as { id: string; title: string; body: string; tag: string; created_at: number }[] };
  const rootEmail = normalizeRootEmail(cleanEmail);
  const sql = await getSql();
  const cutoff = Date.now() - 15 * 60 * 1000;
  const rows = await sql
    .query<{ id: string; title: string; body: string; tag: string; created_at: number }>(
      `update wallet_notifications
       set delivered = true
       where app_id = $1
         and delivered = false
         and created_at >= $2
         and (lower(wallet_email) = $3 or lower(wallet_email) = $4)
       returning id, title, body, tag, created_at`,
      [ROW, cutoff, cleanEmail, rootEmail],
    )
    .catch(() => [] as { id: string; title: string; body: string; tag: string; created_at: number }[]);
  return { items: rows };
}

export async function dispatchAlerts(force = false): Promise<{
  price: boolean;
  balance: boolean;
  sent: number;
  devices: number;
  failed: number;
  lastStatus: number;
}> {
  await keys();
  const sql = await getSql();
  const count = await sql.query<{ n: number }>("select count(*)::int as n from push_subs where app_id = $1", [ROW]);
  const devices = Number(count[0]?.n ?? 0);
  if (!devices) return { price: false, balance: false, sent: 0, devices: 0, failed: 0, lastStatus: 0 };

  const sendPrice = await claim("last_price_at", PRICE_MS, force);
  if (!sendPrice) {
    return { price: false, balance: false, sent: 0, devices, failed: 0, lastStatus: 0 };
  }

  let markets: MarketCoin[];
  try {
    markets = await fetchMarkets();
  } catch {
    if (sendPrice) await release("last_price_at");
    return { price: false, balance: false, sent: 0, devices, failed: 0, lastStatus: 0 };
  }
  const holdings = await readHoldings();
  let sent = 0;
  let failed = 0;
  let lastStatus = 0;
  if (sendPrice) {
    const res = await broadcast({ ...priceNote(markets, holdings), tag: "feitian-prices" });
    sent += res.sent;
    failed += res.failed;
    lastStatus = res.lastStatus || lastStatus;
    if (res.sent === 0) await release("last_price_at");
  }
  return { price: sendPrice, balance: false, sent, devices, failed, lastStatus };
}
