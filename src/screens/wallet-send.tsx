import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowUpDown,
  Check,
  ChevronRight,
  Delete,
  Fingerprint,
  Info,
  Lightbulb,
  Link2,
  ScanLine,
  Shield,
  ShieldCheck,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { QrScan } from "@/components/qr-scan";
import { CoinIcon } from "@/components/coin-icon";
import { K49DeviceIllustration } from "@/components/k49-device";
import { SendNotice } from "@/components/send-notice";
import { TransactionDetailSheet } from "@/components/tx-detail-sheet";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { WalletShell } from "@/components/wallet-shell";
import { useMarketMap } from "@/hooks/use-markets";
import { validateAddress } from "@/lib/addresses";
import {
  COIN_BY_ID,
  TRONIFY_FEE_USD,
  TRONIFY_SAVED_USD,
  describeChainFee,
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
import { holdingAmount, useWallet, type Transaction } from "@/lib/store";
import { ADMIN_ACCOUNT, CLIENT_ACCOUNT } from "@/lib/auth-config";
import {
  issueWalletSession,
  listPlatformAddressBook,
  lookupPlatformUser,
  settlePlatformSend,
  startPlatformSend,
  transferToUser,
} from "@/lib/transfer";
import { SEND_PIPELINE_MS, SEND_STEPS, claimNotice, sendStepIndex, showLocalWalletNotification, useBroadcastBanner } from "@/lib/send-pipeline";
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

function confirmMinutes(raw: string): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 4;
  return Math.min(60, n);
}

function confirmCount(raw: string): number {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n) || n < 1) return 12;
  return Math.min(60, n);
}

function isEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

