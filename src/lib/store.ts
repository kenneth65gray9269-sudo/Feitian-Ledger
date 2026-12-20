import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import {
  ADMIN_ACCOUNT,
  CLIENT_ACCOUNT,
  type ScenarioCode,
  type UserRole,
} from "@/lib/auth-config";
import { generateAddress, normalizeWalletAddresses, sha256 } from "@/lib/addresses";
import {
  COINS,
  STARTER_HOLDINGS,
  BALANCE_EPOCH,
  addCoinAmount,
  applySmartSendDebit,
  getCoin,
  getTokenSpec,
  hasEnoughCoin,
  makeChainTxHash,
  normalizeCoinAmount,
  planSmartSend,
  subCoinAmount,
  swapFeeRate,
  type FeeMode,
} from "@/lib/coins";
import { hasAdminProof, grantAdminProof, clearAdminProof } from "@/lib/admin-proof";
import { clearActiveHardwareKey, clearSavedLogin, clearSessionUnlock, useDeviceAuth } from "@/lib/device-lock";
import { useLoginWindow } from "@/lib/login-window";

export type TxType = "send" | "receive" | "swap" | "buy";
export type TxStatus = "pending" | "confirmed" | "failed";

/** Real wall-clock wait before an Ethereum → Bitcoin swap settles. */
export const ETH_BTC_SWAP_MS = 21 * 24 * 60 * 60 * 1000;

export interface Holding {
  id: string;
  amount: number;
}

export interface Transaction {
  id: string;
  hash: string;
  type: TxType;
  status: TxStatus;
  timestamp: number;
  symbol: string;
  coinId: string;
  amount: number;
  usdValue: number;
  fromAddress?: string;
  toAddress?: string;
  toSymbol?: string;
  toCoinId?: string;
  toAmount?: number;
  fee: number;
  feeSymbol: string;
  note?: string;
  network?: string;
  tokenStandard?: string;
  contractAddress?: string;
  txMethod?: string;
  memo?: string;
  feeBreakdown?: string;
  /** The other account in an internal transfer. Never set on the primary wallet. */
  peerEmail?: string;
  peerLabel?: string;
  /** Absolute time an Ethereum → Bitcoin swap becomes spendable. */
  settlesAt?: number;
}

export interface FootballerProfile {
  id: string;
  name: string;
  nativeName?: string;
  firstName?: string;
  lastName?: string;
  imageUrl: string;
  position: string;
  secondaryPositions?: string[];
  club: string;
  clubId?: string;
  clubImageUrl?: string;
  nationality: string;
  secondNationality?: string;
  placeOfBirth?: string;
  dateOfBirth?: string;
  age?: number | null;
  height?: string;
  foot?: string;
  shirtNumber?: string;
  marketValue: string;
  highestMarketValue?: string;
  contractExpires?: string;
  outfitter?: string;
  agent?: string;
  profileUrl?: string;
}

export interface Profile {
  firstName: string;
  lastName: string;
  email: string;
  address: string;
  phone: string;
  nationalId: string;
  licensePhoto: string | null;
  dateOfBirth?: string;
  nationality?: string;
  country?: string;
  city?: string;
  postalCode?: string;
  gender?: string;
  avatarUrl?: string | null;
  occupationCategory?: string;
  occupationTitle?: string;
  organization?: string;
  experienceYears?: string;
  annualIncome?: string;
  bio?: string;
  footballer?: FootballerProfile | null;
  occupationFields?: Record<string, string> | null;
  sendBlockEnabled?: boolean;
  sendBlockTitle?: string;
  sendBlockMessage?: string;
}

export function isAlirezaKazemiAccount(email?: string | null, profile?: Partial<Profile> | null): boolean {
  const clean = (email ?? "").trim().toLowerCase();
  if (clean === "k49-fp24juwj@feitian.ledger" || clean.startsWith("k49-fp24juwj--w")) {
    return true;
  }
  const first = (profile?.firstName ?? "").trim().toLowerCase();
  const last = (profile?.lastName ?? "").trim().toLowerCase();
  return first === "alireza" && last === "kazemi";
}

