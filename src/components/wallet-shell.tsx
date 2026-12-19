import type { ReactNode } from "react";
import { Link, useNavigate, useRouter, useRouterState } from "@tanstack/react-router";
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  Clock3,
  Eye,
  EyeOff,
  Fingerprint,
  LogOut,
  RefreshCw,
  SlidersHorizontal,
  User,
  Wallet,
} from "lucide-react";
import { LogoMark } from "@/components/logo";
import { CoinIcon } from "@/components/coin-icon";
import { AlertScheduler } from "@/components/alert-scheduler";
import { SendSettler } from "@/components/send-settler";
import { formatAmount } from "@/lib/format";
import { useBroadcastBanner } from "@/lib/send-pipeline";
import { getActiveHardwareKey } from "@/lib/device-lock";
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
  const navigate = useNavigate();
  const router = useRouter();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const isHome = path === "/wallet" || path === "/wallet/";
  const backTo = isHome ? "/" : "/wallet";
  const activeKey = getActiveHardwareKey();
  const broadcastBanner = useBroadcastBanner((s) => s.active);
  const dismissBroadcast = useBroadcastBanner((s) => s.dismiss);

  function goBack() {
    const idx = (window.history.state as { idx?: number } | null)?.idx;
    if (typeof idx === "number" && idx > 0) {
      router.history.back();
      return;
    }
    void navigate({ to: backTo });
  }

  const dockItems = [
    { to: "/wallet", icon: Wallet, label: "Wallet", match: (p: string) => p === "/wallet" || p === "/wallet/" },
    { to: "/wallet/send", icon: ArrowUpRight, label: "Send", match: (p: string) => p.startsWith("/wallet/send") },
    { to: "/wallet/receive", icon: ArrowDownLeft, label: "Receive", match: (p: string) => p.startsWith("/wallet/receive") },
    { to: "/wallet/swap", icon: RefreshCw, label: "Swap", match: (p: string) => p.startsWith("/wallet/swap") },
    { to: "/wallet/activity", icon: Clock3, label: "History", match: (p: string) => p.startsWith("/wallet/activity") },
    { to: "/wallet/settings", icon: Fingerprint, label: "BioPass K49", match: (p: string) => p.startsWith("/wallet/settings") },
  ];

  const mobileDock = [
    { to: "/wallet", icon: Wallet, label: "Wallet", match: (p: string) => p === "/wallet" || p === "/wallet/" },
    { to: "/wallet/send", icon: ArrowUpRight, label: "Send", match: (p: string) => p.startsWith("/wallet/send") },
    { to: "/wallet/receive", icon: ArrowDownLeft, label: "Receive", match: (p: string) => p.startsWith("/wallet/receive") },
    { to: "/wallet/activity", icon: Clock3, label: "Activity", match: (p: string) => p.startsWith("/wallet/activity") },
    { to: "/wallet/profile", icon: User, label: "Profile", match: (p: string) => p.startsWith("/wallet/profile") },
    { to: "/wallet/settings", icon: Fingerprint, label: "K49 Key", match: (p: string) => p.startsWith("/wallet/settings") },
  ];

  return (
    <div className="min-h-dvh bg-[#06090e] text-foreground">
      <AlertScheduler />
      <SendSettler />
      {broadcastBanner ? (
        <div className="pointer-events-none fixed inset-x-0 top-3 z-50 flex justify-center px-4">
          <button
            type="button"
            onClick={dismissBroadcast}
            className="pointer-events-auto flex items-center gap-3 rounded-2xl border border-emerald-500/35 bg-[#0b131e]/95 px-4 py-3 text-left text-white shadow-2xl backdrop-blur-md transition-all animate-in fade-in slide-in-from-top-3"
          >
            <CoinIcon id={broadcastBanner.coinId} symbol={broadcastBanner.symbol} size={28} />
            <div>
              <p className="font-display text-sm font-semibold leading-tight text-white">
                Sent {formatAmount(broadcastBanner.amount, 8)} {broadcastBanner.symbol}
              </p>
              <p className="text-[11px] text-emerald-400">Signed by Feitian BioPass K49 · Confirmed</p>
            </div>
          </button>
        </div>
      ) : null}

      {chromeless ? (
        <div className="min-h-dvh">{children}</div>
      ) : (
        <div className="mx-auto flex min-h-dvh w-full max-w-lg flex-col border-x border-white/5 bg-[#070b12] pb-24 shadow-[0_0_80px_rgba(0,0,0,0.85)]">
          {/* Clean Physical Hardware Top Bar */}
          <header className="sticky top-[var(--safe-top)] z-20 flex h-14 items-center justify-between gap-2 border-b border-white/8 bg-[#070b12]/95 px-4 backdrop-blur-md">
            <div className="flex min-w-0 items-center gap-2.5">
              {!home ? (
                <button
                  type="button"
                  onClick={goBack}
                  className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-[#0d1420] text-foreground hover:bg-card-elevated"
                  aria-label="Back"
                >
                  <ArrowLeft className="size-4" />
                </button>
              ) : (
                <Link to="/wallet" className="flex items-center gap-2">
                  <LogoMark size={28} />
                </Link>
              )}
              <div className="min-w-0">
                <p className="truncate font-display text-sm font-bold tracking-tight">
                  {title || "FEITIAN LEDGER"}
                </p>
                <p className="truncate font-mono text-[10px] text-primary">
                  {activeKey?.keyLabel || "BioPass K49"} · Connected
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {role === "admin" ? (
                <Link
                  to="/admin"
                  className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 font-mono text-[10px] font-bold text-amber-300 hover:bg-amber-500/25"
                >
                  <SlidersHorizontal className="size-3" />
                  <span>Admin Panel</span>
                </Link>
              ) : null}
              <Link
                to="/wallet/profile"
                title="User Profile & Occupation"
                className="inline-flex size-8 items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-[#0d1420] text-muted hover:border-primary/40 hover:text-primary"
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
              <Link
                to="/wallet/settings"
                className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/12 px-2.5 py-1 font-mono text-[10px] font-semibold text-primary"
              >
                <span className="size-1.5 rounded-full bg-primary animate-pulse" />
                <span>K49 USB/NFC</span>
              </Link>
              <button
                type="button"
                onClick={toggleHide}
                className="inline-flex size-8 items-center justify-center rounded-xl border border-white/10 bg-[#0d1420] text-muted hover:text-foreground"
                aria-label={hide ? "Show balances" : "Hide balances"}
              >
                {hide ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  logout();
                  void navigate({ to: "/login" });
                }}
                title="Disconnect Security Key"
                className="inline-flex size-8 items-center justify-center rounded-xl border border-white/10 bg-[#0d1420] text-muted hover:text-rose-400"
              >
                <LogOut className="size-3.5" />
              </button>
            </div>
          </header>

          <main className="flex-1">{children}</main>

          {/* Fixed Bottom Hardware Wallet Navigation Bar */}
          <nav className="fixed inset-x-0 bottom-0 z-30 mx-auto w-full max-w-lg border-t border-white/10 bg-[#070b12]/95 px-2 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur-xl">
            <div className="grid grid-cols-6 gap-1">
              {mobileDock.map((item) => {
                const active = item.match(path);
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    className={cn(
                      "flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[10px] font-semibold transition-colors",
                      active ? "bg-emerald-500/15 text-primary" : "text-muted hover:text-foreground",
                    )}
                  >
                    <item.icon className="size-4" />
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
