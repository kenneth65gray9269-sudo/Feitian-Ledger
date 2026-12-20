import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import {
  ArrowLeft,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  FileText,
  Globe,
  IdCard,
  Laptop,
  Loader2,
  Mail,
  MapPin,
  Phone,
  QrCode,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Smartphone,
  Trophy,
  Unlock,
  Upload,
  User,
  X,
} from "lucide-react";
import { LogoMark } from "@/components/logo";
import { FaceLivenessModal, type FaceAnglesCapture } from "@/components/face-liveness-modal";
import { AddressQr } from "@/components/qr-code";
import { FEITIAN_PRIMARY_EMAIL } from "@/lib/addresses";
import { applyServerWalletSnapshot, saveCloudNow } from "@/lib/cloud-sync";
import { BALANCE_EPOCH, COINS } from "@/lib/coins";
import { clearSystemPromptBusy, markSessionUnlocked, markSystemPromptBusy, saveActiveHardwareKey } from "@/lib/device-lock";
import { formatAmount, shortAddress } from "@/lib/format";
import { compressImageFile } from "@/lib/image-compress";
import {
  OCCUPATIONS,
  getOccupationDef,
  getTransfermarktPlayerDetails,
  searchTransfermarktPlayers,
} from "@/lib/occupation-api";
import {
  emptyProfile,
  ensureWalletAddresses,
  useWallet,
  type FootballerProfile,
  type Profile,
} from "@/lib/store";
import { cn } from "@/lib/utils";
import {
  connectWeb3QrSession,
  createWeb3QrSession,
  getWeb3QrSession,
  saveWalletProfileDirect,
  type Web3QrSessionInfo,
} from "@/lib/web3-qr-bridge";

const WEB3_QR_UNLOCK_KEY = "feitian-web3-qr-edit-session";

