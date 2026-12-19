import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  CreditCard,
  ExternalLink,
  Fingerprint,
  Infinity as InfinityIcon,
  Layers,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trophy,
  User,
} from "lucide-react";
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
import { useWallet, type Transaction } from "@/lib/store";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

function rowTitle(id: string, name: string) {
  if (id === "tether") return "Tether USDT";
  if (id === "tron") return "TRON";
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
  const addresses = useWallet((s) => s.addresses);
  const hide = useWallet((s) => s.hideBalances);
  const profile = useWallet((s) => s.profile);
  const role = useWallet((s) => s.role);
  const accountEmail = useWallet((s) => s.accountEmail);
  const markets = useMarketMap();
  const navigate = useNavigate();
  const activeKey = getActiveHardwareKey();

  const [assetFilter, setAssetFilter] = useState<"all" | "funded" | "l1" | "tokens">("all");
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
  }, [accountEmail, activeKey?.walletEmail]);

  const currentAccountWallet = accountWallets.find(
    (w) => w.walletEmail.toLowerCase() === (accountEmail || activeKey?.walletEmail || "").toLowerCase(),
  );
  const vaultLabel = currentAccountWallet?.walletLabel || activeKey?.keyLabel || "Vault Slot #1 (Primary)";

  const keyMaterial = useMemo(
    () =>
      deriveWalletKeyMaterial(
        `${activeKey?.credentialId ?? ""}:${accountEmail || "FEITIAN-BIOPASS-K49-PRIMARY-V2"}`,
        addresses,
      ),
    [activeKey?.credentialId, accountEmail, addresses],
  );

  async function handleQuickCreateHardwareWallet() {
    if (creatingVault) return;
    setCreatingVault(true);
    try {
      const nextIdx = Math.max(1, accountWallets.length) + 1;
      const label = newVaultLabel.trim() || `Vault Slot #${nextIdx}`;
      const created = await createNewWalletInAccount(label);
      const updated = await refreshAccountWalletsList(created.walletEmail);
      setAccountWallets(updated);
      setNewVaultLabel("");
      toast.success(`Provisioned & switched to ${created.walletLabel}`);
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
      toast.success(`Activated ${label}`);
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
  const fundedCount = rows.filter((r) => r.amount > 1e-12).length;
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

  const balanceText = hide ? "••••••••" : formatUsdFull(total);

  const commandActions = [
    {
      to: "/wallet/send",
      icon: ArrowUpRight,
      label: "Clear-Sign",
      sub: "FIDO2 Outbound",
      accent: true,
    },
    {
      to: "/wallet/receive",
      icon: ArrowDownLeft,
      label: "Cold Receive",
      sub: "Verify Address",
      accent: false,
    },
    {
      to: "/wallet/swap",
      icon: RefreshCw,
      label: "Atomic Swap",
      sub: "0.3% Liquidity",
      accent: false,
    },
    {
      to: "/wallet/perps",
      icon: InfinityIcon,
      label: "Perps Desk",
      sub: "Up to 50×",
      accent: false,
    },
    {
      to: "/wallet/buy",
      icon: CreditCard,
      label: "Fiat On-Ramp",
      sub: "Direct Deposit",
      accent: false,
    },
  ] as const;

  const pulseIds = ["bitcoin", "ethereum", "solana", "binancecoin"] as const;

  return (
    <WalletShell home title="VAULT COMMAND DECK">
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

      <div className="space-y-5 px-4 py-5 lg:px-7">
        {/* Admin Control Studio Alert Strip */}
        {role === "admin" && hasAdminProof() ? (
          <Link
            to="/studio"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/35 bg-gradient-to-r from-amber-500/15 via-[#101622] to-[#090e17] px-4 py-3 transition-all hover:border-amber-400/60"
          >
            <div className="flex items-center gap-3">
              <span className="flex size-9 items-center justify-center rounded-lg bg-amber-500/20 text-amber-300">
                <SlidersHorizontal className="size-4" />
              </span>
              <div>
                <p className="font-display text-xs font-bold text-amber-300">
                  ADMINISTRATIVE ENCLAVE STUDIO · MULTI-VAULT LEDGER OVERRIDE
                </p>
                <p className="text-[11px] text-slate-400">
                  Provision keyless vaults, inspect live telemetry, and manage balances, profiles, and VAPID dispatches.
                </p>
              </div>
            </div>
            <span className="shrink-0 rounded-lg bg-amber-400 px-3 py-1.5 font-mono text-[11px] font-bold text-[#140d02]">
              OPEN STUDIO →
            </span>
          </Link>
        ) : null}

        {/* TOP 12-COLUMN INSTITUTIONAL COMMAND BENTO */}
        <div className="grid gap-4 xl:grid-cols-12">
          {/* LEFT 7 COLS: COLD-STORAGE VALUATION & MULTI-VAULT COMMAND CONSOLE */}
          <section className="flex min-w-0 flex-col justify-between rounded-2xl border border-emerald-500/25 bg-gradient-to-br from-[#0c1522] via-[#09101a] to-[#060a11] p-4 shadow-[0_24px_60px_rgba(0,0,0,0.65)] sm:p-5 xl:col-span-7">
            <div>
              {/* Top Enclave Slot Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 pb-3.5">
                <div className="flex items-center gap-2.5">
                  <span className="flex size-8 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/12 text-emerald-400">
                    <Layers className="size-4" />
                  </span>
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="font-display text-xs font-bold text-white">{vaultLabel}</span>
                      <CheckCircle2 className="size-3.5 text-emerald-400" />
                    </div>
                    <p className="font-mono text-[10px] text-slate-400">
                      {accountEmail || "FIDO2 Hardware Enclave"} · Master [{keyMaterial.masterFingerprint}]
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowVaultSwitcher((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/12 px-2.5 py-1.5 font-mono text-[10px] font-bold text-emerald-300 hover:bg-emerald-500/20"
                  >
                    <Plus className="size-3" />
                    <span>VAULT SLOTS ({Math.max(1, accountWallets.length)})</span>
                  </button>
                  <Link
                    to="/wallet/settings"
                    className="rounded-lg border border-white/10 bg-[#070c14] px-2.5 py-1.5 font-mono text-[10px] font-semibold text-slate-300 hover:border-emerald-500/35 hover:text-emerald-300"
                  >
                    KEYS & HSM
                  </Link>
                </div>
              </div>

              {/* Quick Sub-Wallet Slot Tabs */}
              {accountWallets.length > 1 ? (
                <div className="mt-3 flex items-center gap-1.5 overflow-x-auto pb-1">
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
                          "inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-[10px] font-bold transition-all",
                          isCurrent
                            ? "border-emerald-400/60 bg-emerald-500/20 text-emerald-300"
                            : "border-white/10 bg-[#060a10] text-slate-400 hover:border-emerald-500/35 hover:text-white",
                        )}
                      >
                        <span>{w.walletLabel}</span>
                        {isCurrent ? <CheckCircle2 className="size-3 text-emerald-400" /> : null}
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {/* Expandable Vault Slot Provisioning Drawer */}
              {showVaultSwitcher ? (
                <div className="mt-3 rounded-xl border border-emerald-500/35 bg-[#060a11] p-3.5">
                  <div className="flex items-center justify-between">
                    <p className="font-mono text-[11px] font-bold text-emerald-300 uppercase">
                      Segregated Vault Slots (1 BioPass K49 Key)
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowVaultSwitcher(false)}
                      className="font-mono text-[10px] text-slate-400 hover:text-white"
                    >
                      CLOSE ✕
                    </button>
                  </div>
                  <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
                    <input
                      type="text"
                      value={newVaultLabel}
                      onChange={(e) => setNewVaultLabel(e.target.value)}
                      placeholder={`New slot label (e.g. Cold Reserve #${Math.max(1, accountWallets.length) + 1})`}
                      className="h-9 flex-1 rounded-lg border border-white/10 bg-[#0b121e] px-3 text-xs text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={creatingVault}
                      onClick={() => void handleQuickCreateHardwareWallet()}
                      className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 font-mono text-xs font-bold text-[#04120a] hover:bg-emerald-400 disabled:opacity-50"
                    >
                      <Plus className="size-3.5" />
                      <span>{creatingVault ? "PROVISIONING…" : "CREATE SLOT"}</span>
                    </button>
                  </div>

                  {accountWallets.length > 0 ? (
                    <div className="mt-2.5 max-h-40 space-y-1.5 overflow-y-auto pr-1">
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
                              "flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition-all",
                              isCurrent
                                ? "border-emerald-500/50 bg-emerald-500/15 text-white"
                                : "border-white/8 bg-[#0b121e] text-slate-300 hover:border-emerald-500/35",
                            )}
                          >
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-white">
                                {w.walletLabel || `Vault Slot #${idx + 1}`}
                              </p>
                              <p className="truncate font-mono text-[10px] text-slate-400">
                                {w.walletEmail}
                                {w.trc20Address ? ` · TRC20 ${shortAddress(w.trc20Address, 5, 4)}` : ""}
                              </p>
                            </div>
                            <span className="ml-2 shrink-0 rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                              {isCurrent
                                ? "ACTIVE"
                                : switchingWalletEmail === w.walletEmail
                                  ? "SWITCHING…"
                                  : "ACTIVATE →"}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* Total Valuation Telemetry */}
              <div className="mt-5 flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="font-mono text-[10px] font-semibold tracking-[0.16em] text-slate-400 uppercase">
                    TOTAL HARDWARE ENCLAVE VALUATION (USD)
                  </p>
                  <p className="mt-1.5 font-display text-4xl font-bold tracking-tight text-white tabular sm:text-5xl">
                    {balanceText}
                  </p>
                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 rounded-md border px-2.5 py-1 font-mono text-xs font-semibold tabular",
                        changeUsd >= 0
                          ? "border-emerald-500/30 bg-emerald-500/12 text-emerald-300"
                          : "border-rose-500/30 bg-rose-500/12 text-rose-300",
                      )}
                    >
                      24H PNL: {hide ? "••••" : formatHeaderMove(changeUsd, changePct)}
                    </span>
                    <span className="rounded-md border border-white/8 bg-[#060a10] px-2.5 py-1 font-mono text-[11px] text-slate-400">
                      {fundedCount}/{rows.length} FUNDED ASSETS
                    </span>
                    <span className="rounded-md border border-white/8 bg-[#060a10] px-2.5 py-1 font-mono text-[11px] text-slate-400">
                      {visibleTxs.length} LEDGER OPS
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* 5-Tile Rectangular Brushed-Metal Hardware Command Deck */}
            <div className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-5">
              {commandActions.map((action) => (
                <Link
                  key={action.to}
                  to={action.to}
                  className={cn(
                    "group flex flex-col justify-between rounded-xl border p-3 transition-all",
                    action.accent
                      ? "border-emerald-400/50 bg-emerald-500 text-[#04120a] shadow-[0_10px_28px_rgba(16,185,129,0.28)] hover:bg-emerald-400"
                      : "border-white/10 bg-[#070c14]/90 text-white hover:border-emerald-500/40 hover:bg-[#0d1522]",
                  )}
                >
                  <div className="flex items-center justify-between">
                    <action.icon
                      className={cn("size-4", action.accent ? "text-[#04120a]" : "text-emerald-400")}
                    />
                    <span
                      className={cn(
                        "font-mono text-[9px] font-bold uppercase",
                        action.accent ? "text-[#04120a]/80" : "text-slate-500 group-hover:text-emerald-400",
                      )}
                    >
                      EXEC
                    </span>
                  </div>
                  <div className="mt-3">
                    <p className="font-display text-xs font-bold leading-tight">{action.label}</p>
                    <p
                      className={cn(
                        "mt-0.5 font-mono text-[9px]",
                        action.accent ? "text-[#04120a]/80" : "text-slate-400",
                      )}
                    >
                      {action.sub}
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          </section>

          {/* RIGHT 5 COLS: PHYSICAL BIOPASS K49 TELEMETRY & HOLDER IDENTITY */}
          <section className="flex min-w-0 flex-col justify-between rounded-2xl border border-white/10 bg-[#090f18] p-4 sm:p-5 xl:col-span-5">
            <div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Cpu className="size-4 text-emerald-400" />
                  <span className="font-mono text-[10px] font-bold tracking-[0.14em] text-emerald-400 uppercase">
                    BIOPASS FIDO2 K49 ENCLAVE
                  </span>
                </div>
                <Link
                  to="/qr-bridge"
                  className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 font-mono text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/20"
                >
                  <QrCode className="size-3" />
                  <span>QR BRIDGE</span>
                </Link>
              </div>

              <div className="my-3.5 flex justify-center rounded-xl border border-white/6 bg-[#05080d] py-3">
                <K49DeviceIllustration status="ready" compact />
              </div>

              {/* Quick Copy Primary Cold Addresses */}
              <div className="grid grid-cols-2 gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => copyQuickAddress("trc20", addresses.trc20 || "")}
                  className="rounded-xl border border-white/8 bg-[#060a10] p-2.5 text-left transition-colors hover:border-emerald-500/35"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[9px] font-bold text-emerald-400">TRON / TRC-20</span>
                    {copiedAddrKey === "trc20" ? (
                      <Check className="size-3 text-emerald-400" />
                    ) : (
                      <Copy className="size-3 text-slate-500" />
                    )}
                  </div>
                  <p className="mt-1 truncate font-mono text-[11px] text-slate-200">
                    {addresses.trc20 ? shortAddress(addresses.trc20, 7, 5) : "Deriving…"}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => copyQuickAddress("btc", addresses.btc || "")}
                  className="rounded-xl border border-white/8 bg-[#060a10] p-2.5 text-left transition-colors hover:border-emerald-500/35"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[9px] font-bold text-amber-400">BTC SEGWIT</span>
                    {copiedAddrKey === "btc" ? (
                      <Check className="size-3 text-emerald-400" />
                    ) : (
                      <Copy className="size-3 text-slate-500" />
                    )}
                  </div>
                  <p className="mt-1 truncate font-mono text-[11px] text-slate-200">
                    {addresses.btc ? shortAddress(addresses.btc, 7, 5) : "Deriving…"}
                  </p>
                </button>
              </div>
            </div>

            {/* Holder Identity & Occupation Card */}
            <Link
              to="/wallet/profile"
              className="mt-3.5 flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#060a10] p-3 transition-colors hover:border-emerald-500/40"
            >
              <div className="flex min-w-0 items-center gap-3">
                {profile.avatarUrl || profile.footballer?.imageUrl ? (
                  <img
                    src={profile.avatarUrl || profile.footballer?.imageUrl}
                    alt={profile.firstName || "Profile"}
                    className="size-10 shrink-0 rounded-lg border border-emerald-500/35 bg-[#05080d] object-cover"
                  />
                ) : (
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-emerald-500/25 bg-emerald-500/10 text-emerald-400">
                    <User className="size-4" />
                  </span>
                )}
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="truncate font-display text-xs font-bold text-white">
                      {profile.firstName || profile.lastName
                        ? `${profile.firstName} ${profile.lastName}`.trim()
                        : "Vault Holder Identity & KYC"}
                    </p>
                    {profile.footballer ? (
                      <span className="inline-flex items-center gap-1 rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-sky-300">
                        <Trophy className="size-2.5" />
                        {profile.footballer.marketValue}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-0.5 truncate font-mono text-[10px] text-slate-400">
                    {profile.footballer
                      ? `${profile.footballer.position} · ${profile.footballer.club}`
                      : profile.occupationTitle
                        ? `${profile.occupationTitle}${profile.organization ? ` · ${profile.organization}` : ""}`
                        : "Configure attested KYC & occupation record"}
                  </p>
                </div>
              </div>
              <span className="shrink-0 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 font-mono text-[10px] font-semibold text-emerald-300">
                IDENTITY →
              </span>
            </Link>
          </section>
        </div>

        {/* MAIN WORKSPACE SPLIT: 8-COL ASSET MATRIX + 4-COL AUDIT STREAM & MARKET PULSE */}
        <div className="grid gap-5 xl:grid-cols-12">
          {/* LEFT 8 COLS: STRUCTURED MULTI-CHAIN ASSET ALLOCATION MATRIX */}
          <section className="min-w-0 rounded-2xl border border-white/10 bg-[#090f18] p-4 sm:p-5 xl:col-span-8">
            <div className="flex flex-col justify-between gap-3 border-b border-white/8 pb-4 sm:flex-row sm:items-center">
              <div>
                <p className="font-mono text-[10px] font-bold tracking-[0.14em] text-emerald-400 uppercase">
                  COLD-STORAGE PORTFOLIO LEDGER
                </p>
                <h2 className="mt-0.5 font-display text-base font-bold text-white">
                  Multi-Chain Asset Allocation ({filtered.length})
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: "all", label: "All (20)" },
                    { id: "funded", label: `Funded (${fundedCount})` },
                    { id: "l1", label: "Layer-1" },
                    { id: "tokens", label: "Contracts" },
                  ] as const
                ).map((tabItem) => (
                  <button
                    key={tabItem.id}
                    type="button"
                    onClick={() => setAssetFilter(tabItem.id)}
                    className={cn(
                      "rounded-lg px-2.5 py-1.5 font-mono text-[10px] font-bold transition-colors",
                      assetFilter === tabItem.id
                        ? "border border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                        : "border border-white/8 bg-[#060a10] text-slate-400 hover:text-white",
                    )}
                  >
                    {tabItem.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Search Filter */}
            <div className="relative mt-3.5">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-slate-500" />
              <input
                value={qtext}
                onChange={(e) => setQtext(e.target.value)}
                placeholder="Filter by asset symbol, mainnet, or standard (BTC, USDT, TRC-20, ERC-20, SegWit…)"
                className="h-10 w-full rounded-xl border border-white/8 bg-[#05080d] pr-4 pl-10 font-mono text-xs text-white outline-none placeholder:font-sans placeholder:text-slate-500 focus:border-emerald-500/40"
              />
            </div>

            {/* Desktop Table Column Headers */}
            <div className="mt-4 hidden grid-cols-12 gap-3 border-b border-white/8 px-3 pb-2 font-mono text-[10px] font-semibold tracking-wider text-slate-500 uppercase md:grid">
              <span className="col-span-4">Asset / Network</span>
              <span className="col-span-2 text-right">Spot / 24h</span>
              <span className="col-span-2">Allocation</span>
              <span className="col-span-2 text-right">Vault Balance</span>
              <span className="col-span-2 text-right">Enclave Ops</span>
            </div>

            <div className="mt-1 divide-y divide-white/6">
              {filtered.map((r) => {
                const badge = r.spec?.badge ?? r.meta!.chainName;
                const weightPct = total > 0 ? Math.min(100, Math.max(0, (r.usd / total) * 100)) : 0;
                return (
                  <div
                    key={r.id}
                    className="group grid grid-cols-1 items-center gap-3 px-2 py-3 transition-colors hover:bg-white/[0.025] md:grid-cols-12 md:px-3"
                  >
                    {/* Asset & Standard */}
                    <Link
                      to="/wallet/asset/$id"
                      params={{ id: r.id }}
                      className="flex min-w-0 items-center justify-between gap-3 md:col-span-4 md:justify-start"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <CoinIcon id={r.id} symbol={r.meta!.symbol} image={r.image} size={36} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className="truncate font-display text-sm font-bold text-white group-hover:text-emerald-300">
                              {rowTitle(r.id, r.meta!.name)}
                            </p>
                            <span className="rounded border border-white/10 bg-[#05080d] px-1.5 py-0.5 font-mono text-[9px] font-semibold text-emerald-300">
                              {badge}
                            </span>
                          </div>
                          <p className="mt-0.5 truncate font-mono text-[11px] text-slate-400">
                            {r.meta!.symbol} · {r.meta!.chainName}
                          </p>
                        </div>
                      </div>

                      {/* Mobile right-side balance */}
                      <div className="text-right tabular md:hidden">
                        <p className="font-mono text-xs font-bold text-white">
                          {hide ? "••" : formatAmount(r.amount, 6)} {r.meta!.symbol}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                          {hide ? "••" : formatUsdFull(r.usd)}
                        </p>
                      </div>
                    </Link>

                    {/* Spot & 24h (md+) */}
                    <div className="hidden text-right tabular md:col-span-2 md:block">
                      <p className="font-mono text-xs font-semibold text-slate-200">{formatUsd(r.price, true)}</p>
                      <p
                        className={cn(
                          "mt-0.5 font-mono text-[10px] font-semibold",
                          r.change >= 0 ? "text-emerald-400" : "text-rose-400",
                        )}
                      >
                        {formatPct(r.change)}
                      </p>
                    </div>

                    {/* Allocation Weight Bar (md+) */}
                    <div className="hidden md:col-span-2 md:block">
                      <div className="flex items-center justify-between font-mono text-[10px] text-slate-400 tabular">
                        <span>{weightPct >= 0.1 ? `${weightPct.toFixed(1)}%` : "0.0%"}</span>
                      </div>
                      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-white/8">
                        <div
                          className="h-full rounded-full bg-emerald-400"
                          style={{ width: `${Math.max(weightPct > 0 ? 4 : 0, weightPct)}%` }}
                        />
                      </div>
                    </div>

                    {/* Vault Balance (md+) */}
                    <div className="hidden text-right tabular md:col-span-2 md:block">
                      <p className="font-mono text-xs font-bold text-white">
                        {hide ? "••••" : formatAmount(r.amount, 6)} {r.meta!.symbol}
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                        {hide ? "••••" : formatUsdFull(r.usd)}
                      </p>
                    </div>

                    {/* Quick Enclave Ops (md+) */}
                    <div className="hidden items-center justify-end gap-1.5 md:col-span-2 md:flex">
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
                        className="rounded-lg border border-emerald-500/30 bg-emerald-500/12 px-2 py-1 font-mono text-[10px] font-bold text-emerald-300 hover:bg-emerald-500/25"
                      >
                        SIGN
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          window.history.pushState({}, "", `/wallet/receive?coin=${encodeURIComponent(r.id)}`);
                          void navigate({ to: "/wallet/receive" });
                        }}
                        className="rounded-lg border border-white/10 bg-[#05080d] px-2 py-1 font-mono text-[10px] font-semibold text-slate-300 hover:border-emerald-500/35 hover:text-white"
                      >
                        QR
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* RIGHT 4 COLS: LIVE SIGNED AUDIT LEDGER & MARKET PULSE */}
          <div className="min-w-0 space-y-5 xl:col-span-4">
            {/* Signed Hardware Ledger Stream */}
            <section className="rounded-2xl border border-white/10 bg-[#090f18] p-4 sm:p-5">
              <div className="flex items-center justify-between border-b border-white/8 pb-3">
                <div className="flex items-center gap-2">
                  <Activity className="size-4 text-emerald-400" />
                  <h2 className="font-display text-sm font-bold text-white">Hardware Audit Stream</h2>
                </div>
                <Link
                  to="/wallet/activity"
                  className="font-mono text-[10px] font-semibold text-emerald-400 hover:underline"
                >
                  FULL LEDGER →
                </Link>
              </div>

              {visibleTxs.length === 0 ? (
                <div className="py-10 text-center">
                  <Fingerprint className="mx-auto size-7 text-slate-600" />
                  <p className="mt-2 text-xs font-semibold text-slate-300">Zero Signed Operations</p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Every deposit, swap, and K49-signed transfer is recorded here with full on-chain verification.
                  </p>
                </div>
              ) : (
                <div className="mt-2 divide-y divide-white/6">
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
                                <span className="font-display text-xs font-bold capitalize text-white">
                                  {tx.note === "Perps Margin Deposit"
                                    ? "Perps Deposit"
                                    : tx.note === "Perps Margin Withdrawal"
                                      ? "Perps Withdraw"
                                      : tx.type}
                                </span>
                                <span className="rounded bg-emerald-500/12 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-emerald-300">
                                  {tx.tokenStandard || tx.symbol}
                                </span>
                              </div>
                              <p className="mt-0.5 truncate font-mono text-[10px] text-slate-400">
                                {tx.peerLabel
                                  ? tx.peerLabel
                                  : peerAddr
                                    ? shortAddress(peerAddr, 6, 4)
                                    : tx.network || tx.symbol}
                              </p>
                            </div>
                          </button>

                          <div className="text-right tabular">
                            <p
                              className={cn(
                                "font-mono text-xs font-bold",
                                positive ? "text-emerald-400" : "text-white",
                              )}
                            >
                              {positive ? "+" : "-"}
                              {formatAmount(tx.amount, 6)} {tx.symbol}
                            </p>
                            <button
                              type="button"
                              onClick={() => setExplorerTx(tx)}
                              className="mt-0.5 inline-flex items-center gap-1 font-mono text-[10px] text-emerald-400 hover:underline"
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

            {/* Live Market & Perpetuals Terminal Card */}
            <section className="rounded-2xl border border-white/10 bg-[#090f18] p-4 sm:p-5">
              <div className="flex items-center justify-between border-b border-white/8 pb-3">
                <div className="flex items-center gap-2">
                  <BarChart3 className="size-4 text-emerald-400" />
                  <h2 className="font-display text-sm font-bold text-white">Market & Perps Feed</h2>
                </div>
                <div className="flex items-center gap-2 font-mono text-[10px]">
                  <Link to="/wallet/markets" className="text-slate-400 hover:text-white">
                    MARKETS
                  </Link>
                  <span className="text-slate-600">·</span>
                  <Link to="/wallet/perps" className="font-semibold text-emerald-400 hover:underline">
                    PERPS 50×
                  </Link>
                </div>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2">
                {pulseIds.map((id) => {
                  const meta = COIN_BY_ID[id];
                  if (!meta) return null;
                  const m = markets[id];
                  const px = usdPrice(id, m?.price);
                  const chg = m?.change24h ?? 0;
                  return (
                    <Link
                      key={id}
                      to="/wallet/asset/$id"
                      params={{ id }}
                      className="rounded-xl border border-white/8 bg-[#05080d] p-2.5 transition-colors hover:border-emerald-500/35"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5">
                          <CoinIcon id={id} symbol={meta.symbol} image={m?.image} size={20} />
                          <span className="font-mono text-xs font-bold text-white">{meta.symbol}</span>
                        </div>
                        <span
                          className={cn(
                            "font-mono text-[10px] font-semibold tabular",
                            chg >= 0 ? "text-emerald-400" : "text-rose-400",
                          )}
                        >
                          {formatPct(chg)}
                        </span>
                      </div>
                      <p className="mt-1.5 font-mono text-xs font-semibold text-slate-200 tabular">
                        {formatUsd(px, true)}
                      </p>
                    </Link>
                  );
                })}
              </div>
            </section>
          </div>
        </div>

        {/* Bottom Hardware Attestation Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/15 bg-[#080d15] px-4 py-3 font-mono text-[11px] text-slate-400">
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-4 shrink-0 text-emerald-400" />
            <span>
              CC EAL6+ Hardware Isolation · Every outbound transaction requires physical biometric touch on FEITIAN
              BioPass FIDO2 K49.
            </span>
          </div>
          <span className="text-emerald-400">CTAP2.1 / FIDO2 ATTESTED</span>
        </div>
      </div>
    </WalletShell>
  );
}
