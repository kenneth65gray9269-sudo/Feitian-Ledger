import { create } from "zustand";
import { toast } from "sonner";
import { BALANCE_EPOCH, COINS, STARTER_HOLDINGS } from "@/lib/coins";
import { FEITIAN_PRIMARY_EMAIL } from "@/lib/addresses";
import { CLIENT_ACCOUNT } from "@/lib/auth-config";
import { hasAdminProof, adminProof } from "@/lib/admin-proof";
import { SITE_DEFAULTS, normalizeFeitianBrand, useSite, type SiteContent } from "@/lib/site-store";
import { useLoginWindow } from "@/lib/login-window";
import { ensureWalletAddresses, useWallet, type Holding, type Profile, type Transaction } from "@/lib/store";
import { loadAppState, loadAppStateMeta, saveAppState, type CloudLogin, type CloudSnapshot, type CloudWallet } from "@/lib/cloud-state";
import { formatAmount, shortAddress } from "@/lib/format";
import { claimNotice, showLocalWalletNotification, useBroadcastBanner } from "@/lib/send-pipeline";

type CloudPhase = "boot" | "live" | "local";

export const useCloud = create<{ phase: CloudPhase; lastSaved: number | null }>(() => ({
  phase: "boot",
  lastSaved: null,
}));

let ready = false;
let applying = false;
let pushing = false;
let pendingForce = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let unsubSite: (() => void) | undefined;
let unsubWallet: (() => void) | undefined;
let unsubLogin: (() => void) | undefined;
let visBound = false;
let pollId: number | undefined;
let onVis: (() => void) | undefined;
let lastSiteKey = "";
let lastWalletKey = "";
let lastLoginKey = "";
let lastUpdatedAt: string | null = null;
let quietUntil = 0;
let inflight: Promise<void> | null = null;
let holdPush = false;
let syncSeq = 0;
let seededSession = "";
const seenTxIds = new Set<string>();

function seedSeenTxs(txs: Transaction[] | undefined) {
  for (const tx of txs ?? []) {
    if (tx.status !== "pending") seenTxIds.add(tx.id);
  }
}

function notifyNewReceives(txs: Transaction[] | undefined) {
  const now = Date.now();
  for (const tx of txs ?? []) {
    if (tx.status === "pending") continue;
    if (seenTxIds.has(tx.id)) continue;
    seenTxIds.add(tx.id);
    if (tx.type !== "receive" || tx.status !== "confirmed") continue;
    if (tx.note === "Perps Margin Withdrawal") continue;
    if (now - tx.timestamp > 5 * 60 * 1000) continue;
    const tag = `wallet-received-${tx.hash || tx.id}`;
    if (!claimNotice(tag)) continue;
    const title = `Received ${formatAmount(tx.amount)} ${tx.symbol}`;
    const desc = tx.fromAddress
      ? `From ${shortAddress(tx.fromAddress, 8, 6)}`
      : "Incoming transfer";
    toast.success(title, { description: desc });
    useBroadcastBanner.getState().trigger(
      {
        coinId: tx.coinId,
        symbol: tx.symbol,
        amount: tx.amount,
        hash: tag,
        direction: "received",
      },
      7000,
    );
    showLocalWalletNotification({
      title,
      body: desc,
      tag,
      url: "/wallet/activity",
    });
  }
}

export function setHoldPush(next: boolean) {
  holdPush = next;
}

export function prepareWalletSwitch() {
  syncSeq += 1;
  if (timer) {
    clearTimeout(timer);
    timer = undefined;
  }
  pendingForce = false;
  seededSession = "";
  lastWalletKey = "";
}