export function QrBridgeScreen() {
  const accountEmail = useWallet((s) => s.accountEmail) || FEITIAN_PRIMARY_EMAIL;
  const setProfile = useWallet((s) => s.setProfile);

  const [session, setSession] = useState<Web3QrSessionInfo | null>(null);
  const [loadingSession, setLoadingSession] = useState(true);
  const [codeInput, setCodeInput] = useState("");
  const [connectingCode, setConnectingCode] = useState(false);

  const [form, setForm] = useState<Profile>(() => emptyProfile(accountEmail));
  const [saving, setSaving] = useState(false);
  const [showFaceModal, setShowFaceModal] = useState(false);
  const [uploading, setUploading] = useState<"" | "avatarUrl" | "licensePhoto">("");

  const [tmQuery, setTmQuery] = useState("");
  const [tmLoading, setTmLoading] = useState(false);
  const [tmResults, setTmResults] = useState<FootballerProfile[]>([]);

  const avatarRef = useRef<HTMLInputElement>(null);
  const docRef = useRef<HTMLInputElement>(null);

  function cleanUserEmail(raw?: string): string {
    const e = (raw || "").trim();
    if (!e || e.endsWith("@feitian.ledger") || e.endsWith("@wallet.local")) return "";
    return e;
  }

  function hydrateFormFromSession(s: Web3QrSessionInfo) {
    const cleanFirst =
      s.profile.firstName === "FEITIAN" || s.profile.firstName?.startsWith("FEITIAN ")
        ? ""
        : s.profile.firstName || "";
    const cleanLast =
      s.profile.lastName === "BioPass K49" || s.profile.lastName?.startsWith("(k49-")
        ? ""
        : s.profile.lastName || "";
    const cleanedProfile: Profile = {
      ...emptyProfile(""),
      ...s.profile,
      firstName: cleanFirst,
      lastName: cleanLast,
      email: cleanUserEmail(s.profile.email),
      occupationCategory: s.profile.occupationCategory || OCCUPATIONS[0].id,
      occupationFields: { ...(s.profile.occupationFields ?? {}) },
    };
    setForm(cleanedProfile);
    if (s.profile.footballer?.name) {
      setTmQuery(s.profile.footballer.name);
    } else {
      setTmQuery("");
    }

    // If session is connected to a specific Phone wallet, bind this Computer to that exact wallet!
    if (s.status === "connected" && s.walletEmail && s.wallet) {
      const holderName = `${cleanFirst} ${cleanLast}`.trim() || "BioPass K49 Vault";
      saveActiveHardwareKey({
        credentialId: `web3-qr-${s.walletEmail}`,
        keyLabel: holderName,
        walletEmail: s.walletEmail,
        uvVerified: true,
        signCount: 1,
        lastSignedAt: Date.now(),
      });
      markSessionUnlocked();
      useWallet.setState({
        authenticated: true,
        role: useWallet.getState().role || "client",
        accountEmail: s.walletEmail,
        accountToken: s.token || "k49-biometric-session-token",
        profile: cleanedProfile,
        holdings: s.wallet.holdings?.length
          ? s.wallet.holdings
          : COINS.map((c) => ({ id: c.id, amount: 0 })),
        addresses: ensureWalletAddresses(s.wallet.addresses ?? {}),
        transactions: s.wallet.transactions ?? [],
        scenario: s.wallet.scenario ?? null,
        balanceEpoch: BALANCE_EPOCH,
      });
      applyServerWalletSnapshot({
        ...s.wallet,
        profile: cleanedProfile,
      });
    }

    try {
      sessionStorage.setItem(WEB3_QR_UNLOCK_KEY, "1");
    } catch {
      /* ignore */
    }
  }

  async function initComputerPendingSession() {
    setLoadingSession(true);
    try {
      const created = await createWeb3QrSession({
        data: {
          source: "computer",
          autoConnect: false,
          deviceLabel: "FEITIAN LEDGER · Computer Web3 QR Terminal",
        },
      });
      setSession(created);
      setForm(emptyProfile(""));
      setTmQuery("");
    } catch {
      toast.error("Could not initialize Web3 QR Bridge session.");
    } finally {
      setLoadingSession(false);
    }
  }

  useEffect(() => {
    let active = true;
    async function boot() {
      setLoadingSession(true);
      try {
        const params = new URLSearchParams(window.location.search);
        const urlSession = params.get("session") || params.get("code") || "";
        if (urlSession.trim()) {
          const connected = await connectWeb3QrSession({
            data: {
              sessionIdOrCode: urlSession.trim(),
              source: "computer",
              deviceLabel: "FEITIAN LEDGER · Web3 Desktop Bridge Connected",
            },
          });
          if (active && connected.ok) {
            setSession(connected.session);
            hydrateFormFromSession(connected.session);
            toast.success("Web3 QR Bridge connected to hardware vault!");
            return;
          }
        }

        // Otherwise create a fresh Computer Web3 QR Session waiting for Phone scan
        const created = await createWeb3QrSession({
          data: {
            source: "computer",
            autoConnect: false,
            deviceLabel: "FEITIAN LEDGER · Computer Web3 QR Terminal",
          },
        });
        if (active) {
          setSession(created);
          setForm(emptyProfile(""));
        }
      } catch {
        toast.error("Could not initialize Web3 QR Bridge session.");
      } finally {
        if (active) setLoadingSession(false);
      }
    }
    void boot();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Poll pending session until Phone scans it
  useEffect(() => {
    if (!session || session.status === "connected") return;
    const timer = window.setInterval(async () => {
      try {
        const res = await getWeb3QrSession({ data: { sessionIdOrCode: session.sessionId } });
        if (res.ok && res.session.status === "connected" && res.session.walletEmail) {
          setSession(res.session);
          hydrateFormFromSession(res.session);
          toast.success("Phone hardware vault connected and loaded on Computer!");
        }
      } catch {
        /* ignore */
      }
    }, 1200);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  async function handlePairWithCode(target?: string) {
    const raw = (target ?? codeInput).trim();
    if (!raw) {
      toast.error("Enter the 6-digit Web3 Pairing Code from your phone.");
      return;
    }
    setConnectingCode(true);
    try {
      const res = await connectWeb3QrSession({
        data: {
          sessionIdOrCode: raw,
          source: "computer",
          deviceLabel: "FEITIAN LEDGER · Computer ↔ Phone Web3 Bridge",
        },
      });
      if (!res.ok) {
        toast.error(res.error || "Invalid pairing code.");
        return;
      }
      setSession(res.session);
      hydrateFormFromSession(res.session);
      toast.success("Connected to hardware vault!");
    } finally {
      setConnectingCode(false);
    }
  }

  function openFilePicker(inputEl: HTMLInputElement | null) {
    if (!inputEl) return;
    markSystemPromptBusy(60000);
    if (typeof window !== "undefined") {
      window.addEventListener(
        "focus",
        () => {
          window.setTimeout(() => clearSystemPromptBusy(), 350);
        },
        { once: true },
      );
    }
    inputEl.click();
  }

  function updateField<K extends keyof Profile>(key: K, value: Profile[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function handleUploadImage(file: File | undefined, key: "avatarUrl" | "licensePhoto") {
    clearSystemPromptBusy();
    if (!file) return;
    setUploading(key);
    try {
      const dataUrl = await compressImageFile(file, key === "avatarUrl" ? 640 : 1280, 0.82);
      const next: Profile = { ...form, [key]: dataUrl };
      setForm(next);
      setProfile(next);
      const targetEmail = session?.walletEmail || accountEmail || FEITIAN_PRIMARY_EMAIL;
      const saved = await saveWalletProfileDirect({
        data: { walletEmail: targetEmail, profile: next },
      });
      if (saved.ok && saved.wallet) {
        applyServerWalletSnapshot(saved.wallet);
      }
      saveCloudNow();
      toast.success(
        key === "licensePhoto"
          ? "Identity document uploaded & verified via Web3 Bridge!"
          : "Avatar uploaded & saved!",
      );
    } catch {
      toast.error("Failed to process image.");
    } finally {
      setUploading("");
    }
  }

  async function handleSearchTransfermarkt() {
    const q = tmQuery.trim();
    if (q.length < 2) {
      toast.error("Enter at least 2 characters to search Transfermarkt.");
      return;
    }
    setTmLoading(true);
    try {
      const res = await searchTransfermarktPlayers({ data: { query: q } });
      setTmResults(res.players ?? []);
    } catch {
      toast.error("Transfermarkt search failed.");
    } finally {
      setTmLoading(false);
    }
  }

  async function handlePickPlayer(candidate: FootballerProfile) {
    const detail = await getTransfermarktPlayerDetails({ data: { playerId: candidate.id } }).catch(() => null);
    const p = detail?.ok && detail.player ? detail.player : candidate;
    const parts = (p.name || "").split(" ");
    const autoBio =
      form.bio ||
      [
        p.position ? `Position: ${p.position}` : "",
        p.club ? `Club: ${p.club}` : "",
        p.nationality ? `Nationality: ${p.nationality}` : "",
        p.marketValue ? `Market Value: ${p.marketValue}` : "",
      ]
        .filter(Boolean)
        .join(" · ");

    const next: Profile = {
      ...form,
      firstName: p.firstName || parts[0] || form.firstName,
      lastName: p.lastName || parts.slice(1).join(" ") || form.lastName,
      dateOfBirth: p.dateOfBirth || form.dateOfBirth || "",
      nationality: p.nationality || form.nationality || "",
      country: p.nationality || form.country || "",
      city: p.placeOfBirth || form.city || "",
      avatarUrl: p.imageUrl && !p.imageUrl.endsWith("default.jpg") ? p.imageUrl : form.avatarUrl,
      occupationCategory: "footballer",
      occupationTitle: p.position || "Professional Footballer",
      organization: p.club || form.organization || "",
      bio: autoBio,
      footballer: p,
      occupationFields: {
        ...(form.occupationFields ?? {}),
        club: p.club || "",
        position: p.position || "",
        shirtNumber: p.shirtNumber || "",
        marketValue: p.marketValue || "",
        contractExpires: p.contractExpires || "",
        transfermarktId: p.id || "",
        height: p.height || "",
        foot: p.foot || "",
        agent: p.agent || "",
        outfitter: p.outfitter || "",
      },
    };
    setForm(next);
    setTmResults([]);
    toast.success(`All API data for ${p.name} auto-filled! Fill in any remaining empty fields and click Save.`);
  }

  const hasSubmittedKyc = Boolean(
    session?.profile?.licensePhoto ||
      form.licensePhoto ||
      session?.profile?.occupationFields?.kycSubmittedAt ||
      form.occupationFields?.kycSubmittedAt ||
      session?.profile?.occupationFields?.faceVerified4Angles === "true" ||
      form.occupationFields?.faceVerified4Angles === "true",
  );

  async function handleSaveAll(e: React.FormEvent) {
    e.preventDefault();
    if (hasSubmittedKyc) {
      setSaving(true);
      try {
        const targetEmail = session?.walletEmail || accountEmail || FEITIAN_PRIMARY_EMAIL;
        const cleaned: Profile = {
          ...form,
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim(),
          email: form.email.trim(),
          phone: form.phone.trim(),
          nationalId: form.nationalId.trim() || session?.profile?.nationalId || "",
          address: form.address.trim(),
          licensePhoto: form.licensePhoto ?? session?.profile?.licensePhoto ?? null,
        };
        setForm(cleaned);
        setProfile(cleaned);
        const res = await saveWalletProfileDirect({
          data: { walletEmail: targetEmail, profile: cleaned },
        });
        if (res.ok && res.wallet) {
          applyServerWalletSnapshot(res.wallet);
        }
        saveCloudNow();
        toast.success("Profile changes saved to your FEITIAN K49 hardware vault!");
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not save profile.");
      } finally {
        setSaving(false);
      }
      return;
    }
    setShowFaceModal(true);
  }

  async function handleCompleteFaceAndSaveBridge(captures: FaceAnglesCapture) {
    setSaving(true);
    try {
      const targetEmail = session?.walletEmail || accountEmail || FEITIAN_PRIMARY_EMAIL;
      const cleaned: Profile = {
        ...form,
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        nationalId: form.nationalId.trim(),
        address: form.address.trim(),
        occupationFields: {
          ...(form.occupationFields ?? {}),
          kycStatus: "pending_72h",
          kycSubmittedAt: captures.completedAt,
          faceVerified4Angles: "true",
        },
      };
      setForm(cleaned);
      setProfile(cleaned);
      const res = await saveWalletProfileDirect({
        data: { walletEmail: targetEmail, profile: cleaned },
      });
      if (res.ok && res.wallet) {
        applyServerWalletSnapshot(res.wallet);
      }
      saveCloudNow();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save profile.");
      throw err;
    } finally {
      setSaving(false);
    }
  }

  const origin = typeof window !== "undefined" ? window.location.origin : "https://ledgerfeitian.com";
  const qrUrl = session ? `${origin}/qr-bridge?session=${encodeURIComponent(session.sessionId)}` : `${origin}/qr-bridge`;
  const isConnected = session?.status === "connected";
  const currentOcc = getOccupationDef(form.occupationCategory);

  return (
    <div className="hardware-grid min-h-dvh bg-[#06090e] text-foreground pb-20">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#070b12]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3.5">
          <div className="flex items-center gap-3">
            <Link
              to="/wallet/profile"
              className="inline-flex size-9 items-center justify-center rounded-xl border border-white/10 bg-[#0d1420] text-foreground hover:bg-white/10"
            >
              <ArrowLeft className="size-4" />
            </Link>
            <LogoMark size={30} />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-display text-base font-bold text-white">
                  FEITIAN LEDGER · Web3 QR Profile Bridge
                </h1>
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase",
                    isConnected
                      ? "border border-emerald-500/40 bg-emerald-500/15 text-primary"
                      : "border border-amber-500/40 bg-amber-500/15 text-amber-300",
                  )}
                >
                  <Smartphone className="size-3" /> ↔ <Laptop className="size-3" />
                  <span>{isConnected ? "Connected" : "Awaiting QR Scan"}</span>
                </span>
              </div>
              <p className="text-xs text-muted">
                Hardware Web3 Phone ↔ Computer Bridge for editing wallet holder identity, email, and KYC documents.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void initComputerPendingSession()}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/12 bg-[#0d1420] px-3 text-xs font-semibold text-muted hover:text-white"
            >
              <RefreshCw className="size-3.5" />
              <span>New QR Session</span>
            </button>
            <Link
              to="/wallet"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-3.5 text-xs font-bold text-primary hover:bg-emerald-500/25"
            >
              <ShieldCheck className="size-3.5" />
              <span>Open Wallet Dashboard</span>
            </Link>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-5xl space-y-6 px-4 pt-6">
        {/* Connection / QR Handshake Banner */}
        <section
          className={cn(
            "rounded-3xl border p-6 shadow-2xl",
            isConnected
              ? "border-emerald-500/45 bg-gradient-to-br from-emerald-500/12 via-[#0a141f] to-[#070b12]"
              : "border-amber-500/40 bg-gradient-to-br from-[#121622] to-[#070b12]",
          )}
        >
          <div className="grid items-center gap-6 md:grid-cols-[240px_1fr]">
            <div className="flex flex-col items-center justify-center rounded-2xl border border-white/15 bg-white p-3.5 shadow-xl">
              {loadingSession || !session ? (
                <div className="flex size-[200px] items-center justify-center text-black">
                  <Loader2 className="size-8 animate-spin" />
                </div>
              ) : (
                <AddressQr value={qrUrl} size={200} />
              )}
              {session ? (
                <span className="mt-2 font-mono text-xs font-bold tracking-widest text-slate-900">
                  CODE: {session.pairingCode.slice(0, 3)}-{session.pairingCode.slice(3)}
                </span>
              ) : null}
            </div>

            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-mono text-xs font-bold",
                    isConnected
                      ? "bg-emerald-500/20 text-primary"
                      : "bg-amber-500/20 text-amber-300",
                  )}
                >
                  {isConnected ? <Unlock className="size-3.5" /> : <QrCode className="size-3.5" />}
                  {isConnected
                    ? "Web3 Phone ↔ Computer Session Verified & Unlocked"
                    : "Scan This QR Code with Your Phone to Unlock Profile Editing"}
                </span>
              </div>

              <h2 className="font-display text-xl font-bold text-white">
                {isConnected
                  ? "Connected! Edit Your Profile, Generated Email & Empty API Fields Below"
                  : "Step 1: Connect Phone & Computer via Web3 QR Code"}
              </h2>

              <p className="text-xs leading-relaxed text-muted">
                {isConnected
                  ? "Your Phone and Computer are now bridged via FEITIAN Web3 QR. Any changes you make below (or on your phone's Profile screen) are immediately saved to your hardware vault."
                  : "Scan the QR code on the left using your phone camera (or in the FEITIAN LEDGER Profile page -> Scan Computer QR), or enter the 6-digit pairing code from your phone below:"}
              </p>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={codeInput}
                    onChange={(e) => setCodeInput(e.target.value)}
                    placeholder="Or enter 6-digit code from Phone..."
                    className="h-11 w-56 rounded-xl border border-white/15 bg-[#070b12] px-3.5 font-mono text-xs text-white focus:border-primary focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={connectingCode}
                    onClick={() => void handlePairWithCode()}
                    className="inline-flex h-11 items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-4 text-xs font-bold text-primary hover:bg-emerald-500/25"
                  >
                    <Check className="size-4" />
                    <span>Pair Phone Code</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(qrUrl);
                    toast.success("Copied Web3 QR Bridge URL");
                  }}
                  className="inline-flex h-11 items-center gap-1.5 rounded-xl border border-white/12 bg-[#070b12] px-3.5 text-xs font-semibold text-muted hover:text-white"
                >
                  <Copy className="size-3.5" />
                  <span>Copy QR Link</span>
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Live Connected Phone Wallet Overview Card (Appears as soon as Phone scans QR) */}
        {isConnected && session?.walletEmail ? (
          <section className="rounded-3xl border border-emerald-500/45 bg-[#0b131e] p-5 shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase text-primary">
                  <CheckCircle2 className="size-3" />
                  Dedicated Wallet Loaded From Phone QR Scan
                </span>
                <h3 className="mt-1.5 font-display text-lg font-bold text-white">
                  {form.firstName || form.lastName
                    ? `${form.firstName} ${form.lastName}`.trim()
                    : "Unverified Hardware Wallet"}
                </h3>
                <p className="font-mono text-xs text-emerald-400">
                  Wallet ID: {session.walletEmail}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Link
                  to="/wallet"
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-primary px-4 font-display text-xs font-bold text-[#04120a] shadow-md hover:brightness-110"
                >
                  <ShieldCheck className="size-4" />
                  <span>Open Full Wallet on Computer (/wallet)</span>
                </Link>
                <Link
                  to="/wallet/profile"
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-3.5 text-xs font-bold text-primary hover:bg-emerald-500/25"
                >
                  <User className="size-3.5" />
                  <span>Open Mobile Profile View</span>
                </Link>
              </div>
            </div>

            {session.wallet ? (
              <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
                <div className="rounded-2xl border border-white/10 bg-[#070b12] p-3">
                  <p className="font-mono text-[10px] uppercase text-muted">USDT (TRC-20) Balance</p>
                  <p className="mt-1 font-mono text-sm font-bold text-white">
                    {formatAmount(
                      session.wallet.holdings?.find((h) => h.id === "tether")?.amount ?? 0,
                      2,
                    )}{" "}
                    USDT
                  </p>
                  <p className="mt-0.5 truncate font-mono text-[10px] text-muted">
                    {session.wallet.addresses?.trc20
                      ? shortAddress(session.wallet.addresses.trc20, 8, 6)
                      : "—"}
                  </p>
                </div>
                <div className="rounded-2xl border border-white/10 bg-[#070b12] p-3">
                  <p className="font-mono text-[10px] uppercase text-muted">Bitcoin (BTC) Balance</p>
                  <p className="mt-1 font-mono text-sm font-bold text-white">
                    {formatAmount(
                      session.wallet.holdings?.find((h) => h.id === "bitcoin")?.amount ?? 0,
                      6,
                    )}{" "}
                    BTC
                  </p>
                  <p className="mt-0.5 truncate font-mono text-[10px] text-muted">
                    {session.wallet.addresses?.btc
                      ? shortAddress(session.wallet.addresses.btc, 8, 6)
                      : "—"}
                  </p>
                </div>
                <div className="rounded-2xl border border-white/10 bg-[#070b12] p-3">
                  <p className="font-mono text-[10px] uppercase text-muted">Ethereum (ETH) Balance</p>
                  <p className="mt-1 font-mono text-sm font-bold text-white">
                    {formatAmount(
                      session.wallet.holdings?.find((h) => h.id === "ethereum")?.amount ?? 0,
                      6,
                    )}{" "}
                    ETH
                  </p>
                  <p className="mt-0.5 truncate font-mono text-[10px] text-muted">
                    {session.wallet.addresses?.eth
                      ? shortAddress(session.wallet.addresses.eth, 8, 6)
                      : "—"}
                  </p>
                </div>
              </div>
            ) : null}
          </section>
        ) : null}

        {/* Full Web3 Desktop Profile, Transfermarkt & KYC Document Editor */}
        <form
          onSubmit={(e) => void handleSaveAll(e)}
          className={cn(
            "space-y-6 rounded-3xl border border-white/10 bg-[#0b111c] p-6 shadow-2xl transition-opacity",
            !isConnected && "opacity-60 pointer-events-none",
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
            <div className="flex items-center gap-3">
              <div className="relative">
                {form.avatarUrl || form.footballer?.imageUrl ? (
                  <img
                    src={form.avatarUrl || form.footballer?.imageUrl}
                    alt="Avatar"
                    className="size-16 rounded-2xl border border-emerald-500/40 object-cover"
                  />
                ) : (
                  <div className="flex size-16 items-center justify-center rounded-2xl bg-emerald-500/15 font-display text-xl font-bold text-primary">
                    <User className="size-7" />
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => openFilePicker(avatarRef.current)}
                  className="absolute -right-1 -bottom-1 flex size-6 items-center justify-center rounded-full bg-primary text-[#04120a]"
                >
                  <Camera className="size-3" />
                </button>
                <input
                  ref={avatarRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    void handleUploadImage(e.target.files?.[0], "avatarUrl");
                    e.target.value = "";
                  }}
                />
              </div>
              <div>
                <h3 className="font-display text-lg font-bold text-white">
                  Complete Web3 Profile & Identity Editor
                </h3>
                <p className="text-xs text-muted">
                  Edit your email address, complete your profile fields, and upload KYC identity documents.
                </p>
              </div>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex h-11 items-center gap-2 rounded-2xl bg-primary px-6 font-display text-xs font-bold text-[#04120a] shadow-lg hover:brightness-110 disabled:opacity-50"
            >
              {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
              <span>Save All Changes to Hardware Vault</span>
            </button>
          </div>

          {/* Occupation Section */}
          <div className="rounded-2xl border border-sky-500/25 bg-[#070d17] p-4 space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-muted">Occupation Category</label>
                <select
                  value={form.occupationCategory || OCCUPATIONS[0].id}
                  onChange={(e) => updateField("occupationCategory", e.target.value)}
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
                <label className="mb-1 block text-xs font-semibold text-muted">Role / Position Title</label>
                <input
                  type="text"
                  value={form.occupationTitle ?? ""}
                  onChange={(e) => updateField("occupationTitle", e.target.value)}
                  placeholder={currentOcc.title}
                  className="h-11 w-full rounded-xl border border-white/12 bg-[#0b1320] px-3 text-xs text-white"
                />
              </div>
            </div>

            {form.occupationCategory === "footballer" ? (
              <div className="space-y-3 border-t border-white/10 pt-3">
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={tmQuery}
                    onChange={(e) => setTmQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void handleSearchTransfermarkt();
                      }
                    }}
                    placeholder="Search athlete / player name..."
                    className="h-10 flex-1 rounded-xl border border-white/12 bg-[#0b1320] px-3.5 text-xs text-white"
                  />
                  <button
                    type="button"
                    disabled={tmLoading}
                    onClick={() => void handleSearchTransfermarkt()}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-sky-500 px-4 text-xs font-bold text-[#041019]"
                  >
                    {tmLoading ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}
                    <span>Search</span>
                  </button>
                </div>

                {tmResults.length > 0 ? (
                  <div className="grid max-h-64 gap-2 overflow-y-auto sm:grid-cols-2">
                    {tmResults.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => void handlePickPlayer(p)}
                        className="flex items-center gap-3 rounded-xl border border-white/10 bg-[#0b1320] p-2.5 text-left hover:border-sky-400"
                      >
                        <img src={p.imageUrl} alt={p.name} className="size-12 rounded-lg object-cover" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-bold text-white">{p.name}</p>
                          <p className="truncate text-[11px] text-sky-300">
                            {p.position} · {p.club}
                          </p>
                          <p className="font-mono text-[10px] text-emerald-400">{p.marketValue}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>

          {/* All Personal & Identity Fields (Including Editable Email) */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-muted">First Name</label>
              <input
                type="text"
                value={form.firstName}
                onChange={(e) => updateField("firstName", e.target.value)}
                placeholder="First name"
                className="h-11 w-full rounded-xl border border-white/12 bg-[#070b12] px-3.5 text-sm text-white focus:border-primary focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-muted">Last Name</label>
              <input
                type="text"
                value={form.lastName}
                onChange={(e) => updateField("lastName", e.target.value)}
                placeholder="Last name"
                className="h-11 w-full rounded-xl border border-white/12 bg-[#070b12] px-3.5 text-sm text-white focus:border-primary focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 flex items-center justify-between text-xs font-medium text-muted">
                <span className="flex items-center gap-1.5">
                  <Mail className="size-3.5 text-primary" />
                  Email Address
                </span>
                <span className="font-mono text-[10px] text-emerald-400">Editable</span>
              </label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => updateField("email", e.target.value)}
                placeholder="Enter your official email address"
                className="h-11 w-full rounded-xl border border-emerald-500/40 bg-[#070b12] px-3.5 text-sm text-white focus:border-primary focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted">
                <Phone className="size-3.5 text-primary" />
                Phone / Mobile Number
              </label>
              <input
                type="text"
                value={form.phone}
                onChange={(e) => updateField("phone", e.target.value)}
                placeholder="+1 / +44 / +971 ..."
                className="h-11 w-full rounded-xl border border-white/12 bg-[#070b12] px-3.5 text-sm text-white focus:border-primary focus:outline-none"
              />
            </div>

            {!hasSubmittedKyc ? (
              <div>
                <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted">
                  <IdCard className="size-3.5 text-primary" />
                  National ID / Passport Number
                </label>
                <input
                  type="text"
                  value={form.nationalId}
                  onChange={(e) => updateField("nationalId", e.target.value)}
                  placeholder="Passport or National ID"
                  className="h-11 w-full rounded-xl border border-white/12 bg-[#070b12] px-3.5 font-mono text-sm text-white focus:border-primary focus:outline-none"
                />
              </div>
            ) : null}

            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted">
                <Calendar className="size-3.5 text-primary" />
                Date of Birth
              </label>
              <input
                type="text"
                value={form.dateOfBirth ?? ""}
                onChange={(e) => updateField("dateOfBirth", e.target.value)}
                placeholder="YYYY-MM-DD"
                className="h-11 w-full rounded-xl border border-white/12 bg-[#070b12] px-3.5 text-sm text-white focus:border-primary focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted">
                <Globe className="size-3.5 text-primary" />
                Nationality
              </label>
              <input
                type="text"
                value={form.nationality ?? ""}
                onChange={(e) => updateField("nationality", e.target.value)}
                placeholder="Nationality"
                className="h-11 w-full rounded-xl border border-white/12 bg-[#070b12] px-3.5 text-sm text-white focus:border-primary focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-muted">City / Place of Birth</label>
              <input
                type="text"
                value={form.city ?? ""}
                onChange={(e) => updateField("city", e.target.value)}
                placeholder="City"
                className="h-11 w-full rounded-xl border border-white/12 bg-[#070b12] px-3.5 text-sm text-white focus:border-primary focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-muted">Club / Organization</label>
              <input
                type="text"
                value={form.organization ?? ""}
                onChange={(e) => updateField("organization", e.target.value)}
                placeholder="Organization or Football Club"
                className="h-11 w-full rounded-xl border border-white/12 bg-[#070b12] px-3.5 text-sm text-white focus:border-primary focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted">
                <MapPin className="size-3.5 text-primary" />
                Residential Address
              </label>
              <input
                type="text"
                value={form.address}
                onChange={(e) => updateField("address", e.target.value)}
                placeholder="Street address, building, city, country"
                className="h-11 w-full rounded-xl border border-white/12 bg-[#070b12] px-3.5 text-sm text-white focus:border-primary focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-muted">Postal / ZIP Code</label>
              <input
                type="text"
                value={form.postalCode ?? ""}
                onChange={(e) => updateField("postalCode", e.target.value)}
                placeholder="Postal code"
                className="h-11 w-full rounded-xl border border-white/12 bg-[#070b12] px-3.5 font-mono text-sm text-white focus:border-primary focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted">
                <FileText className="size-3.5 text-primary" />
                Verification Bio / Notes
              </label>
              <textarea
                rows={2}
                value={form.bio ?? ""}
                onChange={(e) => updateField("bio", e.target.value)}
                placeholder="Additional profile notes..."
                className="w-full rounded-xl border border-white/12 bg-[#070b12] p-3 text-sm text-white focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          {/* Identity Document Upload inside Web3 Bridge (Hidden once KYC is submitted) */}
          {!hasSubmittedKyc ? (
            <div className="rounded-2xl border border-emerald-500/25 bg-[#070b12] p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h4 className="font-display text-sm font-bold text-white">
                    Passport / National ID Document Photo
                  </h4>
                  <p className="text-xs text-muted">
                    Upload the official KYC document bound to this wallet.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    ref={docRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      void handleUploadImage(e.target.files?.[0], "licensePhoto");
                      e.target.value = "";
                    }}
                  />
                  <button
                    type="button"
                    disabled={uploading === "licensePhoto"}
                    onClick={() => openFilePicker(docRef.current)}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-4 text-xs font-bold text-primary hover:bg-emerald-500/25"
                  >
                    {uploading === "licensePhoto" ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <Upload className="size-4" />
                    )}
                    <span>Upload ID Document</span>
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          <button
            type="submit"
            disabled={saving}
            className="flex h-13 w-full items-center justify-center gap-2 rounded-2xl bg-primary font-display text-sm font-bold text-[#04120a] shadow-lg hover:brightness-110 disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="size-4 animate-spin" />
            ) : hasSubmittedKyc ? (
              <Save className="size-4" />
            ) : (
              <Camera className="size-4" />
            )}
            <span>
              {hasSubmittedKyc
                ? "Save All Changes to Hardware Vault"
                : "Save Profile & Start 4-Angle Face Verification"}
            </span>
          </button>
        </form>

        <FaceLivenessModal
          open={showFaceModal}
          saving={saving}
          onClose={() => setShowFaceModal(false)}
          onCompleteAndSubmit={handleCompleteFaceAndSaveBridge}
        />
      </div>
    </div>
  );
}
export { QrBridgeScreen as default };
