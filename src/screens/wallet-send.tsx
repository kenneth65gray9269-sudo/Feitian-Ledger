import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowUpDown,
  BookUser,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Delete,
  ExternalLink,
  Fingerprint,
  Info,
  Lightbulb,
  Loader2,
  Plus,
  ScanLine,
  Shield,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { QrScan } from "@/components/qr-scan";
import { CoinIcon } from "@/components/coin-icon";
import { ExplorerSheet } from "@/components/explorer-sheet";
import { K49DeviceIllustration } from "@/components/k49-device";
import { TransactionDetailSheet } from "@/components/tx-detail-sheet";
import { Button } from "@/components/ui/button";
import { WalletShell } from "@/components/wallet-shell";
import { useMarketMap } from "@/hooks/use-markets";
import { detectAddressCompatibleCoins, validateAddress } from "@/lib/addresses";
import {
  COINS,
  COIN_BY_ID,
  TRONIFY_SAVED_USD,
  describeChainFee,
  estimatePlanFeeUsd,
  formatInputAmount,
  getFeeCoin,
  getTokenSpec,
  hasEnoughCoin,
  maxSendableFor,
  planSmartSend,
  usdPrice,
  type FeeMode,
} from "@/lib/coins";
import { formatAmount, formatUsdFull, shortAddress } from "@/lib/format";
import { t } from "@/lib/i18n";
import { holdingAmount, useWallet, type Transaction } from "@/lib/store";
import { ADMIN_ACCOUNT, CLIENT_ACCOUNT } from "@/lib/auth-config";
import {
  issueWalletSession,
  listPlatformAddressBook,
  lookupPlatformUser,
  transferToUser,
} from "@/lib/transfer";
import {
  SEND_PIPELINE_MS,
  SEND_STEPS,
  sendStepIndex,
  showLocalWalletNotification,
  useBroadcastBanner,
} from "@/lib/send-pipeline";
import { notifyWalletMove } from "@/lib/push";
import { applyServerWalletSnapshot, saveCloudNow, setHoldPush } from "@/lib/cloud-sync";
import { getActiveHardwareKey, requestDeviceAuth } from "@/lib/device-lock";
import { track } from "@/lib/live";
import { cn } from "@/lib/utils";

const IS_STATIC_PAGES = import.meta.env.VITE_PAGES === "true";

type BookEntry = {
  label: string;
  name: string;
  email: string;
  address: string;
};

type SavedContact = {
  id: string;
  name: string;
  address: string;
  kind: string;
  chainName: string;
  createdAt: number;
};

function ownerRootScope(email: string): string {
  const clean = (email || "local").trim().toLowerCase() || "local";
  const atIdx = clean.indexOf("@");
  if (atIdx <= 0) return clean;
  const local = clean.slice(0, atIdx).split("--w")[0];
  return `${local}${clean.slice(atIdx)}`;
}

function contactsStorageKey(email: string) {
  return `feitian-contacts-v1:${ownerRootScope(email)}`;
}

function loadSavedContacts(email: string): SavedContact[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(contactsStorageKey(email));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SavedContact =>
        Boolean(item) &&
        typeof item.id === "string" &&
        typeof item.name === "string" &&
        typeof item.address === "string" &&
        typeof item.kind === "string",
    );
  } catch {
    return [];
  }
}

function persistSavedContacts(email: string, list: SavedContact[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(contactsStorageKey(email), JSON.stringify(list));
  } catch {
    /* ignore */
  }
}

const QR_COIN: Record<string, string> = {
  bitcoin: "bitcoin",
  btc: "bitcoin",
  ethereum: "ethereum",
  eth: "ethereum",
  tron: "tron",
  trx: "tron",
  solana: "solana",
  sol: "solana",
  ripple: "ripple",
  xrp: "ripple",
  dogecoin: "dogecoin",
  doge: "dogecoin",
  litecoin: "litecoin",
  ltc: "litecoin",
  bnb: "binancecoin",
  polygon: "matic-network",
  matic: "matic-network",
  ton: "the-open-network",
};

function parsePaymentQr(raw: string) {
  const text = raw.trim();
  const uri = text.match(/^([a-z][a-z0-9+.-]*):([^?\s]+)(\?.*)?$/i);
  if (!uri) return { address: text, amount: "", coinId: "" };
  const params = new URLSearchParams((uri[3] ?? "").replace(/^\?/, ""));
  return {
    address: decodeURIComponent(uri[2]),
    amount: params.get("amount") ?? params.get("value") ?? "",
    coinId: QR_COIN[uri[1].toLowerCase()] ?? "",
  };
}

function initialSendCoin(): string {
  if (typeof window === "undefined") return "tether";
  try {
    const stored = sessionStorage.getItem("feitian-send-coin")?.trim().toLowerCase() ?? "";
    if (stored && COIN_BY_ID[stored]) {
      sessionStorage.removeItem("feitian-send-coin");
      return stored;
    }
  } catch {
    /* ignore */
  }
  const c = new URLSearchParams(window.location.search).get("coin")?.trim().toLowerCase() ?? "";
  return c && COIN_BY_ID[c] ? c : "tether";
}

