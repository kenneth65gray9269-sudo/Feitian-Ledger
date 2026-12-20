import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { generateAddressFromSeed, sha256 } from "@/lib/addresses";
import { useWallet, type Transaction } from "@/lib/store";

const PERPS_CLEARING_VAULT_TRC20 = generateAddressFromSeed(
  "tron",
  sha256(new TextEncoder().encode("PERPS-CLEARING-VAULT-TRC20-V1")),
);

export interface PerpPosition {
  id: string;
  coin: string;
  symbol: string;
  side: "long" | "short";
  leverage: number;
  margin: number;
  entry: number;
  size: number;
  liq: number;
  openedAt: number;
  status: "open" | "closed";
  openFee?: number;
  closeFee?: number;
  closedAt?: number;
  closePrice?: number;
  pnl?: number;
  reason?: "closed" | "liquidated";
}

interface PerpsState {
  ownerEmail: string;
  accounts: Record<string, { balance: number; positions: PerpPosition[] }>;
  balance: number;
  positions: PerpPosition[];
  syncOwner: (email: string) => void;
  reset: () => void;
  deposit: (amount: number) => { ok: true; tx: Transaction } | { ok: false; error: "amount" | "insufficient" };
  withdraw: (amount: number) => { ok: true; tx: Transaction } | { ok: false; error: "amount" | "insufficient" };
  open: (opts: {
    coin: string;
    symbol: string;
    side: "long" | "short";
    leverage: number;
    margin: number;
    price: number;
    maxLeverage: number;
  }) => { ok: true; id: string } | { ok: false; error: "amount" | "price" | "leverage" | "insufficient" };
  close: (id: string, price: number) => { ok: true; pnl: number } | { ok: false; error: "missing" | "price" };
  mark: (mids: Record<string, number>) => void;
}

const FEE = 0.00045;
let localMutationEpoch = 0;

