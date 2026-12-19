import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { CoinIcon } from "@/components/coin-icon";
import { WalletShell } from "@/components/wallet-shell";
import { Button } from "@/components/ui/button";
import { useMarketMap } from "@/hooks/use-markets";
import { usdPrice } from "@/lib/coins";
import { formatAmount, formatUsdFull } from "@/lib/format";
import { holdingAmount, useWallet } from "@/lib/store";

export function EthAccountScreen() {
  const holdings = useWallet((s) => s.holdings);
  const addresses = useWallet((s) => s.addresses);
  const markets = useMarketMap();
  const [copied, setCopied] = useState(false);

  const ethAddress = addresses.eth ?? "";
  const ethBalance = holdingAmount(holdings, "ethereum");
  const ethPrice = usdPrice("ethereum", markets.ethereum?.price);
  const ethValue = ethBalance * ethPrice;

  async function copyAddress() {
    if (!ethAddress) return;
    try {
      await navigator.clipboard.writeText(ethAddress);
      setCopied(true);
      toast.success("Address copied");
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      toast.error("Could not copy the address.");
    }
  }

  return (
    <WalletShell title="Ethereum">
      <div className="mx-auto w-full max-w-lg px-4 py-8">
        <p className="text-xs font-medium tracking-wide text-muted uppercase">Ethereum Mainnet (EIP-1559)</p>
        <h1 className="mt-1 font-display text-2xl font-semibold">Ethereum</h1>

        <div className="mt-6 rounded-2xl bg-card p-4 shadow-border">
          <div className="flex items-center gap-3">
            <CoinIcon id="ethereum" symbol="ETH" size={44} />
            <div>
              <p className="text-sm text-muted">Public Address</p>
              <p className="font-medium">Ethereum (ERC-20 / Native)</p>
            </div>
          </div>
          <p className="mt-4 break-all font-mono text-sm leading-relaxed">{ethAddress}</p>
          <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => void copyAddress()}>
            {copied ? "Copied" : "Copy address"}
          </Button>
        </div>

        <section className="mt-6">
          <h2 className="text-sm font-medium text-muted">Overview</h2>
          <div className="mt-3 divide-y divide-border rounded-2xl bg-card shadow-border">
            <div className="px-4 py-4">
              <p className="text-xs text-muted">ETH Balance</p>
              <p className="mt-1 break-all font-mono text-base font-medium tabular">
                {formatAmount(ethBalance, 8)} ETH
              </p>
            </div>
            <div className="px-4 py-4">
              <p className="text-xs text-muted">ETH Value</p>
              <p className="mt-1 text-xl font-semibold tracking-tight tabular">{formatUsdFull(ethValue)}</p>
              <p className="mt-1 text-sm text-muted tabular">@ {formatUsdFull(ethPrice)} / ETH</p>
            </div>
          </div>
        </section>

        <div className="mt-6">
          <Button asChild variant="outline" className="w-full">
            <Link to="/wallet/asset/$id" params={{ id: "ethereum" }}>
              Open Ethereum Asset View
            </Link>
          </Button>
        </div>
      </div>
    </WalletShell>
  );
}