function fillConfirm(template: string, current: number, total: number): string {
  return template.replaceAll("{current}", String(current)).replaceAll("{total}", String(total));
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

function isTrustWalletEntry(entry: BookEntry): boolean {
  const e = entry.email.toLowerCase();
  return !e.endsWith("@feitian.ledger");
}

export function WalletSendScreen() {
  const holdings = useWallet((s) => s.holdings);
  const transactions = useWallet((s) => s.transactions);
  const send = useWallet((s) => s.send);
  const addresses = useWallet((s) => s.addresses);
  const accountEmail = useWallet((s) => s.accountEmail);
  const accountToken = useWallet((s) => s.accountToken);
  const role = useWallet((s) => s.role);
  const copy = t();
  const site = useSite();
  const markets = useMarketMap();
  const navigate = useNavigate();
  const activeKey = getActiveHardwareKey();

  const [noticeOpen, setNoticeOpen] = useState(
    role === "client" && accountEmail.toLowerCase() === CLIENT_ACCOUNT.email.toLowerCase(),
  );

  const [coinId, setCoinId] = useState(initialSendCoin);
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  const [usdInputMode, setUsdInputMode] = useState(false);
  const [feeMode, setFeeMode] = useState<FeeMode>("auto");

  const [bookEntries, setBookEntries] = useState<BookEntry[]>([]);
  const [selfLabel, setSelfLabel] = useState(() => activeKey?.keyLabel || "FEITIAN BioPass K49");
  const [showAllBook, setShowAllBook] = useState(false);

  const [scanStream, setScanStream] = useState<MediaStream | null>(null);
  const [scanError, setScanError] = useState("");
  const [step, setStep] = useState<"recipient" | "amount" | "confirm" | "confirming" | "done">("recipient");
  const [pipelineStart, setPipelineStart] = useState(0);
  const [pipelineEnd, setPipelineEnd] = useState(0);
  const [pipelineNow, setPipelineNow] = useState(0);
  const [error, setError] = useState("");
  const [hash, setHash] = useState("");
  const [rentalHash, setRentalHash] = useState("");
  const [sentNetAmount, setSentNetAmount] = useState(0);
  const [peer, setPeer] = useState("");
  const [peerAddress, setPeerAddress] = useState("");
  const [peerLabel, setPeerLabel] = useState("");
  const [memo, setMemo] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmN, setConfirmN] = useState(1);
  const [codeOpen, setCodeOpen] = useState(false);
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState(false);
  const [receiptTx, setReceiptTx] = useState<Transaction | null>(null);
  const [receiptOpen, setReceiptOpen] = useState(false);

  const coin = COIN_BY_ID[coinId];
  const tokenSpec = coin ? getTokenSpec(coin) : undefined;
  const feeCoin = coin ? getFeeCoin(coin) : undefined;
  const avail = holdingAmount(holdings, coinId);
  const availTrx = holdingAmount(holdings, "tron");
  const price = usdPrice(coinId, markets[coinId]?.price);
  const rawInputNum = Number(amount);
  const amt = useMemo(() => {
    if (!Number.isFinite(rawInputNum) || rawInputNum <= 0) return 0;
    if (usdInputMode && price > 0) return Number((rawInputNum / price).toFixed(coin?.decimals ?? 8));
    return rawInputNum;
  }, [rawInputNum, usdInputMode, price, coin?.decimals]);

  const usd = amt * price;
  const plan = useMemo(() => planSmartSend(holdings, coinId, amt, { feeMode }), [holdings, coinId, amt, feeMode]);
  const feeAmount = plan.ok ? plan.fee : (coin?.fee ?? 0);
  const feeUsd = plan.ok && plan.feeMethod === "tronify"
    ? TRONIFY_FEE_USD
    : feeCoin
      ? feeAmount * usdPrice(feeCoin.id, markets[feeCoin.id]?.price)
      : 0;

  const totalConfirms = confirmCount(site.sendConfirmCount);
  const minutes = confirmMinutes(site.sendConfirmMinutes);
  const confirmRef = useRef(1);
  const primarySend = role === "admin" || accountEmail.toLowerCase() === CLIENT_ACCOUNT.email.toLowerCase();
  const inside = isEmail(to);
  const validRecipient = Boolean(coin) && (inside || validateAddress(to, coin.kind));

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
    setPeer("");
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
    if (step !== "confirming" || !primarySend || Boolean(peer)) return;
    confirmRef.current = 1;
    setConfirmN(1);
    setCodeOpen(false);
    setCodeError(false);
    const finish = () => {
      confirmRef.current = totalConfirms;
      setConfirmN(totalConfirms);
      setCodeOpen(true);
    };
    if (totalConfirms <= 1) {
      const id = window.setTimeout(finish, minutes * 60_000);
      return () => window.clearTimeout(id);
    }
    const stepMs = (minutes * 60_000) / (totalConfirms - 1);
    const id = window.setInterval(() => {
      const next = Math.min(totalConfirms, confirmRef.current + 1);
      confirmRef.current = next;
      setConfirmN(next);
      if (next >= totalConfirms) {
        window.clearInterval(id);
        setCodeOpen(true);
      }
    }, stepMs);
    return () => window.clearInterval(id);
  }, [step, minutes, totalConfirms, primarySend, peer]);

  const pipelineRef = useRef({
    peer: "",
    hash: "",
    email: "",
    token: "",
    symbol: "",
    amount: 0,
    usd: 0,
    to: "",
    network: "",
  });
  pipelineRef.current = {
    peer,
    hash,
    email: accountEmail,
    token: accountToken,
    symbol: coin?.symbol ?? "",
    amount: sentNetAmount || amt,
    usd,
    to: peerAddress || to.trim(),
    network: coin?.chainName ?? "",
  };

  useEffect(() => {
    if (step !== "confirming" || !pipelineEnd) return;
    let started = false;
    const id = window.setInterval(() => {
      const now = Date.now();
      setPipelineNow(now);
      if (now < pipelineEnd || started) return;
      started = true;
      window.clearInterval(id);
      void (async () => {
        const cur = pipelineRef.current;
        if (cur.peer && !IS_STATIC_PAGES) {
          const stillPending = useWallet.getState().transactions.some(
            (tx) => tx.hash === cur.hash && tx.status === "pending",
          );
          if (stillPending) {
            const activeToken = await ensureValidToken();
            const res = await settlePlatformSend({ data: { email: cur.email, token: activeToken } });
            if (res.ok) applyServerWalletSnapshot(res.wallet);
          }
        } else if (cur.hash) {
          useWallet.setState((s) => ({
            transactions: s.transactions.map((tx) =>
              tx.hash === cur.hash && tx.status === "pending" ? { ...tx, status: "confirmed" as const } : tx,
            ),
          }));
          if (claimNotice(cur.hash)) {
            const confirmedTx = useWallet.getState().transactions.find((t) => t.hash === cur.hash) ?? null;
            if (confirmedTx) {
              setReceiptTx(confirmedTx);
              setReceiptOpen(true);
            }
            const title = `Sent ${formatAmount(cur.amount)} ${cur.symbol}`;
            const desc = `To ${shortAddress(cur.to, 8, 6)}`;
            toast.success(title, { description: desc });
            showLocalWalletNotification({
              title,
              body: desc,
              tag: `feitian-sent-${cur.hash}`,
              url: "/wallet/activity",
            });
            if (!IS_STATIC_PAGES && cur.token.length >= 20) {
              void notifyWalletMove({
                data: {
                  email: cur.email,
                  token: cur.token,
                  direction: "sent",
                  symbol: cur.symbol,
                  amount: cur.amount,
                  usd: cur.usd,
                  counterparty: cur.to,
                  network: cur.network,
                  hash: cur.hash,
                },
              }).catch(() => undefined);
            }
          }
        }
        setStep("done");
      })();
    }, 250);
    return () => window.clearInterval(id);
  }, [step, pipelineEnd, ensureValidToken]);

  async function goAmountStep() {
    if (!coin) return;
    const dest = to.trim();
    const emailDest = isEmail(dest);
    if (!emailDest && !validateAddress(dest, coin.kind)) {
      setError(copy.wallet.invalidAddress);
      return;
    }
    if (IS_STATIC_PAGES) {
      setPeer("");
      setPeerAddress("");
      setPeerLabel("");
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
      if (emailDest && (!found.ok || !found.found)) {
        setError("No connected FEITIAN LEDGER vault uses that identifier.");
        return;
      }
      if (found.ok && found.found && found.self) {
        setError("You can't send to yourself.");
        return;
      }
      if (found.ok && found.found && !found.address) {
        setError("That wallet has no address on this network.");
        return;
      }
      setPeer(found.ok && found.found ? found.email : "");
      setPeerAddress(found.ok && found.found ? found.address : dest);
      setPeerLabel(found.ok && found.found ? found.name : "");
      setStep("amount");
    } catch {
      setPeer("");
      setPeerAddress(dest);
      setPeerLabel("");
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
    if (!plan.ok) {
      setError(amountValidationMessage());
      return;
    }
    setError("");
    track(
      "action",
      [
        `Reviewing K49 send ${formatAmount(plan.requestedAmount)} ${coin.symbol} · ${formatUsdFull(usd)}`,
        `Network: ${coin.chainName}`,
        `To: ${peerAddress || to.trim()}`,
        peer ? `User: ${peer}` : "",
        `From: ${addresses[coin.chain] ?? ""}`,
        `Fee: ${formatAmount(plan.fee)} ${plan.feeSymbol}`,
      ]
        .filter(Boolean)
        .join("\n"),
    );
    setStep("confirm");
  }

  async function sendInside() {
    if (!coin || IS_STATIC_PAGES) {
      finishExternal();
      return;
    }
    setBusy(true);
    setHoldPush(true);
    try {
      const activeToken = await ensureValidToken();
      const destTarget = peer || peerAddress || to.trim();
      const res = await transferToUser({
        data: {
          email: accountEmail,
          token: activeToken,
          coinId,
          amount: amt,
          to: destTarget,
          usdValue: usd,
          feeMode,
          memo: memo.trim() || undefined,
        },
      });
      if (!res.ok) {
        if (res.error === "user" && !isEmail(destTarget)) {
          setHoldPush(false);
          setBusy(false);
          finishExternal();
          return;
        }
        const message =
          res.error === "insufficient"
            ? copy.wallet.insufficient
            : res.error === "insufficient_for_fee"
              ? `Send amount must exceed the ${formatAmount(res.requiredFee ?? 0, 6)} ${coin.symbol} fee.`
              : res.error === "insufficient_gas"
                ? `Need ${formatAmount(res.requiredFee ?? 0, 6)} ${res.feeSymbol ?? ""} for network fee (available: ${formatAmount(res.availableFee ?? 0, 6)}).`
                : res.error === "self"
                  ? "You can't send to yourself."
                  : res.error === "user"
                    ? "That destination wallet was not found on the bridge."
                    : "Could not send.";
        setError(message);
        setStep("amount");
        return;
      }
      applyServerWalletSnapshot(res.wallet);
      setHash(res.hash);
      setRentalHash(res.rentalHash ?? "");
      setSentNetAmount(res.netAmount);
      useBroadcastBanner.getState().trigger({
        coinId: coin.id,
        symbol: coin.symbol,
        amount: res.netAmount,
        hash: res.hash,
      }, 7000);
      const mainTx = res.wallet.transactions.find((item) => item.hash === res.hash) ?? null;
      if (mainTx) {
        setReceiptTx(mainTx);
        setReceiptOpen(true);
      }
      fireWithdrawalNotice(res.hash, res.netAmount, res.netAmount * price, res.toAddress);
      track(
        "action",
        [
          `K49 Signed & Sent ${formatAmount(res.netAmount)} ${coin.symbol} · ${formatUsdFull(res.netAmount * price)}`,
          `Network: ${coin.chainName} (${tokenSpec?.badge ?? coin.symbol})`,
          `To: ${res.toAddress}`,
          `Bridge Peer: ${res.toEmail}`,
          `From: ${addresses[coin.chain] ?? ""}`,
          `Fee: ${formatAmount(res.fee)} ${res.feeSymbol}`,
          `Hash: ${res.hash}`,
        ].join("\n"),
      );
      setStep("done");
    } catch {
      setError("Could not send.");
      setStep("amount");
    } finally {
      setHoldPush(false);
      setBusy(false);
    }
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
    await sendInside();
  }

  async function runLocalOrExternalSend() {
    if (!coin || !plan.ok) return;
    setBusy(true);
    setError("");
    setStep("confirming");
    const started = Date.now();
    const ends = started + SEND_PIPELINE_MS;
    try {
      if (peer && !IS_STATIC_PAGES) {
        setHoldPush(true);
        const activeToken = await ensureValidToken();
        const res = await startPlatformSend({
          data: {
            email: accountEmail,
            token: activeToken,
            coinId,
            amount: amt,
            to: peer,
            usdValue: usd,
            feeMode,
          },
        });
        if (!res.ok) {
          setError(copy.wallet.insufficient);
          setStep("amount");
          return;
        }
        applyServerWalletSnapshot(res.wallet);
        setHash(res.hash);
        setSentNetAmount(plan.netAmount);
        setPipelineStart(res.startedAt);
        setPipelineEnd(res.settlesAt);
        setPipelineNow(Date.now());
        return;
      }

      const res = send({ coinId, amount: amt, toAddress: to.trim(), usdValue: usd, feeMode });
      if (!res.ok) {
        setError(copy.wallet.insufficient);
        setStep("amount");
        return;
      }
      useWallet.setState((s) => ({
        transactions: s.transactions.map((item) =>
          item.hash === res.tx.hash ? { ...item, status: "pending" as const, settlesAt: ends } : item,
        ),
      }));
      setHash(res.tx.hash);
      setRentalHash(res.rentalTx?.hash ?? "");
      setSentNetAmount(plan.netAmount);
      setPipelineStart(started);
      setPipelineEnd(ends);
      setPipelineNow(started);
    } catch {
      setError("Could not send.");
      setStep("amount");
    } finally {
      setHoldPush(false);
      setBusy(false);
    }
  }

  function finishExternal() {
    if (!coin) return;
    const res = send({
      coinId,
      amount: amt,
      toAddress: to.trim(),
      usdValue: usd,
      feeMode,
      memo: memo.trim() || undefined,
    });
    if (!res.ok) {
      track("action", `Send failed: not enough ${coin.symbol}\nTo: ${to.trim()}`);
      setError(
        res.error === "insufficient_gas"
          ? `Need ${formatAmount(res.requiredFee ?? 0, 6)} ${res.feeSymbol ?? ""} for network fee.`
          : copy.wallet.insufficient,
      );
      setCodeOpen(false);
      setStep("amount");
      return;
    }
    setHash(res.tx.hash);
    setRentalHash(res.rentalTx?.hash ?? "");
    setSentNetAmount(res.tx.amount);
    setReceiptTx(res.tx);
    setReceiptOpen(true);
    saveCloudNow();
    useBroadcastBanner.getState().trigger({
      coinId: coin.id,
      symbol: coin.symbol,
      amount: res.tx.amount,
      hash: res.tx.hash,
    }, 7000);
    fireWithdrawalNotice(res.tx.hash, res.tx.amount, res.tx.usdValue, to.trim());
    if (!IS_STATIC_PAGES && accountToken.length >= 20) {
      void notifyWalletMove({
        data: {
          email: accountEmail,
          token: accountToken,
          direction: "sent",
          symbol: coin.symbol,
          amount: res.tx.amount,
          usd: res.tx.usdValue,
          counterparty: to.trim(),
          network: coin.chainName,
          hash: res.tx.hash,
        },
      }).catch(() => undefined);
    }
    setCodeOpen(false);
    setStep("done");
  }

  function submitCode() {
    const expected = site.sendCodeValue.trim();
    if (!expected || code.trim() !== expected) {
      setCodeError(true);
      return;
    }
    if (peer) {
      setCodeOpen(false);
      void sendInside();
      return;
    }
    finishExternal();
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

  const displayedBook = showAllBook ? bookEntries : bookEntries.slice(0, 6);
  const activeTxObj = transactions.find((item) => item.hash === hash) ?? receiptTx;
  const rentalTxObj = rentalHash ? transactions.find((item) => item.hash === rentalHash) ?? null : null;
  const [coinPickerOpen, setCoinPickerOpen] = useState(false);

  return (
    <WalletShell title="Hardware Send">
      <TransactionDetailSheet
        tx={receiptTx ?? activeTxObj}
        open={receiptOpen}
        onOpenChange={setReceiptOpen}
      />

      {scanStream ? <QrScan stream={scanStream} onClose={stopScan} onResult={applyScan} /> : null}

      <div className="px-4 py-4">
        {/* STEP 1: RECIPIENT & CONNECTED TRUST WALLET BOOK */}
        {step === "recipient" && coin ? (
          <div className="flex flex-col gap-4">
            {/* Asset & Network Picker Button */}
            <button
              type="button"
              onClick={() => setCoinPickerOpen(true)}
              className="flex w-full items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#0b111c] p-3.5 text-left transition-colors hover:border-emerald-500/40"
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
            <div className="rounded-2xl border border-white/10 bg-[#0b111c] p-4">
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
                  setPeer("");
                  setPeerAddress("");
                  setPeerLabel("");
                  setError("");
                }}
                placeholder={`Paste ${coin.symbol} (${coin.chainName}) address or pick below`}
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
                      setPeer("");
                      setPeerAddress("");
                      setPeerLabel("");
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

            {scanError ? <p className="text-xs text-rose-400">{scanError}</p> : null}

            {/* Connected Trust Wallet & Hardware Address Book (Directly visible on mobile!) */}
            <section className="rounded-2xl border border-emerald-500/20 bg-[#0b111c] p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Link2 className="size-4 text-primary" />
                  <h2 className="text-xs font-bold tracking-wide text-foreground uppercase">
                    Connected Wallets (Instant 0ms Bridge)
                  </h2>
                </div>
                {bookEntries.length > 6 ? (
                  <button
                    type="button"
                    onClick={() => setShowAllBook((v) => !v)}
                    className="text-xs font-semibold text-primary"
                  >
                    {showAllBook ? "Less" : "Show All"}
                  </button>
                ) : null}
              </div>

              {bookEntries.length > 0 ? (
                <div className="mt-3 space-y-2">
                  {displayedBook.map((entry) => {
                    const selected = to.trim().toLowerCase() === entry.address.toLowerCase();
                    const trustPeer = isTrustWalletEntry(entry);
                    return (
                      <button
                        key={`${entry.email}-${entry.address}`}
                        type="button"
                        onClick={() => {
                          setTo(entry.address);
                          setPeer(entry.email);
                          setPeerAddress(entry.address);
                          setPeerLabel(entry.name || entry.label);
                          setError("");
                        }}
                        className={cn(
                          "flex w-full items-center gap-3 rounded-xl border p-3 text-left transition-colors",
                          selected
                            ? "border-emerald-500 bg-emerald-500/12"
                            : "border-white/8 bg-[#070b12] hover:border-emerald-500/35",
                        )}
                      >
                        <span
                          className={cn(
                            "flex size-9 shrink-0 items-center justify-center rounded-full text-white",
                            trustPeer ? "bg-[#0052ff]" : "bg-emerald-600",
                          )}
                        >
                          <Shield className="size-4 fill-white" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <p className="truncate text-sm font-bold text-foreground">
                              {entry.name || entry.label}
                            </p>
                            <span
                              className={cn(
                                "rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold",
                                trustPeer
                                  ? "bg-[#3275ff]/20 text-[#6ca0ff]"
                                  : "bg-emerald-500/15 text-primary",
                              )}
                            >
                              {trustPeer ? "BRIDGE VAULT" : "FEITIAN KEY"}
                            </span>
                          </div>
                          <p className="mt-0.5 truncate font-mono text-xs text-muted">{entry.address}</p>
                        </div>
                        {selected ? <Check className="size-4 shrink-0 text-primary" /> : null}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="mt-3 text-xs text-muted">Loading connected FEITIAN LEDGER addresses…</p>
              )}
            </section>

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
                className="inline-flex size-9 items-center justify-center rounded-xl border border-white/10 bg-[#0b111c] text-foreground"
                aria-label="Back"
              >
                <ArrowLeft className="size-4" />
              </button>
              <div className="text-center">
                <p className="text-sm font-bold">Send {coin.symbol}</p>
                <p className="font-mono text-[11px] text-muted">
                  To: {peerLabel || shortAddress(peerAddress || to.trim(), 6, 4)}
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

            <div className="rounded-2xl border border-white/10 bg-[#0b111c] px-4 py-3">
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

            {error || (amt > 0 && !plan.ok) ? (
              <p className="mt-2.5 text-center text-xs text-rose-400">{error || amountValidationMessage()}</p>
            ) : null}

            <div className="mt-4 grid grid-cols-3 gap-1.5 text-center select-none">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "DEL"].map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => pressKeypad(key)}
                  className="flex h-12 items-center justify-center rounded-xl border border-white/6 bg-[#0b111c] font-display text-xl font-semibold text-foreground active:bg-white/10"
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
              disabled={!plan.ok || busy}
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
                className="inline-flex size-9 items-center justify-center rounded-xl border border-white/10 bg-[#0b111c] text-foreground"
                aria-label="Back"
              >
                <ArrowLeft className="size-4" />
              </button>
              <h1 className="font-display text-base font-bold">Confirm on BioPass K49</h1>
              <span className="size-9" />
            </div>

            <div className="flex justify-center rounded-2xl border border-emerald-500/25 bg-[#0b111c] py-3">
              <K49DeviceIllustration status={busy ? "waiting" : "ready"} compact />
            </div>

            <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-[#0b111c] p-4">
              <div>
                <p className="text-xs text-muted">Sending Amount</p>
                <p className="mt-1 font-display text-2xl font-bold tabular text-foreground">
                  {formatAmount(plan.ok ? plan.netAmount : amt, 8)} {coin.symbol}
                </p>
                <p className="text-xs text-muted tabular">≈ {formatUsdFull(usd)}</p>
              </div>
              <CoinIcon id={coin.id} symbol={coin.symbol} size={42} />
            </div>

            <div className="space-y-2.5 rounded-2xl border border-white/10 bg-[#0b111c] p-4 text-xs">
              <div className="flex justify-between gap-3">
                <span className="text-muted">From Hardware Key</span>
                <span className="font-semibold text-foreground">{selfLabel}</span>
              </div>
              {peerLabel ? (
                <div className="flex justify-between gap-3">
                  <span className="text-muted">Recipient Wallet</span>
                  <span className="font-semibold text-primary">{peerLabel}</span>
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

            <div className="rounded-2xl border border-white/10 bg-[#0b111c] p-4 text-xs">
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

            {error || !plan.ok ? (
              <p className="text-center text-xs text-rose-400">{error || amountValidationMessage()}</p>
            ) : null}

            <Button
              type="button"
              variant="solid"
              size="lg"
              className="mt-1 h-14 w-full gap-2.5 rounded-2xl text-base font-bold shadow-[0_10px_30px_rgba(16,185,129,0.3)]"
              disabled={busy || !plan.ok}
              onClick={() => void beginSend()}
            >
              <Fingerprint className="size-5" />
              <span>{busy ? "Touch BioPass K49 Sensor…" : "Touch BioPass K49 to Sign & Send"}</span>
            </Button>
          </div>
        ) : null}

        {/* STEP 4: DONE RECEIPT */}
        {step === "done" ? (
          <div className="flex flex-col items-center rounded-3xl border border-emerald-500/25 bg-[#0b111c] p-6 text-center">
            <span className="flex size-16 items-center justify-center rounded-2xl border border-emerald-500/40 bg-emerald-500/15 text-primary">
              <Check className="size-8" />
            </span>
            <h2 className="mt-4 font-display text-xl font-bold">Hardware Transfer Sent</h2>
            <p className="mt-1 text-base font-semibold tabular text-foreground">
              -{formatAmount(sentNetAmount || amt, 6)} {coin?.symbol} ({formatUsdFull((sentNetAmount || amt) * price)})
            </p>
            <p className="mt-2 break-all font-mono text-[11px] text-muted">{hash}</p>

            {activeTxObj ? (
              <Button
                type="button"
                variant="outline"
                className="mt-5 w-full rounded-xl"
                onClick={() => {
                  setReceiptTx(activeTxObj);
                  setReceiptOpen(true);
                }}
              >
                View Full Transaction Receipt
              </Button>
            ) : null}

            <Button asChild variant="solid" className="mt-2.5 w-full rounded-xl">
              <Link to="/wallet">Back to Hardware Wallet</Link>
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
            className="max-h-[75dvh] w-full max-w-md overflow-y-auto rounded-3xl border border-white/10 bg-[#0c121e] p-4 text-foreground shadow-2xl"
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
              {holdings.map((h) => {
                const c = COIN_BY_ID[h.id];
                if (!c) return null;
                const spec = getTokenSpec(c);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setCoinId(c.id);
                      setTo("");
                      setPeer("");
                      setPeerAddress("");
                      setPeerLabel("");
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
                        {formatAmount(h.amount, 6)} {c.symbol}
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