export function applyServerWalletSnapshot(wallet: CloudWallet) {
  syncSeq += 1;
  applying = true;
  try {
    const transactions = Array.isArray(wallet.transactions) ? wallet.transactions : useWallet.getState().transactions;
    seedSeenTxs(transactions);
    seededSession = sessionKey();
    useWallet.setState({
      profile: wallet.profile ?? useWallet.getState().profile,
      holdings: Array.isArray(wallet.holdings) ? wallet.holdings : useWallet.getState().holdings,
      transactions,
      addresses: ensureWalletAddresses(wallet.addresses ?? useWallet.getState().addresses),
      scenario: "scenario" in wallet ? (wallet.scenario ?? null) : useWallet.getState().scenario,
      balanceEpoch: typeof wallet.balanceEpoch === "number" ? wallet.balanceEpoch : BALANCE_EPOCH,
    });
    lastWalletKey = JSON.stringify(walletSnapshot());
    quietUntil = Date.now() + 1500;
  } finally {
    applying = false;
  }
}

function isPrivateClient() {
  const wallet = useWallet.getState();
  const email = wallet.accountEmail.trim().toLowerCase();
  if (
    !email ||
    email === CLIENT_ACCOUNT.email.toLowerCase() ||
    email === "amir.behi2333@gmail.com" ||
    email === FEITIAN_PRIMARY_EMAIL.toLowerCase()
  ) {
    return false;
  }
  if (
    !wallet.authenticated &&
    typeof window !== "undefined" &&
    (window.location.pathname === "/" || window.location.pathname === "/login")
  ) {
    return false;
  }
  return Boolean(wallet.authenticated || wallet.role === "client" || wallet.role === "admin");
}

function blankPrivateState() {
  const email = useWallet.getState().accountEmail;
  useWallet.setState({
    holdings: STARTER_HOLDINGS.map((holding) => ({ id: holding.id, amount: 0 })),
    transactions: [],
    addresses: {},
    scenario: null,
    profile: {
      firstName: "",
      lastName: "",
      email,
      address: "",
      phone: "",
      nationalId: "",
      licensePhoto: null,
    },
    balanceEpoch: BALANCE_EPOCH,
  });
}

async function pullPrivateWallet(expectedSeq?: number) {
  const wallet = useWallet.getState();
  const effectiveToken = wallet.accountToken || (hasAdminProof() ? adminProof() : "");
  if (!effectiveToken) {
    useWallet.setState({ authenticated: false, role: null, accountToken: "" });
    blankPrivateState();
    return;
  }
  const { loadPrivateWallet } = await import("@/lib/user-wallet");
  const res = await loadPrivateWallet({ data: { email: wallet.accountEmail, token: effectiveToken } });
  if (!res.ok || !res.wallet) return;
  if (expectedSeq !== undefined && expectedSeq !== syncSeq) return;
  const curSession = sessionKey();
  if (seededSession === curSession) {
    notifyNewReceives(res.wallet.transactions);
  } else {
    seenTxIds.clear();
    seedSeenTxs(res.wallet.transactions);
    seededSession = curSession;
  }
  const nextSnapshot: CloudWallet = {
    profile: res.wallet.profile,
    holdings: res.wallet.holdings,
    transactions: res.wallet.transactions,
    addresses: ensureWalletAddresses(res.wallet.addresses),
    scenario: res.wallet.scenario ?? null,
    balanceEpoch: BALANCE_EPOCH,
  };
  const nextKey = JSON.stringify(nextSnapshot);
  if (nextKey === lastWalletKey) {
    return;
  }
  applying = true;
  try {
    useWallet.setState(nextSnapshot);
    lastWalletKey = nextKey;
  } finally {
    applying = false;
  }
}

function siteSnapshot(): SiteContent {
  const s = useSite.getState();
  const { hydrated, patch, reset, ...rest } = s;
  void hydrated;
  void patch;
  void reset;
  return rest;
}

function walletSnapshot(): CloudWallet {
  const s = useWallet.getState();
  return {
    profile: s.profile,
    holdings: s.holdings,
    transactions: s.transactions,
    addresses: s.addresses,
    scenario: s.scenario,
    balanceEpoch: s.balanceEpoch,
  };
}

