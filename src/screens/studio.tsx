import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import {
  ArrowLeft,
  Bell,
  Check,
  Clock3,
  Coins,
  Copy,
  ExternalLink,
  KeyRound,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  ShieldAlert,
  SlidersHorizontal,
  Trash2,
  Trophy,
  Upload,
  User,
  Wallet,
  X,
} from "lucide-react";
import { CoinIcon } from "@/components/coin-icon";
import { LiveBoard } from "@/components/live-board";
import { LogoMark } from "@/components/logo";
import {
  createAdminKeylessWallet,
  listAllAdminWallets,
  loadAdminWallet,
  removeAdminWallet,
  saveAdminSendPopup,
  saveAdminWallet,
  type AdminWalletSummary,
} from "@/lib/admin-wallet";
import { adminProof, hasAdminProof } from "@/lib/admin-proof";
import {
  FEITIAN_PRIMARY_EMAIL,
  generateAddress,
  normalizeWalletAddresses,
} from "@/lib/addresses";
import { ADMIN_ACCOUNT, CLIENT_ACCOUNT, type ScenarioCode } from "@/lib/auth-config";
import { applyServerWalletSnapshot, refreshCloud, saveCloudNow } from "@/lib/cloud-sync";
import { BALANCE_EPOCH, COINS, STARTER_HOLDINGS, getCoin, makeChainTxHash, type AddressKind } from "@/lib/coins";
import { markSessionUnlocked, removeSavedHardwareWallet, saveActiveHardwareKey } from "@/lib/device-lock";
import { formatUsdFull, randomHex, shortAddress } from "@/lib/format";
import { compressImageFile } from "@/lib/image-compress";
import {
  OCCUPATIONS,
  getOccupationDef,
  getTransfermarktPlayerDetails,
  searchTransfermarktPlayers,
} from "@/lib/occupation-api";
import { sendAdminNotice, sendAdminUserNotice } from "@/lib/push";
import { SITE_TEXT_FIELDS, useSite, type SiteContent } from "@/lib/site-store";
import {
  emptyProfile,
  ensureWalletAddresses,
  isAlirezaKazemiAccount,
  useWallet,
  type FootballerProfile,
  type Holding,
  type Profile,
  type Transaction,
  type TxStatus,
  type TxType,
  type WalletAddresses,
} from "@/lib/store";
import { cn } from "@/lib/utils";

type StudioSection = "balances" | "profile" | "addresses" | "transactions" | "settings" | "platform";

const UNIQUE_CHAINS: { chain: string; name: string; kind: AddressKind }[] = Array.from(
  new Map(COINS.map((c) => [c.chain, { chain: c.chain, name: c.chainName, kind: c.kind }])).values(),
);

