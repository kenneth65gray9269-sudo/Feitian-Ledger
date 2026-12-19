import type { ReactNode } from "react";
import { Link, useNavigate, useRouter, useRouterState } from "@tanstack/react-router";
import {
  Activity,
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  BarChart3,
  Cpu,
  CreditCard,
  Eye,
  EyeOff,
  Fingerprint,
  Infinity as InfinityIcon,
  LayoutGrid,
  LogOut,
  QrCode,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  User,
} from "lucide-react";
import { LogoMark } from "@/components/logo";
import { CoinIcon } from "@/components/coin-icon";
import { AlertScheduler } from "@/components/alert-scheduler";
import { SendSettler } from "@/components/send-settler";
import { useMarketMap } from "@/hooks/use-markets";
import { useCloud } from "@/lib/cloud-sync";
import { usdPrice } from "@/lib/coins";
import { formatAmount, formatUsdFull } from "@/lib/format";
import { useBroadcastBanner } from "@/lib/send-pipeline";
import { getActiveHardwareKey } from "@/lib/device-lock";
import { hasAdminProof } from "@/lib/admin-proof";
import { useWallet } from "@/lib/store";
import { cn } from "@/lib/utils";

export function WalletShell({
  children,
  title,
  home = false,
  chromeless = false,
}: {
  children: ReactNode;
  title?: string;
  home?: boolean;
  chromeless?: boolean;
}) {
  const logout = useWallet((s) => s.logout);
  const hide = useWallet((s) => s.hideBalances);
  const toggleHide = useWallet((s) => s.toggleHideBalances);
  const role = useWallet((s) => s.role);
  const profile = useWallet((s) => s.profile);
  const accountEmail = useWallet((s) => s.accountEmail);
  const cloudPhase = useCloud((s) => s.phase);
  const markets = useMarketMap();
  const navigate = useNavigate();
  const router = useRouter();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const isHome = path === "/wallet" || path === "/wallet/";
  const backTo = isHome ? "/" : "/wallet";
  const activeKey = getActiveHardwareKey();
  const broadcastBanner = useBroadcastBanner((s) => s.active);
  const dismissBroadcast = useBroadcastBanner((s) => s.dismiss);

  const btcPx = usdPrice("bitcoin", markets["bitcoin"]?.price);
  const ethPx = usdPrice("ethereum", markets["ethereum"]?.price);

  function goBack() {
    const idx = (window.history.state as { idx?: number } | null)?.idx;
    if (typeof idx === "number" && idx > 0) {
      router.history.back();
      return;
    }
    void navigate({ to: backTo });
  }

  const navGroups = [
    {
      heading: "VAULT OPERATIONS",
      items: [
        {
          to: "/wallet",
          icon: LayoutGrid,
          label: "Vault Command Deck",
          match: (p: string) => p === "/wallet" || p === "/wallet/",
        },
        {
          to: "/wallet/send",
          icon: ArrowUpRight,
          label: "Clear-Sign Transfer",
          match: (p: string) => p.startsWith("/wallet/send"),
        },
        {
          to: "/wallet/receive",
          icon: ArrowDownLeft,
          label: "Cold Receive & QR",
          match: (p: string) => p.startsWith("/wallet/receive"),
        },
        {
          to: "/wallet/swap",
          icon: RefreshCw,
          label: "Atomic DEX Swap",
          match: (p: string) => p.startsWith("/wallet/swap"),
        },
        {
          to: "/wallet/buy",
          icon: CreditCard,
          label: "Fiat On-Ramp",
          match: (p: string) => p.startsWith("/wallet/buy"),
        },
      ],
    },
    {
      heading: "MARKETS & DERIVATIVES",
      items: [
        {
          to: "/wallet/markets",
          icon: BarChart3,
          label: "Market Intelligence",
          match: (p: string) => p.startsWith("/wallet/markets"),
        },
        {
          to: "/wallet/perps",
          icon: InfinityIcon,
          label: "Perpetuals Desk",
          match: (p: string) => p.startsWith("/wallet/perps"),
        },
      ],
    },
    {
      heading: "AUDIT & ENCLAVE",
      items: [
        {
          to: "/wallet/activity",
          icon: Activity,
          label: "On-Chain Audit Log",
          match: (p: string) => p.startsWith("/wallet/activity"),
        },
        {
          to: "/qr-bridge",
          icon: QrCode,
          label: "Web3 QR Bridge",
          match: (p: string) => p.startsWith("/qr-bridge"),
        },
        {
          to: "/wallet/profile",
          icon: User,
          label: "Holder Identity & KYC",
          match: (p: string) => p.startsWith("/wallet/profile"),
        },
        {
          to: "/wallet/settings",
          icon: Fingerprint,
          label: "K49 Enclave & Keys",
          match: (p: string) => p.startsWith("/wallet/settings"),
        },
      ],
    },
  ];

  const mobileDock = [
    { to: "/wallet", icon: LayoutGrid, label: "Vault", match: (p: string) => p === "/wallet" || p === "/wallet/" },
    { to: "/wallet/send", icon: ArrowUpRight, label: "Sign", match: (p: string) => p.startsWith("/wallet/send") },
    { to: "/wallet/receive", icon: ArrowDownLeft, label: "Receive", match: (p: string) => p.startsWith("/wallet/receive") },
    { to: "/wallet/markets", icon: BarChart3, label: "Markets", match: (p: string) => p.startsWith("/wallet/markets") },
    { to: "/wallet/perps", icon: InfinityIcon, label: "Perps", match: (p: string) => p.startsWith("/wallet/perps") },
    { to: "/wallet/activity", icon: Activity, label: "Ledger", match: (p: string) => p.startsWith("/wallet/activity") },
    { to: "/wallet/settings", icon: Fingerprint, label: "K49", match: (p: string) => p.startsWith("/wallet/settings") },
  ];

  return (
    <div className="hardware-grid min-h-dvh bg-[#05080d] text-foreground">
      <AlertScheduler />
      <SendSettler />

      {broadcastBanner ? (
        <div className="pointer-events-none fixed inset-x-0 top-3 z-50 flex justify-center px-4">
          <button
            type="button"
            onClick={dismissBroadcast}
            className="pointer-events-auto flex items-center gap-3 rounded-xl border border-emerald-500/40 bg-[#09121d]/95 px-4 py-3 text-left text-white shadow-[0_20px_50px_rgba(0,0,0,0.85)] backdrop-blur-md transition-all"
          >
            <CoinIcon id={broadcastBanner.coinId} symbol={broadcastBanner.symbol} size={28} />
            <div>
              <p className="font-display text-sm font-semibold leading-tight text-white">
                {broadcastBanner.direction === "received" ? "Vault Deposit +" : "K49 Signed -"}
                {formatAmount(broadcastBanner.amount, 8)} {broadcastBanner.symbol}
              </p>
              <p className="font-mono text-[10px] text-emerald-400">
                {broadcastBanner.direction === "received"
                  ? "On-Chain Settlement Confirmed in Hardware Vault"
                  : "Attested by FEITIAN BioPass FIDO2 K49 · Confirmed"}
              </p>
            </div>
          </button>
        </div>
      ) : null}

      {chromeless ? (
        <div className="min-h-dvh">{children}</div>
      ) : (
        <div className="mx-auto flex min-h-dvh w-full max-w-[1440px]">
          {/* LEFT ENTERPRISE HARDWARE WORKSTATION RAIL (Desktop lg+) */}
          <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-emerald-500/15 bg-[#070b12]/95 lg:flex">
            <div className="flex h-16 items-center gap-3 border-b border-white/8 px-5">
              <Link to="/wallet" className="flex items-center gap-3">
                <LogoMark size={30} />
                <div>
                  <p className="font-display text-xs font-bold tracking-[0.14em] text-white uppercase">
                    FEITIAN LEDGER
                  </p>
                  <p className="font-mono text-[10px] text-emerald-400">HSM WORKSTATION v4.9</p>
                </div>
              </Link>
            </div>

            {/* Embedded BioPass K49 Hardware Status Module */}
            <div className="mx-3.5 mt-3.5 rounded-xl border border-emerald-500/25 bg-gradient-to-b from-[#0d1724] to-[#080d15] p-3">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold text-emerald-400">
                  <span className="size-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  ENCLAVE ACTIVE
                </span>
                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-emerald-300">
                  CTAP2.1
                </span>
              </div>
              <p className="mt-1.5 truncate font-display text-xs font-bold text-white">
                {activeKey?.keyLabel || "FEITIAN BioPass K49"}
              </p>
              <div className="mt-2 flex items-center justify-between border-t border-white/8 pt-2 font-mono text-[10px] text-muted">
                <span>USB-C / NFC</span>
                <span>SIG #{activeKey?.signCount ?? 0}</span>
              </div>
            </div>

            {/* Categorized Command Navigation */}
            <nav className="flex-1 space-y-4 overflow-y-auto px-3 py-4">
              {navGroups.map((group) => (
                <div key={group.heading}>
                  <p className="mb-1.5 px-2.5 font-mono text-[9px] font-bold tracking-[0.16em] text-slate-500 uppercase">
                    {group.heading}
                  </p>
                  <div className="space-y-0.5">
                    {group.items.map((item) => {
                      const active = item.match(path);
                      return (
                        <Link
                          key={item.to}
                          to={item.to}
                          className={cn(
                            "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-semibold transition-all",
                            active
                              ? "border border-emerald-500/35 bg-emerald-500/14 text-emerald-300 shadow-[inset_2px_0_0_#10b981]"
                              : "border border-transparent text-slate-400 hover:bg-white/[0.04] hover:text-white",
                          )}
                        >
                          <item.icon className={cn("size-4 shrink-0", active ? "text-emerald-400" : "text-slate-500")} />
                          <span className="truncate">{item.label}</span>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ))}

              {role === "admin" && hasAdminProof() ? (
                <div>
                  <p className="mb-1.5 px-2.5 font-mono text-[9px] font-bold tracking-[0.16em] text-amber-400/80 uppercase">
                    ADMINISTRATION
                  </p>
                  <Link
                    to="/studio"
                    className="flex items-center gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-xs font-semibold text-amber-300 hover:bg-amber-500/20"
                  >
                    <SlidersHorizontal className="size-4 shrink-0" />
                    <span>Control Studio</span>
                  </Link>
                </div>
              ) : null}
            </nav>

            {/* Enclave Isolation Footer */}
            <div className="border-t border-white/8 p-3.5">
              <div className="flex items-center justify-between gap-2 rounded-lg border border-white/6 bg-[#05080d] px-3 py-2">
                <div className="flex min-w-0 items-center gap-2">
                  <Cpu className="size-3.5 shrink-0 text-emerald-400" />
                  <span className="truncate font-mono text-[10px] text-slate-400">
                    {accountEmail || "CC EAL6+ Secure Element"}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    logout();
                    void navigate({ to: "/login" });
                  }}
                  title="Lock & Disconnect Key"
                  className="text-slate-400 hover:text-rose-400"
                >
                  <LogOut className="size-3.5" />
                </button>
              </div>
            </div>
          </aside>

          {/* MAIN WORKSTATION DECK */}
          <div className="flex min-w-0 flex-1 flex-col pb-20 lg:pb-8">
            {/* Top Hardware Telemetry Header Bar */}
            <header className="sticky top-[var(--safe-top)] z-20 flex h-16 items-center justify-between gap-3 border-b border-white/8 bg-[#060a10]/95 px-4 backdrop-blur-md lg:px-7">
              <div className="flex min-w-0 items-center gap-3">
                {!home ? (
                  <button
                    type="button"
                    onClick={goBack}
                    className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-[#0c131f] text-foreground hover:border-emerald-500/40"
                    aria-label="Back"
                  >
                    <ArrowLeft className="size-4" />
                  </button>
                ) : (
                  <Link to="/wallet" className="flex items-center gap-2 lg:hidden">
                    <LogoMark size={28} />
                  </Link>
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="hidden font-mono text-[10px] font-semibold tracking-wider text-slate-500 uppercase sm:inline">
                      ENCLAVE //
                    </span>
                    <h1 className="truncate font-display text-sm font-bold tracking-tight text-white sm:text-base">
                      {title || "VAULT COMMAND DECK"}
                    </h1>
                  </div>
                  <p className="truncate font-mono text-[10px] text-emerald-400">
                    {activeKey?.keyLabel || "BioPass FIDO2 K49"} · FIDO2 Hardware Isolation
                  </p>
                </div>
              </div>

              {/* Center/Right Live Network & Sync Telemetry */}
              <div className="flex items-center gap-2">
                <div className="hidden items-center gap-2 rounded-lg border border-white/8 bg-[#0b111b] px-3 py-1.5 font-mono text-[11px] xl:flex">
                  <span className="text-slate-400">BTC</span>
                  <span className="font-semibold text-white tabular">{formatUsdFull(btcPx)}</span>
                  <span className="text-slate-600">|</span>
                  <span className="text-slate-400">ETH</span>
                  <span className="font-semibold text-white tabular">{formatUsdFull(ethPx)}</span>
                </div>

                <span
                  className={cn(
                    "hidden items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-[10px] font-semibold sm:inline-flex",
                    cloudPhase === "local"
                      ? "border-amber-500/30 bg-amber-500/10 text-amber-300"
                      : "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
                  )}
                >
                  <ShieldCheck className="size-3.5" />
                  <span>{cloudPhase === "local" ? "LOCAL CACHE" : "LEDGER SYNCED"}</span>
                </span>

                {role === "admin" && hasAdminProof() ? (
                  <Link
                    to="/studio"
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1.5 font-mono text-[10px] font-bold text-amber-300 hover:bg-amber-500/25 lg:hidden"
                  >
                    <SlidersHorizontal className="size-3" />
                    <span>Studio</span>
                  </Link>
                ) : null}

                <Link
                  to="/qr-bridge"
                  title="Web3 QR Desktop Bridge"
                  className="inline-flex size-9 items-center justify-center rounded-lg border border-white/10 bg-[#0c131f] text-slate-300 hover:border-emerald-500/40 hover:text-emerald-300"
                >
                  <QrCode className="size-4" />
                </Link>

                <button
                  type="button"
                  onClick={toggleHide}
                  className="inline-flex size-9 items-center justify-center rounded-lg border border-white/10 bg-[#0c131f] text-slate-300 hover:border-emerald-500/40 hover:text-white"
                  aria-label={hide ? "Show balances" : "Hide balances"}
                >
                  {hide ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
                </button>

                <Link
                  to="/wallet/profile"
                  title="Holder Identity & Occupation"
                  className="inline-flex size-9 items-center justify-center overflow-hidden rounded-lg border border-emerald-500/30 bg-[#0c131f] text-emerald-300 hover:border-emerald-400"
                >
                  {profile.avatarUrl || profile.footballer?.imageUrl ? (
                    <img
                      src={profile.avatarUrl || profile.footballer?.imageUrl}
                      alt="Profile"
                      className="size-full object-cover"
                    />
                  ) : (
                    <User className="size-4" />
                  )}
                </Link>

                <button
                  type="button"
                  onClick={() => {
                    logout();
                    void navigate({ to: "/login" });
                  }}
                  title="Disconnect Security Key"
                  className="inline-flex size-9 items-center justify-center rounded-lg border border-white/10 bg-[#0c131f] text-slate-400 hover:border-rose-500/40 hover:text-rose-400 lg:hidden"
                >
                  <LogOut className="size-4" />
                </button>
              </div>
            </header>

            <main className="mx-auto w-full max-w-[1220px] flex-1">{children}</main>
          </div>

          {/* MOBILE / TABLET HARDWARE COMMAND BAR (Hidden on lg+ desktop workstation) */}
          <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-emerald-500/20 bg-[#060a10]/95 px-1.5 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur-xl lg:hidden">
            <div className="mx-auto grid max-w-xl grid-cols-7 gap-1">
              {mobileDock.map((item) => {
                const active = item.match(path);
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    className={cn(
                      "flex flex-col items-center justify-center gap-0.5 rounded-lg py-1.5 font-mono text-[9px] font-semibold transition-colors",
                      active
                        ? "border border-emerald-500/35 bg-emerald-500/15 text-emerald-300"
                        : "text-slate-400 hover:text-white",
                    )}
                  >
                    <item.icon className="size-3.5" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </nav>
        </div>
      )}
    </div>
  );
}

export { WalletShell as default };
