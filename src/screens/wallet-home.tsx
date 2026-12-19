import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock3,
  Fingerprint,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trophy,
  User,
} from "lucide-react";
import { CoinIcon } from "@/components/coin-icon";
import { K49DeviceIllustration } from "@/components/k49-device";
import { TransactionDetailSheet } from "@/components/tx-detail-sheet";
import { WalletShell } from "@/components/wallet-shell";
import { useMarketMap } from "@/hooks/use-markets";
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
import { useWallet, type Transaction } from "@/lib/store";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

function rowTitle(id: string, name: string) {
  if (id === "tether") return "Tether USDT";
  if (id === "tron") return "Tron";
  return name;
}

function formatHeaderMove(usd: number, pct: number): string {
  const money = Math.abs(usd) < 0.005 ? "$0.00" : `${usd < 0 ? "-" : "+"}${formatUsdFull(Math.abs(usd))}`;
  const pctText = `${pct < 0 ? "-" : "+"}${Math.abs(pct).toFixed(2)}%`;
  return `${money} (${pctText})`;
}

export function WalletHomeScreen() {
  const holdings = useWallet((s) => s.holdings);
  const transactions = useWallet((s) => s.transactions);
  const hide = useWallet((s) => s.hideBalances);
  const profile = useWallet((s) => s.profile);
  const role = useWallet((s) => s.role);
  const accountEmail = useWallet((s) => s.accountEmail);
  const markets = useMarketMap();
  const activeKey = getActiveHardwareKey();

  const [tab, setTab] = useState<"tokens" | "activity">("tokens");
  const [qtext, setQtext] = useState("");
  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null);
  const [showVaultSwitcher, setShowVaultSwitcher] = useState(false);
  const [newVaultLabel, setNewVaultLabel] = useState("");
  const [creatingVault, setCreatingVault] = useState(false);
  const [switchingWalletEmail, setSwitchingWalletEmail] = useState("");
  const [accountWallets, setAccountWallets] = useState<AccountWalletSummary[]>(() =>
    getSavedAccountWallets(),
  );

  useEffect(() => {
    const email = accountEmail || activeKey?.walletEmail || "";
    if (!email) return;
    void refreshAccountWalletsList(email).then((list) => {
      if (list.length) setAccountWallets(list);
    });
  }, [accountEmail, activeKey?.walletEmail]);

  const currentAccountWallet = accountWallets.find(
    (w) => w.walletEmail.toLowerCase() === (accountEmail || activeKey?.walletEmail || "").toLowerCase(),
  );
  const vaultLabel = currentAccountWallet?.walletLabel || activeKey?.keyLabel || "Wallet #1 (Main)";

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
      toast.success(`Created & switched to ${created.walletLabel} in your account`);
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
      toast.success(`Switched to ${label} (${targetWalletEmail})`);
    } catch (err) {
      toast.error(formatWebAuthnError(err));
    } finally {
      setSwitchingWalletEmail("");
    }
  }

  const rows = useMemo(() => {
    const list = holdings
      .map((h) => {
        const meta = COIN_BY_ID[h.id];
        const m = markets[h.id];
        const price = usdPrice(h.id, m?.price);
        const usd = h.amount * price;
        const change = m?.change24h ?? 0;
        const spec = meta ? getTokenSpec(meta) : undefined;
        return {
          ...h,
          meta,
          spec,
          price,
          usd,
          change,
          delta: h.amount === 0 ? 0 : (usd * change) / 100,
          image: m?.image ?? meta?.image,
        };
      })
      .filter((r) => r.meta);
    const pin = (id: string) => (id === "tether" ? 0 : id === "bitcoin" ? 1 : id === "ethereum" ? 2 : 3);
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
  const changePct = base !== 0 ? (changeUsd / base) * 100 : 0;
  const query = qtext.trim().toLowerCase();

  const filtered = rows.filter((r) => {
    if (!query) return true;
    return (
      r.meta!.name.toLowerCase().includes(query) ||
      r.meta!.symbol.toLowerCase().includes(query) ||
      r.meta!.chainName.toLowerCase().includes(query) ||
      (r.spec?.badge.toLowerCase().includes(query) ?? false)
    );
  });

  const balanceText = hide ? "••••••" : formatUsdFull(total);

  const actions = [
    { to: "/wallet/send", icon: ArrowUpRight, label: "Send", primary: true },
    { to: "/wallet/receive", icon: ArrowDownLeft, label: "Receive", primary: false },
    { to: "/wallet/swap", icon: RefreshCw, label: "Swap", primary: false },
    { to: "/wallet/buy", icon: Plus, label: "Buy", primary: false },
  ] as const;

  return (
    <WalletShell home title="FEITIAN LEDGER">
      <TransactionDetailSheet
        tx={selectedTx}
        open={Boolean(selectedTx)}
        onOpenChange={(open) => {
          if (!open) setSelectedTx(null);
        }}
      />

      <div className="px-4 py-4">
        {/* Physical Hardware Key & Balance Hero Card */}
        <section className="overflow-hidden rounded-3xl border border-emerald-500/25 bg-gradient-to-b from-[#0e1726] to-[#080d15] p-5 shadow-[0_20px_50px_rgba(0,0,0,0.6)]">
          {/* Top Hardware Device Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/8 bg-[#060a10]/80 px-3.5 py-2.5">
            <div className="flex items-center gap-2.5">
              <span className="flex size-8 items-center justify-center rounded-xl bg-emerald-500/15 text-primary">
                <Fingerprint className="size-4" />
              </span>
              <div>
                <div className="flex items-center gap-1.5">
                  <p className="text-xs font-bold text-foreground">{vaultLabel}</p>
                  <CheckCircle2 className="size-3.5 text-primary" />
                </div>
                <p className="font-mono text-[10px] text-muted">
                  {accountEmail || "Hardware Security Key · FIDO2 Secure Element"}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowVaultSwitcher((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-1 font-mono text-[10px] font-bold text-primary hover:bg-emerald-500/25"
              >
                <Plus className="size-3" />
                <span>+ New / Switch Wallet ({Math.max(1, accountWallets.length)})</span>
              </button>
              <Link
                to="/wallet/settings"
                className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 font-mono text-[10px] font-semibold text-primary hover:bg-white/10"
              >
                Key Info
              </Link>
            </div>
          </div>

          {/* Quick Horizontal Wallet Pills Inside the Same Account */}
          {accountWallets.length > 1 ? (
            <div className="mt-2.5 flex items-center gap-1.5 overflow-x-auto pb-1">
              {accountWallets.map((w) => {
                const isCurrent =
                  (accountEmail || activeKey?.walletEmail || "").toLowerCase() ===
                  w.walletEmail.toLowerCase();
                return (
                  <button
                    key={w.walletEmail}
                    type="button"
                    disabled={isCurrent || Boolean(switchingWalletEmail)}
                    onClick={() => void handleSwitchHardwareWallet(w.walletEmail)}
                    className={cn(
                      "inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-1.5 font-mono text-[11px] font-bold transition-all",
                      isCurrent
                        ? "border-emerald-400/60 bg-emerald-500/20 text-primary shadow-md"
                        : "border-white/10 bg-[#070b12]/90 text-muted hover:border-emerald-500/35 hover:text-white",
                    )}
                  >
                    <span>{w.walletLabel}</span>
                    {isCurrent ? <CheckCircle2 className="size-3 text-primary" /> : null}
                  </button>
                );
              })}
            </div>
          ) : null}

          {showVaultSwitcher ? (
            <div className="mt-3 rounded-2xl border border-emerald-500/35 bg-[#070b12] p-3.5 text-left">
              <div className="flex items-center justify-between">
                <p className="font-display text-xs font-bold text-white">
                  Wallets in Your Account (Protected by 1 Security Key)
                </p>
                <button
                  type="button"
                  onClick={() => setShowVaultSwitcher(false)}
                  className="font-mono text-[10px] text-muted hover:text-white"
                >
                  Close ✕
                </button>
              </div>
              <p className="mt-1 text-[11px] text-muted">
                Create unlimited wallets inside your current account using the same single security key, or switch between your wallets below.
              </p>

              <div className="mt-2.5 flex gap-2">
                <input
                  type="text"
                  value={newVaultLabel}
                  onChange={(e) => setNewVaultLabel(e.target.value)}
                  placeholder={`Optional wallet name (e.g. Wallet #${Math.max(1, accountWallets.length) + 1} / Savings)`}
                  className="h-9 flex-1 rounded-xl border border-white/10 bg-[#0b121e] px-3 text-xs text-white placeholder:text-muted/60 focus:border-emerald-400 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={creatingVault}
                  onClick={() => void handleQuickCreateHardwareWallet()}
                  className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-primary px-3.5 text-xs font-bold text-[#04120a] hover:brightness-110 disabled:opacity-50"
                >
                  <Plus className="size-3.5" />
                  <span>{creatingVault ? "Creating…" : "+ Create New Wallet"}</span>
                </button>
              </div>

              {accountWallets.length > 0 ? (
                <div className="mt-3 max-h-48 space-y-1.5 overflow-y-auto pr-1">
                  {accountWallets.map((w, idx) => {
                    const isCurrent =
                      (accountEmail || activeKey?.walletEmail || "").toLowerCase() ===
                      w.walletEmail.toLowerCase();
                    return (
                      <button
                        key={w.walletEmail}
                        type="button"
                        disabled={Boolean(switchingWalletEmail) || isCurrent}
                        onClick={() => void handleSwitchHardwareWallet(w.walletEmail)}
                        className={cn(
                          "flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left text-xs transition-all",
                          isCurrent
                            ? "border-emerald-500/50 bg-emerald-500/15 text-white"
                            : "border-white/8 bg-[#0b121e] text-foreground hover:border-emerald-500/35",
                        )}
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-white">
                            {w.walletLabel || `Wallet #${idx + 1}`}
                          </p>
                          <p className="truncate font-mono text-[10px] text-muted">
                            {w.walletEmail} {w.trc20Address ? `· TRC20: ${shortAddress(w.trc20Address, 5, 4)}` : ""}
                          </p>
                        </div>
                        <span className="ml-2 shrink-0 rounded-lg bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-primary">
                          {isCurrent
                            ? "Active Wallet ✓"
                            : switchingWalletEmail === w.walletEmail
                              ? "Switching…"
                              : "Switch →"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Compact Physical K49 Visual */}
          <div className="my-4 flex justify-center">
            <K49DeviceIllustration status="ready" compact />
          </div>

          {/* Center Total Portfolio Balance */}
          <div className="text-center">
            <p className="font-mono text-[10px] tracking-[0.14em] text-muted uppercase">
              Hardware Vault Balance
            </p>
            <p className="mt-1 font-display text-4xl font-bold tracking-tight text-foreground tabular">
              {balanceText}
            </p>
            <p
              className={cn(
                "mt-1 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold tabular",
                changeUsd >= 0 ? "bg-emerald-500/12 text-primary" : "bg-rose-500/12 text-rose-400",
              )}
            >
              {hide ? "••••" : formatHeaderMove(changeUsd, changePct)}
            </p>
          </div>

          {/* 4 Hardware Action Buttons (Send / Receive / Swap / Buy) */}
          <div className="mt-5 grid grid-cols-4 gap-2.5">
            {actions.map((a) => (
              <Link
                key={a.to}
                to={a.to}
                className="group flex flex-col items-center gap-1.5"
              >
                <span
                  className={cn(
                    "flex size-12 items-center justify-center rounded-2xl border transition-all",
                    a.primary
                      ? "border-emerald-400/40 bg-primary text-primary-fg shadow-[0_8px_20px_rgba(16,185,129,0.3)] group-hover:bg-primary-hover"
                      : "border-white/10 bg-[#0b121e] text-foreground group-hover:border-emerald-500/40 group-hover:text-primary",
                  )}
                >
                  <a.icon className="size-5" />
                </span>
                <span className="text-xs font-semibold text-foreground">{a.label}</span>
              </Link>
            ))}
          </div>
        </section>

        {/* User Profile & Occupation Strip + Admin Quick Access */}
        <div className="mt-3.5 space-y-2.5">
          {role === "admin" ? (
            <Link
              to="/studio"
              className="flex items-center justify-between gap-3 rounded-2xl border border-amber-500/35 bg-gradient-to-r from-amber-500/15 via-[#131822] to-[#0b111c] px-4 py-3 transition-all hover:border-amber-400/60"
            >
              <div className="flex items-center gap-3">
                <span className="flex size-9 items-center justify-center rounded-xl bg-amber-500/20 text-amber-300">
                  <SlidersHorizontal className="size-4" />
                </span>
                <div>
                  <p className="font-display text-xs font-bold text-amber-300">
                    Admin Control Studio · Multi-Wallet Editor
                  </p>
                  <p className="text-[11px] text-muted">
                    Create wallets without a security key & edit balances, profiles, addresses, and transactions.
                  </p>
                </div>
              </div>
              <span className="shrink-0 rounded-xl bg-amber-400 px-3 py-1.5 text-[11px] font-bold text-[#140d02]">
                Open Studio
              </span>
            </Link>
          ) : null}

          <Link
            to="/wallet/profile"
            className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#0b111c] px-4 py-3 transition-colors hover:border-emerald-500/40"
          >
            <div className="flex min-w-0 items-center gap-3">
              {profile.avatarUrl || profile.footballer?.imageUrl ? (
                <img
                  src={profile.avatarUrl || profile.footballer?.imageUrl}
                  alt={profile.firstName || "Profile"}
                  className="size-11 shrink-0 rounded-xl border border-emerald-500/35 object-cover bg-[#070b12]"
                />
              ) : (
                <span className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-primary">
                  <User className="size-5" />
                </span>
              )}
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="truncate font-display text-xs font-bold text-white">
                    {profile.firstName || profile.lastName
                      ? `${profile.firstName} ${profile.lastName}`.trim()
                      : "User Profile & Occupation"}
                  </p>
                  {profile.footballer ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-sky-500/30 bg-sky-500/12 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-sky-300">
                      <Trophy className="size-2.5" />
                      {profile.footballer.marketValue}
                    </span>
                  ) : null}
                </div>
                <p className="mt-0.5 truncate text-[11px] text-muted">
                  {profile.footballer
                    ? `${profile.footballer.position} · ${profile.footballer.club}`
                    : profile.occupationTitle
                      ? `${profile.occupationTitle}${profile.organization ? ` · ${profile.organization}` : ""}`
                      : "Complete your identity & professional occupation profile"}
                </p>
              </div>
            </div>
            <span className="shrink-0 rounded-xl border border-emerald-500/30 bg-emerald-500/12 px-2.5 py-1 text-[11px] font-semibold text-primary">
              Profile
            </span>
          </Link>
        </div>

        {/* Clean 2-Tab Switcher: Tokens | Activity */}
        <div className="mt-5 grid grid-cols-2 gap-1.5 rounded-2xl border border-white/8 bg-[#0b111c] p-1">
          <button
            type="button"
            onClick={() => setTab("tokens")}
            className={cn(
              "rounded-xl py-2 text-xs font-bold transition-colors",
              tab === "tokens" ? "bg-primary text-primary-fg" : "text-muted hover:text-foreground",
            )}
          >
            Crypto Assets ({rows.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("activity")}
            className={cn(
              "rounded-xl py-2 text-xs font-bold transition-colors",
              tab === "activity" ? "bg-primary text-primary-fg" : "text-muted hover:text-foreground",
            )}
          >
            Transactions ({transactions.filter((tx) => tx.note !== "Energy Rental").length})
          </button>
        </div>

        {/* TOKENS TAB */}
        {tab === "tokens" ? (
          <section className="mt-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted" />
              <input
                value={qtext}
                onChange={(e) => setQtext(e.target.value)}
                placeholder="Search coin or network (USDT, BTC, TRC-20...)"
                className="h-10 w-full rounded-2xl border border-white/8 bg-[#0b111c] pr-4 pl-10 text-xs text-foreground outline-none placeholder:text-muted focus:border-emerald-500/40"
              />
            </div>

            <div className="mt-3 divide-y divide-white/6 overflow-hidden rounded-2xl border border-white/8 bg-[#0b111c]">
              {filtered.map((r) => {
                const badge = r.spec?.badge ?? r.meta!.chainName;
                return (
                  <Link
                    key={r.id}
                    to="/wallet/asset/$id"
                    params={{ id: r.id }}
                    className="flex items-center justify-between gap-3 px-4 py-3.5 transition-colors hover:bg-white/[0.03]"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <CoinIcon id={r.id} symbol={r.meta!.symbol} image={r.image} size={38} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="truncate text-sm font-bold text-foreground">
                            {rowTitle(r.id, r.meta!.name)}
                          </p>
                          <span className="rounded bg-white/8 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-muted">
                            {badge}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-xs text-muted tabular">
                          {formatUsd(r.price, true)}{" "}
                          <span className={r.change >= 0 ? "text-primary" : "text-rose-400"}>
                            {formatPct(r.change)}
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="text-right tabular">
                      <p className="text-sm font-bold text-foreground">
                        {hide ? "••" : formatAmount(r.amount, 6)} {r.meta!.symbol}
                      </p>
                      <p className="mt-0.5 text-xs text-muted">
                        {hide ? "••" : formatUsdFull(r.usd)}
                      </p>
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>
        ) : (
          /* ACTIVITY TAB */
          <section className="mt-3">
            {transactions.filter((tx) => tx.note !== "Energy Rental").length === 0 ? (
              <div className="rounded-2xl border border-white/8 bg-[#0b111c] py-12 text-center">
                <Clock3 className="mx-auto size-7 text-muted" />
                <p className="mt-2 text-sm font-semibold text-foreground">No hardware transactions yet</p>
                <p className="mt-1 text-xs text-muted">
                  Send or receive assets using your FEITIAN LEDGER hardware vault.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-white/6 overflow-hidden rounded-2xl border border-white/8 bg-[#0b111c]">
                {transactions
                  .filter((tx) => tx.note !== "Energy Rental")
                  .slice(0, 25)
                  .map((tx) => {
                    const positive = tx.type === "receive" || tx.type === "buy";
                    const peerAddr = positive ? tx.fromAddress : tx.toAddress;
                    return (
                      <button
                        key={tx.id}
                        type="button"
                        onClick={() => setSelectedTx(tx)}
                        className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-white/[0.03]"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <CoinIcon id={tx.coinId} symbol={tx.symbol} size={36} />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <p className="text-sm font-bold capitalize text-foreground">{tx.type}</p>
                              <span className="rounded bg-emerald-500/12 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-primary">
                                {tx.tokenStandard || tx.symbol}
                              </span>
                            </div>
                            <p className="mt-0.5 truncate font-mono text-[11px] text-muted">
                              {tx.peerLabel
                                ? tx.peerLabel
                                : peerAddr
                                  ? shortAddress(peerAddr, 6, 4)
                                  : tx.network || tx.symbol}
                            </p>
                          </div>
                        </div>

                        <div className="text-right tabular">
                          <p
                            className={cn(
                              "text-sm font-bold",
                              positive ? "text-primary" : "text-foreground",
                            )}
                          >
                            {positive ? "+" : "-"}
                            {formatAmount(tx.amount, 6)} {tx.symbol}
                          </p>
                          <p className="mt-0.5 text-xs text-muted">{formatUsdFull(tx.usdValue)}</p>
                        </div>
                      </button>
                    );
                  })}
              </div>
            )}
          </section>
        )}

        {/* Bottom Hardware Security Footer Note */}
        <div className="mt-5 flex items-center justify-center gap-2 rounded-2xl border border-white/6 bg-[#0b111c]/60 px-4 py-3 text-[11px] text-muted">
          <ShieldCheck className="size-4 shrink-0 text-primary" />
          <span>Every outgoing transfer requires physical touch on your Feitian BioPass K49.</span>
        </div>
      </div>
    </WalletShell>
  );
}