export function StudioScreen() {
  const navigate = useNavigate();
  const role = useWallet((s) => s.role);
  const authenticated = useWallet((s) => s.authenticated);
  const login = useWallet((s) => s.login);

  // Inline Admin Login state if visiting /studio before logging in
  const [loginEmail, setLoginEmail] = useState<string>("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginBusy, setLoginBusy] = useState(false);

  const isAdmin = authenticated && role === "admin" && hasAdminProof();

  // Multi-wallet selector state
  const [wallets, setWallets] = useState<AdminWalletSummary[]>([]);
  const [selectedEmail, setSelectedEmail] = useState<string>(FEITIAN_PRIMARY_EMAIL);
  const [loadingWallet, setLoadingWallet] = useState(false);
  const [savingWallet, setSavingWallet] = useState(false);
  const [activeTab, setActiveTab] = useState<StudioSection>("balances");

  // Create New Wallet (Keyless) modal/drawer state — always visible by default for instant Admin testing
  const [showCreateBox, setShowCreateBox] = useState(true);
  const [newLabel, setNewLabel] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newUseStarter, setNewUseStarter] = useState(false);
  const [newUsdt, setNewUsdt] = useState("0");
  const [newBtc, setNewBtc] = useState("0");
  const [newEth, setNewEth] = useState("0");
  const [creatingWallet, setCreatingWallet] = useState(false);

  // Selected wallet editable state
  const [targetProfile, setTargetProfile] = useState<Profile>(() => emptyProfile(FEITIAN_PRIMARY_EMAIL));
  const [targetHoldings, setTargetHoldings] = useState<Holding[]>(() =>
    STARTER_HOLDINGS.map((h) => ({ ...h })),
  );
  const [balanceInputs, setBalanceInputs] = useState<Record<string, string>>({});
  const [targetAddresses, setTargetAddresses] = useState<WalletAddresses>(() =>
    normalizeWalletAddresses({}),
  );
  const [targetTransactions, setTargetTransactions] = useState<Transaction[]>([]);
  const [targetScenario, setTargetScenario] = useState<ScenarioCode | null>(null);

  // Quick Incoming Credit state
  const [creditCoinId, setCreditCoinId] = useState("tether");
  const [creditAmount, setCreditAmount] = useState("");

  // Transfermarkt search inside Studio Profile Editor
  const [tmQuery, setTmQuery] = useState("");
  const [tmLoading, setTmLoading] = useState(false);
  const [tmResults, setTmResults] = useState<FootballerProfile[]>([]);

  // New / Edit Transaction state
  const [newTxCoinId, setNewTxCoinId] = useState("tether");
  const [newTxType, setNewTxType] = useState<TxType>("receive");
  const [newTxStatus, setNewTxStatus] = useState<TxStatus>("confirmed");
  const [newTxAmount, setNewTxAmount] = useState("");
  const [newTxUsd, setNewTxUsd] = useState("");
  const [newTxAddress, setNewTxAddress] = useState("");
  const [newTxNote, setNewTxNote] = useState("");

  // Site & Notification settings
  const site = useSite();
  const [siteQuery, setSiteQuery] = useState("");
  const [pushTitle, setPushTitle] = useState("FEITIAN LEDGER");
  const [pushBody, setPushBody] = useState("Your hardware vault transaction has been confirmed on-chain.");
  const [pushBusy, setPushBusy] = useState(false);

  // Per-User Direct Notification state
  const [userPushTitle, setUserPushTitle] = useState("FEITIAN LEDGER");
  const [userPushBody, setUserPushBody] = useState("Your FEITIAN BioPass K49 hardware vault transfer has been confirmed on-chain.");
  const [userPushBusy, setUserPushBusy] = useState(false);

  // Send Intercept Popup state (Alireza Kazemi — All 8 Wallets / Selected User)
  const [sendPopupEnabled, setSendPopupEnabled] = useState<boolean>(
    () => useSite.getState().sendBlockPopupEnabled ?? true,
  );
  const [sendPopupTitle, setSendPopupTitle] = useState<string>(
    () => useSite.getState().sendBlockPopupTitle ?? "",
  );
  const [sendPopupMessage, setSendPopupMessage] = useState<string>(
    () => useSite.getState().sendBlockPopupBody ?? "",
  );
  const [savingSendPopup, setSavingSendPopup] = useState(false);

  const [coinSaveBadge, setCoinSaveBadge] = useState<Record<string, "saving" | "saved">>({});
  const latestBalanceInputsRef = useRef<Record<string, string>>({});
  const confirmedAmountsRef = useRef<Record<string, number>>({});

  const avatarFileRef = useRef<HTMLInputElement>(null);
  const docFileRef = useRef<HTMLInputElement>(null);

  async function refreshWalletSummariesOnly() {
    const proof = adminProof();
    if (!proof) return;
    try {
      const list = await listAllAdminWallets({ data: { proof } });
      setWallets(list);
    } catch {
      /* ignore */
    }
  }

  async function refreshWalletList(selectAfter?: string) {
    const proof = adminProof();
    if (!proof) return;
    try {
      const list = await listAllAdminWallets({ data: { proof } });
      setWallets(list);
      const target =
        selectAfter && list.some((w) => w.email.toLowerCase() === selectAfter.toLowerCase())
          ? selectAfter
          : list[0]?.email || "";
      if (target) {
        await fetchTargetWallet(target);
      } else {
        setSelectedEmail("");
      }
    } catch (err) {
      console.warn("Failed to list wallets:", err);
    }
  }

  async function fetchTargetWallet(email: string) {
    const proof = adminProof();
    if (!proof || !email) return;
    setLoadingWallet(true);
    try {
      const w = await loadAdminWallet({ data: { proof, email } });
      setSelectedEmail(email);
      const rawProfEmail = w.profile?.email || "";
      setTargetProfile({
        ...emptyProfile(""),
        ...(w.profile ?? {}),
        email: rawProfEmail.endsWith("@feitian.ledger") ? "" : rawProfEmail,
        occupationCategory: w.profile?.occupationCategory || OCCUPATIONS[0].id,
      });
      const holdings = Array.isArray(w.holdings) && w.holdings.length ? w.holdings : COINS.map((c) => ({ id: c.id, amount: 0 }));
      setTargetHoldings(holdings);
      const inputs: Record<string, string> = {};
      const confirmed: Record<string, number> = {};
      for (const c of COINS) {
        const h = holdings.find((x) => x.id === c.id);
        const amt = h?.amount ?? 0;
        inputs[c.id] = String(amt);
        confirmed[c.id] = amt;
      }
      latestBalanceInputsRef.current = inputs;
      confirmedAmountsRef.current = confirmed;
      setCoinSaveBadge({});
      setBalanceInputs(inputs);
      setTargetAddresses(w.addresses ?? {});
      setTargetTransactions(Array.isArray(w.transactions) ? w.transactions : []);
      setTargetScenario(w.scenario ?? null);
      setTmQuery(w.profile?.footballer?.name ?? "");
      if (w.profile?.sendBlockEnabled !== undefined) {
        setSendPopupEnabled(w.profile.sendBlockEnabled);
      } else if (isAlirezaKazemiAccount(email, w.profile)) {
        setSendPopupEnabled(useSite.getState().sendBlockPopupEnabled ?? true);
      }
      if (w.profile?.sendBlockTitle !== undefined) {
        setSendPopupTitle(w.profile.sendBlockTitle);
      }
      if (w.profile?.sendBlockMessage !== undefined) {
        setSendPopupMessage(w.profile.sendBlockMessage);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load wallet");
    } finally {
      setLoadingWallet(false);
    }
  }

  useEffect(() => {
    if (!isAdmin) return;
    void refreshWalletList(selectedEmail);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin]);

  async function commitWalletPatch(
    overrides?: Partial<{
      profile: Profile;
      holdings: Holding[];
      addresses: WalletAddresses;
      scenario: ScenarioCode | null;
      transactions: Transaction[];
    }>,
    successMsg = "Wallet updated & synced to database",
    opts?: { coinId?: string },
  ) {
    const proof = adminProof();
    if (!proof) {
      toast.error("Admin session expired. Please sign in again.");
      return;
    }
    if (opts?.coinId) {
      setCoinSaveBadge((prev) => ({ ...prev, [opts.coinId!]: "saving" }));
    } else {
      setSavingWallet(true);
    }
    try {
      const activeInputs = latestBalanceInputsRef.current;
      const nextHoldings: Holding[] =
        overrides?.holdings ??
        COINS.map((c) => {
          const parsed = Number(activeInputs[c.id] ?? balanceInputs[c.id]);
          return {
            id: c.id,
            amount: Number.isFinite(parsed) && parsed >= 0 ? parsed : 0,
          };
        });
      const nextProfile = overrides?.profile ?? targetProfile;
      const nextAddresses = overrides?.addresses ?? targetAddresses;
      const nextScenario = overrides?.scenario !== undefined ? overrides.scenario : targetScenario;
      const nextTransactions = overrides?.transactions ?? targetTransactions;

      const saved = await saveAdminWallet({
        data: {
          proof,
          email: selectedEmail,
          profile: nextProfile,
          holdings: nextHoldings,
          addresses: nextAddresses,
          scenario: nextScenario,
          transactions: nextTransactions,
        },
      });

      setTargetProfile(saved.profile);
      setTargetHoldings(saved.holdings);
      for (const h of saved.holdings) {
        confirmedAmountsRef.current[h.id] = h.amount;
      }
      if (overrides?.holdings) {
        const inputs: Record<string, string> = {};
        for (const c of COINS) {
          const h = saved.holdings.find((x) => x.id === c.id);
          inputs[c.id] = String(h?.amount ?? 0);
        }
        latestBalanceInputsRef.current = inputs;
        setBalanceInputs(inputs);
      }
      if (overrides?.addresses) {
        setTargetAddresses(saved.addresses);
      }
      if (overrides?.transactions) {
        setTargetTransactions(saved.transactions ?? []);
      }
      setTargetScenario(saved.scenario ?? null);

      const activeAccount = useWallet.getState().accountEmail.toLowerCase();
      if (
        selectedEmail.toLowerCase() === FEITIAN_PRIMARY_EMAIL.toLowerCase() ||
        selectedEmail.toLowerCase() === activeAccount
      ) {
        applyServerWalletSnapshot(saved);
      }

      if (opts?.coinId) {
        setCoinSaveBadge((prev) => ({ ...prev, [opts.coinId!]: "saved" }));
      }
      await refreshWalletSummariesOnly();
      toast.success(successMsg);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save wallet");
    } finally {
      if (!opts?.coinId) setSavingWallet(false);
    }
  }

  async function commitSingleCoinInstant(coinId: string) {
    const raw = latestBalanceInputsRef.current[coinId] ?? balanceInputs[coinId] ?? "0";
    const parsed = Number(raw);
    const cleanVal = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    const normalizedStr = String(cleanVal);
    if (latestBalanceInputsRef.current[coinId] !== normalizedStr) {
      latestBalanceInputsRef.current = { ...latestBalanceInputsRef.current, [coinId]: normalizedStr };
      setBalanceInputs((prev) => ({ ...prev, [coinId]: normalizedStr }));
    }
    if (confirmedAmountsRef.current[coinId] === cleanVal) return;
    confirmedAmountsRef.current[coinId] = cleanVal;
    const coin = getCoin(coinId);
    await commitWalletPatch(
      undefined,
      `${coin?.symbol ?? coinId} updated to ${cleanVal} (${selectedEmail})`,
      { coinId },
    );
  }

  function activateWalletInUserSimulator(
    email: string,
    walletData: {
      profile: Profile;
      holdings: Holding[];
      addresses: WalletAddresses;
      transactions: Transaction[];
      scenario: ScenarioCode | null;
    },
    token = adminProof(),
    destination: "/wallet" | "/wallet/profile" | "/qr-bridge" = "/wallet",
  ) {
    const cleanEmail = email.trim().toLowerCase();
    const fullName = `${walletData.profile.firstName || ""} ${walletData.profile.lastName || ""}`.trim();
    saveActiveHardwareKey({
      credentialId: `admin-sim-${cleanEmail}`,
      keyLabel: fullName || cleanEmail,
      walletEmail: cleanEmail,
      uvVerified: true,
      signCount: 1,
      lastSignedAt: Date.now(),
    });
    markSessionUnlocked();
    const ensuredAddrs = ensureWalletAddresses(walletData.addresses);
    useWallet.setState({
      authenticated: true,
      role: "admin",
      accountEmail: cleanEmail,
      accountToken: token && token !== "admin-session" ? token : adminProof(),
      profile: walletData.profile,
      holdings: walletData.holdings,
      addresses: ensuredAddrs,
      transactions: walletData.transactions,
      scenario: walletData.scenario,
      balanceEpoch: BALANCE_EPOCH,
    });
    applyServerWalletSnapshot({
      profile: walletData.profile,
      holdings: walletData.holdings,
      addresses: ensuredAddrs,
      transactions: walletData.transactions,
      scenario: walletData.scenario,
      balanceEpoch: BALANCE_EPOCH,
    });
    toast.success(`Opened isolated wallet ${cleanEmail} in User Mode (${destination})`);
    void navigate({ to: destination });
  }

  async function handleCreateNewWallet(
    e?: React.FormEvent,
    openImmediatelyAsUser?: "/wallet" | "/wallet/profile" | "/qr-bridge",
    forceBlankUser = false,
  ) {
    if (e) e.preventDefault();
    const proof = adminProof();
    if (!proof) return;
    setCreatingWallet(true);
    try {
      const res = await createAdminKeylessWallet({
        data: {
          proof,
          label: forceBlankUser ? "" : newLabel.trim(),
          email: forceBlankUser ? undefined : newEmail.trim() || undefined,
          useStarterBalances: forceBlankUser ? false : newUseStarter,
          initialUsdt: forceBlankUser ? 0 : Number(newUsdt) || 0,
          initialBtc: forceBlankUser ? 0 : Number(newBtc) || 0,
          initialEth: forceBlankUser ? 0 : Number(newEth) || 0,
        },
      });
      setNewLabel("");
      setNewEmail("");
      await refreshWalletList(res.email);
      if (openImmediatelyAsUser) {
        activateWalletInUserSimulator(
          res.email,
          {
            profile: res.wallet.profile,
            holdings: res.wallet.holdings,
            addresses: res.wallet.addresses,
            transactions: res.wallet.transactions ?? [],
            scenario: res.wallet.scenario ?? null,
          },
          res.token,
          openImmediatelyAsUser,
        );
      } else {
        toast.success(`Created new isolated wallet: ${res.email}`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create wallet");
    } finally {
      setCreatingWallet(false);
    }
  }

  function handleOpenSelectedWalletInApp(
    destination: "/wallet" | "/wallet/profile" | "/qr-bridge" = "/wallet",
  ) {
    if (!selectedEmail) {
      toast.error("Please select or create a wallet first.");
      return;
    }
    activateWalletInUserSimulator(
      selectedEmail,
      {
        profile: targetProfile,
        holdings: targetHoldings,
        addresses: targetAddresses,
        transactions: targetTransactions,
        scenario: targetScenario,
      },
      adminProof(),
      destination,
    );
  }

  async function handleTestWalletCardAsUser(
    email: string,
    destination: "/wallet" | "/wallet/profile" = "/wallet",
  ) {
    const proof = adminProof();
    if (!proof || !email) return;
    try {
      const w = await loadAdminWallet({ data: { proof, email } });
      const rawProfEmail = w.profile?.email || "";
      const cleanProf: Profile = {
        ...emptyProfile(""),
        ...(w.profile ?? {}),
        email: rawProfEmail.endsWith("@feitian.ledger") ? "" : rawProfEmail,
        occupationCategory: w.profile?.occupationCategory || OCCUPATIONS[0].id,
      };
      activateWalletInUserSimulator(
        email,
        {
          profile: cleanProf,
          holdings: Array.isArray(w.holdings) && w.holdings.length ? w.holdings : COINS.map((c) => ({ id: c.id, amount: 0 })),
          addresses: w.addresses ?? {},
          transactions: Array.isArray(w.transactions) ? w.transactions : [],
          scenario: w.scenario ?? null,
        },
        proof,
        destination,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not open wallet");
    }
  }

  async function handleDeleteWalletByEmail(emailToDelete: string) {
    const proof = adminProof();
    if (!proof || !emailToDelete) return;
    if (emailToDelete.toLowerCase() === ADMIN_ACCOUNT.email.toLowerCase()) {
      toast.error("Cannot delete the Administrator account.");
      return;
    }
    try {
      const res = await removeAdminWallet({ data: { proof, email: emailToDelete } });
      if (res.ok) {
        removeSavedHardwareWallet(emailToDelete);
        toast.success(`Deleted user account & wallet: ${emailToDelete}`);
        const remaining = wallets.filter((w) => w.email.toLowerCase() !== emailToDelete.toLowerCase());
        const nextSelect =
          emailToDelete.toLowerCase() === selectedEmail.toLowerCase()
            ? remaining[0]?.email || ""
            : selectedEmail;
        await refreshWalletList(nextSelect);
      } else {
        toast.error("Could not delete user account.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete account");
    }
  }

  async function handleDeleteSelectedWallet() {
    await handleDeleteWalletByEmail(selectedEmail);
  }

  async function handleSaveSendPopupBox() {
    const proof = adminProof();
    if (!proof) {
      toast.error("Admin session expired. Please sign in again.");
      return;
    }
    setSavingSendPopup(true);
    try {
      site.patch({
        sendBlockPopupEnabled: sendPopupEnabled,
        sendBlockPopupTitle: sendPopupTitle,
        sendBlockPopupBody: sendPopupMessage,
      });
      saveCloudNow();
      await saveAdminSendPopup({
        data: {
          proof,
          email: "k49-fp24juwj@feitian.ledger",
          enabled: sendPopupEnabled,
          title: sendPopupTitle,
          message: sendPopupMessage,
        },
      });
      if (
        selectedEmail &&
        !selectedEmail.toLowerCase().startsWith("k49-fp24juwj") &&
        selectedEmail.toLowerCase() !== FEITIAN_PRIMARY_EMAIL.toLowerCase()
      ) {
        await saveAdminSendPopup({
          data: {
            proof,
            email: selectedEmail,
            enabled: sendPopupEnabled,
            title: sendPopupTitle,
            message: sendPopupMessage,
          },
        });
      }
      setTargetProfile((prev) => ({
        ...prev,
        sendBlockEnabled: sendPopupEnabled,
        sendBlockTitle: sendPopupTitle,
        sendBlockMessage: sendPopupMessage,
      }));
      const activeAccount = useWallet.getState().accountEmail.toLowerCase();
      if (activeAccount.startsWith("k49-fp24juwj") || activeAccount === selectedEmail.toLowerCase()) {
        useWallet.setState((s) => ({
          profile: {
            ...s.profile,
            sendBlockEnabled: sendPopupEnabled,
            sendBlockTitle: sendPopupTitle,
            sendBlockMessage: sendPopupMessage,
          },
        }));
      }
      toast.success("Send Button Intercept Popup saved across all 8 Alireza Kazemi wallets!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save popup configuration");
    } finally {
      setSavingSendPopup(false);
    }
  }

  function renderSendInterceptPopupEditor() {
    return (
      <div className="rounded-3xl border border-[#05d18c]/40 bg-gradient-to-br from-[#05d18c]/10 via-[#0b111c] to-[#070b12] p-5 space-y-3.5 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 font-display text-sm font-bold text-white">
              <ShieldAlert className="size-4 text-[#05d18c]" />
              <span>Send Button Intercept Popup (Alireza Kazemi — All 8 Wallets / Selected User)</span>
            </h3>
            <p className="mt-1 text-xs text-muted">
              When Alireza Kazemi (across all 8 of his wallets) clicks the Send button, the send steps will NOT proceed and a centered popup box appears on screen. Leave the box empty or write any short or very long multi-paragraph text below.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSendPopupEnabled((v) => !v)}
            className={cn(
              "inline-flex h-9 items-center gap-2 rounded-xl border px-3.5 font-mono text-xs font-bold transition-all",
              sendPopupEnabled
                ? "border-[#05d18c] bg-[#05d18c] text-[#04110b] shadow-md"
                : "border-white/15 bg-[#070b12] text-zinc-400 hover:text-white",
            )}
          >
            <span>Block Send &amp; Show Centered Popup: {sendPopupEnabled ? "ON" : "OFF"}</span>
          </button>
        </div>

        <input
          type="text"
          dir="auto"
          value={sendPopupTitle}
          onChange={(e) => setSendPopupTitle(e.target.value)}
          placeholder="Optional popup title (leave blank for message-only box)"
          className="h-10 w-full rounded-xl border border-white/12 bg-[#070b12] px-3.5 text-xs text-white focus:border-[#05d18c] focus:outline-none"
        />

        <textarea
          rows={8}
          dir="auto"
          value={sendPopupMessage}
          onChange={(e) => setSendPopupMessage(e.target.value)}
          placeholder="Write the text inside the centered popup box here (no character limit — supports long text & multiple paragraphs)..."
          className="w-full resize-y rounded-xl border border-white/12 bg-[#070b12] p-3.5 text-xs leading-relaxed text-white focus:border-[#05d18c] focus:outline-none"
        />

        <button
          type="button"
          disabled={savingSendPopup}
          onClick={() => void handleSaveSendPopupBox()}
          className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[#05d18c] px-4 font-display text-xs font-bold text-[#04110b] shadow-lg hover:brightness-110 disabled:opacity-50"
        >
          {savingSendPopup ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
          <span>Save Popup Box Text</span>
        </button>
      </div>
    );
  }

  async function handleSimulateIncoming(e: React.FormEvent) {
    e.preventDefault();
    const coin = getCoin(creditCoinId);
    const amt = Number(creditAmount);
    if (!coin || !Number.isFinite(amt) || amt <= 0) {
      toast.error("Enter a valid positive amount.");
      return;
    }
    const nextHoldings = targetHoldings.map((h) =>
      h.id === coin.id ? { ...h, amount: h.amount + amt } : h,
    );
    if (!nextHoldings.some((h) => h.id === coin.id)) {
      nextHoldings.push({ id: coin.id, amount: amt });
    }
    const newTx: Transaction = {
      id: Math.random().toString(16).slice(2, 18),
      hash: makeChainTxHash(coin.chain, randomHex(64)),
      type: "receive",
      status: "confirmed",
      timestamp: Date.now(),
      symbol: coin.symbol,
      coinId: coin.id,
      amount: amt,
      usdValue: amt * coin.fallbackPrice,
      toAddress: targetAddresses[coin.chain] || "",
      fromAddress: generateAddress(coin.kind),
      fee: 0,
      feeSymbol: coin.symbol,
      network: coin.chainName,
      note: "Incoming transfer",
    };
    const nextTxs = [newTx, ...targetTransactions];
    setCreditAmount("");
    await commitWalletPatch(
      { holdings: nextHoldings, transactions: nextTxs },
      `Credited +${amt} ${coin.symbol} to ${selectedEmail}`,
    );
  }

  async function handleSearchTransfermarktAdmin() {
    const q = tmQuery.trim();
    if (q.length < 2) {
      toast.error("Type at least 2 characters to search Transfermarkt.");
      return;
    }
    setTmLoading(true);
    try {
      const res = await searchTransfermarktPlayers({ data: { query: q } });
      setTmResults(res.players ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Transfermarkt search failed");
    } finally {
      setTmLoading(false);
    }
  }

  async function handlePickTransfermarktAdmin(candidate: FootballerProfile) {
    const detail = await getTransfermarktPlayerDetails({ data: { playerId: candidate.id } }).catch(() => null);
    const player = detail?.ok && detail.player ? detail.player : candidate;
    const parts = (player.name || "").split(" ");
    const nextProfile: Profile = {
      ...targetProfile,
      firstName: player.firstName || parts[0] || targetProfile.firstName,
      lastName: player.lastName || parts.slice(1).join(" ") || targetProfile.lastName,
      dateOfBirth: player.dateOfBirth || targetProfile.dateOfBirth || "",
      nationality: player.nationality || targetProfile.nationality || "",
      country: player.nationality || targetProfile.country || "",
      city: player.placeOfBirth || targetProfile.city || "",
      avatarUrl:
        player.imageUrl && !player.imageUrl.endsWith("default.jpg")
          ? player.imageUrl
          : targetProfile.avatarUrl,
      occupationCategory: "footballer",
      occupationTitle: player.position || "Professional Footballer",
      organization: player.club || targetProfile.organization || "",
      footballer: player,
    };
    setTargetProfile(nextProfile);
    setTmResults([]);
    await commitWalletPatch({ profile: nextProfile }, `Selected & saved ${player.name} from Transfermarkt`);
  }

  async function handleImageFile(file: File | undefined, key: "avatarUrl" | "licensePhoto") {
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file, key === "avatarUrl" ? 640 : 1280, 0.82);
      const nextProfile: Profile = { ...targetProfile, [key]: dataUrl };
      setTargetProfile(nextProfile);
      await commitWalletPatch(
        { profile: nextProfile },
        key === "licensePhoto" ? "Identity document uploaded & saved" : "Avatar photo uploaded & saved",
      );
    } catch {
      toast.error("Could not process image file.");
    }
  }

  async function handleAddCustomTx(e: React.FormEvent) {
    e.preventDefault();
    const coin = getCoin(newTxCoinId);
    const amt = Number(newTxAmount);
    if (!coin || !Number.isFinite(amt) || amt <= 0) {
      toast.error("Enter a valid transaction amount.");
      return;
    }
    const usd = Number(newTxUsd) > 0 ? Number(newTxUsd) : amt * coin.fallbackPrice;
    const tx: Transaction = {
      id: Math.random().toString(16).slice(2, 18),
      hash: makeChainTxHash(coin.chain, randomHex(64)),
      type: newTxType,
      status: newTxStatus,
      timestamp: Date.now(),
      symbol: coin.symbol,
      coinId: coin.id,
      amount: amt,
      usdValue: usd,
      fromAddress:
        newTxType === "receive"
          ? newTxAddress.trim() || generateAddress(coin.kind)
          : targetAddresses[coin.chain] || "",
      toAddress:
        newTxType === "send"
          ? newTxAddress.trim() || generateAddress(coin.kind)
          : targetAddresses[coin.chain] || "",
      fee: 0,
      feeSymbol: coin.symbol,
      network: coin.chainName,
      note: newTxNote.trim() || undefined,
    };
    const nextTxs = [tx, ...targetTransactions];
    setNewTxAmount("");
    setNewTxUsd("");
    setNewTxAddress("");
    setNewTxNote("");
    await commitWalletPatch({ transactions: nextTxs }, "Transaction added to wallet");
  }

  function updateTxRow(id: string, patch: Partial<Transaction>) {
    setTargetTransactions((prev) => prev.map((tx) => (tx.id === id ? { ...tx, ...patch } : tx)));
  }

  async function deleteTxRow(id: string) {
    const next = targetTransactions.filter((tx) => tx.id !== id);
    setTargetTransactions(next);
    await commitWalletPatch({ transactions: next }, "Transaction removed");
  }

  // If not signed in as admin yet, show direct Keyless Admin Login screen
  if (!isAdmin) {
    return (
      <div className="hardware-grid flex min-h-dvh items-center justify-center bg-[#06090e] px-4 py-10 text-foreground">
        <div className="w-full max-w-md rounded-3xl border border-amber-500/35 bg-[#0b111c] p-6 shadow-2xl">
          <div className="flex items-center gap-3">
            <LogoMark size={38} />
            <div>
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 font-mono text-[10px] font-bold text-amber-300">
                <KeyRound className="size-3" /> STUDIO AUTHORIZATION
              </span>
              <h1 className="mt-1 font-display text-xl font-bold text-white">
                Studio Access
              </h1>
            </div>
          </div>

          <p className="mt-3 text-xs leading-relaxed text-muted">
            Enter authorized credentials to continue.
          </p>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setLoginBusy(true);
              try {
                const res = await login(loginEmail.trim(), loginPassword);
                if (!res.ok) {
                  toast.error("Invalid credentials.");
                  return;
                }
                markSessionUnlocked();
                await refreshCloud().catch(() => undefined);
                toast.success("Studio unlocked");
              } finally {
                setLoginBusy(false);
              }
            }}
            className="mt-5 space-y-3.5"
          >
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Email</label>
              <input
                type="email"
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                required
                className="h-11 w-full rounded-xl border border-white/12 bg-[#070b12] px-3.5 text-sm text-white focus:border-amber-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Password</label>
              <input
                type="password"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                placeholder="Enter password"
                required
                className="h-11 w-full rounded-xl border border-white/12 bg-[#070b12] px-3.5 text-sm text-white focus:border-amber-400 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={loginBusy}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-amber-400 font-display text-sm font-bold text-[#140d02] shadow-lg hover:bg-amber-300 disabled:opacity-50"
            >
              <Lock className="size-4" />
              <span>{loginBusy ? "Verifying…" : "Continue"}</span>
            </button>
          </form>

          <div className="mt-4 text-center">
            <Link to="/login" className="text-xs text-muted hover:text-white">
              ← Back to Hardware Key Login
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const currentOccDef = getOccupationDef(targetProfile.occupationCategory);

  return (
    <div className="min-h-dvh bg-[#06090e] text-foreground pb-20">
      {/* Top Studio Header */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#070b12]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3.5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => handleOpenSelectedWalletInApp("/wallet")}
              className="inline-flex size-9 items-center justify-center rounded-xl border border-white/10 bg-[#0d1420] text-foreground hover:bg-white/10"
              title="Back to Wallet"
            >
              <ArrowLeft className="size-4" />
            </button>
            <LogoMark size={30} />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-display text-base font-bold text-white">
                  FEITIAN LEDGER · Admin Control Studio
                </h1>
                <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-300">
                  Keyless Admin ({ADMIN_ACCOUNT.email})
                </span>
              </div>
              <p className="text-xs text-muted">
                Create wallets without a security key, manage user accounts, and edit balances, profiles, occupations, addresses, and transactions.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={creatingWallet}
              onClick={() => void handleCreateNewWallet(undefined, "/wallet", true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-3.5 text-xs font-bold text-[#04120a] shadow-md hover:brightness-110 disabled:opacity-50"
            >
              {creatingWallet ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
              <span>1-Click: Create Keyless Wallet & Test as User</span>
            </button>
            <button
              type="button"
              onClick={() => handleOpenSelectedWalletInApp("/wallet")}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-3.5 text-xs font-bold text-primary hover:bg-emerald-500/25"
            >
              <Wallet className="size-3.5" />
              <span>Test Selected Wallet (/wallet)</span>
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-6xl space-y-6 px-4 pt-6">
        {/* ====================================================================
            CREATE NEW WALLET WITHOUT SECURITY KEY & FULL USER MODE SIMULATOR
           ==================================================================== */}
        <section className="rounded-3xl border border-emerald-500/45 bg-gradient-to-br from-[#0d1f29] via-[#09121d] to-[#070b12] p-5 shadow-2xl">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="flex size-10 items-center justify-center rounded-2xl bg-emerald-500/20 text-primary">
                <KeyRound className="size-5" />
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-sm font-bold text-white">
                    Keyless Wallet Creator & Full User Mode Simulator (No Security Key Needed)
                  </h2>
                  <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-primary">
                    100% Isolated Per-Wallet Storage
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-muted">
                  Create an isolated user wallet without a physical USB/NFC key and immediately test all user screens (`/wallet`, `/wallet/profile`, API auto-fill, 4-direction front camera face check, and `/qr-bridge`).
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={creatingWallet}
                onClick={() => void handleCreateNewWallet(undefined, "/wallet", true)}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-bold text-[#04120a] shadow-lg hover:brightness-110 disabled:opacity-50"
              >
                {creatingWallet ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
                <span>Create Blank User Wallet & Open /wallet</span>
              </button>
              <button
                type="button"
                disabled={creatingWallet}
                onClick={() => void handleCreateNewWallet(undefined, "/wallet/profile", true)}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-sky-500/45 bg-sky-500/15 px-4 text-xs font-bold text-sky-300 hover:bg-sky-500/25 disabled:opacity-50"
              >
                <User className="size-4" />
                <span>Create Blank Wallet & Test Profile / KYC</span>
              </button>
              <button
                type="button"
                onClick={() => setShowCreateBox((v) => !v)}
                className="inline-flex h-10 items-center gap-1 rounded-xl border border-white/12 bg-[#070b12] px-3 text-xs font-semibold text-muted hover:text-white"
              >
                <span>{showCreateBox ? "Hide Custom Options" : "Custom Options"}</span>
              </button>
            </div>
          </div>

          {showCreateBox ? (
            <form
              onSubmit={(e) => void handleCreateNewWallet(e, "/wallet", false)}
              className="mt-4 border-t border-white/10 pt-4"
            >
              <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-muted">
                    Optional Holder Name / Label (Leave empty for a 100% blank user profile)
                  </label>
                  <input
                    type="text"
                    value={newLabel}
                    onChange={(e) => setNewLabel(e.target.value)}
                    placeholder="Leave blank to test as a fresh user, or enter a name"
                    className="h-10 w-full rounded-xl border border-white/12 bg-[#070b12] px-3 text-sm text-white focus:border-primary focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-muted">
                    Optional Custom Wallet ID / Email (Auto-generated `k49-xxxx@feitian.ledger` if blank)
                  </label>
                  <input
                    type="text"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="Optional: e.g. user1@feitian.ledger"
                    className="h-10 w-full rounded-xl border border-white/12 bg-[#070b12] px-3 font-mono text-xs text-white focus:border-primary focus:outline-none"
                  />
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-white cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newUseStarter}
                    onChange={(e) => setNewUseStarter(e.target.checked)}
                    className="size-4 accent-emerald-500"
                  />
                  <span>Initialize with Starter Portfolio (Unchecked = $0 balances like a real new user)</span>
                </label>
              </div>

              {!newUseStarter ? (
                <div className="mt-3 grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs text-muted">Initial USDT (TRC-20)</label>
                    <input
                      type="number"
                      step="any"
                      value={newUsdt}
                      onChange={(e) => setNewUsdt(e.target.value)}
                      className="h-9 w-full rounded-xl border border-white/10 bg-[#070b12] px-3 font-mono text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-muted">Initial BTC</label>
                    <input
                      type="number"
                      step="any"
                      value={newBtc}
                      onChange={(e) => setNewBtc(e.target.value)}
                      className="h-9 w-full rounded-xl border border-white/10 bg-[#070b12] px-3 font-mono text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-muted">Initial ETH</label>
                    <input
                      type="number"
                      step="any"
                      value={newEth}
                      onChange={(e) => setNewEth(e.target.value)}
                      className="h-9 w-full rounded-xl border border-white/10 bg-[#070b12] px-3 font-mono text-xs text-white"
                    />
                  </div>
                </div>
              ) : null}

              <div className="mt-4 flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  disabled={creatingWallet}
                  onClick={() => void handleCreateNewWallet(undefined, undefined, false)}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-white/15 bg-[#070b12] px-4 text-xs font-bold text-white hover:bg-white/10 disabled:opacity-50"
                >
                  <Check className="size-4 text-primary" />
                  <span>Create & Keep in Admin Studio</span>
                </button>
                <button
                  type="submit"
                  disabled={creatingWallet}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-primary px-5 text-xs font-bold text-[#04120a] hover:brightness-110 disabled:opacity-50"
                >
                  {creatingWallet ? <Loader2 className="size-4 animate-spin" /> : <ExternalLink className="size-4" />}
                  <span>Create Wallet & Test as User (/wallet)</span>
                </button>
              </div>
            </form>
          ) : null}
        </section>

        {/* ====================================================================
            ALL WALLETS SELECTOR BAR
           ==================================================================== */}
        <section className="rounded-3xl border border-white/10 bg-[#0b111c] p-5 shadow-xl">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-bold text-white">
                User Accounts & Hardware Wallets ({wallets.length})
              </h2>
              <p className="text-xs text-muted">
                Every wallet below is strictly isolated. Click a card to edit in Admin Studio, click Test as User to enter that wallet, or click Delete User Account.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void refreshWalletList(selectedEmail)}
              className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-white/10 bg-[#070b12] px-3 text-xs font-semibold text-muted hover:text-white"
            >
              <RefreshCw className={cn("size-3.5", loadingWallet && "animate-spin")} />
              <span>Refresh Wallets ({wallets.length})</span>
            </button>
          </div>

          {wallets.length === 0 ? (
            <div className="mt-4 rounded-2xl border border-white/10 bg-[#070b12] p-6 text-center">
              <p className="font-display text-sm font-bold text-white">No User Wallets Found</p>
              <p className="mt-1 text-xs text-muted">
                Use the Keyless Wallet Creator above to create a new isolated user wallet and test all features without a physical security key.
              </p>
            </div>
          ) : (
            <div className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {wallets.map((w) => {
                const active = w.email.toLowerCase() === selectedEmail.toLowerCase();
                return (
                  <div
                    key={w.email}
                    onClick={() => void fetchTargetWallet(w.email)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        void fetchTargetWallet(w.email);
                      }
                    }}
                    className={cn(
                      "flex cursor-pointer flex-col justify-between rounded-2xl border p-3.5 text-left transition-all",
                      active
                        ? "border-emerald-500/60 bg-emerald-500/12 shadow-lg"
                        : "border-white/10 bg-[#070b12] hover:border-white/25",
                    )}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 font-mono text-[9px] font-bold uppercase",
                            w.kind === "hardware_vault" || w.kind === "feitian_primary"
                              ? "bg-emerald-500/20 text-primary"
                              : "bg-amber-500/20 text-amber-300",
                          )}
                        >
                          {w.kind === "feitian_primary"
                            ? "Primary Hardware Vault"
                            : "FEITIAN K49 Vault"}
                        </span>
                        <span className="font-mono text-[10px] font-bold text-emerald-400">
                          {formatUsdFull(w.totalUsd ?? 0)} · {w.txCount} txs
                        </span>
                      </div>
                      <p className="mt-1.5 truncate font-display text-sm font-bold text-white">{w.label}</p>
                      <p className="truncate font-mono text-[11px] text-muted">{w.email}</p>

                      <div className="mt-2 space-y-0.5 font-mono text-[10px] text-muted">
                        <p className="truncate">BTC: {w.btcAddress ? shortAddress(w.btcAddress, 6, 5) : "—"}</p>
                        <p className="truncate">ETH: {w.ethAddress ? shortAddress(w.ethAddress, 6, 5) : "—"}</p>
                        <p className="truncate">TRC20: {w.trc20Address ? shortAddress(w.trc20Address, 6, 5) : "—"}</p>
                      </div>

                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          title="Test this wallet as User in /wallet"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleTestWalletCardAsUser(w.email, "/wallet");
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 font-mono text-[10px] font-bold text-primary hover:bg-emerald-500/30"
                        >
                          <ExternalLink className="size-3" />
                          <span>Test as User</span>
                        </button>
                        <button
                          type="button"
                          title="Send Notification exclusively to this user"
                          onClick={(e) => {
                            e.stopPropagation();
                            void fetchTargetWallet(w.email);
                            setActiveTab("settings");
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 font-mono text-[10px] font-bold text-sky-300 hover:bg-sky-500/30"
                        >
                          <Bell className="size-3" />
                          <span>Notify User</span>
                        </button>
                        {w.kind !== "feitian_primary" && !w.email.toLowerCase().startsWith("k49-fp24juwj") ? (
                          <button
                            type="button"
                            title="Delete User Account"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleDeleteWalletByEmail(w.email);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/15 px-2.5 py-1 font-mono text-[10px] font-bold text-rose-300 hover:bg-rose-500/30"
                          >
                            <Trash2 className="size-3" />
                            <span>Delete</span>
                          </button>
                        ) : null}
                      </div>
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1 border-t border-white/6 pt-2 font-mono text-[10px] text-muted">
                      <span>TRC20: {w.trc20Address ? shortAddress(w.trc20Address, 5, 4) : "—"}</span>
                      {w.footballerName ? (
                        <span className="text-sky-300">⚽ {w.footballerName}</span>
                      ) : w.occupation ? (
                        <span className="text-emerald-300">{w.occupation}</span>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Selected Wallet Quick Action Bar */}
          {selectedEmail ? (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/25 bg-[#070b12] px-4 py-3">
              <div className="flex items-center gap-3">
                <span className="flex size-9 items-center justify-center rounded-xl bg-emerald-500/15 text-primary">
                  <SlidersHorizontal className="size-4" />
                </span>
                <div>
                  <p className="text-xs font-bold text-white">
                    Editing Isolated Wallet:{" "}
                    <span className="font-mono text-primary">{selectedEmail}</span>
                  </p>
                  <p className="text-[11px] text-muted">
                    Holder: {targetProfile.firstName || targetProfile.lastName ? `${targetProfile.firstName} ${targetProfile.lastName}`.trim() : "Blank User Profile"}{" "}
                    {targetProfile.footballer ? `· ⚽ ${targetProfile.footballer.name} (${targetProfile.footballer.club})` : ""}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleOpenSelectedWalletInApp("/wallet")}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-3 text-xs font-bold text-primary hover:bg-emerald-500/25"
                >
                  <ExternalLink className="size-3.5" />
                  <span>Open /wallet as User</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenSelectedWalletInApp("/wallet/profile")}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-sky-500/35 bg-sky-500/15 px-3 text-xs font-bold text-sky-300 hover:bg-sky-500/25"
                >
                  <User className="size-3.5" />
                  <span>Test Profile & KYC</span>
                </button>
                {selectedEmail.toLowerCase() !== FEITIAN_PRIMARY_EMAIL.toLowerCase() &&
                selectedEmail.toLowerCase() !== CLIENT_ACCOUNT.email.toLowerCase() &&
                !selectedEmail.toLowerCase().startsWith("k49-fp24juwj") ? (
                  <button
                    type="button"
                    onClick={() => void handleDeleteSelectedWallet()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 text-xs font-bold text-rose-300 hover:bg-rose-500/30"
                  >
                    <Trash2 className="size-3.5" />
                    <span>Delete User Account</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  disabled={savingWallet}
                  onClick={() => void commitWalletPatch()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-bold text-[#04120a] shadow-md hover:brightness-110 disabled:opacity-50"
                >
                  {savingWallet ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
                  <span>Save All Changes</span>
                </button>
              </div>
            </div>
          ) : null}
        </section>

        {/* ====================================================================
            6-TAB SECTION SWITCHER FOR SELECTED WALLET & PLATFORM
           ==================================================================== */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { id: "balances" as const, icon: Coins, label: "1. 20 Token Balances" },
            { id: "profile" as const, icon: User, label: "2. Profile & KYC" },
            { id: "addresses" as const, icon: Wallet, label: "3. 17 Chain Addresses" },
            { id: "transactions" as const, icon: Clock3, label: `4. Transactions (${targetTransactions.length})` },
            { id: "settings" as const, icon: ShieldAlert, label: "5. Notices & Alerts" },
            { id: "platform" as const, icon: SlidersHorizontal, label: "6. Platform & Live" },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "flex items-center justify-center gap-2 rounded-2xl border py-3 px-3 text-xs font-bold transition-all",
                activeTab === tab.id
                  ? "border-emerald-500/50 bg-primary text-[#04120a] shadow-lg"
                  : "border-white/10 bg-[#0b111c] text-muted hover:text-white",
              )}
            >
              <tab.icon className="size-4" />
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        {/* ====================================================================
            TAB 1: BALANCES & QUICK CREDIT
           ==================================================================== */}
        {activeTab === "balances" ? (
          <div className="space-y-5">
            {renderSendInterceptPopupEditor()}

            {/* Simulate Incoming Deposit */}
            <form
              onSubmit={(e) => void handleSimulateIncoming(e)}
              className="rounded-3xl border border-white/10 bg-[#0b111c] p-5"
            >
              <h3 className="font-display text-sm font-bold text-white">
                Credit Incoming Transfer to {selectedEmail}
              </h3>
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <select
                  value={creditCoinId}
                  onChange={(e) => setCreditCoinId(e.target.value)}
                  className="h-11 rounded-xl border border-white/12 bg-[#070b12] px-3 text-xs font-semibold text-white"
                >
                  {COINS.map((c) => (
                    <option key={c.id} value={c.id} className="bg-[#0b111c]">
                      {c.name} ({c.symbol} · {c.chainName})
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  step="any"
                  value={creditAmount}
                  onChange={(e) => setCreditAmount(e.target.value)}
                  placeholder="Amount to credit (e.g. 5000)"
                  className="h-11 rounded-xl border border-white/12 bg-[#070b12] px-3.5 font-mono text-sm text-white"
                />
                <button
                  type="submit"
                  disabled={savingWallet}
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-primary font-display text-xs font-bold text-[#04120a] hover:brightness-110"
                >
                  <Send className="size-4" />
                  <span>Credit & Add Receive Transaction</span>
                </button>
              </div>
            </form>

            {/* All 20 Coin Balances Direct Editor */}
            <div className="rounded-3xl border border-white/10 bg-[#0b111c] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-bold text-white">
                    Direct Asset Balances Editor (All 20 Tokens)
                  </h3>
                  <p className="text-xs text-muted">
                    Edit any token amount below and press Enter or click/tab away — saves immediately in real time.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const nextInputs: Record<string, string> = {};
                      for (const c of COINS) {
                        const st = STARTER_HOLDINGS.find((h) => h.id === c.id);
                        nextInputs[c.id] = String(st?.amount ?? 0);
                      }
                      setBalanceInputs(nextInputs);
                      void commitWalletPatch(
                        { holdings: STARTER_HOLDINGS.map((h) => ({ ...h })) },
                        "Reset wallet to starter portfolio",
                      );
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/12 bg-[#070b12] px-3 text-xs font-semibold text-muted hover:text-white"
                  >
                    <RotateCcw className="size-3.5" />
                    <span>Reset to Starter</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const zeroed = COINS.map((c) => ({ id: c.id, amount: 0 }));
                      const nextInputs: Record<string, string> = {};
                      for (const c of COINS) nextInputs[c.id] = "0";
                      setBalanceInputs(nextInputs);
                      void commitWalletPatch({ holdings: zeroed }, "All balances set to 0");
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 text-xs font-semibold text-rose-300"
                  >
                    <span>Zero All</span>
                  </button>
                  <button
                    type="button"
                    disabled={savingWallet}
                    onClick={() => void commitWalletPatch(undefined, "All coin balances saved")}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-bold text-[#04120a]"
                  >
                    <Save className="size-3.5" />
                    <span>Save All Balances</span>
                  </button>
                </div>
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {COINS.map((coin) => {
                  const badge = coinSaveBadge[coin.id];
                  return (
                    <div
                      key={coin.id}
                      className="flex items-center justify-between gap-2.5 rounded-2xl border border-white/8 bg-[#070b12] p-3"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <CoinIcon id={coin.id} symbol={coin.symbol} size={32} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className="truncate text-xs font-bold text-white">{coin.name}</p>
                            {badge === "saving" ? (
                              <Loader2 className="size-3 animate-spin text-primary" />
                            ) : badge === "saved" ? (
                              <Check className="size-3 text-emerald-400" />
                            ) : null}
                          </div>
                          <p className="font-mono text-[10px] text-muted">
                            {coin.symbol} · {coin.chainName}
                          </p>
                        </div>
                      </div>
                      <input
                        type="number"
                        step="any"
                        aria-label={`${coin.symbol} balance`}
                        value={balanceInputs[coin.id] ?? "0"}
                        onChange={(e) => {
                          const val = e.target.value;
                          latestBalanceInputsRef.current = { ...latestBalanceInputsRef.current, [coin.id]: val };
                          setBalanceInputs((prev) => ({ ...prev, [coin.id]: val }));
                        }}
                        onBlur={() => void commitSingleCoinInstant(coin.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            void commitSingleCoinInstant(coin.id);
                          }
                        }}
                        className="h-9 w-32 rounded-xl border border-white/12 bg-[#0b111c] px-2.5 text-right font-mono text-xs font-bold text-white focus:border-primary focus:outline-none"
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ) : null}

        {/* ====================================================================
            TAB 2: COMPLETE USER PROFILE, OCCUPATION & TRANSFERMARKT EDITOR
           ==================================================================== */}
        {activeTab === "profile" ? (
          <div className="space-y-5 rounded-3xl border border-white/10 bg-[#0b111c] p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-white">
                  Complete User Profile & Occupation Editor
                </h3>
                <p className="text-xs text-muted">
                  Editing profile for <span className="font-mono text-primary">{selectedEmail}</span>
                </p>
              </div>
              <button
                type="button"
                disabled={savingWallet}
                onClick={() => void commitWalletPatch(undefined, "User profile & occupation saved")}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-5 text-xs font-bold text-[#04120a]"
              >
                <Save className="size-4" />
                <span>Save Profile & Occupation</span>
              </button>
            </div>

            {/* Occupation Selector + Live Transfermarkt Search */}
            <div className="rounded-2xl border border-sky-500/25 bg-[#070d17] p-4 space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-muted">
                    Occupation Category
                  </label>
                  <select
                    value={targetProfile.occupationCategory || OCCUPATIONS[0].id}
                    onChange={(e) =>
                      setTargetProfile((prev) => ({
                        ...prev,
                        occupationCategory: e.target.value,
                      }))
                    }
                    className="h-11 w-full rounded-xl border border-white/12 bg-[#0b1320] px-3 text-xs font-bold text-white"
                  >
                    {OCCUPATIONS.map((occ) => (
                      <option key={occ.id} value={occ.id} className="bg-[#0b111c]">
                        {occ.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-muted">
                    Job Title / Role
                  </label>
                  <input
                    type="text"
                    value={targetProfile.occupationTitle ?? ""}
                    onChange={(e) =>
                      setTargetProfile((prev) => ({ ...prev, occupationTitle: e.target.value }))
                    }
                    placeholder={currentOccDef.title}
                    className="h-11 w-full rounded-xl border border-white/12 bg-[#0b1320] px-3 text-xs text-white"
                  />
                </div>
              </div>

              {targetProfile.occupationCategory === "footballer" ? (
                <div className="space-y-3 border-t border-white/8 pt-3">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={tmQuery}
                      onChange={(e) => setTmQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void handleSearchTransfermarktAdmin();
                        }
                      }}
                      placeholder="Enter player name (e.g. Taremi, Ronaldo, Messi, Azmoun, Mbappe)..."
                      className="h-10 flex-1 rounded-xl border border-white/12 bg-[#0b1320] px-3.5 text-xs text-white"
                    />
                    <button
                      type="button"
                      disabled={tmLoading}
                      onClick={() => void handleSearchTransfermarktAdmin()}
                      className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-sky-500 px-4 text-xs font-bold text-[#041019]"
                    >
                      {tmLoading ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}
                      <span>Search Transfermarkt</span>
                    </button>
                  </div>

                  {tmResults.length > 0 ? (
                    <div className="grid max-h-72 gap-2 overflow-y-auto sm:grid-cols-2">
                      {tmResults.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => void handlePickTransfermarktAdmin(p)}
                          className="flex items-center gap-3 rounded-xl border border-white/10 bg-[#0b1320] p-2.5 text-left hover:border-sky-400"
                        >
                          <img
                            src={p.imageUrl}
                            alt={p.name}
                            className="size-12 rounded-lg object-cover bg-[#070b12]"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-bold text-white">{p.name}</p>
                            <p className="truncate text-[11px] text-sky-300">
                              {p.position} · {p.club}
                            </p>
                            <p className="font-mono text-[10px] text-emerald-400">
                              {p.marketValue} · {p.nationality} · #{p.id}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  ) : null}

                  {targetProfile.footballer ? (
                    <div className="grid gap-2.5 rounded-xl border border-emerald-500/30 bg-[#09131d] p-3 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block font-mono text-[10px] text-muted">Player Name</label>
                        <input
                          type="text"
                          value={targetProfile.footballer.name}
                          onChange={(e) =>
                            setTargetProfile((prev) =>
                              prev.footballer
                                ? { ...prev, footballer: { ...prev.footballer, name: e.target.value } }
                                : prev,
                            )
                          }
                          className="h-9 w-full rounded-lg border border-white/10 bg-[#070b12] px-2.5 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block font-mono text-[10px] text-muted">Club</label>
                        <input
                          type="text"
                          value={targetProfile.footballer.club}
                          onChange={(e) =>
                            setTargetProfile((prev) =>
                              prev.footballer
                                ? {
                                    ...prev,
                                    organization: e.target.value,
                                    footballer: { ...prev.footballer, club: e.target.value },
                                  }
                                : prev,
                            )
                          }
                          className="h-9 w-full rounded-lg border border-white/10 bg-[#070b12] px-2.5 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block font-mono text-[10px] text-muted">Market Value</label>
                        <input
                          type="text"
                          value={targetProfile.footballer.marketValue}
                          onChange={(e) =>
                            setTargetProfile((prev) =>
                              prev.footballer
                                ? { ...prev, footballer: { ...prev.footballer, marketValue: e.target.value } }
                                : prev,
                            )
                          }
                          className="h-9 w-full rounded-lg border border-white/10 bg-[#070b12] px-2.5 text-xs text-emerald-400"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block font-mono text-[10px] text-muted">Position</label>
                        <input
                          type="text"
                          value={targetProfile.footballer.position}
                          onChange={(e) =>
                            setTargetProfile((prev) =>
                              prev.footballer
                                ? {
                                    ...prev,
                                    occupationTitle: e.target.value,
                                    footballer: { ...prev.footballer, position: e.target.value },
                                  }
                                : prev,
                            )
                          }
                          className="h-9 w-full rounded-lg border border-white/10 bg-[#070b12] px-2.5 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block font-mono text-[10px] text-muted">Shirt Number</label>
                        <input
                          type="text"
                          value={targetProfile.footballer.shirtNumber ?? ""}
                          onChange={(e) =>
                            setTargetProfile((prev) =>
                              prev.footballer
                                ? { ...prev, footballer: { ...prev.footballer, shirtNumber: e.target.value } }
                                : prev,
                            )
                          }
                          className="h-9 w-full rounded-lg border border-white/10 bg-[#070b12] px-2.5 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block font-mono text-[10px] text-muted">Contract Until</label>
                        <input
                          type="text"
                          value={targetProfile.footballer.contractExpires ?? ""}
                          onChange={(e) =>
                            setTargetProfile((prev) =>
                              prev.footballer
                                ? {
                                    ...prev,
                                    footballer: { ...prev.footballer, contractExpires: e.target.value },
                                  }
                                : prev,
                            )
                          }
                          className="h-9 w-full rounded-lg border border-white/10 bg-[#070b12] px-2.5 text-xs text-white"
                        />
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>

            {/* Personal Identity Fields */}
            <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs text-muted">First Name</label>
                <input
                  type="text"
                  value={targetProfile.firstName}
                  onChange={(e) => setTargetProfile((p) => ({ ...p, firstName: e.target.value }))}
                  onBlur={() => void commitWalletPatch(undefined, "Profile updated")}
                  className="h-10 w-full rounded-xl border border-white/12 bg-[#070b12] px-3 text-xs text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted">Last Name</label>
                <input
                  type="text"
                  value={targetProfile.lastName}
                  onChange={(e) => setTargetProfile((p) => ({ ...p, lastName: e.target.value }))}
                  onBlur={() => void commitWalletPatch(undefined, "Profile updated")}
                  className="h-10 w-full rounded-xl border border-white/12 bg-[#070b12] px-3 text-xs text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted">Email Address</label>
                <input
                  type="text"
                  value={targetProfile.email}
                  onChange={(e) => setTargetProfile((p) => ({ ...p, email: e.target.value }))}
                  onBlur={() => void commitWalletPatch(undefined, "Profile updated")}
                  className="h-10 w-full rounded-xl border border-white/12 bg-[#070b12] px-3 text-xs text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted">Date of Birth</label>
                <input
                  type="date"
                  value={targetProfile.dateOfBirth ?? ""}
                  onChange={(e) => setTargetProfile((p) => ({ ...p, dateOfBirth: e.target.value }))}
                  onBlur={() => void commitWalletPatch(undefined, "Profile updated")}
                  className="h-10 w-full rounded-xl border border-white/12 bg-[#070b12] px-3 text-xs text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted">Nationality</label>
                <input
                  type="text"
                  value={targetProfile.nationality ?? ""}
                  onChange={(e) => setTargetProfile((p) => ({ ...p, nationality: e.target.value }))}
                  onBlur={() => void commitWalletPatch(undefined, "Profile updated")}
                  className="h-10 w-full rounded-xl border border-white/12 bg-[#070b12] px-3 text-xs text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted">Phone Number</label>
                <input
                  type="text"
                  value={targetProfile.phone}
                  onChange={(e) => setTargetProfile((p) => ({ ...p, phone: e.target.value }))}
                  onBlur={() => void commitWalletPatch(undefined, "Profile updated")}
                  className="h-10 w-full rounded-xl border border-white/12 bg-[#070b12] px-3 text-xs text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted">National ID / Passport</label>
                <input
                  type="text"
                  value={targetProfile.nationalId}
                  onChange={(e) => setTargetProfile((p) => ({ ...p, nationalId: e.target.value }))}
                  onBlur={() => void commitWalletPatch(undefined, "Profile updated")}
                  className="h-10 w-full rounded-xl border border-white/12 bg-[#070b12] px-3 font-mono text-xs text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted">Club / Organization</label>
                <input
                  type="text"
                  value={targetProfile.organization ?? ""}
                  onChange={(e) => setTargetProfile((p) => ({ ...p, organization: e.target.value }))}
                  onBlur={() => void commitWalletPatch(undefined, "Profile updated")}
                  className="h-10 w-full rounded-xl border border-white/12 bg-[#070b12] px-3 text-xs text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted">City / Country</label>
                <input
                  type="text"
                  value={targetProfile.city ?? ""}
                  onChange={(e) => setTargetProfile((p) => ({ ...p, city: e.target.value }))}
                  onBlur={() => void commitWalletPatch(undefined, "Profile updated")}
                  className="h-10 w-full rounded-xl border border-white/12 bg-[#070b12] px-3 text-xs text-white"
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <label className="mb-1 block text-xs text-muted">Residential Address</label>
                <input
                  type="text"
                  value={targetProfile.address}
                  onChange={(e) => setTargetProfile((p) => ({ ...p, address: e.target.value }))}
                  onBlur={() => void commitWalletPatch(undefined, "Profile updated")}
                  className="h-10 w-full rounded-xl border border-white/12 bg-[#070b12] px-3 text-xs text-white"
                />
              </div>
            </div>

            {/* Avatar & Document Uploads */}
            <div className="grid gap-4 pt-2 sm:grid-cols-2">
              <div className="rounded-2xl border border-white/10 bg-[#070b12] p-3.5">
                <p className="text-xs font-bold text-white">Profile Photo / Avatar</p>
                <input
                  ref={avatarFileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleImageFile(e.target.files?.[0], "avatarUrl")}
                />
                <div className="mt-2 flex items-center gap-3">
                  {targetProfile.avatarUrl || targetProfile.footballer?.imageUrl ? (
                    <img
                      src={targetProfile.avatarUrl || targetProfile.footballer?.imageUrl}
                      alt="Avatar"
                      className="size-14 rounded-xl object-cover"
                    />
                  ) : null}
                  <button
                    type="button"
                    onClick={() => avatarFileRef.current?.click()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/12 bg-white/5 px-3 text-xs text-white"
                  >
                    <Upload className="size-3.5" /> Upload Photo
                  </button>
                </div>
              </div>

              <div className="rounded-2xl border border-white/10 bg-[#070b12] p-3.5">
                <p className="text-xs font-bold text-white">Passport / ID Document Photo</p>
                <input
                  ref={docFileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleImageFile(e.target.files?.[0], "licensePhoto")}
                />
                <div className="mt-2 flex items-center gap-3">
                  {targetProfile.licensePhoto ? (
                    <img
                      src={targetProfile.licensePhoto}
                      alt="ID"
                      className="h-14 w-20 rounded-xl object-cover"
                    />
                  ) : null}
                  <button
                    type="button"
                    onClick={() => docFileRef.current?.click()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/12 bg-white/5 px-3 text-xs text-white"
                  >
                    <Upload className="size-3.5" /> Upload ID Document
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : null}

        {/* ====================================================================
            TAB 3: ALL 17 BLOCKCHAIN ADDRESSES EDITOR
           ==================================================================== */}
        {activeTab === "addresses" ? (
          <div className="rounded-3xl border border-white/10 bg-[#0b111c] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-bold text-white">
                  17 Blockchain Deposit & Send Addresses
                </h3>
                <p className="text-xs text-muted">
                  Customize or regenerate any chain address for <span className="font-mono text-primary">{selectedEmail}</span>.
                </p>
              </div>
              <button
                type="button"
                disabled={savingWallet}
                onClick={() => void commitWalletPatch(undefined, "Blockchain addresses saved")}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-5 text-xs font-bold text-[#04120a]"
              >
                <Save className="size-4" />
                <span>Save All Addresses</span>
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {UNIQUE_CHAINS.map(({ chain, name, kind }) => (
                <div
                  key={chain}
                  className="rounded-2xl border border-white/8 bg-[#070b12] p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-white">
                      {name}{" "}
                      <span className="font-mono text-[10px] text-primary">({chain.toUpperCase()})</span>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(targetAddresses[chain] || "");
                          toast.success(`Copied ${chain.toUpperCase()} address`);
                        }}
                        className="rounded-lg border border-white/10 px-2 py-1 font-mono text-[10px] text-muted hover:text-white"
                      >
                        <Copy className="size-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const fresh = generateAddress(kind);
                          const next = { ...targetAddresses, [chain]: fresh };
                          setTargetAddresses(next);
                          void commitWalletPatch({ addresses: next }, `Regenerated ${name} address`);
                        }}
                        className="rounded-lg border border-white/10 px-2 py-1 font-mono text-[10px] text-emerald-300 hover:bg-white/5"
                      >
                        Regenerate
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={targetAddresses[chain] ?? ""}
                    onChange={(e) =>
                      setTargetAddresses((prev) => ({ ...prev, [chain]: e.target.value }))
                    }
                    onBlur={() => void commitWalletPatch({ addresses: targetAddresses }, `${name} address saved`)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void commitWalletPatch({ addresses: targetAddresses }, `${name} address saved`);
                      }
                    }}
                    className="h-9 w-full rounded-xl border border-white/10 bg-[#0b111c] px-3 font-mono text-xs text-white focus:border-primary focus:outline-none"
                  />
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {/* ====================================================================
            TAB 4: TRANSACTIONS MANAGER (ADD / EDIT / DELETE TRANSACTIONS)
           ==================================================================== */}
        {activeTab === "transactions" ? (
          <div className="space-y-5">
            {/* Add Custom Transaction */}
            <form
              onSubmit={(e) => void handleAddCustomTx(e)}
              className="rounded-3xl border border-white/10 bg-[#0b111c] p-5 space-y-3.5"
            >
              <h3 className="font-display text-sm font-bold text-white">
                Add Custom Transaction to {selectedEmail}
              </h3>
              <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
                <select
                  value={newTxType}
                  onChange={(e) => setNewTxType(e.target.value as TxType)}
                  className="h-10 rounded-xl border border-white/12 bg-[#070b12] px-3 text-xs font-bold text-white"
                >
                  <option value="receive">Receive (+)</option>
                  <option value="send">Send (-)</option>
                  <option value="swap">Swap</option>
                  <option value="buy">Buy (+)</option>
                </select>
                <select
                  value={newTxStatus}
                  onChange={(e) => setNewTxStatus(e.target.value as TxStatus)}
                  className="h-10 rounded-xl border border-white/12 bg-[#070b12] px-3 text-xs font-bold text-white"
                >
                  <option value="confirmed">Confirmed</option>
                  <option value="pending">Pending</option>
                  <option value="failed">Failed</option>
                </select>
                <select
                  value={newTxCoinId}
                  onChange={(e) => setNewTxCoinId(e.target.value)}
                  className="h-10 rounded-xl border border-white/12 bg-[#070b12] px-3 text-xs font-bold text-white"
                >
                  {COINS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.symbol} ({c.name})
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  step="any"
                  value={newTxAmount}
                  onChange={(e) => setNewTxAmount(e.target.value)}
                  placeholder="Amount (e.g. 1250)"
                  className="h-10 rounded-xl border border-white/12 bg-[#070b12] px-3 font-mono text-xs text-white"
                />
                <input
                  type="text"
                  value={newTxAddress}
                  onChange={(e) => setNewTxAddress(e.target.value)}
                  placeholder="Counterparty Address (optional)"
                  className="h-10 rounded-xl border border-white/12 bg-[#070b12] px-3 font-mono text-xs text-white"
                />
                <button
                  type="submit"
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-primary text-xs font-bold text-[#04120a]"
                >
                  <Plus className="size-4" />
                  <span>Add Transaction</span>
                </button>
              </div>
            </form>

            {/* Existing Transactions Editable List */}
            <div className="rounded-3xl border border-white/10 bg-[#0b111c] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-bold text-white">
                  Wallet Transactions ({targetTransactions.length}) — Edit Amount, Status, Address or Delete
                </h3>
                <button
                  type="button"
                  disabled={savingWallet}
                  onClick={() => void commitWalletPatch(undefined, "Transaction edits saved")}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-bold text-[#04120a]"
                >
                  <Save className="size-3.5" />
                  <span>Save Transaction Edits</span>
                </button>
              </div>

              {targetTransactions.length === 0 ? (
                <p className="py-8 text-center text-xs text-muted">No transactions in this wallet yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {targetTransactions.slice(0, 60).map((tx) => (
                    <div
                      key={tx.id}
                      className="grid items-center gap-2.5 rounded-2xl border border-white/8 bg-[#070b12] p-3 sm:grid-cols-12"
                    >
                      <div className="flex items-center gap-2 sm:col-span-3">
                        <CoinIcon id={tx.coinId} symbol={tx.symbol} size={28} />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-white">
                            {tx.symbol} · {tx.type.toUpperCase()}
                          </p>
                          <p className="font-mono text-[10px] text-muted">
                            {new Date(tx.timestamp).toLocaleString()}
                          </p>
                        </div>
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block font-mono text-[9px] text-muted">Amount</label>
                        <input
                          type="number"
                          step="any"
                          value={tx.amount}
                          onChange={(e) =>
                            updateTxRow(tx.id, { amount: Number(e.target.value) || 0 })
                          }
                          onBlur={() => void commitWalletPatch({ transactions: targetTransactions }, "Transaction updated")}
                          className="h-8 w-full rounded-lg border border-white/10 bg-[#0b111c] px-2 font-mono text-xs text-white"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block font-mono text-[9px] text-muted">Status</label>
                        <select
                          value={tx.status}
                          onChange={(e) => {
                            const status = e.target.value as TxStatus;
                            const next = targetTransactions.map((t) =>
                              t.id === tx.id ? { ...t, status } : t,
                            );
                            setTargetTransactions(next);
                            void commitWalletPatch({ transactions: next }, `Transaction status set to ${status}`);
                          }}
                          className="h-8 w-full rounded-lg border border-white/10 bg-[#0b111c] px-2 text-xs text-white"
                        >
                          <option value="confirmed">confirmed</option>
                          <option value="pending">pending</option>
                          <option value="failed">failed</option>
                        </select>
                      </div>

                      <div className="sm:col-span-4">
                        <label className="block font-mono text-[9px] text-muted">
                          {tx.type === "receive" || tx.type === "buy"
                            ? "Sender (From) Address"
                            : "Recipient (To) Address"}
                        </label>
                        <input
                          type="text"
                          value={
                            tx.type === "receive" || tx.type === "buy"
                              ? tx.fromAddress || tx.toAddress || tx.note || ""
                              : tx.toAddress || tx.fromAddress || tx.note || ""
                          }
                          onChange={(e) =>
                            updateTxRow(
                              tx.id,
                              tx.type === "receive" || tx.type === "buy"
                                ? { fromAddress: e.target.value }
                                : { toAddress: e.target.value },
                            )
                          }
                          onBlur={() => void commitWalletPatch({ transactions: targetTransactions }, "Transaction updated")}
                          className="h-8 w-full rounded-lg border border-white/10 bg-[#0b111c] px-2 font-mono text-xs text-white"
                        />
                      </div>

                      <div className="flex justify-end sm:col-span-1">
                        <button
                          type="button"
                          onClick={() => void deleteTxRow(tx.id)}
                          className="inline-flex size-8 items-center justify-center rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20"
                          title="Delete transaction"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : null}

        {/* ====================================================================
            TAB 5: SEND NOTICE SCENARIOS (T20 / F20 / K20) & PUSH ALERTS
           ==================================================================== */}
        {activeTab === "settings" ? (
          <div className="space-y-5">
            {renderSendInterceptPopupEditor()}
            <div className="grid gap-5 lg:grid-cols-2">
            <div className="rounded-3xl border border-white/10 bg-[#0b111c] p-5 space-y-4">
              <h3 className="font-display text-sm font-bold text-white">
                Send Notice Scenario for {selectedEmail} (T20 / F20 / K20)
              </h3>
              <div className="grid grid-cols-4 gap-2">
                {([null, "T20", "F20", "K20"] as const).map((code) => (
                  <button
                    key={code ?? "none"}
                    type="button"
                    onClick={() => {
                      setTargetScenario(code);
                      void commitWalletPatch(
                        { scenario: code },
                        `Scenario set to ${code ?? "Standard (No Notice)"}`,
                      );
                    }}
                    className={cn(
                      "rounded-xl border py-2.5 font-mono text-xs font-bold transition-all",
                      targetScenario === code
                        ? "border-emerald-500 bg-primary text-[#04120a]"
                        : "border-white/10 bg-[#070b12] text-muted hover:text-white",
                    )}
                  >
                    {code ?? "NONE (Normal)"}
                  </button>
                ))}
              </div>

              <div className="grid gap-3 pt-2 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs text-muted">
                    Confirmation Window (Minutes)
                  </label>
                  <input
                    type="text"
                    value={site.sendConfirmMinutes}
                    onChange={(e) => {
                      site.patch({ sendConfirmMinutes: e.target.value });
                      saveCloudNow();
                    }}
                    className="h-10 w-full rounded-xl border border-white/12 bg-[#070b12] px-3 font-mono text-xs text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-muted">
                    Required Block Confirmations
                  </label>
                  <input
                    type="text"
                    value={site.sendConfirmCount}
                    onChange={(e) => {
                      site.patch({ sendConfirmCount: e.target.value });
                      saveCloudNow();
                    }}
                    className="h-10 w-full rounded-xl border border-white/12 bg-[#070b12] px-3 font-mono text-xs text-white"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-5">
              {/* Direct Per-User Notification Card */}
              <div className="rounded-3xl border border-emerald-500/40 bg-gradient-to-br from-emerald-500/12 via-[#0b111c] to-[#070b12] p-5 space-y-3.5 shadow-xl">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center gap-2 font-display text-sm font-bold text-white">
                    <Bell className="size-4 text-primary" />
                    <span>Send Direct Notification to Selected User Only</span>
                  </h3>
                  <span className="rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[10px] font-bold text-primary">
                    Target: {selectedEmail}
                  </span>
                </div>
                <p className="text-xs text-muted">
                  Delivers a branded <strong className="text-white">FEITIAN LEDGER</strong> push notification (with wallet logo) exclusively to{" "}
                  <span className="font-mono text-primary">{selectedEmail}</span> without notifying any other user.
                </p>

                <div className="flex flex-wrap gap-1.5">
                  {[
                    {
                      label: "Deposit Confirmed",
                      title: "FEITIAN LEDGER",
                      body: "Your incoming deposit has been confirmed on-chain and credited to your FEITIAN BioPass K49 hardware vault.",
                    },
                    {
                      label: "KYC Approved ✓",
                      title: "FEITIAN LEDGER",
                      body: "Your holder identity verification has been approved and bound to your FEITIAN BioPass K49 hardware vault.",
                    },
                    {
                      label: "Transfer Completed",
                      title: "FEITIAN LEDGER",
                      body: "Your outbound transfer has been attested by your FEITIAN BioPass K49 security key and finalized on-chain.",
                    },
                    {
                      label: "Security Notice",
                      title: "FEITIAN LEDGER",
                      body: "Hardware vault security check completed. Your FIDO2 biometric enclave is active and protected.",
                    },
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        setUserPushTitle(preset.title);
                        setUserPushBody(preset.body);
                      }}
                      className="rounded-lg border border-white/10 bg-[#070b12] px-2.5 py-1 font-mono text-[10px] font-semibold text-emerald-300 hover:border-emerald-500/40 hover:text-white"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                <input
                  type="text"
                  dir="auto"
                  value={userPushTitle}
                  onChange={(e) => setUserPushTitle(e.target.value)}
                  placeholder="Notification Title (FEITIAN LEDGER)"
                  className="h-10 w-full rounded-xl border border-white/12 bg-[#070b12] px-3 text-xs text-white"
                />
                <textarea
                  rows={6}
                  dir="auto"
                  value={userPushBody}
                  onChange={(e) => setUserPushBody(e.target.value)}
                  placeholder="Notification message for this user (no character limit — supports long text & multiple paragraphs)..."
                  className="w-full resize-y rounded-xl border border-white/12 bg-[#070b12] p-3 text-xs leading-relaxed text-white"
                />
                <button
                  type="button"
                  disabled={userPushBusy || !selectedEmail}
                  onClick={async () => {
                    const proof = adminProof();
                    if (!proof || !selectedEmail) return;
                    setUserPushBusy(true);
                    try {
                      await sendAdminUserNotice({
                        data: {
                          proof,
                          email: selectedEmail,
                          title: userPushTitle,
                          body: userPushBody,
                        },
                      });
                      toast.success(`Direct notification sent to ${selectedEmail}`);
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : "Failed to send user notification");
                    } finally {
                      setUserPushBusy(false);
                    }
                  }}
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-xs font-bold text-[#04120a] shadow-lg hover:brightness-110 disabled:opacity-50"
                >
                  {userPushBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Bell className="size-3.5" />}
                  <span>Send Notification to {selectedEmail} Only</span>
                </button>
              </div>

              {/* Broadcast to All Feitian Ledger Users */}
              <div className="rounded-3xl border border-white/10 bg-[#0b111c] p-5 space-y-3.5">
                <h3 className="flex items-center gap-2 font-display text-sm font-bold text-white">
                  <Bell className="size-4 text-amber-300" />
                  <span>Broadcast to All FEITIAN LEDGER Vaults</span>
                </h3>
                <input
                  type="text"
                  dir="auto"
                  value={pushTitle}
                  onChange={(e) => setPushTitle(e.target.value)}
                  placeholder="Notification Title"
                  className="h-10 w-full rounded-xl border border-white/12 bg-[#070b12] px-3 text-xs text-white"
                />
                <textarea
                  rows={6}
                  dir="auto"
                  value={pushBody}
                  onChange={(e) => setPushBody(e.target.value)}
                  placeholder="Notification Body (no character limit — supports long text & multiple paragraphs)..."
                  className="w-full resize-y rounded-xl border border-white/12 bg-[#070b12] p-3 text-xs leading-relaxed text-white"
                />
                <button
                  type="button"
                  disabled={pushBusy}
                  onClick={async () => {
                    const proof = adminProof();
                    if (!proof) return;
                    setPushBusy(true);
                    try {
                      await sendAdminNotice({
                        data: {
                          proof,
                          title: pushTitle,
                          body: pushBody,
                        },
                      });
                      toast.success("Broadcast sent to all FEITIAN LEDGER vaults");
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : "Push failed");
                    } finally {
                      setPushBusy(false);
                    }
                  }}
                  className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/15 bg-[#070b12] px-4 text-xs font-bold text-white hover:bg-white/10"
                >
                  <Bell className="size-3.5" />
                  <span>Broadcast to All Feitian Users</span>
                </button>
              </div>
            </div>
            </div>
          </div>
        ) : null}

        {/* ====================================================================
            TAB 6: PLATFORM BRAND, PAGE CONTENT, IMAGES & LIVE TELEMETRY
           ==================================================================== */}
        {activeTab === "platform" ? (
          <div className="space-y-6">
            <div className="rounded-3xl border border-white/10 bg-[#0b111c] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-base font-bold text-white">
                    Platform Brand, Navigation & Page Text (Instant Live Sync)
                  </h3>
                  <p className="text-xs text-muted">
                    Every edit below saves immediately to PostgreSQL and updates all connected browsers in real time.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    site.reset();
                    saveCloudNow();
                    toast.success("Platform text & brand reset to defaults");
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/12 bg-[#070b12] px-3 text-xs font-semibold text-muted hover:text-white"
                >
                  <RotateCcw className="size-3.5" />
                  <span>Reset Platform Defaults</span>
                </button>
              </div>

              <input
                type="text"
                value={siteQuery}
                onChange={(e) => setSiteQuery(e.target.value)}
                placeholder="Filter platform fields (e.g. brand, tagline, nav, security, hero)…"
                className="h-10 w-full rounded-xl border border-white/12 bg-[#070b12] px-3.5 text-xs text-white focus:border-primary focus:outline-none"
              />

              <div className="grid gap-3 sm:grid-cols-2">
                {(["logo", "heroImage"] as const).map((imgKey) => {
                  const val = site[imgKey];
                  const label = imgKey === "logo" ? "Platform Brand Logo" : "Platform Hero / Security Artwork";
                  return (
                    <div key={imgKey} className="rounded-2xl border border-white/8 bg-[#070b12] p-3">
                      <div className="mb-2 flex items-center justify-between">
                        <span className="text-xs font-bold text-white">{label}</span>
                        <span className="font-mono text-[10px] text-primary">{imgKey}</span>
                      </div>
                      {val ? (
                        <img src={val} alt={label} className="mb-2 max-h-28 w-full rounded-xl bg-[#0b111c] object-contain p-2" />
                      ) : (
                        <p className="mb-2 text-[11px] text-muted">Using default artwork.</p>
                      )}
                      <div className="flex items-center gap-2">
                        <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-xl bg-primary px-3 text-xs font-bold text-[#04120a]">
                          <Upload className="size-3.5" />
                          <span>Upload Image</span>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              if (!file) return;
                              try {
                                const dataUrl = await compressImageFile(file, 960, 0.85);
                                site.patch({ [imgKey]: dataUrl });
                                saveCloudNow();
                                toast.success(`${label} updated`);
                              } catch {
                                toast.error("Could not process image");
                              }
                            }}
                          />
                        </label>
                        {val ? (
                          <button
                            type="button"
                            onClick={() => {
                              site.patch({ [imgKey]: null });
                              saveCloudNow();
                              toast.success(`${label} reset to default`);
                            }}
                            className="inline-flex h-8 items-center rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 text-xs font-semibold text-rose-300"
                          >
                            Remove
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                {SITE_TEXT_FIELDS.filter((f) => {
                  const q = siteQuery.trim().toLowerCase();
                  if (!q) return true;
                  const val = String(site[f.key] ?? "").toLowerCase();
                  return (
                    f.label.toLowerCase().includes(q) ||
                    f.group.toLowerCase().includes(q) ||
                    val.includes(q)
                  );
                }).map((f) => (
                  <div
                    key={f.key}
                    className={cn(
                      "rounded-2xl border border-white/8 bg-[#070b12] p-3",
                      f.multiline && "sm:col-span-2",
                    )}
                  >
                    <label className="mb-1 flex items-center justify-between text-[11px] font-semibold text-muted">
                      <span>
                        {f.group} · <span className="text-white">{f.label}</span>
                      </span>
                      <span className="font-mono text-[10px] text-primary">{f.key}</span>
                    </label>
                    {f.multiline ? (
                      <textarea
                        rows={2}
                        value={String(site[f.key] ?? "")}
                        onChange={(e) => {
                          site.patch({ [f.key]: e.target.value as SiteContent[typeof f.key] });
                          saveCloudNow();
                        }}
                        className="w-full rounded-xl border border-white/10 bg-[#0b111c] p-2.5 text-xs text-white focus:border-primary focus:outline-none"
                      />
                    ) : (
                      <input
                        type="text"
                        value={String(site[f.key] ?? "")}
                        onChange={(e) => {
                          site.patch({ [f.key]: e.target.value as SiteContent[typeof f.key] });
                          saveCloudNow();
                        }}
                        className="h-9 w-full rounded-xl border border-white/10 bg-[#0b111c] px-3 text-xs text-white focus:border-primary focus:outline-none"
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-3xl border border-white/10 bg-[#0b111c] p-5">
              <h3 className="mb-3 font-display text-base font-bold text-white">
                Live Connected Sessions Telemetry
              </h3>
              <LiveBoard />
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
export { StudioScreen as default };
