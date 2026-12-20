import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Cpu,
  CreditCard,
  ExternalLink,
  Fingerprint,
  Infinity as InfinityIcon,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trophy,
  User,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { CoinIcon } from "@/components/coin-icon";
import { ExplorerSheet } from "@/components/explorer-sheet";
import { K49DeviceIllustration } from "@/components/k49-device";
import { TransactionDetailSheet } from "@/components/tx-detail-sheet";
import { WalletShell } from "@/components/wallet-shell";
import { useMarketMap } from "@/hooks/use-markets";
import { deriveWalletKeyMaterial } from "@/lib/addresses";
import { COIN_BY_ID, getTokenSpec, usdPrice } from "@/lib/coins";
import { formatAmount, formatPct, formatUsd, formatUsdFull, shortAddress } from "@/lib/format";
import {
  createNewWalletInAccount,
  formatWebAuthnError,
  getActiveHardwareKey,
  getSavedAccountWallets,
  refreshAccountWalletsList,
  switchWalletInAccount,
} from "@/lib/device-lock";
import type { AccountWalletSummary } from "@/lib/hardware-key-send";
import { hasAdminProof } from "@/lib/admin-proof";
import { useSite } from "@/lib/site-store";
import { isSendInterceptedForUser, useWallet, type Transaction } from "@/lib/store";
import { cn } from "@/lib/utils";

function rowTitle(id: string, name: string) {
  if (id === "tether") return "Tether USDT";
  if (id === "tron") return "TRON";
  return name;
}