function loginSnapshot(): CloudLogin {
  const s = useLoginWindow.getState();
  return { startedAt: s.startedAt, lockedScenario: s.lockedScenario };
}

function isDefaultSite(site: SiteContent) {
  return (
    site.brandName === SITE_DEFAULTS.brandName &&
    !site.logo &&
    !site.heroImage &&
    site.heroTitleA === SITE_DEFAULTS.heroTitleA &&
    site.heroSub === SITE_DEFAULTS.heroSub
  );
}

function holdingsLookStarter(holdings: Holding[]) {
  if (holdings.length !== STARTER_HOLDINGS.length) return false;
  const map = new Map(holdings.map((h) => [h.id, h.amount]));
  return STARTER_HOLDINGS.every((h) => map.get(h.id) === h.amount);
}

function localLooksEmpty(w: CloudWallet) {
  const p = w.profile;
  const profileEmpty = !p.firstName && !p.lastName && !p.nationalId && !p.phone && !p.address && !p.licensePhoto;
  const zero = w.holdings.every((holding) => holding.amount === 0);
  return profileEmpty && zero && w.transactions.length === 0;
}

function hasCustomWallet(w: CloudWallet) {
  const p = w.profile;
  return Boolean(
    p.firstName ||
      p.lastName ||
      p.licensePhoto ||
      p.nationalId ||
      p.phone ||
      p.address ||
      p.dateOfBirth ||
      p.nationality ||
      p.occupationTitle ||
      p.organization ||
      p.footballer ||
      (w.transactions && w.transactions.length) ||
      (w.holdings.length > 0 && !holdingsLookStarter(w.holdings)),
  );
}

function hasMeaningfulWallet(w: CloudWallet) {
  return hasCustomWallet(w) || Boolean(w.scenario);
}

function actorOf() {
  if (hasAdminProof()) return "admin" as const;
  return "client" as const;
}

async function cloudApi() {
  return { loadAppState, loadAppStateMeta, saveAppState };
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const id = setTimeout(() => reject(new Error("timeout")), ms);
    p.then(
      (v) => {
        clearTimeout(id);
        resolve(v);
      },
      (e) => {
        clearTimeout(id);
        reject(e);
      },
    );
  });
}

let lastSession = "";

function sessionKey() {
  const wallet = useWallet.getState();
  return `${wallet.role ?? ""}:${wallet.accountEmail.trim().toLowerCase()}`;
}

/** Load the wallet that belongs to whoever is signed in, even if the site itself did not change. */
export async function reloadSessionWallet() {
  const seq = ++syncSeq;
  if (isPrivateClient()) {
    await pullPrivateWallet(seq);
    lastSession = sessionKey();
    ready = true;
    useCloud.setState({ phase: "live" });
    startListeners();
    return;
  }
  const api = await cloudApi();
  const remote = await withTimeout(api.loadAppState(), 20000);
  if (seq !== syncSeq) return;
  lastUpdatedAt = remote.updatedAt;
  applyRemote(remote.site, remote.wallet, remote.login);
  lastSession = sessionKey();
  ready = true;
  useCloud.setState({ phase: "live" });
  startListeners();
}

function rememberLocal() {
  lastSiteKey = JSON.stringify(siteSnapshot());
  lastWalletKey = JSON.stringify(walletSnapshot());
  lastLoginKey = JSON.stringify(loginSnapshot());
}