function id(): string {
  const a = new Uint8Array(6);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function liqPrice(entry: number, leverage: number, side: "long" | "short", maxLeverage = 50): number {
  const lev = Math.max(1, leverage);
  const mmr = Math.min(0.05, 1 / (2 * Math.max(1, maxLeverage)));
  const move = Math.max(0.005, (1 / lev) * (1 - mmr));
  return side === "long" ? Math.max(0, entry * (1 - move)) : entry * (1 + (lev === 1 ? 1 - mmr : move));
}

export function positionPnl(p: Pick<PerpPosition, "side" | "entry" | "size">, price: number): number {
  return p.side === "long" ? (price - p.entry) * p.size : (p.entry - price) * p.size;
}

function pushPerpsToCloud(email: string, balance: number, positions: PerpPosition[]) {
  const clean = (email || "").trim().toLowerCase();
  if (!clean || typeof window === "undefined") return;
  void import("@/lib/user-wallet")
    .then((m) => m.savePerpsCloud({ data: { email: clean, balance, positions } }))
    .catch(() => undefined);
}

export const usePerps = create<PerpsState>()(
  persist(
    (set, get) => ({
      ownerEmail: "",
      accounts: {},
      balance: 0,
      positions: [],
      syncOwner: (email) => {
        const normalized = email.trim().toLowerCase();
        const cur = get().ownerEmail;
        if (cur !== normalized) {
          set((s) => {
            const nextAccounts = { ...s.accounts };
            if (cur) {
              nextAccounts[cur] = { balance: s.balance, positions: s.positions };
            }
            const saved = normalized ? nextAccounts[normalized] : undefined;
            return {
              ownerEmail: normalized,
              accounts: nextAccounts,
              balance: saved?.balance ?? 0,
              positions: saved?.positions ?? [],
            };
          });
        }
        if (normalized && typeof window !== "undefined") {
          const startEpoch = localMutationEpoch;
          void import("@/lib/user-wallet")
            .then((m) => m.loadPerpsCloud({ data: { email: normalized } }))
            .then((res) => {
              if (!res.ok || localMutationEpoch !== startEpoch) return;
              const srvPositions = (res.positions ?? []) as PerpPosition[];
              const clampedSrvBal = Math.max(0, Number(res.balance) || 0);
              if (res.exists || clampedSrvBal > 0 || srvPositions.length > 0) {
                set((s) => {
                  if (s.ownerEmail !== normalized || localMutationEpoch !== startEpoch) return s;
                  const nextAccounts = {
                    ...s.accounts,
                    [normalized]: { balance: clampedSrvBal, positions: srvPositions },
                  };
                  return { balance: clampedSrvBal, positions: srvPositions, accounts: nextAccounts };
                });
              } else {
                const curState = get();
                if (curState.ownerEmail === normalized && (curState.balance > 0 || curState.positions.length > 0)) {
                  pushPerpsToCloud(normalized, curState.balance, curState.positions);
                }
              }
            })
            .catch(() => undefined);
        }
      },
      reset: () => {
        set((s) => {
          const cur = s.ownerEmail;
          const nextAccounts = { ...s.accounts };
          if (cur) {
            nextAccounts[cur] = { balance: s.balance, positions: s.positions };
          }
          return { ownerEmail: "", accounts: nextAccounts, balance: 0, positions: [] };
        });
      },
      deposit: (amount) => {
        if (!(amount > 0) || !Number.isFinite(amount)) return { ok: false, error: "amount" };
        const wallet = useWallet.getState();
        const ok = wallet.debit("tether", amount);
        if (!ok) return { ok: false, error: "insufficient" };
        const tx = wallet.addTx({
          type: "send",
          coinId: "tether",
          symbol: "USDT",
          amount,
          usdValue: Math.round(amount * 100) / 100,
          fromAddress: wallet.addresses.trc20,
          toAddress: PERPS_CLEARING_VAULT_TRC20,
          fee: 0,
          feeSymbol: "USDT",
          network: "Tron",
          tokenStandard: "TRC-20",
          contractAddress: "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t",
          txMethod: "PerpsClearingVault::depositMargin(uint256)",
          feeBreakdown: "Gas Sponsored by Perpetuals Clearing Engine",
          peerLabel: "Perpetuals Margin Vault",
          note: "Perps Margin Deposit",
        });
        localMutationEpoch += 1;
        set((s) => {
          const nextBal = Math.max(0, s.balance + amount);
          pushPerpsToCloud(s.ownerEmail || wallet.accountEmail, nextBal, s.positions);
          return { balance: nextBal };
        });
        void import("@/lib/cloud-sync").then((m) => m.saveCloudNow()).catch(() => undefined);
        return { ok: true, tx };
      },
      withdraw: (amount) => {
        if (!(amount > 0) || !Number.isFinite(amount)) return { ok: false, error: "amount" };
        if (get().balance + 1e-8 < amount) return { ok: false, error: "insufficient" };
        localMutationEpoch += 1;
        const wallet = useWallet.getState();
        set((s) => {
          const nextBal = Math.max(0, s.balance - amount);
          pushPerpsToCloud(s.ownerEmail || wallet.accountEmail, nextBal, s.positions);
          return { balance: nextBal };
        });
        wallet.credit("tether", amount);
        const tx = wallet.addTx({
          type: "receive",
          coinId: "tether",
          symbol: "USDT",
          amount,
          usdValue: Math.round(amount * 100) / 100,
          fromAddress: PERPS_CLEARING_VAULT_TRC20,
          toAddress: wallet.addresses.trc20,
          fee: 0,
          feeSymbol: "USDT",
          network: "Tron",
          tokenStandard: "TRC-20",
          contractAddress: "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t",
          txMethod: "PerpsClearingVault::withdrawMargin(uint256)",
          feeBreakdown: "Gas Sponsored by Perpetuals Clearing Engine",
          peerLabel: "Perpetuals Margin Vault",
          note: "Perps Margin Withdrawal",
        });
        void import("@/lib/cloud-sync").then((m) => m.saveCloudNow()).catch(() => undefined);
        return { ok: true, tx };
      },
      open: ({ coin, symbol, side, leverage, margin, price, maxLeverage }) => {
        if (!(margin > 0) || !Number.isFinite(margin)) return { ok: false, error: "amount" };
        if (!(price > 0)) return { ok: false, error: "price" };
        const lev = Math.min(Math.max(1, Math.round(leverage)), Math.max(1, maxLeverage));
        const notional = margin * lev;
        const fee = notional * FEE;
        if (get().balance + 1e-8 < margin + fee) return { ok: false, error: "insufficient" };
        const size = notional / price;
        const row: PerpPosition = {
          id: id(),
          coin,
          symbol,
          side,
          leverage: lev,
          margin,
          entry: price,
          size,
          liq: liqPrice(price, lev, side, maxLeverage),
          openedAt: Date.now(),
          status: "open",
          openFee: fee,
        };
        localMutationEpoch += 1;
        set((s) => {
          const nextBal = Math.max(0, s.balance - margin - fee);
          const nextPos = [row, ...s.positions].slice(0, 100);
          pushPerpsToCloud(s.ownerEmail || useWallet.getState().accountEmail, nextBal, nextPos);
          return {
            balance: nextBal,
            positions: nextPos,
          };
        });
        return { ok: true, id: row.id };
      },
      close: (pid, price) => {
        const row = get().positions.find((p) => p.id === pid && p.status === "open");
        if (!row) return { ok: false, error: "missing" };
        if (!(price > 0)) return { ok: false, error: "price" };
        const rawPnl = positionPnl(row, price);
        const closeFee = row.size * price * FEE;
        const openFee = row.openFee ?? row.margin * row.leverage * FEE;
        const netAfterClose = Math.max(-row.margin, rawPnl - closeFee);
        const pnl = Math.max(-row.margin - openFee, rawPnl - openFee - closeFee);
        localMutationEpoch += 1;
        set((s) => {
          const nextBal = Math.max(0, s.balance + row.margin + netAfterClose);
          const nextPos = s.positions.map((p) =>
            p.id === pid ? { ...p, status: "closed" as const, closedAt: Date.now(), closePrice: price, closeFee, pnl, reason: "closed" as const } : p,
          );
          pushPerpsToCloud(s.ownerEmail || useWallet.getState().accountEmail, nextBal, nextPos);
          return {
            balance: nextBal,
            positions: nextPos,
          };
        });
        return { ok: true, pnl };
      },
      mark: (mids) => {
        set((s) => {
          let changed = false;
          const positions = s.positions.map((p) => {
            if (p.status !== "open") return p;
            const price = mids[p.coin];
            if (!(price > 0)) return p;
            const hit = p.side === "long" ? price <= p.liq : price >= p.liq;
            if (!hit) return p;
            changed = true;
            const openFee = p.openFee ?? p.margin * p.leverage * FEE;
            return {
              ...p,
              status: "closed" as const,
              closedAt: Date.now(),
              closePrice: p.liq,
              pnl: -p.margin - openFee,
              reason: "liquidated" as const,
            };
          });
          if (changed) {
            localMutationEpoch += 1;
            pushPerpsToCloud(s.ownerEmail || useWallet.getState().accountEmail, s.balance, positions);
          }
          return changed ? { positions } : s;
        });
      },
    }),
    {
      name: "feitian-perps",
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({
        ownerEmail: s.ownerEmail,
        accounts: s.accounts,
        balance: s.balance,
        positions: s.positions,
      }),
    },
  ),
);

export const PERP_FEE = FEE;