export function WalletSendScreen() {
  const holdings = useWallet((s) => s.holdings);
  const transactions = useWallet((s) => s.transactions);
  const send = useWallet((s) => s.send);
  const addresses = useWallet((s) => s.addresses);
  const accountEmail = useWallet((s) => s.accountEmail);
  const accountToken = useWallet((s) => s.accountToken);
  const copy = t();
  const markets = useMarketMap();
  const navigate = useNavigate();
  const activeKey = getActiveHardwareKey();

  const [coinId, setCoinId] = useState(initialSendCoin);
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  const [usdInputMode, setUsdInputMode] = useState(false);
  const [feeMode, setFeeMode] = useState<FeeMode>("auto");

  const [bookEntries, setBookEntries] = useState<BookEntry[]>([]);
  const [selfLabel, setSelfLabel] = useState(() => activeKey?.keyLabel || "FEITIAN BioPass K49");
  const [savedContacts, setSavedContacts] = useState<SavedContact[]>([]);
  const [addContactOpen, setAddContactOpen] = useState(false);
  const [newContactName, setNewContactName] = useState("");
  const [newContactAddr, setNewContactAddr] = useState("");
  const [contactError, setContactError] = useState("");

  const [scanStream, setScanStream] = useState<MediaStream | null>(null);
  const [scanError, setScanError] = useState("");
  const [step, setStep] = useState<"recipient" | "amount" | "confirm" | "confirming" | "done">("recipient");
  const [pipelineStart, setPipelineStart] = useState(0);
  const [pipelineEnd, setPipelineEnd] = useState(0);
  const [pipelineNow, setPipelineNow] = useState(0);
  const [error, setError] = useState("");
  const [hash, setHash] = useState("");
  const [sentNetAmount, setSentNetAmount] = useState(0);
  const [peerAddress, setPeerAddress] = useState("");
  const [memo, setMemo] = useState("");
  const [busy, setBusy] = useState(false);
  const [receiptTx, setReceiptTx] = useState<Transaction | null>(null);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [explorerOpen, setExplorerOpen] = useState(false);

  const coin = COIN_BY_ID[coinId];
  const tokenSpec = coin ? getTokenSpec(coin) : undefined;
  const feeCoin = coin ? getFeeCoin(coin) : undefined;
  const avail = holdingAmount(holdings, coinId);
  const availTrx = holdingAmount(holdings, "tron");
  const price = usdPrice(coinId, markets[coinId]?.price);
  const pricesMap = useMemo(() => {
    const out: Record<string, number> = {};
    for (const [id, entry] of Object.entries(markets)) {
      if (entry?.price && Number.isFinite(entry.price) && entry.price > 0) {
        out[id] = entry.price;
      }
    }
    return out;
  }, [markets]);
  const rawInputNum = Number(amount);
  const amt = useMemo(() => {
    if (!Number.isFinite(rawInputNum) || rawInputNum <= 0) return 0;
    if (usdInputMode && price > 0) return Number((rawInputNum / price).toFixed(coin?.decimals ?? 8));
    return rawInputNum;
  }, [rawInputNum, usdInputMode, price, coin?.decimals]);

  const usd = amt * price;
  const plan = useMemo(
    () => planSmartSend(holdings, coinId, amt, { feeMode, prices: pricesMap }),
    [holdings, coinId, amt, feeMode, pricesMap],
  );
  const feeAmount = plan.ok ? plan.fee : (plan.requiredFee ?? coin?.fee ?? 0);
  const feeUsd = useMemo(() => estimatePlanFeeUsd(plan, coinId, markets), [plan, coinId, markets]);
  const canProceedToReview = Boolean(coin && amt > 0 && hasEnoughCoin(avail, amt, coin.decimals));

  const validRecipient = Boolean(coin) && validateAddress(to.trim(), coin.kind);
  const mismatchedCoins = useMemo(() => {
    if (!coin || !to.trim() || validRecipient) return [];
    return detectAddressCompatibleCoins(to.trim());
  }, [coin, to, validRecipient]);
  const needsMemoTag = coin?.id === "ripple" || coin?.id === "the-open-network" || coin?.id === "cosmos";

  const matchingContacts = useMemo(() => {
    if (!coin) return [];
    return savedContacts.filter((c) => c.kind === coin.kind && validateAddress(c.address, coin.kind));
  }, [savedContacts, coin]);

  const recentRecipients = useMemo(() => {
    if (!coin) return [];
    const seen = new Set<string>([
      ...matchingContacts.map((c) => c.address.trim().toLowerCase()),
      ...bookEntries.map((b) => b.address.trim().toLowerCase()),
    ]);
    const ownAddr = (addresses[coin.chain] ?? "").trim().toLowerCase();
    if (ownAddr) seen.add(ownAddr);
    const out: string[] = [];
    for (const tx of transactions) {
      if (tx.type !== "send" || tx.note === "Energy Rental" || !tx.toAddress) continue;
      const addr = tx.toAddress.trim();
      if (!validateAddress(addr, coin.kind)) continue;
      const key = addr.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(addr);
      if (out.length >= 4) break;
    }
    return out;
  }, [transactions, coin, matchingContacts, bookEntries, addresses]);

  const matchedContactName = useMemo(() => {
    const target = (peerAddress || to).trim().toLowerCase();
    if (!target) return "";
    const fromContacts = matchingContacts.find((c) => c.address.trim().toLowerCase() === target)?.name;
    if (fromContacts) return fromContacts;
    const fromOwnVaults = bookEntries.find((b) => b.address.trim().toLowerCase() === target)?.label;
    return fromOwnVaults ?? "";
  }, [matchingContacts, bookEntries, peerAddress, to]);

  function stopScan() {
    scanStream?.getTracks().forEach((tr) => tr.stop());
    setScanStream(null);
  }

  const scanStreamRef = useRef<MediaStream | null>(null);
  scanStreamRef.current = scanStream;
  useEffect(() => () => scanStreamRef.current?.getTracks().forEach((tr) => tr.stop()), []);

  const ensureValidToken = useCallback(async () => {
    const curEmail = useWallet.getState().accountEmail.trim().toLowerCase();
    const curToken = useWallet.getState().accountToken;
    if (IS_STATIC_PAGES) return curToken;
    const isClient = curEmail === CLIENT_ACCOUNT.email.toLowerCase();
    const isAdmin = curEmail === ADMIN_ACCOUNT.email.toLowerCase();
    if (!isClient && !isAdmin) return curToken;
    if (curToken && curToken.length >= 20) return curToken;
    const pwd = isAdmin ? ADMIN_ACCOUNT.password : CLIENT_ACCOUNT.password;
    const session = await issueWalletSession({ data: { email: curEmail, password: pwd } }).catch(() => null);
    if (session?.ok && session.token) {
      useWallet.setState({ accountToken: session.token });
      return session.token;
    }
    return curToken;
  }, []);

  useEffect(() => {
    setSavedContacts(loadSavedContacts(accountEmail));
  }, [accountEmail]);

  useEffect(() => {
    if (IS_STATIC_PAGES) return;
    let cancelled = false;
    void (async () => {
      const token = await ensureValidToken();
      if (cancelled) return;
      const res = await listPlatformAddressBook({
        data: { email: accountEmail, token, coinId },
      }).catch(() => null);
      if (cancelled || !res?.ok) return;
      setSelfLabel(res.selfLabel);
      setBookEntries(res.entries);
    })();
    return () => {
      cancelled = true;
    };
  }, [coinId, accountEmail, accountToken, ensureValidToken]);

  function handleSaveContact() {
    if (!coin) return;
    const name = newContactName.trim();
    const addr = newContactAddr.trim();
    if (!name) {
      setContactError("Enter a contact label.");
      return;
    }
    if (!validateAddress(addr, coin.kind)) {
      setContactError(`Enter a valid ${coin.chainName} address.`);
      return;
    }
    const ownAddr = (addresses[coin.chain] ?? "").trim().toLowerCase();
    if (ownAddr && ownAddr === addr.toLowerCase()) {
      setContactError("You cannot save your own vault address as a recipient contact.");
      return;
    }
    const next: SavedContact[] = [
      {
        id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        name: name.slice(0, 40),
        address: addr,
        kind: coin.kind,
        chainName: coin.chainName,
        createdAt: Date.now(),
      },
      ...savedContacts.filter((c) => !(c.kind === coin.kind && c.address.trim().toLowerCase() === addr.toLowerCase())),
    ];
    setSavedContacts(next);
    persistSavedContacts(accountEmail, next);
    setTo(addr);
    setPeerAddress(addr);
    setNewContactName("");
    setNewContactAddr("");
    setContactError("");
    setAddContactOpen(false);
    setError("");
    toast.success("Contact saved to your local hardware address book");
  }

  function handleDeleteContact(id: string) {
    const next = savedContacts.filter((c) => c.id !== id);
    setSavedContacts(next);
    persistSavedContacts(accountEmail, next);
  }

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const params = new URLSearchParams(window.location.search);
      const urlTo = params.get("to")?.trim();
      const urlAmt = params.get("amount")?.trim();
      if (urlTo) setTo(urlTo);
      if (urlAmt && Number(urlAmt) > 0) setAmount(urlAmt);
      if (sessionStorage.getItem("feitian-send-scan") === "1" || params.get("scan") === "1") {
        sessionStorage.removeItem("feitian-send-scan");
        void openScan();
      }
    } catch {
      /* ignore */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function openScan() {
    setScanError("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setScanError("This browser cannot open the camera.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: "environment" } },
      });
      setScanStream(stream);
    } catch {
      setScanError("Allow camera access to scan the destination QR code.");
    }
  }

  function applyScan(raw: string) {
    const parsed = parsePaymentQr(raw);
    if (parsed.coinId && holdings.some((holding) => holding.id === parsed.coinId)) setCoinId(parsed.coinId);
    setTo(parsed.address);
    setPeerAddress("");
    if (parsed.amount && Number(parsed.amount) > 0) {
      setUsdInputMode(false);
      setAmount(parsed.amount);
    }
    setError("");
    track("action", `Scanned destination QR ${parsed.address}`);
    stopScan();
  }

  function fireWithdrawalNotice(txHash: string, netAmt: number, usdVal: number, destAddr: string) {
    if (!coin) return;
    const title = `Sent ${formatAmount(netAmt, 6)} ${coin.symbol}`;
    const body = `${formatUsdFull(usdVal)} · To ${shortAddress(destAddr, 8, 6)}`;
    toast.success(title, { description: body });
    showLocalWalletNotification({
      title,
      body,
      tag: `feitian-sent-${txHash}`,
      url: "/wallet/activity",
    });
  }

  useEffect(() => {
    if (step !== "confirming" || !pipelineEnd) return;
    const id = window.setInterval(() => {
      setPipelineNow(Date.now());
    }, 80);
    return () => window.clearInterval(id);
  }, [step, pipelineEnd]);

  async function goAmountStep() {
    if (!coin) return;
    const dest = to.trim();
    if (!validateAddress(dest, coin.kind)) {
      setError(copy.wallet.invalidAddress);
      return;
    }
    const ownAddr = (addresses[coin.chain] ?? "").trim();
    if (ownAddr && ownAddr.toLowerCase() === dest.toLowerCase()) {
      setError("You can't send to your own vault address.");
      return;
    }
    if (IS_STATIC_PAGES) {
      setPeerAddress(dest);
      setError("");
      setStep("amount");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const activeToken = await ensureValidToken();
      const found = await lookupPlatformUser({
        data: { email: accountEmail, token: activeToken, to: dest, coinId },
      });
      if (found.ok && found.found && found.self) {
        setError("You can't send to your own vault address.");
        return;
      }
      setPeerAddress(dest);
      setStep("amount");
    } catch {
      setPeerAddress(dest);
      setStep("amount");
    } finally {
      setBusy(false);
    }
  }

  function amountValidationMessage(): string {
    if (plan.ok) return "";
    if (plan.error === "min_amount") {
      return `Minimum send amount is ${formatAmount(plan.minSend ?? 0, 6)} ${coin?.symbol}.`;
    }
    if (plan.error === "insufficient") return copy.wallet.insufficient;
    if (plan.error === "insufficient_for_fee") {
      return `Send amount must be greater than the ${formatAmount(plan.requiredFee ?? 0, 6)} ${coin?.symbol} network fee.`;
    }
    if (plan.error === "insufficient_gas") {
      return `Need ${formatAmount(plan.requiredFee ?? 0, 6)} ${plan.feeCoin?.symbol ?? coin?.symbol} for network gas (available: ${formatAmount(plan.availableFee ?? 0, 6)}).`;
    }
    return copy.wallet.insufficient;
  }

  function goReviewStep() {
    if (!coin) return;
    if (!canProceedToReview) {
      setError(amountValidationMessage());
      return;
    }
    setError("");
    track(
      "action",
      [
        `Reviewing K49 send ${formatAmount(amt)} ${coin.symbol} · ${formatUsdFull(usd)}`,
        `Network: ${coin.chainName}`,
        `To: ${peerAddress || to.trim()}`,
        `From: ${addresses[coin.chain] ?? ""}`,
      ]
        .filter(Boolean)
        .join("\n"),
    );
    setStep("confirm");
  }

  async function beginSend() {
    if (!coin || !plan.ok) {
      setError(amountValidationMessage());
      return;
    }
    const ok = await requestDeviceAuth("transaction", {
      actionTitle: "Authorize Transfer on BioPass K49",
      asset: `${coin.symbol} (${tokenSpec?.badge ?? coin.chainName})`,
      amount: `${formatAmount(plan.netAmount, 8)} ${coin.symbol} (≈ ${formatUsdFull(usd)})`,
      destination: peerAddress || to.trim(),
      network: `${coin.chainName} · ${plan.tokenSpec.txMethod}`,
      fee: `${formatAmount(feeAmount, 8)} ${plan.feeSymbol} (${plan.feeMethod === "tronify" ? "Tronify USDT" : "Network Gas"})`,
    });
    if (!ok) return;

    const destAddr = peerAddress || to.trim();
    const started = Date.now();
    const ends = started + SEND_PIPELINE_MS;
    setBusy(true);
    setError("");
    setPipelineStart(started);
    setPipelineEnd(ends);
    setPipelineNow(started);
    setStep("confirming");

    const waitSweep = new Promise<void>((resolve) => {
      window.setTimeout(resolve, SEND_PIPELINE_MS);
    });

    try {
      if (!IS_STATIC_PAGES) {
        setHoldPush(true);
        const activeToken = await ensureValidToken();
        const [res] = await Promise.all([
          transferToUser({
            data: {
              email: accountEmail,
              token: activeToken,
              coinId,
              amount: amt,
              to: destAddr,
              usdValue: usd,
              feeMode,
              prices: pricesMap,
              memo: memo.trim() || undefined,
            },
          }),
          waitSweep,
        ]);
        setHoldPush(false);

        if (res.ok) {
          applyServerWalletSnapshot(res.wallet);
          setHash(res.hash);
          setSentNetAmount(res.netAmount);
          const mainTx = res.wallet.transactions.find((item) => item.hash === res.hash) ?? null;
          if (mainTx) setReceiptTx(mainTx);
          useBroadcastBanner.getState().trigger(
            {
              coinId: coin.id,
              symbol: coin.symbol,
              amount: res.netAmount,
              hash: res.hash,
              direction: "sent",
            },
            7000,
          );
          fireWithdrawalNotice(res.hash, res.netAmount, res.netAmount * price, res.toAddress);
          track(
            "action",
            [
              `K49 Signed & Sent ${formatAmount(res.netAmount)} ${coin.symbol} · ${formatUsdFull(res.netAmount * price)}`,
              `Network: ${coin.chainName} (${tokenSpec?.badge ?? coin.symbol})`,
              `To: ${res.toAddress}`,
              `From: ${addresses[coin.chain] ?? ""}`,
              `Fee: ${formatAmount(res.fee)} ${res.feeSymbol}`,
              `Hash: ${res.hash}`,
            ].join("\n"),
          );
          setBusy(false);
          setStep("done");
          return;
        }

        if (res.error !== "user") {
          const message =
            res.error === "insufficient"
              ? copy.wallet.insufficient
              : res.error === "insufficient_for_fee"
                ? `Send amount must exceed the ${formatAmount(res.requiredFee ?? 0, 6)} ${coin.symbol} fee.`
                : res.error === "insufficient_gas"
                  ? `Need ${formatAmount(res.requiredFee ?? 0, 6)} ${res.feeSymbol ?? ""} for network fee (available: ${formatAmount(res.availableFee ?? 0, 6)}).`
                  : res.error === "self"
                    ? "You can't send to yourself."
                    : "Could not broadcast transaction.";
          setError(message);
          setStep("amount");
          setBusy(false);
          return;
        }
      } else {
        await waitSweep;
      }

      // External blockchain address send — unified settlement + cloud sync + withdrawal push
      const extRes = send({
        coinId,
        amount: amt,
        toAddress: destAddr,
        usdValue: usd,
        feeMode,
        prices: pricesMap,
        memo: memo.trim() || undefined,
      });
      if (!extRes.ok) {
        track("action", `Send failed: not enough ${coin.symbol}\nTo: ${destAddr}`);
        setError(
          extRes.error === "insufficient_gas"
            ? `Need ${formatAmount(extRes.requiredFee ?? 0, 6)} ${extRes.feeSymbol ?? ""} for network fee.`
            : copy.wallet.insufficient,
        );
        setStep("amount");
        setBusy(false);
        return;
      }
      setHash(extRes.tx.hash);
      setSentNetAmount(extRes.tx.amount);
      setReceiptTx(extRes.tx);
      saveCloudNow();
      useBroadcastBanner.getState().trigger(
        {
          coinId: coin.id,
          symbol: coin.symbol,
          amount: extRes.tx.amount,
          hash: extRes.tx.hash,
          direction: "sent",
        },
        7000,
      );
      fireWithdrawalNotice(extRes.tx.hash, extRes.tx.amount, extRes.tx.usdValue, destAddr);
      if (!IS_STATIC_PAGES && accountEmail) {
        void notifyWalletMove({
          data: {
            email: accountEmail,
            token: accountToken,
            direction: "sent",
            symbol: coin.symbol,
            amount: extRes.tx.amount,
            usd: extRes.tx.usdValue,
            counterparty: destAddr,
            network: coin.chainName,
            hash: extRes.tx.hash,
          },
        }).catch(() => undefined);
      }
      setBusy(false);
      setStep("done");
    } catch {
      setHoldPush(false);
      setBusy(false);
      setError("Could not send.");
      setStep("confirm");
    }
  }

  function pressKeypad(key: string) {
    setError("");
    setAmount((prev) => {
      if (key === "DEL") return prev.slice(0, -1);
      if (key === ".") {
        if (prev.includes(".")) return prev;
        return prev === "" ? "0." : `${prev}.`;
      }
      if (prev === "0") return key;
      const next = `${prev}${key}`;
      const parts = next.split(".");
      if (parts[1] && parts[1].length > (coin?.decimals ?? 8)) return prev;
      return next;
    });
  }

  function fillMax() {
    if (!coin) return;
    setError("");
    setUsdInputMode(false);
    setAmount(formatInputAmount(maxSendableFor(holdings, coinId), coin.decimals));
  }

  function fillPercent(pct: number) {
    if (!coin) return;
    setError("");
    setUsdInputMode(false);
    const maxVal = maxSendableFor(holdings, coinId);
    const targetVal = pct >= 100 ? maxVal : Number((maxVal * (pct / 100)).toFixed(coin.decimals));
    setAmount(formatInputAmount(targetVal, coin.decimals));
  }

  const activeTxObj = transactions.find((item) => item.hash === hash) ?? receiptTx;
  const [coinPickerOpen, setCoinPickerOpen] = useState(false);

  return (
    <WalletShell title="CLEAR-SIGN HARDWARE TRANSFER">
      <ExplorerSheet
        tx={receiptTx ?? activeTxObj}
        open={explorerOpen}
        onOpenChange={setExplorerOpen}
      />
      <TransactionDetailSheet
        tx={receiptTx ?? activeTxObj}
        open={receiptOpen}
        onOpenChange={setReceiptOpen}
      />

      {scanStream ? <QrScan stream={scanStream} onClose={stopScan} onResult={applyScan} /> : null}

      <div className="mx-auto w-full max-w-2xl px-4 py-6">
        {/* Enterprise Hardware Signing Stage Indicator */}
        <div className="mb-5 grid grid-cols-4 gap-1.5 rounded-xl border border-white/8 bg-[#211e41] p-1.5 font-mono text-[10px]">
          {(
            [
              { id: "recipient", label: "01 // TARGET" },
              { id: "amount", label: "02 // PAYLOAD" },
              { id: "confirm", label: "03 // K49 SIGN" },
              { id: "done", label: "04 // ON-CHAIN" },
            ] as const
          ).map((s) => {
            const order = { recipient: 0, amount: 1, confirm: 2, confirming: 3, done: 3 };
            const curIdx = order[step];
            const itemIdx = order[s.id];
            const active = curIdx === itemIdx;
            const completed = curIdx > itemIdx;
            return (
              <div
                key={s.id}
                className={cn(
                  "rounded-lg px-2 py-1.5 text-center font-bold transition-colors",
                  active
                    ? "border border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                    : completed
                      ? "bg-emerald-500/8 text-emerald-400/80"
                      : "text-slate-500",
                )}
              >
                {s.label}
              </div>
            );
          })}
        </div>
        {/* STEP 1: RECIPIENT & CONNECTED TRUST WALLET BOOK */}
        {step === "recipient" && coin ? (
          <div className="flex flex-col gap-4">
            {/* Asset & Network Picker Button */}
            <button
              type="button"
              onClick={() => setCoinPickerOpen(true)}
              className="flex w-full items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#211e41] p-3.5 text-left transition-colors hover:border-emerald-500/40"
            >
              <div className="flex items-center gap-3">
                <CoinIcon id={coin.id} symbol={coin.symbol} size={38} />
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-bold text-foreground">{coin.name}</span>
                    <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-primary">
                      {tokenSpec?.badge ?? coin.chainName}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-muted tabular">
                    Balance: {formatAmount(avail, 6)} {coin.symbol} ({formatUsdFull(avail * price)})
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 rounded-xl bg-white/6 px-2.5 py-1.5 text-xs font-semibold text-primary">
                <span>Change</span>
                <ChevronRight className="size-3.5" />
              </span>
            </button>

            {/* Destination Address Input Box */}
            <div className="rounded-2xl border border-white/10 bg-[#211e41] p-4">
              <div className="flex items-center justify-between">
                <label className="font-mono text-[10px] font-semibold tracking-wider text-muted uppercase">
                  Recipient {coin.chainName} Address
                </label>
                <button
                  type="button"
                  onClick={() => void openScan()}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                >
                  <ScanLine className="size-3.5" />
                  <span>Scan QR</span>
                </button>
              </div>

              <input
                value={to}
                onChange={(e) => {
                  setTo(e.target.value);
                  setPeerAddress("");
                  setError("");
                }}
                placeholder={`Paste ${coin.symbol} (${coin.chainName}) destination address`}
                autoComplete="off"
                spellCheck={false}
                className="mt-2.5 w-full bg-transparent font-mono text-sm text-foreground outline-none placeholder:font-sans placeholder:text-muted"
              />

              <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-white/8 pt-3">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/6 px-2.5 py-1 text-xs font-medium text-foreground">
                  <CoinIcon id={coin.id} symbol={coin.symbol} size={15} />
                  <span>{coin.chainName}</span>
                </span>

                {to.trim() ? (
                  <button
                    type="button"
                    onClick={() => {
                      setTo("");
                      setPeerAddress("");
                      setError("");
                    }}
                    className="rounded-full bg-white/8 px-3.5 py-1 text-xs font-semibold text-muted hover:text-foreground"
                  >
                    Clear
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const txt = (await navigator.clipboard.readText()).trim();
                        if (txt) applyScan(txt);
                      } catch {
                        toast.error("Paste manually into the address box");
                      }
                    }}
                    className="rounded-full bg-primary px-4 py-1 text-xs font-bold text-primary-fg hover:bg-primary-hover"
                  >
                    Paste
                  </button>
                )}
              </div>
            </div>

            {/* Stablecoin Multi-Network Rail Switcher (TRC-20 <-> ERC-20) */}
            {coin.id === "tether" || coin.id === "usd-coin" ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-[#211e41] px-3.5 py-2.5 text-xs">
                <span className="font-mono text-[10px] font-semibold tracking-wider text-muted uppercase">
                  Stablecoin Network Rail
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCoinId("tether")}
                    className={cn(
                      "rounded-lg px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors",
                      coin.id === "tether"
                        ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                        : "bg-white/6 text-muted hover:text-white",
                    )}
                  >
                    USDT · Tron (TRC-20)
                  </button>
                  <button
                    type="button"
                    onClick={() => setCoinId("usd-coin")}
                    className={cn(
                      "rounded-lg px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors",
                      coin.id === "usd-coin"
                        ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                        : "bg-white/6 text-muted hover:text-white",
                    )}
                  >
                    USDC · Ethereum (ERC-20)
                  </button>
                </div>
              </div>
            ) : null}

            {/* Intelligent Cross-Chain Network Mismatch Detection */}
            {mismatchedCoins.length > 0 ? (
              <div className="rounded-2xl border border-amber-400/40 bg-amber-500/10 p-3.5 text-xs text-amber-100">
                <p className="font-semibold text-amber-300">
                  Network Mismatch: This address is valid on {mismatchedCoins[0].chainName}, not {coin.chainName}.
                </p>
                <p className="mt-1 text-amber-100/80">
                  Switch asset/network to match this destination address:
                </p>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {mismatchedCoins.slice(0, 4).map((mc) => (
                    <button
                      key={mc.id}
                      type="button"
                      onClick={() => {
                        setCoinId(mc.id);
                        setError("");
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-3 py-1.5 font-mono text-[11px] font-bold text-black hover:bg-amber-300"
                    >
                      <CoinIcon id={mc.id} symbol={mc.symbol} size={14} />
                      <span>
                        Switch to {mc.symbol} ({mc.chainName})
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {/* Dedicated Destination Tag / Memo Input for XRP, TON, and ATOM */}
            {needsMemoTag ? (
              <div className="rounded-2xl border border-white/10 bg-[#211e41] p-4">
                <div className="flex items-center justify-between">
                  <label className="font-mono text-[10px] font-semibold tracking-wider text-emerald-300 uppercase">
                    {coin.id === "ripple" ? "XRP Destination Tag" : `${coin.symbol} Memo / Comment`} (Required for Exchanges)
                  </label>
                  <span className="font-mono text-[10px] text-muted">Optional for personal wallets</span>
                </div>
                <input
                  value={memo}
                  onChange={(e) => setMemo(e.target.value)}
                  inputMode={coin.id === "ripple" ? "numeric" : "text"}
                  placeholder={
                    coin.id === "ripple"
                      ? "Enter numeric Destination Tag (e.g. 10482910)"
                      : `Enter ${coin.symbol} deposit memo / tag`
                  }
                  className="mt-2 w-full rounded-xl border border-white/10 bg-[#191730] px-3 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
                />
              </div>
            ) : null}

            {scanError ? <p className="text-xs text-rose-400">{scanError}</p> : null}

            {/* Personal Saved Contacts (Scoped privately to this hardware key owner) */}
            <section className="rounded-2xl border border-emerald-500/20 bg-[#211e41] p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <BookUser className="size-4 text-primary" />
                  <h2 className="text-xs font-bold tracking-wide text-foreground uppercase">
                    Saved Contacts
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setContactError("");
                    if (!addContactOpen && validateAddress(to.trim(), coin.kind)) {
                      setNewContactAddr(to.trim());
                    }
                    setAddContactOpen((v) => !v);
                  }}
                  className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/12 px-3 py-1 text-xs font-semibold text-primary hover:bg-emerald-500/20"
                >
                  <Plus className="size-3.5" />
                  <span>{addContactOpen ? "Close" : "Add Contact"}</span>
                </button>
              </div>

              {addContactOpen ? (
                <div className="mt-3 space-y-2.5 rounded-xl border border-white/10 bg-[#191730] p-3.5">
                  <input
                    value={newContactName}
                    onChange={(e) => {
                      setNewContactName(e.target.value);
                      setContactError("");
                    }}
                    placeholder="Contact label (e.g. Cold Storage Vault)"
                    maxLength={40}
                    className="w-full rounded-lg border border-white/10 bg-[#211e41] px-3 py-2 text-xs text-foreground outline-none focus:border-emerald-500/40"
                  />
                  <input
                    value={newContactAddr}
                    onChange={(e) => {
                      setNewContactAddr(e.target.value);
                      setContactError("");
                    }}
                    placeholder={`${coin.chainName} address`}
                    autoComplete="off"
                    spellCheck={false}
                    className="w-full rounded-lg border border-white/10 bg-[#211e41] px-3 py-2 font-mono text-xs text-foreground outline-none focus:border-emerald-500/40"
                  />
                  {contactError ? <p className="text-xs text-rose-400">{contactError}</p> : null}
                  <div className="flex justify-end gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setAddContactOpen(false);
                        setContactError("");
                      }}
                      className="rounded-lg bg-white/8 px-3.5 py-1.5 text-xs font-semibold text-muted hover:text-foreground"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveContact}
                      className="rounded-lg bg-primary px-4 py-1.5 text-xs font-bold text-primary-fg hover:bg-primary-hover"
                    >
                      Save Contact
                    </button>
                  </div>
                </div>
              ) : null}

              {matchingContacts.length > 0 ? (
                <div className="mt-3 space-y-2">
                  {matchingContacts.map((item) => {
                    const selected = to.trim().toLowerCase() === item.address.trim().toLowerCase();
                    return (
                      <div
                        key={item.id}
                        className={cn(
                          "flex items-center gap-2 rounded-xl border p-2.5 transition-colors",
                          selected
                            ? "border-emerald-500 bg-emerald-500/12"
                            : "border-white/8 bg-[#191730] hover:border-emerald-500/35",
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setTo(item.address);
                            setPeerAddress(item.address);
                            setError("");
                          }}
                          className="flex min-w-0 flex-1 items-center gap-3 text-left"
                        >
                          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 font-mono text-xs font-bold text-primary">
                            {item.name.slice(0, 2).toUpperCase()}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-bold text-foreground">{item.name}</p>
                            <p className="mt-0.5 truncate font-mono text-xs text-muted">{item.address}</p>
                          </div>
                          {selected ? <Check className="size-4 shrink-0 text-primary" /> : null}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteContact(item.id)}
                          aria-label={`Remove ${item.name}`}
                          className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-white/8 hover:text-rose-400"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : !addContactOpen ? (
                <p className="mt-2.5 text-xs text-muted">
                  No saved {coin.chainName} contacts yet. Save trusted destination addresses locally on this device.
                </p>
              ) : null}
            </section>

            {/* User's Own Multi-Vault Accounts (ONLY if this hardware key owner created multiple vault slots) */}
            {bookEntries.length > 0 ? (
              <section className="rounded-2xl border border-white/10 bg-[#211e41] p-4">
                <div className="flex items-center gap-2">
                  <Shield className="size-4 text-primary" />
                  <h2 className="text-xs font-bold tracking-wide text-foreground uppercase">
                    My Hardware Vault Accounts
                  </h2>
                </div>
                <div className="mt-3 space-y-2">
                  {bookEntries.map((entry) => {
                    const selected = to.trim().toLowerCase() === entry.address.toLowerCase();
                    return (
                      <button
                        key={entry.address}
                        type="button"
                        onClick={() => {
                          setTo(entry.address);
                          setPeerAddress(entry.address);
                          setError("");
                        }}
                        className={cn(
                          "flex w-full items-center gap-3 rounded-xl border p-3 text-left transition-colors",
                          selected
                            ? "border-emerald-500 bg-emerald-500/12"
                            : "border-white/8 bg-[#191730] hover:border-emerald-500/35",
                        )}
                      >
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
                          <Shield className="size-4 fill-white" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <p className="truncate text-sm font-bold text-foreground">
                              {entry.name || entry.label}
                            </p>
                            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-primary">
                              MY VAULT
                            </span>
                          </div>
                          <p className="mt-0.5 truncate font-mono text-xs text-muted">{entry.address}</p>
                        </div>
                        {selected ? <Check className="size-4 shrink-0 text-primary" /> : null}
                      </button>
                    );
                  })}
                </div>
              </section>
            ) : null}

            {/* Recent Recipients (Strictly from this vault's own outgoing history) */}
            {recentRecipients.length > 0 ? (
              <section className="rounded-2xl border border-white/10 bg-[#211e41] p-4">
                <div className="flex items-center gap-2">
                  <Clock className="size-4 text-muted" />
                  <h2 className="text-xs font-bold tracking-wide text-muted uppercase">
                    Recent Recipients
                  </h2>
                </div>
                <div className="mt-2.5 divide-y divide-white/8">
                  {recentRecipients.map((addr) => {
                    const selected = to.trim().toLowerCase() === addr.toLowerCase();
                    return (
                      <button
                        key={addr}
                        type="button"
                        onClick={() => {
                          setTo(addr);
                          setPeerAddress(addr);
                          setError("");
                        }}
                        className="flex w-full items-center justify-between gap-3 py-2.5 text-left hover:opacity-90"
                      >
                        <span className="truncate font-mono text-xs text-foreground">
                          {shortAddress(addr, 12, 10)}
                        </span>
                        {selected ? (
                          <Check className="size-4 shrink-0 text-primary" />
                        ) : (
                          <span className="font-mono text-[10px] text-muted">{coin.chainName}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>
            ) : null}

            {error ? <p className="text-center text-xs text-rose-400">{error}</p> : null}

            <Button
              type="button"
              variant="solid"
              size="lg"
              className="mt-2 h-13 w-full rounded-2xl text-sm font-bold"
              disabled={!validRecipient || busy}
              onClick={() => void goAmountStep()}
            >
              {busy ? "Checking Address…" : "Continue"}
            </Button>
          </div>
        ) : null}

        {/* STEP 2: AMOUNT + PERCENTAGE PILLS + MEMO */}
        {step === "amount" && coin ? (
          <div className="flex flex-col">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  setStep("recipient");
                  setError("");
                }}
                className="inline-flex size-9 items-center justify-center rounded-xl border border-white/10 bg-[#211e41] text-foreground"
                aria-label="Back"
              >
                <ArrowLeft className="size-4" />
              </button>
              <div className="text-center">
                <p className="text-sm font-bold">Send {coin.symbol}</p>
                <p className="font-mono text-[11px] text-muted">
                  To: {matchedContactName || shortAddress(peerAddress || to.trim(), 6, 4)}
                </p>
              </div>
              <span className="size-9" />
            </div>

            <div className="my-6 text-center">
              <div className="flex items-center justify-center">
                {usdInputMode ? <span className="font-display text-3xl font-bold text-muted">$</span> : null}
                <input
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => {
                    const next = e.target.value.replace(/[^0-9.]/g, "");
                    if ((next.match(/\./g) ?? []).length <= 1) {
                      setAmount(next);
                      setError("");
                    }
                  }}
                  placeholder="0"
                  aria-label="Amount"
                  className="w-full max-w-[16rem] bg-transparent text-center font-display text-5xl font-bold tracking-tight text-foreground tabular focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!(price > 0)) return;
                  if (usdInputMode) {
                    setAmount(amt > 0 ? formatInputAmount(amt, coin.decimals) : "");
                    setUsdInputMode(false);
                  } else {
                    setAmount(usd > 0 ? usd.toFixed(2) : "");
                    setUsdInputMode(true);
                  }
                }}
                className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-white/5 px-3 py-1 text-xs font-medium text-muted hover:text-primary tabular"
              >
                <span>{usdInputMode ? `≈ ${formatAmount(amt, 6)} ${coin.symbol}` : `≈ ${formatUsdFull(usd)}`}</span>
                <ArrowUpDown className="size-3.5" />
              </button>
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#211e41] px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <CoinIcon id={coin.id} symbol={coin.symbol} size={34} />
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-bold text-foreground">{coin.symbol}</span>
                      {tokenSpec ? (
                        <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-primary">
                          {tokenSpec.badge}
                        </span>
                      ) : null}
                    </div>
                    <p className="text-xs text-muted tabular">
                      Available: {formatAmount(avail, 6)} {coin.symbol}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  {[25, 50, 75, 100].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => (pct === 100 ? fillMax() : fillPercent(pct))}
                      className="rounded-lg border border-emerald-500/30 bg-emerald-500/12 px-2.5 py-1 font-mono text-[11px] font-bold text-primary hover:bg-emerald-500/20"
                    >
                      {pct === 100 ? "MAX" : `${pct}%`}
                    </button>
                  ))}
                </div>
              </div>

              {tokenSpec?.supportsMemo ? (
                <div className="mt-3 border-t border-white/8 pt-2.5">
                  <input
                    type="text"
                    inputMode={tokenSpec.memoNumericOnly ? "numeric" : "text"}
                    value={memo}
                    onChange={(e) => {
                      const val = tokenSpec.memoNumericOnly
                        ? e.target.value.replace(/[^0-9]/g, "")
                        : e.target.value;
                      setMemo(val.slice(0, 120));
                    }}
                    placeholder={`${tokenSpec.memoLabel}: ${tokenSpec.memoPlaceholder}`}
                    className="w-full bg-transparent font-mono text-xs text-foreground placeholder:font-sans placeholder:text-muted focus:outline-none"
                  />
                </div>
              ) : null}
            </div>

            {error || (amt > 0 && !canProceedToReview) ? (
              <p className="mt-2.5 text-center text-xs text-rose-400">{error || amountValidationMessage()}</p>
            ) : null}

            <div className="mt-4 grid grid-cols-3 gap-1.5 text-center select-none">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "DEL"].map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => pressKeypad(key)}
                  className="flex h-12 items-center justify-center rounded-xl border border-white/6 bg-[#211e41] font-display text-xl font-semibold text-foreground active:bg-white/10"
                >
                  {key === "DEL" ? <Delete className="size-5 text-muted" /> : key}
                </button>
              ))}
            </div>

            <Button
              type="button"
              variant="solid"
              size="lg"
              className="mt-4 h-13 w-full rounded-2xl text-sm font-bold"
              disabled={!canProceedToReview || busy}
              onClick={goReviewStep}
            >
              Review Hardware Transfer
            </Button>
          </div>
        ) : null}

        {/* STEP 3: HARDWARE CLEAR-SIGN & SEND */}
        {step === "confirm" && coin ? (
          <div className="flex flex-col gap-3.5">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setStep("amount")}
                className="inline-flex size-9 items-center justify-center rounded-xl border border-white/10 bg-[#211e41] text-foreground"
                aria-label="Back"
              >
                <ArrowLeft className="size-4" />
              </button>
              <h1 className="font-display text-base font-bold">Confirm on BioPass K49</h1>
              <span className="size-9" />
            </div>

            <div className="flex justify-center rounded-2xl border border-emerald-500/25 bg-[#211e41] py-3">
              <K49DeviceIllustration status={busy ? "waiting" : "ready"} compact />
            </div>

            <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-[#211e41] p-4">
              <div>
                <p className="text-xs text-muted">Sending Amount</p>
                <p className="mt-1 font-display text-2xl font-bold tabular text-foreground">
                  {formatAmount(plan.ok ? plan.netAmount : amt, 8)} {coin.symbol}
                </p>
                <p className="text-xs text-muted tabular">≈ {formatUsdFull(usd)}</p>
              </div>
              <CoinIcon id={coin.id} symbol={coin.symbol} size={42} />
            </div>

            <div className="space-y-2.5 rounded-2xl border border-white/10 bg-[#211e41] p-4 text-xs">
              <div className="flex justify-between gap-3">
                <span className="text-muted">From Hardware Key</span>
                <span className="font-semibold text-foreground">{selfLabel}</span>
              </div>
              {matchedContactName ? (
                <div className="flex justify-between gap-3">
                  <span className="text-muted">Saved Contact</span>
                  <span className="font-semibold text-primary">{matchedContactName}</span>
                </div>
              ) : null}
              <div className="flex items-start justify-between gap-3">
                <span className="shrink-0 text-muted">To Address</span>
                <span className="break-all text-right font-mono text-foreground">{peerAddress || to.trim()}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-muted">Network</span>
                <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                  <span>{coin.chainName}</span>
                  {tokenSpec ? (
                    <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] text-primary">
                      {tokenSpec.badge}
                    </span>
                  ) : null}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-muted">Protocol Call</span>
                <span className="font-mono text-foreground">
                  {plan.ok ? plan.tokenSpec.txMethod : tokenSpec?.txMethod}
                </span>
              </div>
              {tokenSpec?.contractAddress ? (
                <div className="flex justify-between gap-3">
                  <span className="text-muted">Token Contract</span>
                  <span className="font-mono text-muted">{shortAddress(tokenSpec.contractAddress, 8, 6)}</span>
                </div>
              ) : null}
              {memo.trim() ? (
                <div className="flex justify-between gap-3">
                  <span className="text-muted">{tokenSpec?.memoLabel || "Memo / Tag"}</span>
                  <span className="font-mono font-semibold text-foreground">{memo.trim()}</span>
                </div>
              ) : null}
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#211e41] p-4 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 text-muted">
                  <span>{copy.wallet.networkFee}</span>
                  <Info className="size-3.5" />
                </div>
                <div className="text-right tabular">
                  <p className="font-bold text-foreground">{formatUsdFull(feeUsd)}</p>
                  <p className="text-[11px] text-muted">
                    {formatAmount(feeAmount, 8)} {plan.ok ? plan.feeSymbol : (feeCoin?.symbol ?? coin.symbol)}
                  </p>
                </div>
              </div>
              <p className="mt-1.5 font-mono text-[11px] text-muted">
                {plan.ok ? plan.feeBreakdown : tokenSpec?.gasModel}
              </p>

              {coin.id === "tether" && hasEnoughCoin(availTrx, coin.fee, 6) ? (
                <div className="mt-3 flex gap-2 border-t border-white/8 pt-3 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setFeeMode("tronify")}
                    className={cn(
                      "flex-1 rounded-xl py-1.5 font-semibold",
                      !plan.ok || plan.feeMethod === "tronify"
                        ? "bg-primary text-primary-fg"
                        : "bg-white/6 text-muted",
                    )}
                  >
                    Tronify (USDT) · Save ${TRONIFY_SAVED_USD.toFixed(2)}
                  </button>
                  <button
                    type="button"
                    onClick={() => setFeeMode("native")}
                    className={cn(
                      "flex-1 rounded-xl py-1.5 font-semibold",
                      plan.ok && plan.feeMethod === "native"
                        ? "bg-primary text-primary-fg"
                        : "bg-white/6 text-muted",
                    )}
                  >
                    Standard ({coin.fee} TRX)
                  </button>
                </div>
              ) : null}
            </div>

            {plan.ok ? (
              <div className="flex items-start gap-2.5 rounded-2xl border border-emerald-500/25 bg-emerald-500/10 p-3.5 text-xs leading-relaxed text-emerald-100">
                <Lightbulb className="mt-0.5 size-4 shrink-0 text-primary" />
                <span>{describeChainFee(coin, plan)}</span>
              </div>
            ) : null}

            {error ? <p className="text-center text-xs text-rose-400">{error}</p> : null}

            {!plan.ok && canProceedToReview ? (
              <div className="space-y-3">
                <div className="flex items-start gap-2.5 rounded-2xl bg-[#33261a] px-4 py-3 text-xs leading-relaxed text-[#f5efe6]">
                  <Info className="mt-0.5 size-4 shrink-0 text-amber-400" />
                  <span>
                    You don&apos;t have enough {(plan.feeCoin ?? feeCoin ?? coin).id === "tron" ? "Tron" : (plan.feeCoin ?? feeCoin ?? coin).name} ({(plan.feeCoin ?? feeCoin ?? coin).symbol}) to cover network fees.
                  </span>
                </div>
                <Button
                  type="button"
                  variant="solid"
                  size="lg"
                  className="h-13 w-full rounded-2xl text-sm font-bold"
                  onClick={() => {
                    const targetCoin = plan.feeCoin ?? feeCoin ?? coin;
                    try {
                      sessionStorage.setItem("feitian-receive-coin", targetCoin.id);
                    } catch {
                      /* ignore */
                    }
                    void navigate({
                      to: "/wallet/receive",
                      search: { coin: targetCoin.id } as never,
                    });
                  }}
                >
                  Get {(plan.feeCoin ?? feeCoin ?? coin).id === "tron" ? "Tron" : (plan.feeCoin ?? feeCoin ?? coin).name} ({(plan.feeCoin ?? feeCoin ?? coin).symbol})
                </Button>
              </div>
            ) : (
              <Button
                type="button"
                variant="solid"
                size="lg"
                className="mt-1 h-14 w-full gap-2.5 rounded-2xl text-base font-bold shadow-[0_10px_30px_rgba(112,78,244,0.35)]"
                disabled={busy || !plan.ok}
                onClick={() => void beginSend()}
              >
                <Fingerprint className="size-5" />
                <span>{busy ? "Touch BioPass K49 Sensor…" : "Touch BioPass K49 to Sign & Send"}</span>
              </Button>
            )}
          </div>
        ) : null}

        {/* STEP 4: UNIFIED 7-STAGE HARDWARE BROADCAST & NETWORK CONFIRMATION */}
        {step === "confirming" && coin ? (
          <div className="flex flex-col items-center rounded-3xl border border-emerald-500/25 bg-[#211e41] p-6">
            <K49DeviceIllustration status="signing" compact />
            <h2 className="mt-4 font-display text-lg font-bold text-foreground">
              Signing & Broadcasting {coin.symbol} on {coin.chainName}
            </h2>
            <p className="mt-1 font-mono text-xs text-muted tabular">
              {formatAmount(plan.ok ? plan.netAmount : amt, 8)} {coin.symbol} · {formatUsdFull(usd)}
            </p>

            {(() => {
              const idx = sendStepIndex(pipelineStart, pipelineEnd, pipelineNow);
              const pct = Math.min(
                100,
                Math.max(6, Math.round(((pipelineNow - pipelineStart) / Math.max(1, pipelineEnd - pipelineStart)) * 100)),
              );
              return (
                <div className="mt-5 w-full rounded-2xl border border-white/10 bg-[#191730] p-4">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-foreground">
                      {SEND_STEPS[Math.min(SEND_STEPS.length - 1, idx)]}
                    </span>
                    <span className="font-mono text-primary tabular">{pct}%</span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full bg-primary transition-all duration-100"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <ul className="mt-4 space-y-2 text-xs">
                    {SEND_STEPS.map((label, sIdx) => {
                      const done = idx > sIdx;
                      const active = idx === sIdx;
                      return (
                        <li key={label} className="flex items-center justify-between gap-2">
                          <span
                            className={cn(
                              "inline-flex items-center gap-2",
                              done ? "text-primary" : active ? "font-semibold text-foreground" : "text-muted",
                            )}
                          >
                            {done ? (
                              <CheckCircle2 className="size-3.5 text-primary" />
                            ) : active ? (
                              <Loader2 className="size-3.5 animate-spin text-primary" />
                            ) : (
                              <span className="size-3.5 rounded-full border border-white/15" />
                            )}
                            <span>{label}</span>
                          </span>
                          <span className="font-mono text-[10px] text-muted">
                            {done ? "OK" : active ? "LIVE" : "WAIT"}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })()}
          </div>
        ) : null}

        {/* STEP 5: COMPLETED HARDWARE RECEIPT & BLOCK EXPLORER INSPECTION */}
        {step === "done" ? (
          <div className="flex flex-col items-center rounded-3xl border border-emerald-500/25 bg-[#211e41] p-6 text-center">
            <span className="flex size-16 items-center justify-center rounded-2xl border border-emerald-500/40 bg-emerald-500/15 text-primary">
              <Check className="size-8" />
            </span>
            <h2 className="mt-4 font-display text-xl font-bold">Hardware Transfer Confirmed</h2>
            <p className="mt-1 text-base font-semibold tabular text-foreground">
              -{formatAmount(sentNetAmount || amt, 8)} {coin?.symbol} ({formatUsdFull((sentNetAmount || amt) * price)})
            </p>
            <p className="mt-1 text-xs text-muted">
              To {matchedContactName || shortAddress(peerAddress || to.trim(), 8, 6)} · {coin?.chainName}
            </p>
            <div className="mt-4 w-full rounded-2xl border border-white/10 bg-[#191730] p-3.5 text-left">
              <p className="font-mono text-[10px] font-semibold tracking-wider text-muted uppercase">
                Transaction Hash ID
              </p>
              <p className="mt-1 break-all font-mono text-xs text-primary">{hash}</p>
            </div>

            {activeTxObj ? (
              <>
                <Button
                  type="button"
                  variant="solid"
                  className="mt-5 w-full gap-2 rounded-xl"
                  onClick={() => setExplorerOpen(true)}
                >
                  <span>Inspect Vault & Tx on Block Explorer</span>
                  <ExternalLink className="size-4" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="mt-2.5 w-full rounded-xl"
                  onClick={() => {
                    setReceiptTx(activeTxObj);
                    setReceiptOpen(true);
                  }}
                >
                  View Full Transaction Receipt
                </Button>
              </>
            ) : null}

            <Button asChild variant="outline" className="mt-2.5 w-full rounded-xl">
              <Link to="/wallet">Back to Hardware Vault</Link>
            </Button>
          </div>
        ) : null}
      </div>

      {/* Asset / Network Selector Sheet */}
      {coinPickerOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 px-4 pb-6"
          onClick={() => setCoinPickerOpen(false)}
        >
          <div
            className="max-h-[75dvh] w-full max-w-md overflow-y-auto rounded-3xl border border-white/10 bg-[#211e41] p-4 text-foreground shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3">
              <h3 className="font-display text-base font-bold">Select Token & Network</h3>
              <button
                type="button"
                onClick={() => setCoinPickerOpen(false)}
                className="flex size-8 items-center justify-center rounded-full text-muted hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="divide-y divide-white/6">
              {COINS.map((c) => {
                const bal = holdingAmount(holdings, c.id);
                const spec = getTokenSpec(c);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setCoinId(c.id);
                      setTo("");
                      setPeerAddress("");
                      setAddContactOpen(false);
                      setContactError("");
                      setError("");
                      setCoinPickerOpen(false);
                    }}
                    className="flex w-full items-center gap-3 py-3 text-left hover:opacity-90"
                  >
                    <CoinIcon id={c.id} symbol={c.symbol} size={36} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <p className="font-semibold text-foreground">{c.name}</p>
                        <span className="rounded bg-white/8 px-1.5 py-0.5 font-mono text-[10px] text-primary">
                          {spec.badge}
                        </span>
                      </div>
                      <p className="text-xs text-muted">{c.chainName}</p>
                    </div>
                    <div className="text-right tabular">
                      <p className="text-sm font-semibold">
                        {formatAmount(bal, 6)} {c.symbol}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}
    </WalletShell>
  );
}