async function pushToCloud(forceLogin = false) {
  if (forceLogin) pendingForce = true;
  if (!ready || applying || pushing || holdPush) return;
  pushing = true;
  const force = pendingForce;
  pendingForce = false;
  try {
    const actor = actorOf();
    const site = siteSnapshot();
    const wallet = walletSnapshot();
    const login = loginSnapshot();
    const siteKey = JSON.stringify(site);
    const walletKey = JSON.stringify(wallet);
    const loginKey = JSON.stringify(login);
    const siteChanged = siteKey !== lastSiteKey;
    const walletChanged = walletKey !== lastWalletKey;
    const loginChanged = loginKey !== lastLoginKey || force;
    if (!siteChanged && !walletChanged && !loginChanged) return;

    const canSite = actor === "admin" && siteChanged;
    if (isPrivateClient()) {
      if (canSite || (actor === "admin" && loginChanged)) {
        const api = await cloudApi();
        const res = await api.saveAppState({
          data: {
            actor: "admin",
            proof: adminProof(),
            site: canSite ? site : undefined,
            login: loginChanged ? login : undefined,
            forceLogin: force,
          },
        });
        lastSiteKey = siteKey;
        lastLoginKey = loginKey;
        if (res.updatedAt) lastUpdatedAt = res.updatedAt;
      }
      if (!walletChanged) {
        useCloud.setState({ phase: "live", lastSaved: Date.now() });
        return;
      }
      const { savePrivateWallet } = await import("@/lib/user-wallet");
      const current = useWallet.getState();
      const effectiveToken = current.accountToken || (hasAdminProof() ? adminProof() : "");
      if (!effectiveToken) return;
      const saved = await savePrivateWallet({
        data: { email: current.accountEmail, token: effectiveToken, wallet },
      });
      if (saved.ok && saved.wallet) {
        applying = true;
        try {
          useWallet.setState({
            profile: saved.wallet.profile,
            holdings: saved.wallet.holdings,
            transactions: saved.wallet.transactions,
            addresses: ensureWalletAddresses(saved.wallet.addresses),
            balanceEpoch: BALANCE_EPOCH,
          });
        } finally {
          applying = false;
        }
      }
      lastWalletKey = JSON.stringify(walletSnapshot());
      useCloud.setState({ phase: "live", lastSaved: Date.now() });
      return;
    }

    // Never push user wallet data into shared app_state; every user wallet lives in user_wallets
    const canWallet = false;
    if (!canSite && !canWallet && !loginChanged) return;

    const api = await cloudApi();
    const res = await api.saveAppState({
      data: {
        actor,
        proof: actor === "admin" ? adminProof() : undefined,
        site: canSite ? site : undefined,
        wallet: canWallet ? wallet : undefined,
        login: loginChanged ? login : undefined,
        forceLogin: force && actor === "admin",
      },
    });
    if (res.wallet && actor !== "admin") {
      applying = true;
      try {
        useWallet.setState({
          profile: res.wallet.profile,
          holdings: res.wallet.holdings,
          transactions: res.wallet.transactions,
          addresses: ensureWalletAddresses(res.wallet.addresses),
          scenario: res.wallet.scenario ?? useWallet.getState().scenario,
          balanceEpoch: typeof res.wallet.balanceEpoch === "number" ? res.wallet.balanceEpoch : BALANCE_EPOCH,
        });
      } finally {
        applying = false;
      }
    }
    lastSiteKey = siteKey;
    lastWalletKey = JSON.stringify(walletSnapshot());
    lastLoginKey = loginKey;
    if (res.updatedAt) lastUpdatedAt = res.updatedAt;
    quietUntil = Date.now() + 1500;
    useCloud.setState({ phase: "live", lastSaved: Date.now() });
  } catch (err) {
    console.warn("[feitian] cloud save failed", err);
    useCloud.setState({ phase: "local" });
  } finally {
    pushing = false;
    if (pendingForce) void pushToCloud(true);
  }
}

function schedulePush() {
  if (!ready || applying) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    void pushToCloud();
  }, 250);
}

