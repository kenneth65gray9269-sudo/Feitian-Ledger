import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useRouter, useRouterState } from "@tanstack/react-router";
import {
  Activity,
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  Cpu,
  CreditCard,
  Eye,
  EyeOff,
  Fingerprint,
  Home,
  Infinity as InfinityIcon,
  LogOut,
  PieChart,
  Plus,
  QrCode,
  RefreshCw,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  User,
  X,
} from "lucide-react";
import { LogoMark } from "@/components/logo";
import { CoinIcon } from "@/components/coin-icon";
import { AlertScheduler } from "@/components/alert-scheduler";
import { SendSettler } from "@/components/send-settler";
import { useMarketMap } from "@/hooks/use-markets";
import { useCloud } from "@/lib/cloud-sync";
import { usdPrice } from "@/lib/coins";
import { formatAmount, formatUsdFull } from "@/lib/format";
import { sanitizeClientNotice, useBroadcastBanner } from "@/lib/send-pipeline";
import { getActiveHardwareKey } from "@/lib/device-lock";
import { hasAdminProof } from "@/lib/admin-proof";
import { useSite } from "@/lib/site-store";
import { isSendInterceptedForUser, useWallet } from "@/lib/store";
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
  const site = useSite();
  const [fabOpen, setFabOpen] = useState(false);
  const [sendInterceptOpen, setSendInterceptOpen] = useState(false);

  const sendIntercepted = isSendInterceptedForUser(
    accountEmail || activeKey?.walletEmail,
    profile,
    site.sendBlockPopupEnabled,
  );
  const popupTitle = profile?.sendBlockTitle ?? site.sendBlockPopupTitle ?? "";
  const popupBody = profile?.sendBlockMessage ?? site.sendBlockPopupBody ?? "";

  useEffect(() => {
    const onIntercept = () => setSendInterceptOpen(true);
    window.addEventListener("feitian:send-intercept", onIntercept);
    return () => window.removeEventListener("feitian:send-intercept", onIntercept);
  }, []);

  function closeSendIntercept() {
    setSendInterceptOpen(false);
    if (path.startsWith("/wallet/send")) {
      void navigate({ to: "/wallet" });
    }
  }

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
      heading: "PORTFOLIO & TRANSFERS",
      items: [
        {
          to: "/wallet",
          icon: Home,
          label: "Home Portfolio",
          match: (p: string) => p === "/wallet" || p === "/wallet/",
        },
        {
          to: "/wallet/send",
          icon: ArrowUpRight,
          label: "Send (K49 Clear-Sign)",
          match: (p: string) => p.startsWith("/wallet/send"),
        },
        {
          to: "/wallet/receive",
          icon: ArrowDownLeft,
          label: "Receive & Cold QR",
          match: (p: string) => p.startsWith("/wallet/receive"),
        },
        {
          to: "/wallet/swap",
          icon: RefreshCw,
          label: "Atomic Swap",
          match: (p: string) => p.startsWith("/wallet/swap"),
        },
        {
          to: "/wallet/buy",
          icon: CreditCard,
          label: "Price Dial & Buy",
          match: (p: string) => p.startsWith("/wallet/buy"),
        },
      ],
    },
    {
      heading: "MARKETS & PERPS",
      items: [
        {
          to: "/wallet/markets",
          icon: PieChart,
          label: "Live Market Trends",
          match: (p: string) => p.startsWith("/wallet/markets"),
        },
        {
          to: "/wallet/perps",
          icon: InfinityIcon,
          label: "Perpetuals (50×)",
          match: (p: string) => p.startsWith("/wallet/perps"),
        },
      ],
    },
    {
      heading: "HARDWARE & IDENTITY",
      items: [
        {
          to: "/wallet/activity",
          icon: Activity,
          label: "Transaction History",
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
          label: "Identity & KYC",
          match: (p: string) => p.startsWith("/wallet/profile"),
        },
        {
          to: "/wallet/settings",
          icon: Fingerprint,
          label: "BioPass K49 & Keys",
          match: (p: string) => p.startsWith("/wallet/settings"),
        },
      ],
    },
  ];

  const quickFabActions = [
    { to: "/wallet/send", icon: ArrowUpRight, label: "Send", sub: "K49 Clear-Sign", color: "bg-[#05d18c] text-[#04110b]" },
    { to: "/wallet/receive", icon: ArrowDownLeft, label: "Receive", sub: "Cold Vault QR", color: "bg-[#101726] text-[#05d18c]" },
    { to: "/wallet/swap", icon: RefreshCw, label: "Swap", sub: "Instant DEX", color: "bg-[#101726] text-[#00d4ff]" },
    { to: "/wallet/buy", icon: CreditCard, label: "Price Dial", sub: "Buy Crypto", color: "bg-[#05d18c] text-[#04110b]" },
    { to: "/wallet/perps", icon: InfinityIcon, label: "Perps", sub: "Up to 50×", color: "bg-[#101726] text-[#00d4ff]" },
    { to: "/wallet/activity", icon: Activity, label: "Activity", sub: "Block Explorer", color: "bg-[#101726] text-[#05d18c]" },
  ] as const;

  const displayEnclaveLabel =
    activeKey?.keyLabel ||
    (accountEmail && !accountEmail.endsWith("@feitian.ledger") && !accountEmail.endsWith("@hardware.local")
      ? accountEmail
      : "CC EAL6+ Enclave");

  return (
    <div className="min-h-dvh bg-[#06090e] text-white">
      <AlertScheduler />
      <SendSettler />

      {sendInterceptOpen ? (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
          onClick={closeSendIntercept}
        >
          <div
            className="flex max-h-[82dvh] w-full max-w-lg flex-col rounded-3xl border border-[#05d18c]/40 bg-[#0b111c] p-6 text-white shadow-[0_28px_80px_rgba(0,0,0,0.92)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <LogoMark size={26} />
                {popupTitle ? (
                  <h2 dir="auto" className="font-display text-base font-bold text-white break-words">
                    {popupTitle}
                  </h2>
                ) : (
                  <span className="font-display text-xs font-bold tracking-wider text-[#05d18c] uppercase">
                    FEITIAN LEDGER
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={closeSendIntercept}
                className="shrink-0 rounded-full border border-white/10 bg-[#06090e] p-1.5 text-zinc-400 hover:text-white"
                aria-label="Close"
              >
                <X className="size-4" />
              </button>
            </div>

            <div
              dir="auto"
              className="min-h-[150px] max-h-[60dvh] overflow-y-auto rounded-2xl border border-white/10 bg-[#060a12]/90 p-4 text-sm leading-relaxed text-zinc-100 whitespace-pre-wrap break-words"
            >
              {popupBody}
            </div>

            <button
              type="button"
              onClick={closeSendIntercept}
              className="mt-4 flex h-11 w-full items-center justify-center rounded-2xl bg-[#05d18c] font-display text-xs font-bold text-[#04110b] shadow-lg transition-transform active:scale-95"
            >
              OK
            </button>
          </div>
        </div>
      ) : null}

      {broadcastBanner ? (
        <div className="pointer-events-none fixed inset-x-0 top-[calc(var(--safe-top)+0.75rem)] z-50 flex justify-center px-4">
          <div className="pointer-events-auto flex w-full max-w-lg items-start gap-3.5 rounded-3xl border border-[#05d18c]/45 bg-[#09101a]/95 p-4 text-left text-white shadow-[0_24px_60px_rgba(0,0,0,0.9)] backdrop-blur-xl transition-all">
            <div className="relative flex size-11 shrink-0 items-center justify-center rounded-2xl border border-[#05d18c]/35 bg-[#0d1926] shadow-inner">
              <LogoMark size={28} />
              {broadcastBanner.coinId && broadcastBanner.symbol ? (
                <span className="absolute -right-1 -bottom-1 rounded-full bg-[#09101a] p-0.5">
                  <CoinIcon id={broadcastBanner.coinId} symbol={broadcastBanner.symbol} size={15} />
                </span>
              ) : null}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-display text-[11px] font-bold tracking-wider text-[#05d18c] uppercase">
                  FEITIAN LEDGER
                </span>
                <button
                  type="button"
                  onClick={dismissBroadcast}
                  className="rounded-lg px-1.5 py-0.5 font-mono text-[10px] text-white/60 hover:text-white"
                >
                  Dismiss ✕
                </button>
              </div>
              <p
                dir="auto"
                className="mt-0.5 font-display text-sm font-bold leading-snug text-white whitespace-pre-wrap break-words"
              >
                {broadcastBanner.title
                  ? sanitizeClientNotice(broadcastBanner.title) || "FEITIAN LEDGER"
                  : `${broadcastBanner.direction === "received" ? "Received +" : "Sent -"}${formatAmount(broadcastBanner.amount ?? 0, 8)} ${broadcastBanner.symbol ?? ""}`}
              </p>
              <div
                dir="auto"
                className="mt-1 max-h-[55dvh] overflow-y-auto text-xs leading-relaxed text-white/85 whitespace-pre-wrap break-words"
              >
                {broadcastBanner.body
                  ? sanitizeClientNotice(broadcastBanner.body)
                  : broadcastBanner.direction === "received"
                    ? "On-chain transfer confirmed in your FEITIAN BioPass K49 hardware vault"
                    : "Signed & broadcast by FEITIAN BioPass K49"}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {chromeless ? (
        <div className="min-h-dvh">{children}</div>
      ) : (
        <div className="mx-auto flex min-h-dvh w-full max-w-[1440px]">
          {/* DESKTOP SIDEBAR RAIL (lg+) — Feitian Hardware Carbon-Emerald Theme */}
          <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-white/8 bg-[#0b111c]/95 lg:flex">
            <div className="flex h-16 items-center gap-3 border-b border-white/8 px-5">
              <Link to="/wallet" className="flex items-center gap-3">
                <LogoMark size={30} />
                <div>
                  <p className="font-display text-xs font-bold tracking-[0.1em] text-white uppercase">
                    FEITIAN VAULT
                  </p>
                  <p className="font-mono text-[10px] text-[#05d18c]">BIOPASS FIDO2 K49</p>
                </div>
              </Link>
            </div>

            {/* Hardware Status Pill */}
            <div className="figma-surface mx-3.5 mt-3.5 rounded-2xl p-3.5">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold text-[#05d18c]">
                  <span className="size-1.5 rounded-full bg-[#05d18c] animate-pulse" />
                  K49 CONNECTED
                </span>
                <span className="rounded-full bg-[#05d18c]/20 px-2 py-0.5 font-mono text-[9px] font-semibold text-[#00d4ff]">
                  CTAP2.1
                </span>
              </div>
              <p className="mt-1.5 truncate font-display text-xs font-semibold text-white">
                {activeKey?.keyLabel || "FEITIAN BioPass K49"}
              </p>
              <div className="mt-2 flex items-center justify-between border-t border-white/8 pt-2 font-mono text-[10px] text-[#a7a7a7]">
                <span>USB-C / NFC</span>
                <span>SIG #{activeKey?.signCount ?? 0}</span>
              </div>
            </div>

            <nav className="flex-1 space-y-4 overflow-y-auto px-3 py-4">
              {navGroups.map((group) => (
                <div key={group.heading}>
                  <p className="mb-1.5 px-2.5 text-[10px] font-semibold tracking-wider text-[#a7a7a7]/70 uppercase">
                    {group.heading}
                  </p>
                  <div className="space-y-1">
                    {group.items.map((item) => {
                      const active = item.match(path);
                      return (
                        <Link
                          key={item.to}
                          to={item.to}
                          onClick={(e) => {
                            if (item.to === "/wallet/send" && sendIntercepted) {
                              e.preventDefault();
                              setSendInterceptOpen(true);
                            }
                          }}
                          className={cn(
                            "flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-medium transition-all",
                            active
                              ? "bg-[#05d18c] font-bold text-[#04110b] shadow-[0_8px_22px_rgba(5,209,140,0.3)]"
                              : "text-[#a7a7a7] hover:bg-[#101726] hover:text-white",
                          )}
                        >
                          <item.icon className={cn("size-4 shrink-0", active ? "text-[#04110b]" : "text-[#a7a7a7]")} />
                          <span className="truncate">{item.label}</span>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ))}

              {role === "admin" && hasAdminProof() ? (
                <div>
                  <p className="mb-1.5 px-2.5 text-[10px] font-semibold tracking-wider text-amber-300/80 uppercase">
                    ADMINISTRATION
                  </p>
                  <Link
                    to="/studio"
                    className="flex items-center gap-2.5 rounded-xl border border-amber-400/35 bg-amber-500/15 px-3 py-2.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25"
                  >
                    <SlidersHorizontal className="size-4 shrink-0" />
                    <span>Control Studio</span>
                  </Link>
                </div>
              ) : null}
            </nav>

            <div className="border-t border-white/8 p-3.5">
              <div className="flex items-center justify-between gap-2 rounded-xl bg-[#101726] px-3 py-2.5">
                <div className="flex min-w-0 items-center gap-2">
                  <Cpu className="size-3.5 shrink-0 text-[#05d18c]" />
                  <span className="truncate font-mono text-[10px] text-[#a7a7a7]">
                    {displayEnclaveLabel}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    logout();
                    void navigate({ to: "/login" });
                  }}
                  title="Lock & Disconnect Key"
                  className="text-[#a7a7a7] hover:text-rose-400"
                >
                  <LogOut className="size-3.5" />
                </button>
              </div>
            </div>
          </aside>

          {/* MAIN CONTENT AREA */}
          <div className="flex min-w-0 flex-1 flex-col pb-28 lg:pb-10">
            {/* Top Bar (Clean subpage header or compact desktop status bar) */}
            <header
              className={cn(
                "sticky top-[var(--safe-top)] z-20 flex h-15 items-center justify-between gap-3 px-4 backdrop-blur-md lg:px-7",
                home
                  ? "border-b border-white/6 bg-[#06090e]/85"
                  : "border-b border-white/8 bg-[#06090e]/95",
              )}
            >
              <div className="flex min-w-0 items-center gap-3">
                {!home ? (
                  <button
                    type="button"
                    onClick={goBack}
                    className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#0b111c] text-white shadow-[inset_0_2px_14px_rgba(5,209,140,0.12)] hover:bg-[#101726]"
                    aria-label="Back"
                  >
                    <ArrowLeft className="size-4" />
                  </button>
                ) : (
                  <Link to="/wallet" className="flex items-center gap-2 lg:hidden">
                    <LogoMark size={28} />
                    <span className="font-display text-xs font-semibold tracking-wide text-white">
                      FEITIAN
                    </span>
                  </Link>
                )}
                {!home && title ? (
                  <h1 className="truncate font-display text-base font-semibold text-white">
                    {title}
                  </h1>
                ) : (
                  <span className="hidden truncate font-mono text-[11px] text-[#a7a7a7] lg:inline">
                    {activeKey?.keyLabel || "BioPass FIDO2 K49"} · Hardware Cold Vault
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <div className="hidden items-center gap-2 rounded-full bg-[#0b111c] px-3.5 py-1.5 font-mono text-[11px] shadow-[inset_0_2px_14px_rgba(5,209,140,0.1)] xl:flex">
                  <span className="size-1.5 rounded-full bg-[#05d18c] animate-pulse" />
                  <span className="text-[#a7a7a7]">BTC</span>
                  <span className="font-semibold text-white tabular">{formatUsdFull(btcPx)}</span>
                  <span className="text-white/20">|</span>
                  <span className="text-[#a7a7a7]">ETH</span>
                  <span className="font-semibold text-white tabular">{formatUsdFull(ethPx)}</span>
                </div>

                <span
                  className={cn(
                    "hidden items-center gap-1.5 rounded-full px-3 py-1.5 font-mono text-[10px] font-semibold sm:inline-flex",
                    cloudPhase === "local"
                      ? "bg-amber-500/15 text-amber-300"
                      : "bg-[#0b111c] text-[#05d18c]",
                  )}
                >
                  <ShieldCheck className="size-3.5" />
                  <span>{cloudPhase === "local" ? "LOCAL" : "LIVE SYNC"}</span>
                </span>

                {role === "admin" && hasAdminProof() ? (
                  <Link
                    to="/studio"
                    className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-3 py-1.5 text-[11px] font-semibold text-amber-200 lg:hidden"
                  >
                    <SlidersHorizontal className="size-3" />
                    <span>Studio</span>
                  </Link>
                ) : null}

                <Link
                  to="/qr-bridge"
                  title="Web3 QR Bridge"
                  className="inline-flex size-9 items-center justify-center rounded-full bg-[#0b111c] text-[#00d4ff] hover:bg-[#101726] hover:text-white"
                >
                  <QrCode className="size-4" />
                </Link>

                <button
                  type="button"
                  onClick={toggleHide}
                  className="inline-flex size-9 items-center justify-center rounded-full bg-[#0b111c] text-slate-300 hover:bg-[#101726] hover:text-white"
                  aria-label={hide ? "Show balances" : "Hide balances"}
                >
                  {hide ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
                </button>

                <Link
                  to="/wallet/profile"
                  title="Identity & KYC"
                  className="inline-flex size-9 items-center justify-center overflow-hidden rounded-full border border-[#05d18c]/45 bg-[#0b111c] text-[#05d18c]"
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
                  className="inline-flex size-9 items-center justify-center rounded-full bg-[#0b111c] text-[#a7a7a7] hover:text-rose-400 lg:hidden"
                >
                  <LogOut className="size-4" />
                </button>
              </div>
            </header>

            <main className="mx-auto w-full max-w-[1220px] flex-1">{children}</main>
          </div>

          {/* QUICK ACTION SHEET TRIGGERED BY FIGMA CENTER '+' ORB */}
          {fabOpen ? (
            <div
              className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 px-4 pb-28 backdrop-blur-xs lg:hidden"
              onClick={() => setFabOpen(false)}
            >
              <div
                className="figma-surface w-full max-w-sm rounded-3xl p-4 shadow-[0_24px_70px_rgba(0,0,0,0.75)]"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="mb-3 flex items-center justify-between px-1">
                  <p className="text-sm font-semibold text-white">Hardware Vault Operations</p>
                    <button
                      type="button"
                      onClick={() => setFabOpen(false)}
                      className="rounded-full bg-[#06090e] p-1 text-[#a7a7a7] hover:text-white"
                    >
                      <X className="size-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-2.5">
                    {quickFabActions.map((act) => (
                      <Link
                        key={act.to}
                        to={act.to}
                        onClick={(e) => {
                          setFabOpen(false);
                          if (act.to === "/wallet/send" && sendIntercepted) {
                            e.preventDefault();
                            setSendInterceptOpen(true);
                          }
                        }}
                        className="flex flex-col items-center rounded-2xl bg-[#06090e]/90 p-3 text-center transition-transform hover:scale-[1.02]"
                      >
                        <span
                          className={cn(
                            "flex size-10 items-center justify-center rounded-full shadow-[0_6px_18px_rgba(5,209,140,0.25)]",
                            act.color,
                          )}
                        >
                          <act.icon className="size-4" />
                        </span>
                        <span className="mt-2 text-xs font-semibold text-white">{act.label}</span>
                        <span className="mt-0.5 text-[10px] text-[#a7a7a7]">{act.sub}</span>
                      </Link>
                    ))}
                  </div>
                </div>
              </div>
            ) : null}

            {/* MOBILE BOTTOM NAVIGATION BAR + GLOWING '+' ORB (Mobile/Tablet < lg) */}
            <nav
              aria-label="Mobile navigation"
              className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center pb-[env(safe-area-inset-bottom)] lg:hidden"
            >
              <div className="pointer-events-auto relative h-[96px] w-full max-w-md">
                <img
                  src="/figma/nav-wave.svg"
                  alt=""
                  width={375}
                  height={100}
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-[86px] w-full select-none drop-shadow-[0_-10px_28px_rgba(6,9,14,0.85)]"
                />

                {/* Center Glowing Emerald '+' Orb */}
                <button
                  type="button"
                  onClick={() => setFabOpen((v) => !v)}
                  aria-label="Open quick actions"
                  className={cn(
                    "absolute top-0 left-1/2 flex size-[60px] -translate-x-1/2 items-center justify-center rounded-full bg-gradient-to-tr from-[#05d18c] via-[#19e39e] to-[#00d4ff] text-[#04110b] shadow-[0_0_32px_rgba(5,209,140,0.75)] transition-transform active:scale-95",
                    fabOpen && "rotate-45",
                  )}
                >
                  <Plus className="size-7" strokeWidth={2.4} />
                </button>

                <div className="absolute inset-x-0 bottom-0 flex h-[64px] items-center justify-between px-8">
                  <div className="flex items-center gap-11">
                    <Link
                      to="/wallet"
                      aria-label="Home"
                      className={cn(
                        "flex flex-col items-center justify-center transition-colors",
                        isHome ? "text-[#05d18c]" : "text-[#a7a7a7] hover:text-white",
                      )}
                    >
                      <Home className={cn("size-5", isHome && "fill-[#05d18c]")} />
                    </Link>
                    <Link
                      to="/wallet/markets"
                      aria-label="Markets & Trends"
                      className={cn(
                        "flex flex-col items-center justify-center transition-colors",
                        path.startsWith("/wallet/markets") || path.startsWith("/wallet/buy")
                          ? "text-[#05d18c]"
                          : "text-[#a7a7a7] hover:text-white",
                      )}
                    >
                      <PieChart
                        className={cn(
                          "size-5",
                          (path.startsWith("/wallet/markets") || path.startsWith("/wallet/buy")) &&
                            "text-[#05d18c]",
                        )}
                      />
                    </Link>
                  </div>

                <div className="flex items-center gap-11">
                  <Link
                    to="/wallet/settings"
                    aria-label="K49 Settings & Keys"
                    className={cn(
                      "flex flex-col items-center justify-center transition-colors",
                      path.startsWith("/wallet/settings") ? "text-white" : "text-[#a7a7a7] hover:text-white",
                    )}
                  >
                    <Settings className="size-5" />
                  </Link>
                  <Link
                    to="/wallet/profile"
                    aria-label="Profile & Identity"
                    className={cn(
                      "flex flex-col items-center justify-center transition-colors",
                      path.startsWith("/wallet/profile") ? "text-white" : "text-[#a7a7a7] hover:text-white",
                    )}
                  >
                    <User className="size-5" />
                  </Link>
                </div>
              </div>
            </div>
          </nav>
        </div>
      )}
    </div>
  );
}

export { WalletShell as default };