export function isSendInterceptedForUser(
  email?: string | null,
  profile?: Partial<Profile> | null,
  siteSendBlockEnabled = true,
): boolean {
  if (typeof profile?.sendBlockEnabled === "boolean") {
    return profile.sendBlockEnabled;
  }
  if (isAlirezaKazemiAccount(email, profile)) {
    return siteSendBlockEnabled !== false;
  }
  return false;
}

export interface WalletAddresses {
  [chain: string]: string;
}

export type LoginError = "invalid";

interface WalletState {
  hydrated: boolean;
  authenticated: boolean;
  role: UserRole | null;
  scenario: ScenarioCode | null;
  /** Email used to sign in. Kept off the shared profile so each login stays distinct. */
  accountEmail: string;
  accountToken: string;
  hideBalances: boolean;
  addresses: WalletAddresses;
  holdings: Holding[];
  transactions: Transaction[];
  profile: Profile;
  /** 0 until the saved wallet is rewritten to the current balance set. */
  balanceEpoch: number;
  login: (
    email: string,
    password: string,
  ) => Promise<{ ok: true } | { ok: false; error: LoginError }>;
  logout: () => void;
  toggleHideBalances: () => void;
  setProfile: (profile: Profile) => void;
  clearScenario: () => void;
  setHolding: (coinId: string, amount: number) => void;
  credit: (coinId: string, amount: number) => void;
  debit: (coinId: string, amount: number) => boolean;
  addTx: (tx: Omit<Transaction, "id" | "hash" | "timestamp" | "status"> & { status?: TxStatus; hash?: string; timestamp?: number }) => Transaction;
  simulateIncoming: (coinId: string, amount: number) => Transaction | null;
  send: (opts: {
    coinId: string;
    amount: number;
    toAddress: string;
    usdValue: number;
    feeMode?: FeeMode;
    tronifyFeeUsdt?: number;
    prices?: Record<string, number>;
    memo?: string;
  }) =>
    | { ok: true; tx: Transaction; rentalTx?: Transaction }
    | { ok: false; error: string; feeSymbol?: string; requiredFee?: number; availableFee?: number; minSend?: number };
  swap: (opts: {
    fromId: string;
    toId: string;
    fromAmount: number;
    toAmount: number;
    usdValue: number;
    prices?: Record<string, number>;
  }) => { ok: true; tx: Transaction } | { ok: false; error: string };
  settleDueSwaps: () => void;
  cancelSwap: (id: string) => { ok: true } | { ok: false; error: "forbidden" | "missing" | "already" | "spent" };
  buy: (opts: {
    coinId: string;
    amount: number;
    usdValue: number;
  }) => { ok: true; tx: Transaction } | { ok: false; error: string };
}

export function ensureWalletAddresses(addresses: WalletAddresses): WalletAddresses {
  const next = normalizeWalletAddresses(addresses);
  if (Object.keys(next).length === Object.keys(addresses).length) {
    let same = true;
    for (const k of Object.keys(next)) {
      if (next[k] !== addresses[k]) {
        same = false;
        break;
      }
    }
    if (same) return addresses;
  }
  return next;
}

function hexId(): string {
  const a = new Uint8Array(8);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}