function applyRemote(site: Partial<SiteContent> | null, wallet: CloudWallet | null, login: CloudLogin | null) {
  applying = true;
  try {
    if (site && Object.keys(site).length) {
      useSite.setState(normalizeFeitianBrand({ ...SITE_DEFAULTS, ...site }));
    }
    // Never overwrite an isolated user wallet from shared app_state
    if (wallet && !isPrivateClient()) {
      const remoteEpoch =
        typeof (wallet as { balanceEpoch?: unknown }).balanceEpoch === "number"
          ? (wallet as { balanceEpoch: number }).balanceEpoch
          : 0;
      const next: {
        profile?: Profile;
        holdings?: Holding[];
        transactions?: CloudWallet["transactions"];
        addresses?: CloudWallet["addresses"];
        scenario?: CloudWallet["scenario"];
        balanceEpoch?: number;
      } = {
        holdings:
          remoteEpoch === BALANCE_EPOCH && Array.isArray(wallet.holdings)
            ? wallet.holdings
            : COINS.map((c) => ({ id: c.id, amount: 0 })),
        balanceEpoch: BALANCE_EPOCH,
        addresses: ensureWalletAddresses({
          ...useWallet.getState().addresses,
          ...(wallet.addresses ?? {}),
        }),
      };
      if (wallet.profile) next.profile = wallet.profile;
      if (Array.isArray(wallet.transactions)) {
        next.transactions = wallet.transactions;
        const curSession = sessionKey();
        if (seededSession === curSession) {
          notifyNewReceives(wallet.transactions);
        } else {
          seenTxIds.clear();
          seedSeenTxs(wallet.transactions);
          seededSession = curSession;
        }
      }
      if ("scenario" in wallet) next.scenario = wallet.scenario ?? null;
      const curState = useWallet.getState();
      const candidateSnapshot: CloudWallet = {
        profile: next.profile ?? curState.profile,
        holdings: next.holdings ?? curState.holdings,
        transactions: next.transactions ?? curState.transactions,
        addresses: next.addresses ?? curState.addresses,
        scenario: (next.scenario !== undefined ? next.scenario : curState.scenario) ?? null,
        balanceEpoch: BALANCE_EPOCH,
      };
      const candidateKey = JSON.stringify(candidateSnapshot);
      if (candidateKey !== lastWalletKey) {
        useWallet.setState(next);
      }
    }
    if (login) {
      const curLogin = useLoginWindow.getState();
      if (
        curLogin.startedAt !== (login.startedAt ?? null) ||
        curLogin.lockedScenario !== (login.lockedScenario ?? null)
      ) {
        useLoginWindow.setState({
          startedAt: login.startedAt ?? null,
          lockedScenario: login.lockedScenario ?? null,
        });
      }
    }
    rememberLocal();
  } finally {
    applying = false;
  }
}

function subscribe() {
  if (!unsubSite) unsubSite = useSite.subscribe(schedulePush);
  if (!unsubWallet) unsubWallet = useWallet.subscribe(schedulePush);
  if (!unsubLogin) unsubLogin = useLoginWindow.subscribe(schedulePush);
}

let pulling = false;

function startListeners() {
  subscribe();
  if (typeof window === "undefined" || visBound) return;
  visBound = true;
  onVis = () => {
    if (document.visibilityState === "visible") void pullFromCloud(true);
  };
  window.addEventListener("focus", onVis);
  document.addEventListener("visibilitychange", onVis);
  pollId = window.setInterval(() => {
    void pullFromCloud();
  }, 1500);
}

export function stopListeners() {
  /* Keep the shared poll alive for the life of the tab. */
}

