import { Link, useRouterState } from "@tanstack/react-router";
import { Menu, ShieldCheck, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { LogoWord } from "@/components/logo";
import { useSite } from "@/lib/site-store";
import { useWallet } from "@/lib/store";
import { cn } from "@/lib/utils";

export function SiteHeader() {
  const authenticated = useWallet((s) => s.authenticated);
  const hydrated = useWallet((s) => s.hydrated);
  const site = useSite();
  const [open, setOpen] = useState(false);
  const path = useRouterState({ select: (s) => s.location.pathname });

  const links = [
    { to: "/markets", label: site.navMarkets },
    { to: "/features", label: site.navFeatures },
    { to: "/security", label: site.navSecurity },
  ];

  return (
    <header className="sticky top-[var(--safe-top)] z-40 border-b border-border bg-background/95 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4">
        <Link to="/" className="min-w-0">
          <LogoWord className="truncate" />
        </Link>
        <nav className="hidden items-center gap-7 text-sm text-muted md:flex">
          {links.map((l) => (
            <Link
              key={l.to}
              to={l.to}
              className={cn(
                "font-medium transition-colors duration-150 hover:text-foreground",
                path === l.to && "text-primary",
              )}
            >
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-2.5">
          <span className="hidden items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1 font-mono text-[11px] text-primary sm:inline-flex">
            <ShieldCheck className="size-3.5" />
            FIDO2 Hardware Only
          </span>
          <Button asChild size="sm" variant="default" className="rounded-xl px-4">
            <Link to={hydrated && authenticated ? "/wallet" : "/login"}>
              {hydrated && authenticated ? "Open Vault" : "Connect K49"}
            </Link>
          </Button>
          <button
            type="button"
            className="inline-flex size-10 items-center justify-center rounded-lg border border-border md:hidden"
            onClick={() => setOpen((v) => !v)}
            aria-label="Menu"
          >
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>
      </div>
      {open ? (
        <div className="border-t border-border px-4 py-3 md:hidden">
          <div className="flex flex-col gap-1">
            {links.map((l) => (
              <Link
                key={l.to}
                to={l.to}
                onClick={() => setOpen(false)}
                className="rounded-md px-3 py-3 text-sm text-foreground"
              >
                {l.label}
              </Link>
            ))}
          </div>
        </div>
      ) : null}
    </header>
  );
}