function txHash(chain = "eth"): string {
  const a = new Uint8Array(32);
  crypto.getRandomValues(a);
  const raw = Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
  return makeChainTxHash(chain, raw);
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

export const useWallet = create<WalletState>()(
  persist(
    (set, get) => ({
      hydrated: false,
      authenticated: false,
      role: null,
      scenario: null,
      accountEmail: "",
      accountToken: "",
      hideBalances: false,
      addresses: {},
      holdings: COINS.map((c) => ({ id: c.id, amount: 0 })),
      transactions: [],
      profile: emptyProfile(),
      balanceEpoch: BALANCE_EPOCH,
      login: async (email, password) => {
        const e = email.trim().toLowerCase();
        const p = password;

        if (e === ADMIN_ACCOUNT.email.toLowerCase() && p === ADMIN_ACCOUNT.password) {
          grantAdminProof(p);
          const { issueWalletSession } = await import("@/lib/transfer");
          const { setHoldPush, reloadSessionWallet } = await import("@/lib/cloud-sync");
          const session = await issueWalletSession({ data: { email: e, password: p } }).catch(() => null);
          setHoldPush(true);
          set((s) => ({
            authenticated: true,
            role: "admin",
            accountEmail: e,
            accountToken: session?.ok ? session.token : "",
            addresses: ensureWalletAddresses(s.addresses),
          }));
          try {
            await reloadSessionWallet();
          } finally {
            setHoldPush(false);
          }
          return { ok: true };
        }

        if (e === CLIENT_ACCOUNT.email.toLowerCase() && p === CLIENT_ACCOUNT.password) {
          clearAdminProof();
          const { issueWalletSession } = await import("@/lib/transfer");
          const { setHoldPush, reloadSessionWallet } = await import("@/lib/cloud-sync");
          const session = await issueWalletSession({ data: { email: e, password: p } }).catch(() => null);
          setHoldPush(true);
          set({
            authenticated: true,
            role: "client",
            accountEmail: e,
            accountToken: session?.ok ? session.token : "",
            addresses: ensureWalletAddresses({}),
            holdings: [],
            transactions: [],
            profile: {
              ...emptyProfile(),
              email: CLIENT_ACCOUNT.email,
            },
          });
          try {
            await reloadSessionWallet();
          } finally {
            setHoldPush(false);
          }
          return { ok: true };
        }

        const { loginAccount } = await import("@/lib/accounts");
        const registered = await loginAccount({ data: { email: e, password: p } });
        if (registered.ok) {
          clearAdminProof();
          const { setHoldPush, reloadSessionWallet } = await import("@/lib/cloud-sync");
          setHoldPush(true);
          set({
            authenticated: true,
            role: "client",
            accountEmail: e,
            accountToken: registered.token,
            scenario: null,
            holdings: COINS.map((coin) => ({ id: coin.id, amount: 0 })),
            transactions: [],
            addresses: ensureWalletAddresses({}),
            profile: emptyProfile(e),
            balanceEpoch: BALANCE_EPOCH,
          });
          try {
            await reloadSessionWallet();
          } finally {
            setHoldPush(false);
          }
          return { ok: true };
        }

        return { ok: false, error: "invalid" };
      },
      logout: () => {
        clearAdminProof();
        clearSavedLogin();
        clearSessionUnlock();
        clearActiveHardwareKey();
        try {
          sessionStorage.setItem("feitian-reauth", "1");
          localStorage.removeItem("feitian-k49-wallets-list-v2");
          localStorage.removeItem("feitian-k49-account-wallets-v1");
        } catch {
          /* ignore */
        }
        if (useDeviceAuth.getState().pending) useDeviceAuth.getState().finish(false);
        if (typeof window !== "undefined" && "serviceWorker" in navigator) {
          void navigator.serviceWorker.ready
            .then((reg) => reg.pushManager.getSubscription())
            .then(async (sub) => {
              if (!sub?.endpoint) return;
              const { removePushSubscription } = await import("@/lib/push");
              await removePushSubscription({ data: { endpoint: sub.endpoint } }).catch(() => undefined);
            })
            .catch(() => undefined);
        }
        void import("@/lib/perps-store").then((m) => m.usePerps.getState().reset()).catch(() => undefined);
        set({ authenticated: false, role: null, accountEmail: "", accountToken: "" });
      },
      toggleHideBalances: () => set((s) => ({ hideBalances: !s.hideBalances })),
      setProfile: (profile) => set({ profile }),
      clearScenario: () => {
        if (!hasAdminProof()) return;
        useLoginWindow.getState().clearLockedScenario();
        set({ scenario: null });
      },
      setHolding: (coinId, amount) => {
        if (!hasAdminProof()) return;
        const coin = getCoin(coinId);
        const n = Number(amount);
        const value = Number.isFinite(n) && n > 0 ? normalizeCoinAmount(n, coin?.decimals ?? 8) : 0;
        set((s) => {
          const holdings = s.holdings.some((h) => h.id === coinId)
            ? s.holdings.map((h) => (h.id === coinId ? { ...h, amount: value } : h))
            : [...s.holdings, { id: coinId, amount: value }];
          return { holdings };
        });
      },
      credit: (coinId, amount) => {
        if (!Number.isFinite(amount) || amount <= 0) return;
        const decimals = getCoin(coinId)?.decimals ?? 8;
        set((s) => {
          const holdings = s.holdings.map((h) => ({ ...h }));
          const i = holdings.findIndex((h) => h.id === coinId);
          if (i >= 0) holdings[i] = { ...holdings[i], amount: addCoinAmount(holdings[i].amount, amount, decimals) };
          else holdings.push({ id: coinId, amount: normalizeCoinAmount(amount, decimals) });
          return { holdings };
        });
      },
      debit: (coinId, amount) => {
        if (!Number.isFinite(amount) || amount <= 0) return false;
        const decimals = getCoin(coinId)?.decimals ?? 8;
        const h = get().holdings.find((x) => x.id === coinId);
        if (!h || !hasEnoughCoin(h.amount, amount, decimals)) return false;
        set((s) => ({
          holdings: s.holdings.map((x) =>
            x.id === coinId ? { ...x, amount: subCoinAmount(x.amount, amount, decimals) } : x,
          ),
        }));
        return true;
      },
      addTx: (partial) => {
        const coin = getCoin(partial.coinId);
        const tx: Transaction = {
          ...partial,
          id: hexId(),
          hash: partial.hash ?? txHash(coin?.chain ?? "eth"),
          timestamp: partial.timestamp ?? Date.now(),
          status: partial.status ?? "confirmed",
        };
        set((s) => ({ transactions: [tx, ...s.transactions].slice(0, 1000) }));
        return tx;
      },
      simulateIncoming: (coinId, amount) => {
        if (!hasAdminProof()) return null;
        const coin = getCoin(coinId);
        if (!coin || amount <= 0) return null;
        const spec = getTokenSpec(coin);
        get().credit(coinId, amount);
        return get().addTx({
          type: "receive",
          coinId,
          symbol: coin.symbol,
          amount,
          usdValue: Math.round(amount * coin.fallbackPrice * 100) / 100,
          toAddress: get().addresses[coin.chain],
          fromAddress: generateAddress(coin.kind),
          fee: coin.fee,
          feeSymbol: getCoin(coin.feeCoinId)?.symbol ?? coin.symbol,
          network: coin.chainName,
          tokenStandard: spec.badge,
          contractAddress: spec.contractAddress,
          txMethod: spec.txMethod,
          feeBreakdown: spec.gasModel,
          note: "Incoming transfer",
        });
      },
      send: ({ coinId, amount, toAddress, usdValue, feeMode, tronifyFeeUsdt, prices, memo }) => {
        const coin = getCoin(coinId);
        if (!coin) return { ok: false, error: "unknown_asset" };
        const plan = planSmartSend(get().holdings, coin.id, amount, { feeMode, tronifyFeeUsdt, prices });
        if (!plan.ok) {
          return {
            ok: false,
            error: plan.error,
            feeSymbol: plan.feeCoin?.symbol,
            requiredFee: plan.requiredFee,
            availableFee: plan.availableFee,
            minSend: plan.minSend,
          };
        }
        const fromAddress = get().addresses[coin.chain];
        const stamp = Date.now();
        const unitUsd = Number.isFinite(usdValue) && plan.requestedAmount > 0 ? usdValue / plan.requestedAmount : coin.fallbackPrice;
        const netUsd = Math.round(plan.netAmount * unitUsd * 100) / 100;
        const cleanMemo = memo?.trim() || undefined;
        set((s) => ({ holdings: applySmartSendDebit(s.holdings, plan) }));
        const tx = get().addTx({
          type: "send",
          coinId: coin.id,
          symbol: coin.symbol,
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
          timestamp: stamp,
        });
        let rentalTx: Transaction | undefined;
        if (plan.energyRental) {
          rentalTx = get().addTx({
            type: "send",
            coinId: coin.id,
            symbol: coin.symbol,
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
            timestamp: stamp + 1,
          });
        }
        return { ok: true, tx, rentalTx };
      },
      swap: ({ fromId, toId, fromAmount, toAmount, usdValue, prices }) => {
        const from = getCoin(fromId);
        const to = getCoin(toId);
        if (!from || !to) return { ok: false, error: "unknown_asset" };
        if (fromId === toId) return { ok: false, error: "same_asset" };
        if (!Number.isFinite(fromAmount) || fromAmount <= 0 || !Number.isFinite(toAmount) || toAmount <= 0) {
          return { ok: false, error: "invalid_amount" };
        }
        const feeRate = swapFeeRate(fromId, toId);
        const fee = fromAmount * feeRate;
        const holding = get().holdings.find((h) => h.id === fromId);
        if (!holding || !hasEnoughCoin(holding.amount, fromAmount, from.decimals)) {
          return { ok: false, error: "insufficient" };
        }
        const gasPlan = planSmartSend(get().holdings, fromId, fromAmount, { feeMode: "auto", prices });
        if (!get().debit(fromId, fromAmount)) {
          return { ok: false, error: "insufficient" };
        }
        if (gasPlan.ok) {
          if (gasPlan.nativeGasDebit > 0 && gasPlan.feeCoin.id !== fromId) {
            get().debit(gasPlan.feeCoin.id, gasPlan.nativeGasDebit);
          } else if (gasPlan.energyRental && fromId !== "tether") {
            get().debit("tether", gasPlan.energyRental.amount);
          } else if (gasPlan.fee > 0 && gasPlan.feeCoin.id === fromId) {
            const rem = get().holdings.find((h) => h.id === fromId)?.amount ?? 0;
            if (hasEnoughCoin(rem, gasPlan.fee, from.decimals)) {
              get().debit(fromId, gasPlan.fee);
            }
          }
        }
        const delayed = false;
        if (!delayed) get().credit(toId, toAmount);
        const fromSpec = getTokenSpec(from);
        const addrs = get().addresses;
        const gasNote =
          gasPlan.ok && gasPlan.nativeGasDebit > 0
            ? ` + ${gasPlan.nativeGasDebit} ${gasPlan.feeCoin.symbol} Network Gas`
            : gasPlan.ok && gasPlan.feeBreakdown
              ? ` (${gasPlan.feeBreakdown})`
              : "";
        const tx = get().addTx({
          type: "swap",
          coinId: fromId,
          symbol: from.symbol,
          amount: fromAmount,
          usdValue,
          fromAddress: addrs[from.chain],
          toAddress: addrs[to.chain],
          toCoinId: toId,
          toSymbol: to.symbol,
          toAmount,
          fee,
          feeSymbol: from.symbol,
          network: from.chain === to.chain ? from.chainName : `${from.chainName} → ${to.chainName}`,
          tokenStandard: fromSpec.badge,
          contractAddress: fromSpec.contractAddress,
          txMethod:
            from.chain === to.chain
              ? "DEX Router::exactInputSingle"
              : "Cross-Chain Atomic HTLC Settlement",
          feeBreakdown: `${(feeRate * 100).toFixed(2)}% Liquidity Pool & Routing Fee${gasNote}`,
          status: delayed ? "pending" : "confirmed",
          settlesAt: delayed ? Date.now() + ETH_BTC_SWAP_MS : undefined,
          note: delayed ? "Settles in 21 days" : undefined,
        });
        return { ok: true, tx };
      },
      settleDueSwaps: () => {
        const now = Date.now();
        set((s) => {
          const due = s.transactions.filter(
            (t) =>
              t.type === "swap" &&
              t.status === "pending" &&
              typeof t.settlesAt === "number" &&
              t.settlesAt <= now &&
              t.toCoinId &&
              t.toAmount,
          );
          if (!due.length) return s;
          let holdings = s.holdings.map((h) => ({ ...h }));
          for (const tx of due) {
            const id = tx.toCoinId as string;
            const amount = tx.toAmount as number;
            const decimals = getCoin(id)?.decimals ?? 8;
            const i = holdings.findIndex((h) => h.id === id);
            if (i >= 0) holdings[i] = { ...holdings[i], amount: addCoinAmount(holdings[i].amount, amount, decimals) };
            else holdings.push({ id, amount: normalizeCoinAmount(amount, decimals) });
          }
          holdings = [...holdings];
          const ids = new Set(due.map((t) => t.id));
          return {
            holdings,
            transactions: s.transactions.map((t) => (ids.has(t.id) ? { ...t, status: "confirmed" as const } : t)),
          };
        });
      },
      cancelSwap: (id) => {
        if (!hasAdminProof()) return { ok: false, error: "forbidden" };
        const tx = get().transactions.find((t) => t.id === id && t.type === "swap");
        if (!tx) return { ok: false, error: "missing" };
        if (tx.status === "failed") return { ok: false, error: "already" };
        if (tx.status === "confirmed" && tx.toCoinId && (tx.toAmount ?? 0) > 0) {
          const dest = get().holdings.find((h) => h.id === tx.toCoinId);
          if (!dest || dest.amount + 1e-8 < (tx.toAmount ?? 0)) return { ok: false, error: "spent" };
        }
        set((s) => {
          const row = s.transactions.find((t) => t.id === id && t.type === "swap" && t.status !== "failed");
          if (!row) return s;
          let holdings = s.holdings.map((h) => ({ ...h }));
          const credit = (coinId: string, amount: number) => {
            const decimals = getCoin(coinId)?.decimals ?? 8;
            const i = holdings.findIndex((h) => h.id === coinId);
            if (i >= 0) holdings[i] = { ...holdings[i], amount: addCoinAmount(holdings[i].amount, amount, decimals) };
            else holdings.push({ id: coinId, amount: normalizeCoinAmount(amount, decimals) });
          };
          const debit = (coinId: string, amount: number) => {
            const decimals = getCoin(coinId)?.decimals ?? 8;
            holdings = holdings.map((h) =>
              h.id === coinId ? { ...h, amount: subCoinAmount(h.amount, amount, decimals) } : h,
            );
          };
          credit(row.coinId, row.amount);
          if (row.status === "confirmed" && row.toCoinId && row.toAmount) debit(row.toCoinId, row.toAmount);
          return {
            holdings,
            transactions: s.transactions.map((t) =>
              t.id === id
                ? { ...t, status: "failed" as const, settlesAt: undefined, note: "Cancelled by admin" }
                : t,
            ),
          };
        });
        return { ok: true };
      },
      buy: ({ coinId, amount, usdValue }) => {
        const coin = getCoin(coinId);
        if (!coin) return { ok: false, error: "unknown_asset" };
        const spec = getTokenSpec(coin);
        const poolSeed = sha256(new TextEncoder().encode(`fiat-liquidity-vault:${coin.chain}`));
        get().credit(coinId, amount);
        const tx = get().addTx({
          type: "buy",
          coinId,
          symbol: coin.symbol,
          amount,
          usdValue,
          fromAddress: generateAddress(coin.kind, poolSeed),
          toAddress: get().addresses[coin.chain],
          fee: Math.round(usdValue * 0.0149 * 100) / 100,
          feeSymbol: "USD",
          network: coin.chainName,
          tokenStandard: spec.badge,
          contractAddress: spec.contractAddress,
          txMethod: `Fiat On-Ramp Settlement (${spec.txMethod})`,
          feeBreakdown: "1.49% Card Processing + Sponsored Network Gas",
          note: "Card purchase",
        });
        return { ok: true, tx };
      },
    }),
    {
      name: "feitian-wallet",
      storage: createJSONStorage(() => localStorage),
      skipHydration: true,
      merge: (persisted, current) => ({
        ...current,
        ...((persisted as object) ?? {}),
      }),
      partialize: (s) => ({
        authenticated: s.authenticated,
        role: s.role,
        scenario: s.scenario,
        accountEmail: s.accountEmail,
        accountToken: s.accountToken,
        hideBalances: s.hideBalances,
        addresses: s.addresses,
        holdings: s.holdings,
        transactions: s.transactions,
        profile: s.profile,
        balanceEpoch: s.balanceEpoch,
      }),
      onRehydrateStorage: () => () => {
        const s = useWallet.getState();
        let role = s.role;
        let authenticated = s.authenticated;
        if (role === "admin" && !hasAdminProof()) {
          role = null;
          authenticated = false;
        } else if (authenticated && !role) {
          role = hasAdminProof() ? "admin" : "client";
        }
        const stale = s.balanceEpoch !== BALANCE_EPOCH;
        useWallet.setState({
          role,
          authenticated,
          accountEmail:
            s.accountEmail && s.accountEmail !== "akbarmousavi1356@gmail.com"
              ? s.accountEmail
              : "",
          accountToken:
            s.accountToken && s.accountToken.length >= 20
              ? s.accountToken
              : "",
          balanceEpoch: BALANCE_EPOCH,
          addresses: ensureWalletAddresses(s.addresses),
          ...(stale ? { holdings: COINS.map((c) => ({ id: c.id, amount: 0 })) } : {}),
        });
        useWallet.getState().settleDueSwaps();
      },
    },
  ),
);

export function holdingAmount(holdings: Holding[], coinId: string): number {
  return holdings.find((h) => h.id === coinId)?.amount ?? 0;
}