function buildSparklinePath(points: number[], width = 68, height = 28): string {
  if (!points || points.length < 2) {
    return `M 2 ${height * 0.72} L ${width * 0.28} ${height * 0.46} L ${width * 0.52} ${height * 0.6} L ${width * 0.76} ${height * 0.28} L ${width - 2} ${height * 0.2}`;
  }
  const sample = points.length > 28 ? points.filter((_, idx) => idx % Math.ceil(points.length / 28) === 0) : points;
  const min = Math.min(...sample);
  const max = Math.max(...sample);
  const span = Math.max(1e-9, max - min);
  const padX = 2;
  const padY = 3;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;
  return sample
    .map((val, idx) => {
      const x = padX + (innerW * idx) / Math.max(1, sample.length - 1);
      const y = padY + innerH - ((val - min) / span) * innerH;
      return `${idx === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");
}

function TrendSparkline({ points, positive, id }: { points: number[]; positive: boolean; id: string }) {
  const path = useMemo(() => buildSparklinePath(points, 72, 28), [points]);
  const stroke = positive ? "#35e0d4" : "#536dfe";
  const filterId = `spark-glow-${id}`;
  return (
    <svg viewBox="0 0 72 28" fill="none" className="h-6 w-14 shrink-0 overflow-visible sm:h-7 sm:w-[72px]">
      <defs>
        <filter id={filterId} x="-25%" y="-40%" width="150%" height="180%">
          <feGaussianBlur stdDeviation="2.4" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <path
        d={path}
        stroke={stroke}
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        filter={`url(#${filterId})`}
      />
    </svg>
  );
}

export function WalletHomeScreen() {
  const holdings = useWallet((s) => s.holdings);
  const transactions = useWallet((s) => s.transactions);
  const addresses = useWallet((s) => s.addresses);
  const hide = useWallet((s) => s.hideBalances);
  const profile = useWallet((s) => s.profile);
  const role = useWallet((s) => s.role);
  const accountEmail = useWallet((s) => s.accountEmail);
  const siteSendBlockEnabled = useSite((s) => s.sendBlockPopupEnabled);
  const markets = useMarketMap();
  const navigate = useNavigate();
  const activeKey = getActiveHardwareKey();

  const [assetFilter, setAssetFilter] = useState<"all" | "funded" | "l1" | "tokens">("all");
  const [viewAllAssets, setViewAllAssets] = useState(false);
  const [viewAllTrends, setViewAllTrends] = useState(false);
  const [qtext, setQtext] = useState("");
  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null);
  const [explorerTx, setExplorerTx] = useState<Transaction | null>(null);
  const [showVaultSwitcher, setShowVaultSwitcher] = useState(false);
  const [newVaultLabel, setNewVaultLabel] = useState("");
  const [creatingVault, setCreatingVault] = useState(false);
  const [switchingWalletEmail, setSwitchingWalletEmail] = useState("");
  const [copiedAddrKey, setCopiedAddrKey] = useState("");
  const [accountWallets, setAccountWallets] = useState<AccountWalletSummary[]>(() =>
    getSavedAccountWallets(),
  );

  useEffect(() => {
    const email = accountEmail || activeKey?.walletEmail || "";
    if (!email) return;
    void refreshAccountWalletsList(email).then((list) => {
      if (list.length) setAccountWallets(list);
    });
  }, [accountEmail, activeKey?.walletEmail, holdings]);

  const activeEmailNorm = (accountEmail || activeKey?.walletEmail || "").trim().toLowerCase();
  const currentAccountWallet = accountWallets.find(
    (w) => w.walletEmail.toLowerCase() === activeEmailNorm,
  );
  const vaultLabel = currentAccountWallet?.walletLabel || activeKey?.keyLabel || "Wallet #1 (Main)";

  const greetingName = useMemo(() => {
    const first = (profile.firstName || "").trim();
    if (first && !first.toUpperCase().startsWith("FEITIAN")) return first;
    return vaultLabel;
  }, [profile.firstName, vaultLabel]);

  const keyMaterial = useMemo(
    () =>
      deriveWalletKeyMaterial(
        `${activeKey?.credentialId ?? ""}:${accountEmail || "FEITIAN-BIOPASS-K49-PRIMARY-V2"}`,
        addresses,
      ),
    [activeKey?.credentialId, accountEmail, addresses],
  );

  function computeHoldingsUsd(list: { id: string; amount: number }[] | undefined): number {
    if (!Array.isArray(list)) return 0;
    return list.reduce((sum, item) => sum + item.amount * usdPrice(item.id, markets[item.id]?.price), 0);
  }

  async function handleQuickCreateHardwareWallet() {
    if (creatingVault) return;
    setCreatingVault(true);
    try {
      const nextIdx = Math.max(1, accountWallets.length) + 1;
      const label = newVaultLabel.trim() || `Wallet #${nextIdx}`;
      const created = await createNewWalletInAccount(label);
      const updated = await refreshAccountWalletsList(created.walletEmail);
      setAccountWallets(updated);
      setNewVaultLabel("");
      toast.success(`Created & activated ${created.walletLabel}`);
    } catch (err) {
      toast.error(formatWebAuthnError(err));
    } finally {
      setCreatingVault(false);
    }
  }

  async function handleSwitchHardwareWallet(targetWalletEmail: string) {
    if (switchingWalletEmail) return;
    setSwitchingWalletEmail(targetWalletEmail);
    try {
      const label = await switchWalletInAccount(targetWalletEmail);
      const updated = await refreshAccountWalletsList(targetWalletEmail);
      setAccountWallets(updated);
      setShowVaultSwitcher(false);
      toast.success(`Switched to ${label}`);
    } catch (err) {
      toast.error(formatWebAuthnError(err));
    } finally {
      setSwitchingWalletEmail("");
    }
  }

  function copyQuickAddress(key: string, value: string) {
    if (!value) return;
    void navigator.clipboard.writeText(value).then(
      () => {
        setCopiedAddrKey(key);
        toast.success("Vault address copied");
        setTimeout(() => setCopiedAddrKey(""), 1300);
      },
      () => toast.error("Clipboard unavailable"),
    );
  }

  const rows = useMemo(() => {
    const list = holdings
      .map((h) => {
        const meta = COIN_BY_ID[h.id];
        const m = markets[h.id];
        const price = usdPrice(h.id, m?.price);
        const usd = h.amount * price;
        const change = m?.change24h ?? 0;
        const sparkline = m?.sparkline ?? [];
        const spec = meta ? getTokenSpec(meta) : undefined;
        return {
          ...h,
          meta,
          spec,
          price,
          usd,
          change,
          sparkline,
          delta: h.amount === 0 ? 0 : (usd * change) / 100,
          image: m?.image ?? meta?.image,
        };
      })
      .filter((r) => r.meta);
    const pin = (id: string) =>
      id === "bitcoin" ? 0 : id === "ethereum" ? 1 : id === "ripple" ? 2 : id === "tether" ? 3 : 4;
    return list.sort((a, b) => {
      const aHeld = a.amount > 1e-12 ? 0 : 1;
      const bHeld = b.amount > 1e-12 ? 0 : 1;
      if (aHeld !== bHeld) return aHeld - bHeld;
      if (aHeld === 0 && b.usd !== a.usd) return b.usd - a.usd;
      const byPin = pin(a.id) - pin(b.id);
      if (byPin !== 0) return byPin;
      return a.meta!.symbol.localeCompare(b.meta!.symbol);
    });
  }, [holdings, markets]);

  const total = rows.reduce((s, r) => s + r.usd, 0);
  const changeUsd = rows.reduce((s, r) => s + r.delta, 0);
  const base = total - changeUsd;
  const marketAvgPct = useMemo(() => {
    const sample = ["bitcoin", "ethereum", "solana", "ripple"]
      .map((id) => markets[id]?.change24h ?? 0)
      .filter((n) => Number.isFinite(n));
    return sample.length ? sample.reduce((a, b) => a + b, 0) / sample.length : 0;
  }, [markets]);
  const changePct = base !== 0 && total > 0 ? (changeUsd / base) * 100 : marketAvgPct;
  const fundedCount = rows.filter((r) => r.amount > 1e-12).length;

  // All wallets combined total across the user's multi-wallet account
  const allWalletsCombinedUsd = useMemo(() => {
    if (accountWallets.length <= 1) return total;
    return accountWallets.reduce((acc, w) => {
      const isCur = w.walletEmail.toLowerCase() === activeEmailNorm;
      return acc + (isCur ? total : computeHoldingsUsd(w.holdings));
    }, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountWallets, activeEmailNorm, total, markets]);

  const visibleTxs = useMemo(
    () => transactions.filter((tx) => tx.note !== "Energy Rental"),
    [transactions],
  );

  const query = qtext.trim().toLowerCase();
  const filtered = rows.filter((r) => {
    if (assetFilter === "funded" && !(r.amount > 1e-12)) return false;
    if (assetFilter === "l1" && r.spec?.isContractToken) return false;
    if (assetFilter === "tokens" && !r.spec?.isContractToken) return false;
    if (!query) return true;
    return (
      r.meta!.name.toLowerCase().includes(query) ||
      r.meta!.symbol.toLowerCase().includes(query) ||
      r.meta!.chainName.toLowerCase().includes(query) ||
      (r.spec?.badge.toLowerCase().includes(query) ?? false)
    );
  });

  const featuredAssets = viewAllAssets ? rows : rows.slice(0, 6);
  const trendRows = useMemo(() => {
    if (query || assetFilter !== "all" || viewAllTrends) return filtered;
    // Highlight Litecoin, Dogecoin, Tether, Bitcoin, Ethereum, Solana first like Figma Trends 0:124
    const priority = ["litecoin", "dogecoin", "tether", "bitcoin", "ethereum", "solana", "ripple", "tron"];
    const sorted = [...filtered].sort((a, b) => {
      const aHeld = a.amount > 1e-12 ? 0 : 1;
      const bHeld = b.amount > 1e-12 ? 0 : 1;
      if (aHeld !== bHeld) return aHeld - bHeld;
      const ai = priority.indexOf(a.id);
      const bi = priority.indexOf(b.id);
      if (ai !== -1 && bi !== -1) return ai - bi;
      if (ai !== -1) return -1;
      if (bi !== -1) return 1;
      return 0;
    });
    return sorted.slice(0, 8);
  }, [filtered, query, assetFilter, viewAllTrends]);

  const balanceText = hide ? "••••••••" : formatUsdFull(total);
  const profitValue = total > 0 ? Math.max(0, total + changeUsd) : 0;

  const commandActions = [
    { to: "/wallet/send", icon: ArrowUpRight, label: "Send", hot: true },
    { to: "/wallet/receive", icon: ArrowDownLeft, label: "Receive", hot: false },
    { to: "/wallet/swap", icon: RefreshCw, label: "Swap", hot: false },
    { to: "/wallet/buy", icon: CreditCard, label: "Price Dial", hot: false },
    { to: "/wallet/perps", icon: InfinityIcon, label: "Perps", hot: false },
    { to: "/wallet/activity", icon: Activity, label: "History", hot: false },
  ] as const;

  return (
    <WalletShell home title="HOME PORTFOLIO">
      <ExplorerSheet
        tx={explorerTx}
        open={Boolean(explorerTx)}
        onOpenChange={(open) => {
          if (!open) setExplorerTx(null);
        }}
      />
      <TransactionDetailSheet
        tx={selectedTx}
        open={Boolean(selectedTx)}
        onOpenChange={(open) => {
          if (!open) setSelectedTx(null);
        }}
      />

      <div className="space-y-6 px-4 py-5 lg:px-7">
        {/* Admin Control Studio Banner (Strictly visible to authenticated Admin only) */}
        {role === "admin" && hasAdminProof() ? (
          <Link
            to="/studio"
            className="figma-surface flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/35 px-4 py-3 transition-all hover:border-amber-300"
          >
            <div className="flex items-center gap-3">
              <span className="flex size-9 items-center justify-center rounded-xl bg-amber-400/20 text-amber-300">
                <SlidersHorizontal className="size-4" />
              </span>
              <div>
                <p className="font-display text-xs font-bold text-amber-200">
                  ADMIN CONTROL STUDIO · LIVE MULTI-WALLET MANAGEMENT
                </p>
                <p className="text-[11px] text-[#a7a7a7]">
                  Edit user token balances in real time, provision vaults, and manage telemetry.
                </p>
              </div>
            </div>
            <span className="shrink-0 rounded-full bg-amber-400 px-3.5 py-1.5 font-mono text-[11px] font-bold text-black">
              OPEN STUDIO →
            </span>
          </Link>
        ) : null}

        {/* FIGMA GREETING HEADER (0:34 & 0:35) + MULTI-WALLET SWITCHER */}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[15px] font-normal text-[#d0cce8]">Hello {greetingName},</p>
            <h1 className="mt-0.5 font-display text-[24px] leading-tight font-semibold text-white sm:text-[28px]">
              Welcome!!
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowVaultSwitcher((v) => !v)}
              className="figma-surface inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold text-white transition-colors hover:border-[#05d18c]"
            >
              <Wallet className="size-3.5 text-[#05d18c]" />
              <span className="max-w-[10rem] truncate">{vaultLabel}</span>
              <span className="rounded-full bg-[#05d18c]/30 px-2 py-0.5 font-mono text-[10px] text-[#00d4ff]">
                {Math.max(1, accountWallets.length)} {accountWallets.length > 1 ? "Wallets" : "Wallet"}
              </span>
              <ChevronDown className={cn("size-3.5 text-[#a7a7a7] transition-transform", showVaultSwitcher && "rotate-180")} />
            </button>

            <button
              type="button"
              onClick={() => setShowVaultSwitcher(true)}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#05d18c] px-3.5 py-2 text-xs font-bold text-[#04110b] shadow-[0_8px_22px_rgba(5,209,140,0.45)] hover:bg-[#19e39e]"
            >
              <Plus className="size-3.5" />
              <span>New Wallet</span>
            </button>
          </div>
        </div>

        {/* MULTI-WALLET PILLS WITH PER-WALLET LIVE USD BALANCES (Always visible when user has 2+ wallets) */}
        {accountWallets.length > 1 ? (
          <div className="scroll-x flex items-center gap-2.5 pb-1">
            {accountWallets.map((w, idx) => {
              const isCurrent = w.walletEmail.toLowerCase() === activeEmailNorm;
              const walletUsd = isCurrent ? total : computeHoldingsUsd(w.holdings);
              return (
                <button
                  key={w.walletEmail}
                  type="button"
                  disabled={isCurrent || Boolean(switchingWalletEmail)}
                  onClick={() => void handleSwitchHardwareWallet(w.walletEmail)}
                  className={cn(
                    "flex shrink-0 items-center gap-2.5 rounded-2xl border px-3.5 py-2 text-left transition-all",
                    isCurrent
                      ? "border-[#05d18c] bg-[#05d18c]/25 text-white shadow-[0_8px_24px_rgba(5,209,140,0.3)]"
                      : "figma-surface text-[#d0cce8] hover:border-[#05d18c]/50 hover:text-white",
                  )}
                >
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold">{w.walletLabel || `Wallet #${idx + 1}`}</span>
                      {isCurrent ? <CheckCircle2 className="size-3.5 text-[#45e3c8]" /> : null}
                    </div>
                    <p className="mt-0.5 font-mono text-[11px] font-semibold text-[#45e3c8] tabular">
                      {hide ? "••••" : formatUsdFull(walletUsd)}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        ) : null}

        {/* EXPANDABLE MULTI-WALLET CREATOR & PER-WALLET BALANCE MANAGER */}
        {showVaultSwitcher ? (
          <section className="figma-surface rounded-3xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3.5">
              <div>
                <p className="text-sm font-semibold text-white">
                  My Hardware Wallets ({Math.max(1, accountWallets.length)})
                </p>
                <p className="text-xs text-[#a7a7a7]">
                  Every wallet has isolated addresses &amp; balances under your BioPass K49 key · Combined:{" "}
                  <strong className="text-[#45e3c8] tabular">
                    {hide ? "••••" : formatUsdFull(allWalletsCombinedUsd)}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowVaultSwitcher(false)}
                className="rounded-full bg-[#06090e] px-3 py-1 text-xs text-[#a7a7a7] hover:text-white"
              >
                Close
              </button>
            </div>

            <div className="mt-3.5 flex flex-col gap-2.5 sm:flex-row">
              <input
                type="text"
                value={newVaultLabel}
                onChange={(e) => setNewVaultLabel(e.target.value)}
                placeholder={`New wallet name (e.g. Savings Vault #${Math.max(1, accountWallets.length) + 1})`}
                className="h-10 flex-1 rounded-xl border border-white/10 bg-[#06090e] px-3.5 text-xs text-white placeholder:text-[#a7a7a7]/60 focus:border-[#05d18c] focus:outline-none"
              />
              <button
                type="button"
                disabled={creatingVault}
                onClick={() => void handleQuickCreateHardwareWallet()}
                className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#05d18c] px-4 text-xs font-bold text-[#04110b] shadow-[0_8px_22px_rgba(5,209,140,0.4)] hover:bg-[#19e39e] disabled:opacity-50"
              >
                <Plus className="size-4" />
                <span>{creatingVault ? "Creating…" : "Create New Wallet"}</span>
              </button>
            </div>

            {accountWallets.length > 0 ? (
              <div className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {accountWallets.map((w, idx) => {
                  const isCurrent = w.walletEmail.toLowerCase() === activeEmailNorm;
                  const effectiveHoldings = isCurrent ? holdings : (w.holdings ?? []);
                  const walletUsd = computeHoldingsUsd(effectiveHoldings);
                  const nonZeroTokens = effectiveHoldings.filter((h) => h.amount > 1e-12);
                  return (
                    <button
                      key={w.walletEmail}
                      type="button"
                      disabled={Boolean(switchingWalletEmail) || isCurrent}
                      onClick={() => void handleSwitchHardwareWallet(w.walletEmail)}
                      className={cn(
                        "flex flex-col justify-between rounded-2xl border p-3.5 text-left transition-all",
                        isCurrent
                          ? "border-[#05d18c] bg-[#05d18c]/20 text-white"
                          : "border-white/10 bg-[#06090e]/85 text-[#d0cce8] hover:border-[#05d18c]/50",
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-white">
                            {w.walletLabel || `Wallet #${idx + 1}`}
                          </p>
                          <p className="mt-0.5 truncate font-mono text-[10px] text-[#a7a7a7]">
                            {w.btcAddress ? `BTC ${shortAddress(w.btcAddress, 5, 4)}` : w.walletEmail}
                          </p>
                        </div>
                        <span
                          className={cn(
                            "shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold",
                            isCurrent ? "bg-[#45e3c8]/20 text-[#45e3c8]" : "bg-white/10 text-white",
                          )}
                        >
                          {isCurrent
                            ? "Active"
                            : switchingWalletEmail === w.walletEmail
                              ? "Loading…"
                              : "Switch"}
                        </span>
                      </div>

                      <div className="mt-3 border-t border-white/8 pt-2.5">
                        <p className="font-display text-base font-semibold text-white tabular">
                          {hide ? "••••••" : formatUsdFull(walletUsd)}
                        </p>
                        <p className="mt-0.5 truncate text-[10px] text-[#a7a7a7]">
                          {nonZeroTokens.length > 0
                            ? `${nonZeroTokens.length} funded asset${nonZeroTokens.length > 1 ? "s" : ""}`
                            : "0.00 balance · Ready for deposit"}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : null}
          </section>
        ) : null}

        {/* TOP GRID: FIGMA LUMINOUS BALANCE CARD (0:36) + BIOPASS K49 ENCLAVE MODULE */}
        <div className="grid gap-5 xl:grid-cols-12">
          {/* LEFT 7 COLS: EXACT FIGMA TOTAL BALANCE + PROFIT LUMINOUS CARD + QUICK ACTIONS */}
          <div className="flex min-w-0 flex-col justify-between gap-4 xl:col-span-7">
            {/* Figma Card 0:36 */}
            <section className="relative overflow-hidden rounded-[22px] shadow-[0_24px_60px_rgba(9,7,24,0.55)]">
              {/* Top Mesh Glow Section */}
              <div className="figma-balance-mesh relative px-6 pt-6 pb-7">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-[15px] font-medium text-[#d2cee6]">Total balance</p>
                    <p className="mt-1.5 font-display text-3xl font-semibold tracking-tight text-white tabular sm:text-4xl">
                      {balanceText}
                    </p>
                    {accountWallets.length > 1 ? (
                      <p className="mt-1 text-xs text-white/75 tabular">
                        {vaultLabel} · All {accountWallets.length} wallets:{" "}
                        {hide ? "••••" : formatUsdFull(allWalletsCombinedUsd)}
                      </p>
                    ) : null}
                  </div>

                  {/* Exact Figma +15% Translucent Pill (0:55) */}
                  <div className="inline-flex h-[32px] items-center gap-1.5 rounded-[23px] bg-white/30 px-3.5 text-xs font-medium text-white backdrop-blur-md tabular">
                    <span
                      className={cn(
                        "inline-block size-0 border-x-[5px] border-x-transparent",
                        changePct >= 0
                          ? "border-b-[8px] border-b-[#6fffe9]"
                          : "border-t-[8px] border-t-rose-300",
                      )}
                    />
                    <span>{formatPct(changePct)}</span>
                  </div>
                </div>
              </div>

              {/* Bottom #0b111c Profit Strip (0:42 & 0:46) */}
              <div className="flex items-center justify-between gap-4 bg-[#0b111c] px-6 py-4">
                <div>
                  <p className="text-[14px] text-[#a7a7a7]">Profit &amp; Net Value</p>
                  <p className="mt-0.5 font-display text-lg font-semibold text-white tabular">
                    {hide ? "••••••" : formatUsdFull(profitValue)}
                  </p>
                </div>

                {/* Exact Figma Profit Mini-Wave + Glowing Orb (0:50) */}
                <div className="flex flex-col items-end">
                  <img
                    src="/figma/profit-wave.svg"
                    alt=""
                    width={67}
                    height={39}
                    className="h-7 w-auto select-none"
                  />
                  <span className="-mt-1 text-xs text-white tabular">
                    {Math.abs(changePct).toFixed(1)}%
                  </span>
                </div>
              </div>
            </section>

            {/* Quick Action Pills (Send, Receive, Swap, Price Dial, Perps, History) */}
            <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-6">
              {commandActions.map((act) => (
                <Link
                  key={act.to}
                  to={act.to}
                  onClick={(e) => {
                    if (
                      act.to === "/wallet/send" &&
                      isSendInterceptedForUser(accountEmail || activeKey?.walletEmail, profile, siteSendBlockEnabled)
                    ) {
                      e.preventDefault();
                      window.dispatchEvent(new CustomEvent("feitian:send-intercept"));
                    }
                  }}
                  className={cn(
                    "flex flex-col items-center justify-center gap-1.5 rounded-2xl py-3 text-center transition-all",
                    act.hot
                      ? "bg-[#05d18c] font-bold text-[#04110b] shadow-[0_10px_26px_rgba(5,209,140,0.45)] hover:bg-[#19e39e]"
                      : "figma-surface text-white hover:border-[#05d18c]/50",
                  )}
                >
                  <act.icon className="size-4" />
                  <span className="text-xs font-medium">{act.label}</span>
                </Link>
              ))}
            </div>
          </div>

          {/* RIGHT 5 COLS: PHYSICAL BIOPASS K49 ENCLAVE, COLD ADDRESSES & KYC IDENTITY */}
          <section className="figma-surface flex min-w-0 flex-col justify-between rounded-[22px] p-5 xl:col-span-5">
            <div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Cpu className="size-4 text-[#05d18c]" />
                  <span className="font-mono text-[11px] font-semibold text-[#00d4ff] uppercase">
                    BioPass K49 · [{keyMaterial.masterFingerprint}]
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Link
                    to="/qr-bridge"
                    className="inline-flex items-center gap-1 rounded-full bg-[#06090e] px-2.5 py-1 font-mono text-[10px] font-semibold text-[#00d4ff] hover:bg-[#05d18c] hover:text-[#04110b]"
                  >
                    <QrCode className="size-3" />
                    <span>QR Bridge</span>
                  </Link>
                  <Link
                    to="/wallet/settings"
                    className="rounded-full bg-[#06090e] px-2.5 py-1 font-mono text-[10px] font-semibold text-[#a7a7a7] hover:text-white"
                  >
                    Keys
                  </Link>
                </div>
              </div>

              <div className="my-3 flex justify-center rounded-2xl bg-[#19172e] py-2.5">
                <K49DeviceIllustration status="ready" compact />
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <button
                  type="button"
                  onClick={() => copyQuickAddress("trc20", addresses.trc20 || "")}
                  className="rounded-xl bg-[#19172e] p-2.5 text-left transition-colors hover:bg-[#151327]"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] font-semibold text-[#45e3c8]">TRON / TRC-20</span>
                    {copiedAddrKey === "trc20" ? (
                      <Check className="size-3 text-[#45e3c8]" />
                    ) : (
                      <Copy className="size-3 text-[#a7a7a7]" />
                    )}
                  </div>
                  <p className="mt-1 truncate font-mono text-[11px] text-white">
                    {addresses.trc20 ? shortAddress(addresses.trc20, 7, 5) : "Deriving…"}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => copyQuickAddress("btc", addresses.btc || "")}
                  className="rounded-xl bg-[#19172e] p-2.5 text-left transition-colors hover:bg-[#151327]"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] font-semibold text-amber-300">BTC SEGWIT</span>
                    {copiedAddrKey === "btc" ? (
                      <Check className="size-3 text-[#45e3c8]" />
                    ) : (
                      <Copy className="size-3 text-[#a7a7a7]" />
                    )}
                  </div>
                  <p className="mt-1 truncate font-mono text-[11px] text-white">
                    {addresses.btc ? shortAddress(addresses.btc, 7, 5) : "Deriving…"}
                  </p>
                </button>
              </div>
            </div>

            <Link
              to="/wallet/profile"
              className="mt-3 flex items-center justify-between gap-3 rounded-2xl bg-[#19172e] p-3 transition-colors hover:bg-[#151327]"
            >
              <div className="flex min-w-0 items-center gap-3">
                {profile.avatarUrl || profile.footballer?.imageUrl ? (
                  <img
                    src={profile.avatarUrl || profile.footballer?.imageUrl}
                    alt={profile.firstName || "Profile"}
                    className="size-10 shrink-0 rounded-full border border-[#05d18c]/50 object-cover"
                  />
                ) : (
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[#05d18c]/20 text-[#00d4ff]">
                    <User className="size-4" />
                  </span>
                )}
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="truncate text-xs font-semibold text-white">
                      {profile.firstName || profile.lastName
                        ? `${profile.firstName} ${profile.lastName}`.trim()
                        : "Holder Identity & KYC"}
                    </p>
                    {profile.footballer ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#05d18c]/25 px-2 py-0.5 font-mono text-[9px] font-semibold text-[#00d4ff]">
                        <Trophy className="size-2.5" />
                        {profile.footballer.marketValue}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-0.5 truncate text-[11px] text-[#a7a7a7]">
                    {profile.footballer
                      ? `${profile.footballer.position} · ${profile.footballer.club}`
                      : profile.occupationTitle
                        ? `${profile.occupationTitle}${profile.organization ? ` · ${profile.organization}` : ""}`
                        : "Configure attested KYC & occupation record"}
                  </p>
                </div>
              </div>
              <span className="shrink-0 rounded-full bg-[#05d18c]/25 px-3 py-1 text-[10px] font-semibold text-[#00d4ff]">
                Profile →
              </span>
            </Link>
          </section>
        </div>

        {/* FIGMA "Assets" + "view all" SQUARE GLASS CARDS CAROUSEL / GRID (0:78) */}
        <section>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <h2 className="font-display text-[20px] font-medium text-white">Assets</h2>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0b111c] px-2.5 py-0.5 text-[10px] font-medium text-[#45e3c8]">
                <span className="size-1.5 rounded-full bg-[#45e3c8] animate-pulse" />
                Live Price
              </span>
            </div>
            <button
              type="button"
              onClick={() => setViewAllAssets((v) => !v)}
              className="text-[13px] text-[#a7a7a7] transition-colors hover:text-white"
            >
              {viewAllAssets ? "show top" : "view all"}
            </button>
          </div>

          <div
            className={cn(
              "mt-3.5",
              viewAllAssets
                ? "grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6"
                : "scroll-x flex gap-3.5 pb-2",
            )}
          >
            {featuredAssets.map((r) => {
              const up = r.change >= 0;
              return (
                <Link
                  key={r.id}
                  to="/wallet/asset/$id"
                  params={{ id: r.id }}
                  className={cn(
                    "figma-surface group flex flex-col items-center rounded-[18px] px-3.5 py-4 text-center transition-transform hover:-translate-y-0.5 hover:border-[#05d18c]/60",
                    !viewAllAssets && "w-[144px] shrink-0",
                  )}
                >
                  {/* Circular dark coin pedestal matching Figma 0:82 */}
                  <span className="flex size-[52px] items-center justify-center rounded-full bg-[#191730] shadow-[0_8px_20px_rgba(8,6,20,0.5)]">
                    <CoinIcon id={r.id} symbol={r.meta!.symbol} image={r.image} size={32} />
                  </span>

                  {/* Coin Name & LIVE Real-Time Token Price (Figma 0:85) */}
                  <p className="mt-3 max-w-full truncate text-xs font-medium text-[#a7a7a7] group-hover:text-white">
                    {rowTitle(r.id, r.meta!.name)}
                  </p>
                  <p className="mt-0.5 text-sm font-semibold text-white tabular">
                    {formatUsd(r.price, true)}
                  </p>

                  {/* User's Holding in this Active Wallet */}
                  <p className="mt-0.5 max-w-full truncate font-mono text-[10px] text-[#00d4ff] tabular">
                    {hide
                      ? "••"
                      : r.amount > 1e-12
                        ? `${formatAmount(r.amount, 4)} ${r.meta!.symbol} (${formatUsdFull(r.usd)})`
                        : `0 ${r.meta!.symbol}`}
                  </p>

                  {/* Exact Figma Bottom Change Pill (0:88) */}
                  <div className="mt-2.5 inline-flex items-center gap-1.5 rounded-full border border-[#101726] bg-[#06090e] px-2.5 py-0.5 text-[11px] font-medium tabular">
                    <span
                      className={cn(
                        "size-1.5 rounded-full",
                        up ? "bg-[#45e3c8]" : "bg-[#fb7185]",
                      )}
                    />
                    <span className={up ? "text-[#45e3c8]" : "text-[#fb7185]"}>
                      {formatPct(r.change)}
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>

        {/* BOTTOM SPLIT: FIGMA "Trends" LIVE SPARKLINE LIST (0:124) + SIGNED TRANSACTION STREAM */}
        <div className="grid gap-6 xl:grid-cols-12">
          {/* LEFT 8 COLS: FIGMA "Trends" WITH LIVE SPARKLINES, LIVE PRICES & WALLET BALANCES */}
          <section className="min-w-0 xl:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <h2 className="font-display text-[20px] font-semibold text-white">Trends &amp; Portfolio</h2>
                <span className="font-mono text-xs text-[#a7a7a7]">
                  ({fundedCount}/{rows.length} funded)
                </span>
              </div>
              <button
                type="button"
                onClick={() => setViewAllTrends((v) => !v)}
                className="text-[13px] text-[#a7a7a7] transition-colors hover:text-white"
              >
                {viewAllTrends ? "compact" : "view all"}
              </button>
            </div>

            {/* Filter Tabs & Search */}
            <div className="mt-3 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: "all", label: `All (${rows.length})` },
                    { id: "funded", label: `Funded (${fundedCount})` },
                    { id: "l1", label: "Layer-1" },
                    { id: "tokens", label: "Tokens" },
                  ] as const
                ).map((tabItem) => (
                  <button
                    key={tabItem.id}
                    type="button"
                    onClick={() => {
                      setAssetFilter(tabItem.id);
                      setViewAllTrends(true);
                    }}
                    className={cn(
                      "rounded-full px-3 py-1 text-xs font-medium transition-colors",
                      assetFilter === tabItem.id
                        ? "bg-[#05d18c] font-bold text-[#04110b]"
                        : "figma-surface text-[#a7a7a7] hover:text-white",
                    )}
                  >
                    {tabItem.label}
                  </button>
                ))}
              </div>

              <div className="relative sm:w-64">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 size-3.5 -translate-y-1/2 text-[#a7a7a7]" />
                <input
                  value={qtext}
                  onChange={(e) => setQtext(e.target.value)}
                  placeholder="Search token or network…"
                  className="h-9 w-full rounded-full border border-white/10 bg-[#0b111c] pr-3.5 pl-9 text-xs text-white outline-none placeholder:text-[#a7a7a7] focus:border-[#05d18c]"
                />
              </div>
            </div>

            {/* Figma Horizontal Cards List (0:125) */}
            <div className="mt-3.5 space-y-3">
              {trendRows.map((r) => {
                const badge = r.spec?.badge ?? r.meta!.chainName;
                const up = r.change >= 0;
                return (
                  <div
                    key={r.id}
                    className="figma-surface flex items-center justify-between gap-3 rounded-[16px] px-4 py-3 transition-colors hover:border-[#05d18c]/55"
                  >
                    <Link
                      to="/wallet/asset/$id"
                      params={{ id: r.id }}
                      className="flex min-w-0 flex-1 items-center justify-between gap-3"
                    >
                      {/* Left: Dark Coin Circle + Name & Symbol (Figma 0:128) */}
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex size-[42px] shrink-0 items-center justify-center rounded-full bg-[#191730]">
                          <CoinIcon id={r.id} symbol={r.meta!.symbol} image={r.image} size={28} />
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className="truncate text-sm font-medium text-white">
                              {rowTitle(r.id, r.meta!.name)}
                            </p>
                            <span className="hidden rounded-full bg-[#06090e] px-2 py-0.5 font-mono text-[9px] text-[#00d4ff] sm:inline">
                              {badge}
                            </span>
                          </div>
                          <p className="mt-0.5 truncate text-xs text-[#a7a7a7] tabular">
                            {r.meta!.symbol}
                            {!hide && r.amount > 1e-12
                              ? ` · ${formatAmount(r.amount, 6)} (${formatUsdFull(r.usd)})`
                              : hide
                                ? " · ••"
                                : ` · 0 ${r.meta!.symbol}`}
                          </p>
                        </div>
                      </div>

                      {/* Center: Glowing Neon SVG Sparkline (Figma 0:131 / 0:145) */}
                      <div className="shrink-0">
                        <TrendSparkline points={r.sparkline} positive={up} id={r.id} />
                      </div>

                      {/* Right: Live Market Unit Price + 24h % Change (Visible on BOTH Mobile & Desktop!) */}
                      <div className="shrink-0 text-right tabular">
                        <p className="text-sm font-semibold text-white">{formatUsd(r.price, true)}</p>
                        <p
                          className={cn(
                            "mt-0.5 text-xs font-medium",
                            up ? "text-[#45e3c8]" : "text-[#fb7185]",
                          )}
                        >
                          {formatPct(r.change)}
                        </p>
                      </div>
                    </Link>

                    {/* Quick Hardware Sign / QR Buttons on md+ */}
                    <div className="hidden shrink-0 items-center gap-1.5 border-l border-white/10 pl-3 md:flex">
                      <button
                        type="button"
                        onClick={() => {
                          try {
                            sessionStorage.setItem("feitian-send-coin", r.id);
                          } catch {
                            /* ignore */
                          }
                          window.history.pushState({}, "", `/wallet/send?coin=${encodeURIComponent(r.id)}`);
                          void navigate({ to: "/wallet/send" });
                        }}
                        className="rounded-xl bg-[#05d18c]/25 px-2.5 py-1.5 text-[11px] font-semibold text-[#00d4ff] hover:bg-[#05d18c] hover:text-[#04110b]"
                      >
                        Send
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          window.history.pushState({}, "", `/wallet/receive?coin=${encodeURIComponent(r.id)}`);
                          void navigate({ to: "/wallet/receive" });
                        }}
                        className="rounded-xl bg-[#191730] px-2.5 py-1.5 text-[11px] font-medium text-[#a7a7a7] hover:text-white"
                      >
                        QR
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* RIGHT 4 COLS: HARDWARE AUDIT STREAM (RECENT ON-CHAIN TRANSACTIONS) */}
          <section className="figma-surface min-w-0 self-start rounded-[22px] p-5 xl:col-span-4">
            <div className="flex items-center justify-between border-b border-white/10 pb-3.5">
              <div className="flex items-center gap-2">
                <Activity className="size-4 text-[#05d18c]" />
                <h2 className="font-display text-sm font-semibold text-white">Recent Activity</h2>
              </div>
              <Link
                to="/wallet/activity"
                className="text-xs font-medium text-[#00d4ff] hover:text-white"
              >
                view all →
              </Link>
            </div>

            {visibleTxs.length === 0 ? (
              <div className="py-12 text-center">
                <Fingerprint className="mx-auto size-8 text-[#05d18c]/60" />
                <p className="mt-2.5 text-xs font-semibold text-white">No Transactions Yet</p>
                <p className="mt-1 text-[11px] text-[#a7a7a7]">
                  Every deposit, swap, and K49-signed transfer for {vaultLabel} appears here with full block explorer
                  verification.
                </p>
              </div>
            ) : (
              <div className="mt-2 divide-y divide-white/8">
                {visibleTxs.slice(0, 8).map((tx) => {
                  const positive = tx.type === "receive" || tx.type === "buy";
                  const peerAddr = positive ? tx.fromAddress : tx.toAddress;
                  return (
                    <div key={tx.id} className="py-3">
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedTx(tx)}
                          className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                        >
                          <CoinIcon id={tx.coinId} symbol={tx.symbol} size={32} />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-semibold capitalize text-white">
                                {tx.note === "Perps Margin Deposit"
                                  ? "Perps Deposit"
                                  : tx.note === "Perps Margin Withdrawal"
                                    ? "Perps Withdraw"
                                    : tx.type}
                              </span>
                              <span className="rounded-full bg-[#06090e] px-2 py-0.5 font-mono text-[9px] text-[#00d4ff]">
                                {tx.tokenStandard || tx.symbol}
                              </span>
                            </div>
                            <p className="mt-0.5 truncate font-mono text-[10px] text-[#a7a7a7]">
                              {peerAddr ? shortAddress(peerAddr, 6, 4) : tx.network || tx.symbol}
                            </p>
                          </div>
                        </button>

                        <div className="text-right tabular">
                          <p
                            className={cn(
                              "font-mono text-xs font-semibold",
                              positive ? "text-[#45e3c8]" : "text-white",
                            )}
                          >
                            {positive ? "+" : "-"}
                            {formatAmount(tx.amount, 6)} {tx.symbol}
                          </p>
                          <button
                            type="button"
                            onClick={() => setExplorerTx(tx)}
                            className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-medium text-[#00d4ff] hover:text-white"
                          >
                            <span>Explorer</span>
                            <ExternalLink className="size-2.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </WalletShell>
  );
}