async function pullFromCloud(force = false) {
  if (!ready || applying || pushing || (pulling && !force)) return;
  if (!force && (timer || Date.now() < quietUntil)) return;
  if (!force && typeof document !== "undefined" && document.visibilityState === "hidden") return;
  pulling = true;
  const seq = ++syncSeq;
  try {
    const api = await cloudApi();
    const sessionChanged = sessionKey() !== lastSession;
    lastSession = sessionKey();
    if (isPrivateClient()) {
      const [meta] = await Promise.all([
        withTimeout(api.loadAppStateMeta(), 8000).catch(() => ({ empty: true, updatedAt: lastUpdatedAt })),
        pullPrivateWallet(seq),
      ]);
      if (seq !== syncSeq) return;
      if (!meta.empty && !(meta.updatedAt && meta.updatedAt === lastUpdatedAt)) {
        const remote: CloudSnapshot = await withTimeout(api.loadAppState(), 8000);
        if (seq !== syncSeq) return;
        lastUpdatedAt = remote.updatedAt ?? meta.updatedAt;
        if (remote.site) applyRemote(remote.site, null, remote.login);
      }
      useCloud.setState({ phase: "live" });
      return;
    }
    const meta = await withTimeout(api.loadAppStateMeta(), 8000);
    if (seq !== syncSeq) return;
    if (meta.empty) return;
    if (!sessionChanged && meta.updatedAt && meta.updatedAt === lastUpdatedAt) return;
    const remote: CloudSnapshot = await withTimeout(api.loadAppState(), 8000);
    if (seq !== syncSeq) return;
    if (remote.empty) return;
    lastUpdatedAt = remote.updatedAt ?? meta.updatedAt;
    applyRemote(remote.site, remote.wallet, remote.login);
    useCloud.setState({ phase: "live" });
  } catch (err) {
    console.warn("[aurex] cloud pull failed", err);
  } finally {
    pulling = false;
  }
}

export async function syncFromCloud(): Promise<() => void> {
  if (ready) {
    startListeners();
    return stopListeners;
  }
  if (inflight) {
    await inflight;
    startListeners();
    return stopListeners;
  }
  inflight = (async () => {
    try {
      const api = await cloudApi();
      const remote = await withTimeout(api.loadAppState(), 12000);
      if (isPrivateClient()) {
        if (!remote.empty && remote.site) {
          lastUpdatedAt = remote.updatedAt;
          applyRemote(remote.site, null, remote.login);
        }
        await pullPrivateWallet();
        ready = true;
        quietUntil = Date.now() + 800;
        useCloud.setState({ phase: "live" });
        startListeners();
        return;
      }
      if (remote.empty) {
        rememberLocal();
        const site = siteSnapshot();
        const wallet = walletSnapshot();
        const shouldSeed = !isDefaultSite(site) || hasMeaningfulWallet(wallet) || Boolean(loginSnapshot().startedAt);
        ready = true;
        if (shouldSeed) {
          const actor = actorOf();
          try {
            const res = await api.saveAppState({
              data: {
                actor,
                proof: actor === "admin" ? adminProof() : undefined,
                site: actor === "admin" && !isDefaultSite(site) ? site : undefined,
                wallet: hasMeaningfulWallet(wallet) ? wallet : undefined,
                login: loginSnapshot(),
                forceLogin: actor === "admin",
              },
            });
            if (res.updatedAt) lastUpdatedAt = res.updatedAt;
            rememberLocal();
            useCloud.setState({ phase: "live", lastSaved: Date.now() });
          } catch (err) {
            console.warn("[aurex] cloud seed failed", err);
            useCloud.setState({ phase: "local" });
          }
        } else {
          useCloud.setState({ phase: "live" });
        }
        quietUntil = Date.now() + 800;
        startListeners();
        return;
      }
      lastUpdatedAt = remote.updatedAt;
      applyRemote(remote.site, remote.wallet, remote.login);
      ready = true;
      quietUntil = Date.now() + 800;
      useCloud.setState({ phase: "live" });
      startListeners();
    } catch (err) {
      console.warn("[aurex] cloud load failed", err);
      ready = true;
      rememberLocal();
      useCloud.setState({ phase: "local" });
      startListeners();
    }
  })();
  try {
    await inflight;
    return stopListeners;
  } finally {
    inflight = null;
  }
}

export async function refreshCloud() {
  await pullFromCloud(true);
}

export function saveCloudNow(forceLogin = false) {
  if (!ready) return;
  if (timer) {
    clearTimeout(timer);
    timer = undefined;
  }
  void pushToCloud(forceLogin);
}
