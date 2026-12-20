import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  AlertCircle,
  ArrowUpDown,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Delete,
  DollarSign,
  ExternalLink,
  Info,
  Lightbulb,
  Loader2,
  Plus,
  Scan,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { QrScan } from "@/components/qr-scan";
import { ChainBadge, CoinIcon } from "@/components/coin-icon";
import { ExplorerSheet } from "@/components/explorer-sheet";
import { TransactionDetailSheet } from "@/components/tx-detail-sheet";
import { WalletShell } from "@/components/wallet-shell";
import { useMarketMap } from "@/hooks/use-markets";
import { detectAddressCompatibleCoins, validateAddress } from "@/lib/addresses";
import {
  COINS,
  COIN_BY_ID,
  TRONIFY_FEE_USDT,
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
import { useSite } from "@/lib/site-store";
import { holdingAmount, isSendInterceptedForUser, useWallet, type Transaction } from "@/lib/store";
import { adminProof, hasAdminProof } from "@/lib/admin-proof";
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
  claimNotice,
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

type SendStep = "select" | "recipient" | "amount" | "confirm" | "confirming" | "done";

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

function resolveInitialSendContext(): { coinId: string; explicitCoin: boolean } {
  if (typeof window === "undefined") return { coinId: "tether", explicitCoin: false };
  try {
    const stored =
      sessionStorage.getItem("feitian-send-coin")?.trim().toLowerCase() ||
      sessionStorage.getItem("feitian-selected-coin")?.trim().toLowerCase() ||
      sessionStorage.getItem("trust-send-coin")?.trim().toLowerCase() ||
      "";
    if (stored && COIN_BY_ID[stored]) {
      return { coinId: stored, explicitCoin: true };
    }
  } catch {
    /* ignore */
  }
  const params = new URLSearchParams(window.location.search);
  const c = params.get("coin")?.trim().toLowerCase() ?? "";
  if (c && COIN_BY_ID[c]) return { coinId: c, explicitCoin: true };
  if (params.get("to") || params.get("scan") === "1") {
    return { coinId: "tether", explicitCoin: true };
  }
  return { coinId: "tether", explicitCoin: false };
}

function FeitianVaultAvatar() {
  return (
    <span className="flex size-10 shrink-0 items-center justify-center rounded-full border border-[#05d18c]/30 bg-[#0b111c]">
      <svg viewBox="0 0 24 24" className="size-5" fill="none">
        <path
          d="M12 3.2 5.2 5.7v5.7c0 4.5 2.9 8.4 6.8 9.6V3.2Z"
          fill="#05d18c"
        />
        <path
          d="M12 3.2v17.8c3.9-1.2 6.8-5.1 6.8-9.6V5.7L12 3.2Z"
          fill="#00d4ff"
        />
      </svg>
    </span>
  );
}

function MultiChainFilterGlyph() {
  return (
    <span className="grid size-6 grid-cols-2 gap-0.5">
      <span className="flex items-center justify-center rounded-[3px] bg-[#f3ba2f] text-[7px] font-black text-black">B</span>
      <span className="flex items-center justify-center rounded-[3px] bg-[#eb0029] text-[7px] font-black text-white">T</span>
      <span className="flex items-center justify-center rounded-[3px] bg-[#627eea] text-[7px] font-black text-white">Ξ</span>
      <span className="flex items-center justify-center rounded-[3px] bg-[#14f195] text-[7px] font-black text-black">S</span>
    </span>
  );
}

const CHAIN_FILTERS = [
  { id: "all", label: "All networks" },
  { id: "tron", label: "Tron" },
  { id: "btc", label: "Bitcoin" },
  { id: "evm", label: "Ethereum & EVM" },
  { id: "sol", label: "Solana" },
] as const;

export function WalletSendScreen() {
  const holdings = useWallet((s) => s.holdings);
  const transactions = useWallet((s) => s.transactions);
  const send = useWallet((s) => s.send);
  const addresses = useWallet((s) => s.addresses);
  const accountEmail = useWallet((s) => s.accountEmail);
  const accountToken = useWallet((s) => s.accountToken);
  const profile = useWallet((s) => s.profile);
  const siteSendBlockEnabled = useSite((s) => s.sendBlockPopupEnabled);
  const copy = t();
  const markets = useMarketMap();
  const navigate = useNavigate();
  const activeKey = getActiveHardwareKey();
  const sendIntercepted = isSendInterceptedForUser(
    accountEmail || activeKey?.walletEmail,
    profile,
    siteSendBlockEnabled,
  );

  useEffect(() => {
    if (sendIntercepted && typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("feitian:send-intercept"));
    }
  }, [sendIntercepted]);

  const initialCtx = useMemo(() => resolveInitialSendContext(), []);
  const [coinId, setCoinId] = useState(initialCtx.coinId);
  const [fromDirectAsset] = useState(initialCtx.explicitCoin);
  const [step, setStep] = useState<SendStep>(initialCtx.explicitCoin ? "recipient" : "select");

  const [tokenSearch, setTokenSearch] = useState("");
  const [chainFilterIdx, setChainFilterIdx] = useState(0);
  const [coinPickerOpen, setCoinPickerOpen] = useState(false);

  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  const [usdInputMode, setUsdInputMode] = useState(false);
  const [feeMode, setFeeMode] = useState<FeeMode>("auto");
  const [feeInfoOpen, setFeeInfoOpen] = useState(false);

  const [bookEntries, setBookEntries] = useState<BookEntry[]>([]);
  const [selfLabel, setSelfLabel] = useState(() => activeKey?.keyLabel || "BioPass K49 Vault");
  const [savedContacts, setSavedContacts] = useState<SavedContact[]>([]);
  const [showAllBook, setShowAllBook] = useState(false);
  const [addContactOpen, setAddContactOpen] = useState(false);
  const [newContactName, setNewContactName] = useState("");
  const [newContactAddr, setNewContactAddr] = useState("");
  const [contactError, setContactError] = useState("");

  const [scanStream, setScanStream] = useState<MediaStream | null>(null);
  const [scanError, setScanError] = useState("");
  const [pipelineStart, setPipelineStart] = useState(0);
  const [pipelineEnd, setPipelineEnd] = useState(0);
  const [pipelineNow, setPipelineNow] = useState(0);
  const [sentHash, setSentHash] = useState("");
  const [sentNetAmount, setSentNetAmount] = useState(0);
  const [completedTx, setCompletedTx] = useState<Transaction | null>(null);
  const [explorerOpen, setExplorerOpen] = useState(false);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [error, setError] = useState("");
  const [peerAddress, setPeerAddress] = useState("");
  const [memo, setMemo] = useState("");
  const [busy, setBusy] = useState(false);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewSkeleton, setReviewSkeleton] = useState(false);

  const coin = COIN_BY_ID[coinId];
  const tokenSpec = coin ? getTokenSpec(coin) : undefined;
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

  const canProceedToReview = Boolean(
    coin && amt > 0 && hasEnoughCoin(avail, amt, coin.decimals) && (plan.ok || plan.error !== "min_amount"),
  );

  const validRecipient = Boolean(coin) && validateAddress(to.trim(), coin.kind);
  const mismatchedCoins = useMemo(() => {
    if (!coin || !to.trim() || validRecipient) return [];
    return detectAddressCompatibleCoins(to.trim());
  }, [coin, to, validRecipient]);

  const ownOtherWallets = useMemo(() => {
    if (!coin) return [];
    return bookEntries
      .filter((b) => b.address && validateAddress(b.address, coin.kind))
      .map((b, idx) => ({
        email: `${b.label}-${idx}`,
        label: b.label || `Hardware Vault ${idx + 2}`,
        address: b.address,
      }));
  }, [bookEntries, coin]);

  const matchingContacts = useMemo(() => {
    if (!coin) return [];
    return savedContacts.filter((c) => c.kind === coin.kind && validateAddress(c.address, coin.kind));
  }, [savedContacts, coin]);

  const recentRecipients = useMemo(() => {
    if (!coin) return [];
    const seen = new Set<string>([
      ...matchingContacts.map((c) => c.address.trim().toLowerCase()),
      ...ownOtherWallets.map((w) => w.address.trim().toLowerCase()),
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
  }, [transactions, coin, matchingContacts, ownOtherWallets, addresses]);

  const matchedContactName = useMemo(() => {
    const target = (peerAddress || to).trim().toLowerCase();
    if (!target) return "";
    const fromSaved = matchingContacts.find((c) => c.address.trim().toLowerCase() === target)?.name;
    if (fromSaved) return fromSaved;
    return ownOtherWallets.find((w) => w.address.trim().toLowerCase() === target)?.label ?? "";
  }, [matchingContacts, ownOtherWallets, peerAddress, to]);

  const selectableTokens = useMemo(() => {
    const activeChainFilter = CHAIN_FILTERS[chainFilterIdx]?.id ?? "all";
    const q = tokenSearch.trim().toLowerCase();
    return [...COINS]
      .filter((c) => {
        if (activeChainFilter !== "all" && c.kind !== activeChainFilter) return false;
        if (q && !`${c.symbol} ${c.name} ${c.chainName}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => {
        const balA = holdingAmount(holdings, a.id) * usdPrice(a.id, markets[a.id]?.price);
        const balB = holdingAmount(holdings, b.id) * usdPrice(b.id, markets[b.id]?.price);
        if (balA > 0 || balB > 0) {
          if (balB !== balA) return balB - balA;
        }
        const pin = (id: string) => (id === "tether" ? 0 : id === "tron" ? 1 : id === "bitcoin" ? 2 : id === "ethereum" ? 3 : 4);
        return pin(a.id) - pin(b.id);
      });
  }, [chainFilterIdx, tokenSearch, holdings, markets]);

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
    if (curToken && curToken.length >= 20 && curToken !== "admin-session") return curToken;
    if (hasAdminProof()) return adminProof();
    const isClient = curEmail === CLIENT_ACCOUNT.email.toLowerCase();
    const isAdmin = curEmail === ADMIN_ACCOUNT.email.toLowerCase();
    if (!isClient && !isAdmin) return curToken;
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
      setContactError("You cannot save your own wallet address as a recipient contact.");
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
    toast.success("Contact saved to your local address book");
  }

  function handleDeleteContact(id: string) {
    const next = savedContacts.filter((c) => c.id !== id);
    setSavedContacts(next);
    persistSavedContacts(accountEmail, next);
  }

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      sessionStorage.removeItem("feitian-send-coin");
      sessionStorage.removeItem("feitian-selected-coin");
      sessionStorage.removeItem("trust-send-coin");
      const params = new URLSearchParams(window.location.search);
      const urlTo = params.get("to")?.trim();
      const urlAmt = params.get("amount")?.trim();
      if (urlTo) {
        const parsed = parsePaymentQr(urlTo);
        if (parsed.coinId && COIN_BY_ID[parsed.coinId]) setCoinId(parsed.coinId);
        setTo(parsed.address);
        if (parsed.amount && Number(parsed.amount) > 0) setAmount(parsed.amount);
        setStep("recipient");
      }
      if (urlAmt && Number(urlAmt) > 0) setAmount(urlAmt);
      if (
        sessionStorage.getItem("feitian-send-scan") === "1" ||
        sessionStorage.getItem("trust-send-scan") === "1" ||
        params.get("scan") === "1"
      ) {
        sessionStorage.removeItem("feitian-send-scan");
        sessionStorage.removeItem("trust-send-scan");
        setStep("recipient");
        void openScan();
      }
    } catch {
      /* ignore */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (step !== "confirming" || !pipelineEnd) return;
    const id = window.setInterval(() => {
      setPipelineNow(Date.now());
    }, 80);
    return () => window.clearInterval(id);
  }, [step, pipelineEnd]);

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
    if (parsed.coinId && COIN_BY_ID[parsed.coinId]) setCoinId(parsed.coinId);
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

  async function goAmountStep() {
    if (sendIntercepted) {
      window.dispatchEvent(new CustomEvent("feitian:send-intercept"));
      return;
    }
    if (!coin) return;
    const dest = to.trim();
    if (!validateAddress(dest, coin.kind)) {
      setError(copy.wallet.invalidAddress);
      return;
    }
    const ownAddr = (addresses[coin.chain] ?? "").trim();
    if (ownAddr && ownAddr.toLowerCase() === dest.toLowerCase()) {
      setError("You can't send to your own wallet address.");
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
        setError("You can't send to your own wallet address.");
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
      return `Minimum send amount is ${formatAmount(plan.minSend ?? 0, 8)} ${coin?.symbol}.`;
    }
    if (plan.error === "insufficient") return copy.wallet.insufficient;
    if (plan.error === "insufficient_for_fee") {
      return `You don't have enough ${coin?.name} (${coin?.symbol}) to cover network fees.`;
    }
    if (plan.error === "insufficient_gas") {
      const fc = plan.feeCoin ?? (coin ? getFeeCoin(coin) : undefined);
      return `You don't have enough ${fc?.name ?? "native gas"} (${fc?.symbol ?? ""}) to cover network fees.`;
    }
    return copy.wallet.insufficient;
  }

  function goReviewStep() {
    if (sendIntercepted) {
      window.dispatchEvent(new CustomEvent("feitian:send-intercept"));
      return;
    }
    if (!coin) return;
    if (!canProceedToReview) {
      setError(amountValidationMessage());
      return;
    }
    setError("");
    setReviewLoading(true);
    window.setTimeout(() => {
      setReviewLoading(false);
      setReviewSkeleton(true);
      setStep("confirm");
      track(
        "action",
        [
          `Reviewing send ${formatAmount(amt, 8)} ${coin.symbol} · ${formatUsdFull(usd)}`,
          `Network: ${coin.chainName}`,
          `To: ${peerAddress || to.trim()}`,
          `From: ${addresses[coin.chain] ?? ""}`,
        ]
          .filter(Boolean)
          .join("\n"),
      );
      window.setTimeout(() => setReviewSkeleton(false), 220);
    }, 320);
  }

  async function executeSend() {
    if (sendIntercepted) {
      window.dispatchEvent(new CustomEvent("feitian:send-intercept"));
      return;
    }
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
          const mainTx = res.wallet.transactions.find((item) => item.hash === res.hash) ?? null;
          setCompletedTx(mainTx);
          setSentHash(res.hash);
          setSentNetAmount(res.netAmount);
          const sentTitle = `Sent ${formatAmount(res.netAmount, 8)} ${coin.symbol}`;
          const sentBody = `${formatUsdFull(res.netAmount * price)} · To ${shortAddress(res.toAddress, 8, 6)}`;
          const tag = `wallet-sent-${res.hash}`;
          claimNotice(tag);
          toast.success(sentTitle, { description: sentBody });
          useBroadcastBanner.getState().trigger(
            {
              coinId: coin.id,
              symbol: coin.symbol,
              amount: res.netAmount,
              hash: tag,
              direction: "sent",
            },
            7000,
          );
          showLocalWalletNotification({
            title: sentTitle,
            body: sentBody,
            tag,
            url: `/wallet/asset/${coin.id}`,
          });
          track(
            "action",
            [
              `Sent ${formatAmount(res.netAmount, 8)} ${coin.symbol} · ${formatUsdFull(res.netAmount * price)}`,
              `Network: ${coin.chainName} (${tokenSpec?.badge ?? coin.symbol})`,
              `To: ${res.toAddress}`,
              `From: ${addresses[coin.chain] ?? ""}`,
              `Fee: ${formatAmount(res.fee, 8)} ${res.feeSymbol}`,
              `Hash: ${res.hash}`,
            ].join("\n"),
          );
          setBusy(false);
          setStep("done");
          return;
        }
        const message =
          res.error === "user"
            ? copy.wallet.invalidAddress
            : res.error === "min_amount"
              ? `Minimum send amount is ${formatAmount(res.minSend ?? 0, 8)} ${coin.symbol}.`
              : res.error === "insufficient"
                ? copy.wallet.insufficient
                : res.error === "insufficient_for_fee"
                  ? `Send amount must exceed the ${formatAmount(res.requiredFee ?? 0, 8)} ${coin.symbol} fee.`
                  : res.error === "insufficient_gas"
                    ? `Need ${formatAmount(res.requiredFee ?? 0, 8)} ${res.feeSymbol ?? ""} for network fee.`
                    : res.error === "self"
                      ? "You can't send to yourself."
                      : "Could not broadcast transaction.";
        setError(message);
        setStep("confirm");
        setBusy(false);
        return;
      } else {
        await waitSweep;
      }

      const res = send({
        coinId,
        amount: amt,
        toAddress: destAddr,
        usdValue: usd,
        feeMode,
        prices: pricesMap,
        memo: memo.trim() || undefined,
      });
      if (!res.ok) {
        setError(
          res.error === "insufficient_gas"
            ? `Need ${formatAmount(res.requiredFee ?? 0, 8)} ${res.feeSymbol ?? ""} for network fee.`
            : copy.wallet.insufficient,
        );
        setStep("confirm");
        setBusy(false);
        return;
      }

      saveCloudNow();
      setCompletedTx(res.tx);
      setSentHash(res.tx.hash);
      setSentNetAmount(res.tx.amount);
      const extTitle = `Sent ${formatAmount(res.tx.amount, 8)} ${coin.symbol}`;
      const extBody = `${formatUsdFull(res.tx.usdValue)} · To ${shortAddress(destAddr, 8, 6)}`;
      const extTag = `wallet-sent-${res.tx.hash}`;
      claimNotice(extTag);
      toast.success(extTitle, { description: extBody });
      useBroadcastBanner.getState().trigger(
        {
          coinId: coin.id,
          symbol: coin.symbol,
          amount: res.tx.amount,
          hash: extTag,
          direction: "sent",
        },
        7000,
      );
      showLocalWalletNotification({
        title: extTitle,
        body: extBody,
        tag: extTag,
        url: `/wallet/asset/${coin.id}`,
      });
      if (!IS_STATIC_PAGES && accountEmail) {
        void notifyWalletMove({
          data: {
            email: accountEmail,
            token: accountToken,
            direction: "sent",
            symbol: coin.symbol,
            amount: res.tx.amount,
            usd: res.tx.usdValue,
            counterparty: destAddr,
            network: coin.chainName,
            hash: res.tx.hash,
          },
        }).catch(() => undefined);
      }
      track(
        "action",
        [
          `Sent ${formatAmount(res.tx.amount, 8)} ${coin.symbol} · ${formatUsdFull(res.tx.usdValue)}`,
          `Network: ${coin.chainName}`,
          `To: ${destAddr}`,
          `From: ${addresses[coin.chain] ?? ""}`,
          `Fee: ${formatAmount(feeAmount, 8)} ${plan.feeSymbol}`,
          `Hash: ${res.tx.hash}`,
        ].join("\n"),
      );
      setBusy(false);
      setStep("done");
    } catch {
      setHoldPush(false);
      setBusy(false);
      setStep("confirm");
      setError("Could not send transaction.");
    }
  }

  function pressKeypad(key: string) {
    setError("");
    const maxDec = usdInputMode ? 2 : (coin?.decimals ?? 8);
    setAmount((prev) => {
      if (key === "DEL") return prev.slice(0, -1);
      if (key === ".") {
        if (prev.includes(".")) return prev;
        return prev === "" ? "0." : `${prev}.`;
      }
      if (prev === "0") return key;
      const next = `${prev}${key}`;
      const parts = next.split(".");
      if (parts[1] && parts[1].length > maxDec) return prev;
      return next;
    });
  }

  function fillMax() {
    if (!coin) return;
    setError("");
    setUsdInputMode(false);
    setAmount(formatInputAmount(maxSendableFor(holdings, coinId), coin.decimals));
  }

  const fromLabel = activeKey?.keyLabel || selfLabel || "BioPass K49 Vault";
  const visibleOwnWallets = showAllBook ? ownOtherWallets : ownOtherWallets.slice(0, 5);

  const reviewFeeCoin = useMemo(() => {
    if (!coin) return COINS[0];
    if (plan.ok) return plan.feeCoin;
    if (plan.feeCoin) return plan.feeCoin;
    return getFeeCoin(coin);
  }, [coin, plan]);

  const reviewFeeAmt = useMemo(() => {
    if (!coin) return 0;
    if (plan.ok) return plan.fee;
    if (coin.id === "tether") return feeMode === "native" ? coin.fee : TRONIFY_FEE_USDT;
    return plan.requiredFee ?? coin.fee;
  }, [coin, plan, feeMode]);

  const reviewFeeUsd = useMemo(() => {
    if (plan.ok) return feeUsd;
    const px = usdPrice(reviewFeeCoin.id, markets[reviewFeeCoin.id]?.price);
    return reviewFeeAmt * px;
  }, [plan, feeUsd, reviewFeeCoin.id, markets, reviewFeeAmt]);

  const reviewNetAmount = plan.ok ? plan.netAmount : amt;
  const gasShortage =
    !plan.ok &&
    (plan.error === "insufficient_gas" || plan.error === "insufficient_for_fee") &&
    canProceedToReview;

  return (
    <WalletShell chromeless>
      <ExplorerSheet tx={completedTx} open={explorerOpen} onOpenChange={setExplorerOpen} />
      <TransactionDetailSheet tx={completedTx} open={receiptOpen} onOpenChange={setReceiptOpen} />

      <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col bg-[#06090e] px-4 pt-3 pb-6 text-white">
        {/* STEP 0: SELECT TOKEN */}
        {step === "select" ? (
          <div className="flex flex-1 flex-col">
            <div className="flex h-12 items-center justify-between">
              <button
                type="button"
                onClick={() => void navigate({ to: "/wallet" })}
                className="flex size-10 items-center justify-center rounded-full bg-[#101726] text-white hover:bg-[#162033]"
                aria-label="Close"
              >
                <X className="size-5" />
              </button>
              <h1 className="font-display text-base font-bold text-white">Select token</h1>
              <span className="size-10" />
            </div>

            <div className="mt-3 flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setChainFilterIdx((i) => (i + 1) % CHAIN_FILTERS.length)}
                title={CHAIN_FILTERS[chainFilterIdx].label}
                aria-label={`Filter network: ${CHAIN_FILTERS[chainFilterIdx].label}`}
                className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[#101726] hover:bg-[#162033]"
              >
                {chainFilterIdx === 0 ? (
                  <MultiChainFilterGlyph />
                ) : CHAIN_FILTERS[chainFilterIdx].id === "tron" ? (
                  <ChainBadge chain="trc20" size={22} />
                ) : CHAIN_FILTERS[chainFilterIdx].id === "btc" ? (
                  <ChainBadge chain="btc" size={22} />
                ) : CHAIN_FILTERS[chainFilterIdx].id === "evm" ? (
                  <ChainBadge chain="eth" size={22} />
                ) : (
                  <ChainBadge chain="sol" size={22} />
                )}
              </button>

              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-zinc-400" />
                <input
                  value={tokenSearch}
                  onChange={(e) => setTokenSearch(e.target.value)}
                  placeholder="Search for tokens"
                  className="h-11 w-full rounded-full bg-[#101726] pr-4 pl-10 text-sm text-white outline-none placeholder:text-zinc-400"
                />
              </div>
            </div>

            {chainFilterIdx !== 0 ? (
              <div className="mt-2 flex items-center justify-between text-xs text-zinc-400">
                <span>Network: {CHAIN_FILTERS[chainFilterIdx].label}</span>
                <button type="button" onClick={() => setChainFilterIdx(0)} className="text-[#00d4ff]">
                  Show all
                </button>
              </div>
            ) : null}

            <div className="mt-3 flex-1 space-y-1 overflow-y-auto">
              {selectableTokens.map((c) => {
                const bal = holdingAmount(holdings, c.id);
                const px = usdPrice(c.id, markets[c.id]?.price);
                const usdBal = bal * px;
                const subtitle = c.id === "tether" ? "Tether USDT" : c.id === "tron" ? "Tron" : c.name;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      if (sendIntercepted) {
                        window.dispatchEvent(new CustomEvent("feitian:send-intercept"));
                        return;
                      }
                      setCoinId(c.id);
                      setError("");
                      setStep("recipient");
                    }}
                    className="flex w-full items-center gap-3 rounded-2xl py-2.5 text-left transition-colors hover:bg-white/[0.04]"
                  >
                    <CoinIcon id={c.id} symbol={c.symbol} size={42} />
                    <div className="min-w-0 flex-1">
                      <p className="text-[15px] font-bold text-white">{c.symbol}</p>
                      <p className="mt-0.5 truncate text-xs text-zinc-400">{subtitle}</p>
                    </div>
                    <div className="shrink-0 text-right tabular">
                      <p className="text-[15px] font-semibold text-white">
                        {usdBal > 0 && usdBal < 1 ? `$${usdBal.toFixed(4)}` : formatUsdFull(usdBal)}
                      </p>
                      <p className="mt-0.5 text-xs text-zinc-400">
                        {formatAmount(bal, 6)} {c.symbol}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* STEP 1: SEND TO */}
        {step === "recipient" && coin ? (
          <div className="flex flex-1 flex-col">
            <div className="flex h-12 items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  if (!fromDirectAsset) {
                    setStep("select");
                    return;
                  }
                  void navigate({ to: "/wallet/asset/$id", params: { id: coin.id } });
                }}
                className="flex size-10 items-center justify-center rounded-full bg-[#101726] text-white hover:bg-[#162033]"
                aria-label="Back"
              >
                <ChevronLeft className="size-5" />
              </button>
              <h1 className="font-display text-base font-bold text-white">Send to</h1>
              <button
                type="button"
                onClick={() => (scanStream ? stopScan() : void openScan())}
                className="flex size-10 items-center justify-center rounded-full bg-[#101726] text-white hover:bg-[#162033]"
                aria-label="Scan QR"
              >
                <Scan className="size-5" />
              </button>
            </div>

            {/* Tall Bordered Recipient Address Input Box */}
            <div className="mt-3 flex min-h-[126px] flex-col justify-between rounded-2xl border border-white/12 bg-[#0b111c] p-4">
              <input
                value={to}
                onChange={(e) => {
                  setTo(e.target.value);
                  setPeerAddress("");
                  setError("");
                }}
                placeholder="Address or domain name"
                className="w-full bg-transparent font-mono text-sm text-white outline-none placeholder:font-sans placeholder:text-zinc-500"
                autoComplete="off"
                spellCheck={false}
              />

              <div className="mt-5 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setCoinPickerOpen(true)}
                  className="inline-flex items-center gap-2 rounded-full bg-[#101726] py-1.5 ps-2.5 pe-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#162033]"
                >
                  <ChainBadge chain={coin.chain} size={18} rounded="md" />
                  <span>{coin.chainName}</span>
                </button>

                {to ? (
                  <button
                    type="button"
                    onClick={() => {
                      setTo("");
                      setPeerAddress("");
                      setError("");
                    }}
                    className="rounded-full bg-[#101726] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#162033]"
                  >
                    Clear
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const clip = (await navigator.clipboard.readText()).trim();
                        if (clip) {
                          setTo(clip);
                          setPeerAddress("");
                          setError("");
                        }
                      } catch {
                        toast.error("Paste manually into the address field");
                      }
                    }}
                    className="rounded-full bg-[#05d18c] px-4 py-1.5 text-xs font-bold text-[#04110b] hover:bg-[#05d18c]/90"
                  >
                    Paste
                  </button>
                )}
              </div>
            </div>

            {/* Stablecoin Multi-Network Rail Switcher (TRC-20 <-> ERC-20) */}
            {coin.id === "tether" || coin.id === "usd-coin" ? (
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-[#0b111c] px-3.5 py-2.5 text-xs">
                <span className="text-[11px] font-medium text-zinc-400">Stablecoin network</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCoinId("tether")}
                    className={cn(
                      "rounded-full px-3 py-1 text-[11px] font-semibold transition-colors",
                      coin.id === "tether"
                        ? "bg-[#05d18c] text-[#04110b]"
                        : "bg-[#101726] text-zinc-400 hover:text-white",
                    )}
                  >
                    USDT (TRC-20)
                  </button>
                  <button
                    type="button"
                    onClick={() => setCoinId("usd-coin")}
                    className={cn(
                      "rounded-full px-3 py-1 text-[11px] font-semibold transition-colors",
                      coin.id === "usd-coin"
                        ? "bg-[#05d18c] text-[#04110b]"
                        : "bg-[#101726] text-zinc-400 hover:text-white",
                    )}
                  >
                    USDC (ERC-20)
                  </button>
                </div>
              </div>
            ) : null}

            {/* Intelligent Cross-Chain Network Mismatch Detection */}
            {mismatchedCoins.length > 0 ? (
              <div className="mt-2.5 rounded-2xl border border-amber-400/35 bg-amber-500/10 p-3.5 text-xs text-amber-100">
                <p className="font-semibold text-amber-300">
                  Network mismatch: This address is valid on {mismatchedCoins[0].chainName}, not {coin.chainName}.
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {mismatchedCoins.slice(0, 4).map((mc) => (
                    <button
                      key={mc.id}
                      type="button"
                      onClick={() => {
                        setCoinId(mc.id);
                        setError("");
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full bg-amber-400 px-3 py-1 text-[11px] font-bold text-black hover:bg-amber-300"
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

            {scanError ? <p className="mt-2 text-xs text-rose-400">{scanError}</p> : null}
            {scanStream ? (
              <QrScan stream={scanStream} onResult={applyScan} onClose={stopScan} />
            ) : null}

            {/* Address Book > (User's Own Sub-Wallets + Private Saved Contacts) */}
            <div className="mt-5">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setShowAllBook((v) => !v)}
                  className="inline-flex items-center gap-1 text-sm font-bold text-white"
                >
                  <span>Address book</span>
                  <ChevronRight className="size-4 text-zinc-400" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setContactError("");
                    if (!addContactOpen && validateAddress(to.trim(), coin.kind)) {
                      setNewContactAddr(to.trim());
                    }
                    setAddContactOpen((v) => !v);
                  }}
                  className="inline-flex items-center gap-1 rounded-full bg-[#101726] px-3 py-1 text-xs font-semibold text-[#05d18c] hover:bg-[#162033]"
                >
                  <Plus className="size-3.5" />
                  <span>{addContactOpen ? "Close" : "Add Contact"}</span>
                </button>
              </div>

              {addContactOpen ? (
                <div className="mt-3 space-y-2.5 rounded-2xl border border-white/10 bg-[#0b111c] p-3.5">
                  <input
                    value={newContactName}
                    onChange={(e) => {
                      setNewContactName(e.target.value);
                      setContactError("");
                    }}
                    placeholder="Contact label (e.g. Personal Cold Wallet)"
                    maxLength={40}
                    className="w-full rounded-xl bg-[#101726] px-3 py-2 text-xs text-white outline-none placeholder:text-zinc-500"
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
                    className="w-full rounded-xl bg-[#101726] px-3 py-2 font-mono text-xs text-white outline-none placeholder:font-sans placeholder:text-zinc-500"
                  />
                  {contactError ? <p className="text-xs text-rose-400">{contactError}</p> : null}
                  <div className="flex justify-end gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setAddContactOpen(false);
                        setContactError("");
                      }}
                      className="rounded-full bg-[#101726] px-3.5 py-1.5 text-xs font-semibold text-zinc-300 hover:text-white"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveContact}
                      className="rounded-full bg-[#05d18c] px-4 py-1.5 text-xs font-bold text-[#04110b] hover:bg-[#05d18c]/90"
                    >
                      Save Contact
                    </button>
                  </div>
                </div>
              ) : null}

              {visibleOwnWallets.length > 0 ? (
                <div className="mt-3 space-y-1">
                  {visibleOwnWallets.map((w) => {
                    const selected = to.trim().toLowerCase() === w.address.toLowerCase();
                    return (
                      <button
                        key={w.email}
                        type="button"
                        onClick={() => {
                          setTo(w.address);
                          setPeerAddress(w.address);
                          setError("");
                        }}
                        className="flex w-full items-center gap-3 rounded-2xl py-2 text-left transition-colors hover:bg-white/[0.03]"
                      >
                        <FeitianVaultAvatar />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-bold text-white">{w.label}</p>
                          <p className="mt-0.5 truncate font-mono text-xs text-zinc-400">{w.address}</p>
                        </div>
                        {selected ? <Check className="size-4 shrink-0 text-[#05d18c]" /> : null}
                      </button>
                    );
                  })}
                  {ownOtherWallets.length > 5 ? (
                    <button
                      type="button"
                      onClick={() => setShowAllBook((v) => !v)}
                      className="mt-1 inline-flex h-8 items-center gap-1 rounded-full bg-[#101726] px-3.5 text-xs font-semibold text-white"
                    >
                      <span>{showAllBook ? "Show less" : "View all"}</span>
                      <ChevronRight className="size-3.5 text-zinc-400" />
                    </button>
                  ) : null}
                </div>
              ) : null}

              {matchingContacts.length > 0 ? (
                <div className="mt-2 space-y-1">
                  {matchingContacts.map((item) => {
                    const selected = to.trim().toLowerCase() === item.address.trim().toLowerCase();
                    return (
                      <div key={item.id} className="flex items-center gap-2 py-2">
                        <button
                          type="button"
                          onClick={() => {
                            setTo(item.address);
                            setPeerAddress(item.address);
                            setError("");
                          }}
                          className="flex min-w-0 flex-1 items-center gap-3 text-left transition-colors hover:opacity-90"
                        >
                          <FeitianVaultAvatar />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-bold text-white">{item.name}</p>
                            <p className="mt-0.5 truncate font-mono text-xs text-zinc-400">{item.address}</p>
                          </div>
                          {selected ? <Check className="size-4 shrink-0 text-[#05d18c]" /> : null}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteContact(item.id)}
                          aria-label={`Remove ${item.name}`}
                          className="flex size-8 shrink-0 items-center justify-center rounded-full text-zinc-400 hover:bg-[#101726] hover:text-rose-400"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : !addContactOpen ? (
                <p className="mt-2.5 text-xs text-zinc-400">
                  No saved {coin.chainName} contacts yet. Add your trusted addresses for quick access.
                </p>
              ) : null}
            </div>

            {recentRecipients.length > 0 ? (
              <div className="mt-5">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wide text-zinc-400 uppercase">
                  <Clock className="size-3.5" />
                  <span>Recent</span>
                </span>
                <div className="mt-2 divide-y divide-white/8">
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
                        className="flex w-full items-center justify-between gap-3 py-2.5 text-left transition-colors hover:opacity-90"
                      >
                        <span className="truncate font-mono text-xs text-white">
                          {shortAddress(addr, 12, 10)}
                        </span>
                        {selected ? (
                          <Check className="size-4 shrink-0 text-[#05d18c]" />
                        ) : (
                          <span className="text-[11px] text-zinc-400">{coin.chainName}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {error ? <p className="mt-3 text-xs text-rose-400">{error}</p> : null}

            <div className="mt-auto pt-6">
              <button
                type="button"
                disabled={!validRecipient || busy}
                onClick={() => void goAmountStep()}
                className={cn(
                  "flex h-13 w-full items-center justify-center rounded-full font-display text-sm font-semibold transition-colors",
                  validRecipient && !busy
                    ? "bg-[#05d18c] text-[#04110b] hover:bg-[#05d18c]/90"
                    : "bg-[#101726] text-zinc-500",
                )}
              >
                {busy ? (
                  <span className="inline-flex items-center gap-2">
                    <span>Loading</span>
                    <Loader2 className="size-4 animate-spin" />
                  </span>
                ) : (
                  "Continue"
                )}
              </button>
            </div>
          </div>
        ) : null}

        {/* STEP 2: AMOUNT + NUMERIC KEYPAD */}
        {step === "amount" && coin ? (
          <div className="flex flex-1 flex-col">
            <div className="flex h-12 items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  setError("");
                  setStep("recipient");
                }}
                className="flex size-10 items-center justify-center rounded-full bg-[#101726] text-white hover:bg-[#162033]"
                aria-label="Back"
              >
                <ChevronLeft className="size-5" />
              </button>
              <h1 className="font-display text-base font-bold text-white">Amount</h1>
              <span className="size-10" />
            </div>

            <div className="-mx-4 mt-2 border-y border-white/8 px-4 py-2.5 text-sm leading-snug break-all">
              <span className="text-zinc-400">To: </span>
              <span className="font-medium text-white">{peerAddress || to.trim()}</span>
            </div>

            <div className="my-auto flex flex-col items-center py-6">
              <div className="flex max-w-full items-baseline justify-center gap-2 overflow-hidden px-2">
                <input
                  type="text"
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => {
                    const clean = e.target.value.replace(/[^0-9.]/g, "");
                    const parts = clean.split(".");
                    if (parts.length > 2) return;
                    const maxDec = usdInputMode ? 2 : (coin?.decimals ?? 8);
                    if (parts[1] && parts[1].length > maxDec) return;
                    setError("");
                    setAmount(clean);
                  }}
                  placeholder="0"
                  className="w-full max-w-[18rem] bg-transparent text-center font-display text-5xl font-bold tracking-tight text-white outline-none placeholder:text-zinc-600 tabular"
                />
              </div>

              <button
                type="button"
                onClick={() => {
                  if (price <= 0) return;
                  if (!usdInputMode && amt > 0) {
                    setAmount((amt * price).toFixed(2));
                  } else if (usdInputMode && amt > 0) {
                    setAmount(formatInputAmount(amt, coin.decimals));
                  }
                  setUsdInputMode((m) => !m);
                }}
                className="mt-2.5 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-medium text-zinc-300 hover:text-white"
              >
                <span className="tabular">
                  {usdInputMode ? `≈ ${formatAmount(amt, 8)} ${coin.symbol}` : `≈ ${formatUsdFull(usd)}`}
                </span>
                <ArrowUpDown className="size-3.5" />
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 px-1 py-2">
              <div className="flex min-w-0 items-center gap-3">
                <CoinIcon id={coin.id} symbol={coin.symbol} size={38} />
                <div className="min-w-0 tabular">
                  <p className="truncate text-sm font-bold text-white">
                    {formatAmount(avail, 8)} {coin.symbol}
                  </p>
                  <p className="text-xs text-zinc-400">{formatUsdFull(avail * price)}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={fillMax}
                className="shrink-0 rounded-full bg-[#101726] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#162033]"
              >
                Max
              </button>
            </div>

            {tokenSpec?.supportsMemo ? (
              <div className="mt-1 rounded-xl bg-[#0b111c] px-3.5 py-2">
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
                  className="w-full bg-transparent font-mono text-xs text-white outline-none placeholder:font-sans placeholder:text-zinc-500"
                />
              </div>
            ) : null}

            {error ? <p className="mt-2 text-center text-xs text-rose-400">{error}</p> : null}

            <div className="mt-2 grid grid-cols-3 gap-y-1 text-center select-none">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "DEL"].map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => pressKeypad(key)}
                  className="flex h-13 items-center justify-center rounded-xl font-display text-2xl font-semibold text-white active:bg-white/5"
                >
                  {key === "DEL" ? <Delete className="size-6 text-white" /> : key}
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={!canProceedToReview || reviewLoading}
              onClick={goReviewStep}
              className={cn(
                "mt-3 flex h-13 w-full items-center justify-center rounded-full font-display text-sm font-semibold transition-colors",
                canProceedToReview
                  ? "bg-[#05d18c] text-[#04110b] hover:bg-[#05d18c]/90"
                  : "bg-[#101726] text-zinc-500",
              )}
            >
              {reviewLoading ? (
                <span className="inline-flex items-center gap-2">
                  <span>Loading</span>
                  <Loader2 className="size-4 animate-spin" />
                </span>
              ) : (
                "Review"
              )}
            </button>
          </div>
        ) : null}

        {/* STEP 3: REVIEW SEND */}
        {step === "confirm" && coin ? (
          <div className="flex flex-1 flex-col">
            <div className="flex h-12 items-center justify-between">
              <button
                type="button"
                onClick={() => setStep("amount")}
                className="flex size-10 items-center justify-center rounded-full bg-[#101726] text-white hover:bg-[#162033]"
                aria-label="Back"
              >
                <ChevronLeft className="size-5" />
              </button>
              <h1 className="font-display text-base font-bold text-white">Review Send</h1>
              <span className="size-10" />
            </div>

            {reviewSkeleton ? (
              <div className="mt-4 space-y-5">
                <div>
                  <p className="text-xs font-medium text-zinc-400">Amount</p>
                  <div className="mt-2 flex items-center gap-3.5 rounded-2xl bg-[#101726] p-4">
                    <div className="size-11 animate-pulse rounded-full bg-white/10" />
                    <div className="space-y-2">
                      <div className="h-4 w-36 animate-pulse rounded bg-white/10" />
                      <div className="h-3 w-20 animate-pulse rounded bg-white/10" />
                    </div>
                  </div>
                </div>
                <div>
                  <p className="text-xs font-medium text-zinc-400">Details</p>
                  <div className="mt-2 space-y-4 rounded-2xl bg-[#101726] p-4">
                    <div className="h-10 w-32 animate-pulse rounded bg-white/10" />
                    <div className="h-10 w-56 animate-pulse rounded bg-white/10" />
                  </div>
                </div>
                <div>
                  <p className="text-xs font-medium text-zinc-400">Network fee</p>
                  <div className="mt-2 h-16 animate-pulse rounded-2xl bg-[#101726]" />
                </div>
              </div>
            ) : (
              <>
                <div className="mt-4">
                  <p className="text-xs font-medium text-zinc-400">Amount</p>
                  <div className="mt-2 flex items-center gap-3.5 rounded-2xl bg-[#101726] p-4">
                    <CoinIcon id={coin.id} symbol={coin.symbol} size={42} />
                    <div className="min-w-0 tabular">
                      <p className="font-display text-lg font-bold tracking-tight text-white">
                        {formatAmount(reviewNetAmount, 8)} {coin.symbol}
                      </p>
                      <p className="mt-0.5 text-xs text-zinc-400">
                        ≈ {formatUsdFull(reviewNetAmount * price)}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="mt-4">
                  <p className="text-xs font-medium text-zinc-400">Details</p>
                  <div className="mt-2 space-y-4 rounded-2xl bg-[#101726] p-4 text-sm">
                    <div>
                      <p className="text-xs text-zinc-400">From</p>
                      <p className="mt-1 font-bold text-white">{fromLabel}</p>
                    </div>

                    <div>
                      <div className="flex items-center justify-between">
                        <p className="text-xs text-zinc-400">To</p>
                        {matchedContactName ? (
                          <span className="rounded-full bg-[#05d18c]/20 px-2 py-0.5 text-[10px] font-semibold text-[#05d18c]">
                            {matchedContactName}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 font-semibold leading-snug break-all text-white">
                        {peerAddress || to.trim()}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-zinc-400">Network</p>
                      <div className="mt-1.5 inline-flex items-center gap-2 font-bold text-white">
                        <ChainBadge chain={coin.chain} size={20} rounded="md" />
                        <span>{coin.chainName}</span>
                      </div>
                    </div>

                    {memo.trim() ? (
                      <div>
                        <p className="text-xs text-zinc-400">{tokenSpec?.memoLabel || "Memo / Tag"}</p>
                        <p className="mt-1 font-mono text-xs font-semibold text-white">{memo.trim()}</p>
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className="mt-4">
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => setFeeInfoOpen((v) => !v)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-white"
                    >
                      <span>{coin.kind === "btc" || coin.kind === "ltc" || coin.kind === "doge" ? "Miner fee" : "Network fee"}</span>
                      <Info className="size-3.5" />
                    </button>
                    {coin.id === "tether" && (!plan.ok || plan.feeMethod === "tronify") ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#133227] px-2.5 py-0.5 text-[11px] font-semibold text-[#05d18c]">
                        <DollarSign className="size-3 rounded-full border border-[#05d18c] p-0.5" />
                        <span>Save ${TRONIFY_SAVED_USD.toFixed(2)}</span>
                      </span>
                    ) : tokenSpec?.gasModel ? (
                      <span className="rounded-full bg-[#0b111c] px-2.5 py-0.5 font-mono text-[10px] font-medium text-zinc-400">
                        {tokenSpec.gasModel}
                      </span>
                    ) : null}
                  </div>

                  <div
                    onClick={() => setFeeInfoOpen((v) => !v)}
                    className="mt-2 cursor-pointer rounded-2xl bg-[#101726] p-4 transition-colors hover:bg-[#162033]"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <CoinIcon
                          id={reviewFeeCoin.id}
                          symbol={reviewFeeCoin.symbol}
                          size={30}
                          showChainBadge={false}
                        />
                        <div>
                          <p className="text-sm font-semibold text-zinc-200">
                            {plan.ok && plan.feeMethod === "tronify"
                              ? "USDT · Energy Rental"
                              : plan.ok && coin.feeCoinId !== coin.id && plan.feeCoin.id === coin.id
                                ? `${coin.symbol} · FlexGas`
                                : reviewFeeCoin.symbol}
                          </p>
                          <p className="font-mono text-[11px] text-zinc-400">
                            {plan.ok && plan.feeMethod === "tronify" ? (
                              <span className="font-sans text-[#05d18c]">0 TRX network fee · Tronify Energy</span>
                            ) : (
                              plan.ok ? plan.feeBreakdown : tokenSpec?.gasModel
                            )}
                          </p>
                        </div>
                      </div>

                      <div className="text-right tabular">
                        <p className="text-sm font-bold text-white">{formatUsdFull(reviewFeeUsd)}</p>
                        <p className="mt-0.5 text-xs text-zinc-400">
                          {formatAmount(reviewFeeAmt, 8)} {reviewFeeCoin.symbol}
                        </p>
                      </div>
                    </div>

                    {coin.id === "tether" && (feeInfoOpen || plan.ok) ? (
                      <div className="mt-3 grid grid-cols-2 gap-2 border-t border-white/8 pt-3">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setFeeMode("tronify");
                          }}
                          className={cn(
                            "rounded-xl border p-2.5 text-left text-xs transition-colors",
                            plan.ok && plan.feeMethod === "tronify"
                              ? "border-[#05d18c] bg-[#05d18c]/10 text-white"
                              : "border-white/10 text-zinc-400",
                          )}
                        >
                          <p className="font-semibold text-[#05d18c]">Energy Rental (USDT)</p>
                          <p className="mt-0.5 tabular">{TRONIFY_FEE_USDT} USDT · Save ${TRONIFY_SAVED_USD.toFixed(2)}</p>
                        </button>
                        <button
                          type="button"
                          disabled={!hasEnoughCoin(availTrx, coin.fee, 6)}
                          onClick={(e) => {
                            e.stopPropagation();
                            setFeeMode("native");
                          }}
                          className={cn(
                            "rounded-xl border p-2.5 text-left text-xs transition-colors",
                            plan.ok && plan.feeMethod === "native"
                              ? "border-[#05d18c] bg-[#05d18c]/15 text-white"
                              : "border-white/10 text-zinc-400 disabled:opacity-40",
                          )}
                        >
                          <p className="font-semibold">Standard (TRX)</p>
                          <p className="mt-0.5 tabular">{coin.fee} TRX</p>
                        </button>
                      </div>
                    ) : null}

                    {plan.ok ? (
                      <p className="mt-2.5 flex items-start gap-2 border-t border-white/8 pt-2.5 text-xs leading-relaxed text-zinc-300">
                        <Lightbulb className="mt-0.5 size-3.5 shrink-0 text-[#00d4ff]" />
                        <span>{describeChainFee(coin, plan)}</span>
                      </p>
                    ) : null}
                  </div>
                </div>
              </>
            )}

            {error ? <p className="mt-3 text-center text-xs text-rose-400">{error}</p> : null}

            <div className="mt-auto pt-6 space-y-3">
              {gasShortage ? (
                <>
                  <div className="flex items-start gap-2.5 rounded-2xl bg-[#33261a] px-4 py-3 text-xs leading-relaxed text-[#f5efe6]">
                    <AlertCircle className="mt-0.5 size-4 shrink-0 fill-[#f59e42] text-[#33261a]" />
                    <span>
                      You don&apos;t have enough {reviewFeeCoin.id === "tron" ? "Tron" : reviewFeeCoin.name} ({reviewFeeCoin.symbol}) to cover network fees.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        sessionStorage.setItem("feitian-receive-coin", reviewFeeCoin.id);
                      } catch {
                        /* ignore */
                      }
                      void navigate({
                        to: "/wallet/receive",
                        search: { coin: reviewFeeCoin.id } as never,
                      });
                    }}
                    className="flex h-13 w-full items-center justify-center rounded-full bg-[#05d18c] font-display text-sm font-bold text-[#04110b] transition-colors hover:bg-[#05d18c]/90"
                  >
                    Get {reviewFeeCoin.id === "tron" ? "Tron" : reviewFeeCoin.name} ({reviewFeeCoin.symbol})
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={busy || !plan.ok}
                  onClick={() => void executeSend()}
                  className="flex h-13 w-full items-center justify-center rounded-full bg-[#05d18c] font-display text-sm font-bold text-[#04110b] transition-colors hover:bg-[#05d18c]/90 disabled:opacity-60"
                >
                  {busy ? (
                    <span className="inline-flex items-center gap-2">
                      <span>Authorizing…</span>
                      <Loader2 className="size-4 animate-spin" />
                    </span>
                  ) : (
                    "Confirm"
                  )}
                </button>
              )}
            </div>
          </div>
        ) : null}

        {/* STEP 4: UNIFIED 7-STAGE BLOCKCHAIN BROADCAST & CONFIRMATION PIPELINE */}
        {step === "confirming" && coin ? (
          <div className="my-auto flex flex-col items-center py-6">
            <div className="relative flex size-16 items-center justify-center rounded-full bg-[#05d18c]/15">
              <CoinIcon id={coin.id} symbol={coin.symbol} size={40} />
              <Loader2 className="absolute -inset-1 size-[4.5rem] animate-spin text-[#05d18c]/60" strokeWidth={1.5} />
            </div>
            <h2 className="mt-4 font-display text-lg font-bold text-white">
              Broadcasting {coin.symbol} on {coin.chainName}
            </h2>
            <p className="mt-1 font-mono text-xs text-zinc-400 tabular">
              {formatAmount(plan.ok ? plan.netAmount : amt, 8)} {coin.symbol} · {formatUsdFull(usd)}
            </p>

            {(() => {
              const idx = sendStepIndex(pipelineStart, pipelineEnd, pipelineNow);
              const pct = Math.min(100, Math.max(6, Math.round(((pipelineNow - pipelineStart) / Math.max(1, pipelineEnd - pipelineStart)) * 100)));
              return (
                <div className="mt-5 w-full rounded-2xl bg-[#101726] p-4">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-white">
                      {SEND_STEPS[Math.min(SEND_STEPS.length - 1, idx)]}
                    </span>
                    <span className="font-mono text-[#00d4ff] tabular">{pct}%</span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full bg-[#05d18c] transition-all duration-100"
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
                              done ? "text-[#05d18c]" : active ? "font-semibold text-white" : "text-zinc-500",
                            )}
                          >
                            {done ? (
                              <CheckCircle2 className="size-3.5 text-[#05d18c]" />
                            ) : active ? (
                              <Loader2 className="size-3.5 animate-spin text-[#05d18c]" />
                            ) : (
                              <span className="size-3.5 rounded-full border border-white/15" />
                            )}
                            <span>{label}</span>
                          </span>
                          <span className="font-mono text-[10px] text-zinc-500">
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

        {/* STEP 5: COMPLETED ON-CHAIN RECEIPT & BLOCK EXPLORER INSPECTION */}
        {step === "done" && coin ? (
          <div className="my-auto flex flex-col items-center py-6 text-center">
            <span className="flex size-16 items-center justify-center rounded-full bg-[#05d18c]/15 text-[#05d18c]">
              <Check className="size-8" />
            </span>
            <h2 className="mt-4 font-display text-xl font-bold text-white">Transfer Confirmed</h2>
            <p className="mt-1 font-mono text-base font-semibold text-white tabular">
              -{formatAmount(sentNetAmount || amt, 8)} {coin.symbol} ({formatUsdFull((sentNetAmount || amt) * price)})
            </p>
            <p className="mt-1 text-xs text-zinc-400">
              To {matchedContactName || shortAddress(peerAddress || to.trim(), 8, 6)} · {coin.chainName}
            </p>
            {sentHash ? (
              <div className="mt-4 w-full rounded-2xl bg-[#101726] p-3.5 text-left">
                <p className="text-[10px] font-semibold tracking-wider text-zinc-400 uppercase">Transaction Hash ID</p>
                <p className="mt-1 font-mono text-xs break-all text-white">{sentHash}</p>
              </div>
            ) : null}

            <div className="mt-6 flex w-full flex-col gap-2.5">
              {completedTx ? (
                <>
                  <button
                    type="button"
                    onClick={() => setExplorerOpen(true)}
                    className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#05d18c] font-display text-sm font-bold text-[#04110b] hover:bg-[#05d18c]/90"
                  >
                    <span>View Wallet &amp; Tx on Block Explorer</span>
                    <ExternalLink className="size-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setReceiptOpen(true)}
                    className="flex h-11 w-full items-center justify-center rounded-full border border-white/12 bg-transparent font-display text-xs font-semibold text-white hover:bg-[#101726]"
                  >
                    View Transaction Receipt
                  </button>
                </>
              ) : null}
              <Link
                to="/wallet/asset/$id"
                params={{ id: coin.id }}
                className="flex h-11 w-full items-center justify-center rounded-full bg-[#101726] font-display text-xs font-semibold text-white hover:bg-[#162033]"
              >
                Done
              </Link>
            </div>
          </div>
        ) : null}
      </div>

      {/* Quick Token / Network Switcher Sheet */}
      {coinPickerOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 px-4 pb-6"
          onClick={() => setCoinPickerOpen(false)}
        >
          <div
            className="max-h-[75dvh] w-full max-w-md overflow-y-auto rounded-3xl bg-[#0b111c] p-4 text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3">
              <h3 className="font-display text-base font-bold">Select token</h3>
              <button
                type="button"
                onClick={() => setCoinPickerOpen(false)}
                className="flex size-8 items-center justify-center rounded-full bg-[#162033] text-zinc-300 hover:text-white"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="divide-y divide-white/8">
              {COINS.map((c) => {
                const bal = holdingAmount(holdings, c.id);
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
                      <p className="font-semibold text-white">{c.symbol}</p>
                      <p className="text-xs text-zinc-400">{c.name} · {c.chainName}</p>
                    </div>
                    <div className="text-right tabular">
                      <p className="text-sm font-semibold text-white">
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
