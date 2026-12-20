import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import {
  Award,
  Briefcase,
  Building2,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileText,
  Globe,
  IdCard,
  Laptop,
  Loader2,
  Lock,
  Mail,
  MapPin,
  Phone,
  QrCode,
  ScanLine,
  Search,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trophy,
  Unlock,
  Upload,
  User,
  X,
} from "lucide-react";
import { AddressQr } from "@/components/qr-code";
import { FaceLivenessModal, type FaceAnglesCapture } from "@/components/face-liveness-modal";
import { WalletShell } from "@/components/wallet-shell";
import { FEITIAN_PRIMARY_EMAIL } from "@/lib/addresses";
import { applyServerWalletSnapshot, saveCloudNow } from "@/lib/cloud-sync";
import { clearSystemPromptBusy, getActiveHardwareKey, markSystemPromptBusy } from "@/lib/device-lock";
import { compressImageFile } from "@/lib/image-compress";
import {
  decodeQrFromImageFile,
  decodeQrFromVideoFrame,
  requestMobileRearCameraStream,
} from "@/lib/qr-scanner";
import {
  OCCUPATIONS,
  getOccupationDef,
  getTransfermarktPlayerDetails,
  searchTransfermarktPlayers,
} from "@/lib/occupation-api";
import { emptyProfile, useWallet, type FootballerProfile, type Profile } from "@/lib/store";
import { cn } from "@/lib/utils";
import {
  connectWeb3QrSession,
  createWeb3QrSession,
  getWeb3QrSession,
  saveWalletProfileDirect,
  type Web3QrSessionInfo,
} from "@/lib/web3-qr-bridge";

const INCOME_TIERS = [
  "Under $50,000 / year",
  "$50,000 – $150,000 / year",
  "$150,000 – $500,000 / year",
  "$500,000 – $2,000,000 / year",
  "$2,000,000 – $10,000,000 / year",
  "$10,000,000+ / year (Professional / Institutional)",
];

const WEB3_QR_UNLOCK_KEY = "feitian-web3-qr-edit-session";

function cleanDisplayEmail(raw?: string): string {
  const e = (raw || "").trim();
  if (!e || e.endsWith("@feitian.ledger") || e.endsWith("@wallet.local")) return "";
  return e;
}

function cleanDisplayProfile(p: Partial<Profile> | undefined): Partial<Profile> {
  if (!p) return {};
  const firstName =
    p.firstName === "FEITIAN" || p.firstName?.startsWith("FEITIAN ") ? "" : p.firstName || "";
  const lastName =
    p.lastName === "BioPass K49" || p.lastName?.startsWith("(k49-") ? "" : p.lastName || "";
  return {
    ...p,
    firstName,
    lastName,
    email: cleanDisplayEmail(p.email),
  };
}

export function WalletProfileScreen() {
  const saved = useWallet((s) => s.profile);
  const accountEmail = useWallet((s) => s.accountEmail) || FEITIAN_PRIMARY_EMAIL;
  const setProfile = useWallet((s) => s.setProfile);

  const [form, setForm] = useState<Profile>(() => {
    const cleaned = cleanDisplayProfile(saved);
    return {
      ...emptyProfile(""),
      ...cleaned,
      email: cleanDisplayEmail(saved.email),
      occupationCategory: saved.occupationCategory || OCCUPATIONS[0].id,
      occupationFields: { ...(saved.occupationFields ?? {}) },
    };
  });

  // Track which accountEmail we hydrated from so background cloud polls never overwrite user typing
  const hydratedAccountRef = useRef<string>("");
  const userEditedRef = useRef<boolean>(false);

  useEffect(() => {
    const normAccount = (accountEmail || FEITIAN_PRIMARY_EMAIL).toLowerCase();
    const accountSwitched = hydratedAccountRef.current !== normAccount;
    const cleaned = cleanDisplayProfile(saved);
    if (accountSwitched) {
      hydratedAccountRef.current = normAccount;
      userEditedRef.current = false;
      setDocVerifiedBadge(Boolean(saved.licensePhoto));
      setEditingPublicInfo(false);
      setForm({
        ...emptyProfile(""),
        ...cleaned,
        email: cleanDisplayEmail(saved.email),
        occupationCategory: saved.occupationCategory || OCCUPATIONS[0].id,
        occupationFields: { ...(saved.occupationFields ?? {}) },
      });
      if (saved.footballer?.name) {
        setTmQuery(saved.footballer.name);
      }
      return;
    }
    // If user hasn't edited locally yet and remote profile has newly loaded data, hydrate once
    if (!userEditedRef.current && (cleaned.firstName || cleaned.lastName || saved.footballer || saved.licensePhoto)) {
      setForm((prev) => ({
        ...prev,
        ...cleaned,
        email: cleanDisplayEmail(saved.email) || prev.email,
        occupationCategory: saved.occupationCategory || prev.occupationCategory || OCCUPATIONS[0].id,
        occupationFields: { ...(prev.occupationFields ?? {}), ...(saved.occupationFields ?? {}) },
      }));
      if (saved.footballer?.name && !tmQuery) {
        setTmQuery(saved.footballer.name);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountEmail, saved]);

  // Web3 QR Bridge State + Direct Profile Editing
  const [web3Unlocked, setWeb3Unlocked] = useState<boolean>(true);
  const [showFaceModal, setShowFaceModal] = useState<boolean>(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [qrTab, setQrTab] = useState<"show_qr" | "scan_qr">("show_qr");
  const [qrSession, setQrSession] = useState<Web3QrSessionInfo | null>(null);
  const [qrBusy, setQrBusy] = useState(false);
  const [pairCodeInput, setPairCodeInput] = useState("");
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scanCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const qrPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);

  // Document & Profile Saving State
  const [uploadingImage, setUploadingImage] = useState<"" | "avatarUrl" | "licensePhoto">("");
  const [submittingDoc, setSubmittingDoc] = useState(false);
  const [docVerifiedBadge, setDocVerifiedBadge] = useState(Boolean(saved.licensePhoto));
  const [savingProfile, setSavingProfile] = useState(false);
  const [editingPublicInfo, setEditingPublicInfo] = useState(false);

  const avatarInputRef = useRef<HTMLInputElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);

  // Transfermarkt live search state
  const [tmQuery, setTmQuery] = useState(saved.footballer?.name || "");
  const [tmLoading, setTmLoading] = useState(false);
  const [tmSelectingId, setTmSelectingId] = useState<string | null>(null);
  const [tmResults, setTmResults] = useState<FootballerProfile[]>([]);
  const [tmSearched, setTmSearched] = useState(false);

  const currentOccupation = getOccupationDef(form.occupationCategory);

  function markWeb3Unlocked(session?: Web3QrSessionInfo) {
    setWeb3Unlocked(true);
    try {
      sessionStorage.setItem(WEB3_QR_UNLOCK_KEY, "1");
    } catch {
      /* ignore */
    }
    if (session?.profile && !userEditedRef.current) {
      const cleaned = cleanDisplayProfile(session.profile);
      setForm((prev) => ({
        ...prev,
        ...cleaned,
        email: cleanDisplayEmail(session.profile.email) || cleanDisplayEmail(prev.email),
      }));
    }
  }

  function lockWeb3Session() {
    setWeb3Unlocked(false);
    try {
      sessionStorage.removeItem(WEB3_QR_UNLOCK_KEY);
    } catch {
      /* ignore */
    }
    toast.message("Web3 QR Bridge disconnected. Profile fields are now read-only.");
  }

  async function startNewQrBridgeSession() {
    setQrBusy(true);
    try {
      const activeKey = getActiveHardwareKey();
      const effectiveEmail = (accountEmail || activeKey?.walletEmail || "").trim().toLowerCase();
      const session = await createWeb3QrSession({
        data: {
          walletEmail: effectiveEmail,
          source: "phone",
          autoConnect: false,
          deviceLabel: "FEITIAN BioPass K49 Mobile Vault",
        },
      });
      setQrSession(session);
    } catch {
      toast.error("Could not initialize Web3 QR session.");
    } finally {
      setQrBusy(false);
    }
  }

  // Open Web3 QR modal and create a live session
  function openWeb3QrBridge(initialTab: "show_qr" | "scan_qr" = "show_qr") {
    setQrTab(initialTab);
    setShowQrModal(true);
    if (!qrSession) {
      void startNewQrBridgeSession();
    }
  }

  // Poll active pending QR session every 1.5s until Computer connects
  useEffect(() => {
    if (!showQrModal || !qrSession || qrSession.status === "connected") return;
    const timer = window.setInterval(async () => {
      try {
        const res = await getWeb3QrSession({ data: { sessionIdOrCode: qrSession.sessionId } });
        if (res.ok && res.session.status === "connected") {
          setQrSession(res.session);
          markWeb3Unlocked(res.session);
          setShowQrModal(false);
          stopCameraScanner();
          toast.success("Web3 QR Bridge Connected (Phone ↔ Computer)! All profile fields are now unlocked for editing.");
        }
      } catch {
        /* ignore poll error */
      }
    }, 1500);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showQrModal, qrSession]);

  // Also sync profile changes if edited on Computer while `/wallet/profile` is open
  useEffect(() => {
    if (!qrSession || qrSession.status !== "connected") return;
    const timer = window.setInterval(async () => {
      if (userEditedRef.current) return;
      try {
        const res = await getWeb3QrSession({ data: { sessionIdOrCode: qrSession.sessionId } });
        if (res.ok && res.session.profile) {
          setForm((prev) => ({
            ...prev,
            ...res.session.profile,
            email: res.session.profile.email || prev.email,
          }));
        }
      } catch {
        /* ignore */
      }
    }, 2500);
    return () => window.clearInterval(timer);
  }, [qrSession]);

  function stopCameraScanner() {
    if (scanTimerRef.current !== null) {
      window.clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }

  useEffect(() => {
    return () => stopCameraScanner();
  }, []);

  async function startCameraScanner() {
    setCameraError("");
    stopCameraScanner();
    try {
      const stream = await requestMobileRearCameraStream();
      streamRef.current = stream;
      setCameraActive(true);

      const attachAndPlay = async () => {
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        video.setAttribute("playsinline", "true");
        video.muted = true;
        await video.play().catch(() => undefined);
      };
      await attachAndPlay();
      window.setTimeout(() => void attachAndPlay(), 120);

      scanTimerRef.current = window.setInterval(async () => {
        const video = videoRef.current;
        const canvas = scanCanvasRef.current;
        if (!video || !canvas || !streamRef.current) return;
        try {
          const decoded = decodeQrFromVideoFrame(video, canvas);
          if (decoded) {
            stopCameraScanner();
            await handleConnectByCodeOrUrl(decoded);
          }
        } catch {
          /* continue scanning frames */
        }
      }, 220);
    } catch {
      setCameraError(
        "Live camera stream was blocked by browser permissions. Tap 'Scan QR with Native Phone Camera' below or enter the 6-digit code.",
      );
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

  async function handleQrPhotoCapture(file: File | undefined) {
    clearSystemPromptBusy();
    if (!file) return;
    setQrBusy(true);
    setCameraError("");
    try {
      const decoded = await decodeQrFromImageFile(file);
      if (!decoded) {
        toast.error("Could not detect a QR code in the photo. Move closer to the computer screen and try again.");
        return;
      }
      await handleConnectByCodeOrUrl(decoded);
    } catch {
      toast.error("Could not read QR photo.");
    } finally {
      setQrBusy(false);
    }
  }

  async function handleConnectByCodeOrUrl(rawCodeOrUrl?: string) {
    const target = (rawCodeOrUrl ?? pairCodeInput).trim();
    if (!target) {
      toast.error("Please scan the Computer QR code or enter the 6-digit Web3 pairing code.");
      return;
    }
    setQrBusy(true);
    try {
      const activeKey = getActiveHardwareKey();
      const effectiveEmail = (accountEmail || activeKey?.walletEmail || "").trim().toLowerCase();
      const res = await connectWeb3QrSession({
        data: {
          sessionIdOrCode: target,
          walletEmail: effectiveEmail,
          source: "phone",
          deviceLabel: "FEITIAN BioPass K49 Phone ↔ Computer Bridge",
        },
      });
      if (!res.ok) {
        toast.error(res.error || "Invalid Web3 QR pairing code.");
        return;
      }
      setQrSession(res.session);
      markWeb3Unlocked(res.session);
      stopCameraScanner();
      setShowQrModal(false);
      toast.success("Phone connected to Computer via Web3 QR Code! Profile editing is now unlocked.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to connect Web3 QR session.");
    } finally {
      setQrBusy(false);
    }
  }

  function requireWeb3UnlockToast() {
    toast.error("Connect your Phone to Computer via Web3 QR Code first to edit profile details.");
    openWeb3QrBridge("show_qr");
  }

  function updateField<K extends keyof Profile>(key: K, value: Profile[K]) {
    userEditedRef.current = true;
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function updateOccupationSubfield(key: string, value: string) {
    userEditedRef.current = true;
    setForm((prev) => ({
      ...prev,
      occupationFields: { ...(prev.occupationFields ?? {}), [key]: value },
    }));
  }

  function updateFootballerField<K extends keyof FootballerProfile>(key: K, value: FootballerProfile[K]) {
    userEditedRef.current = true;
    setForm((prev) => {
      const base: FootballerProfile = prev.footballer ?? {
        id: "custom",
        name: `${prev.firstName} ${prev.lastName}`.trim() || "Professional Player",
        imageUrl: prev.avatarUrl || "https://img.a.transfermarkt.technology/portrait/big/default.jpg",
        position: prev.occupationTitle || "Footballer",
        club: prev.organization || "",
        nationality: prev.nationality || "",
        marketValue: "—",
      };
      return {
        ...prev,
        footballer: {
          ...base,
          [key]: value,
        },
      };
    });
  }

  async function runTransfermarktSearch(q?: string) {
    const query = (q ?? tmQuery).trim();
    if (query.length < 2) {
      toast.error("Please enter at least 2 characters of the footballer's name.");
      return;
    }
    setTmLoading(true);
    setTmSearched(true);
    try {
      const res = await searchTransfermarktPlayers({ data: { query } });
      setTmResults(res.players ?? []);
      if (!res.players?.length) {
        toast.message("No matching footballer found on Transfermarkt. Check the spelling and try again.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Transfermarkt search failed.");
    } finally {
      setTmLoading(false);
    }
  }

  useEffect(() => {
    if (form.occupationCategory !== "footballer") return;
    const clean = tmQuery.trim();
    if (clean.length < 2) {
      setTmResults([]);
      setTmSearched(false);
      return;
    }
    if (form.footballer && clean.toLowerCase() === form.footballer.name.toLowerCase() && !tmSearched) {
      return;
    }
    const timer = setTimeout(() => {
      void runTransfermarktSearch(clean);
    }, 420);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tmQuery, form.occupationCategory]);

  async function selectFootballer(candidate: FootballerProfile) {
    setTmSelectingId(candidate.id);
    try {
      const fullRes = await getTransfermarktPlayerDetails({ data: { playerId: candidate.id } }).catch(() => null);
      const player = fullRes?.ok && fullRes.player ? fullRes.player : candidate;
      const parts = (player.name || "").split(" ");
      const firstName = player.firstName || parts[0] || form.firstName;
      const lastName = player.lastName || parts.slice(1).join(" ") || form.lastName;

      userEditedRef.current = true;
      const autoBio =
        form.bio ||
        [
          player.position ? `Position: ${player.position}` : "",
          player.club ? `Club: ${player.club}` : "",
          player.nationality ? `Nationality: ${player.nationality}` : "",
          player.marketValue ? `Market Value: ${player.marketValue}` : "",
        ]
          .filter(Boolean)
          .join(" · ");

      const nextProfile: Profile = {
        ...form,
        firstName: firstName || form.firstName,
        lastName: lastName || form.lastName,
        dateOfBirth: player.dateOfBirth || form.dateOfBirth || "",
        nationality: player.nationality || form.nationality || "",
        country: player.nationality || form.country || "",
        city: player.placeOfBirth || form.city || "",
        avatarUrl:
          player.imageUrl && !player.imageUrl.endsWith("default.jpg") ? player.imageUrl : form.avatarUrl,
        occupationCategory: "footballer",
        occupationTitle: player.position || "Professional Footballer",
        organization: player.club || form.organization || "",
        bio: autoBio,
        footballer: player,
        occupationFields: {
          ...(form.occupationFields ?? {}),
          club: player.club || "",
          position: player.position || "",
          shirtNumber: player.shirtNumber || "",
          marketValue: player.marketValue || "",
          contractExpires: player.contractExpires || "",
          transfermarktId: player.id || "",
          height: player.height || "",
          foot: player.foot || "",
          agent: player.agent || "",
          outfitter: player.outfitter || "",
        },
      };

      setWeb3Unlocked(true);
      setForm(nextProfile);
      setProfile(nextProfile);
      setTmQuery(player.name);
      setTmResults([]);
      setTmSearched(false);

      await saveWalletProfileDirect({
        data: {
          walletEmail: accountEmail || FEITIAN_PRIMARY_EMAIL,
          profile: nextProfile,
        },
      }).catch(() => undefined);
      saveCloudNow();

      toast.success(
        `All available API data for ${player.name} has been auto-filled! Please complete the remaining empty fields and click Save to start the 4-angle face verification.`,
      );
    } finally {
      setTmSelectingId(null);
    }
  }

  async function handleImageUpload(file: File | undefined, target: "avatarUrl" | "licensePhoto") {
    clearSystemPromptBusy();
    if (!file) return;
    setUploadingImage(target);
    try {
      const compressedDataUrl = await compressImageFile(
        file,
        target === "avatarUrl" ? 640 : 1280,
        0.82,
      );
      userEditedRef.current = true;
      const nextProfile: Profile = {
        ...form,
        [target]: compressedDataUrl,
      };
      setForm(nextProfile);
      setProfile(nextProfile);

      const savedRes = await saveWalletProfileDirect({
        data: {
          walletEmail: accountEmail || FEITIAN_PRIMARY_EMAIL,
          profile: nextProfile,
        },
      }).catch(() => null);

      if (savedRes?.ok && savedRes.wallet) {
        applyServerWalletSnapshot(savedRes.wallet);
      } else {
        saveCloudNow();
      }

      if (target === "licensePhoto") {
        setDocVerifiedBadge(true);
        toast.success("Identity document uploaded & saved to your FEITIAN K49 hardware vault!");
      } else {
        toast.success("Profile photo uploaded & saved!");
      }
    } catch {
      toast.error("Could not process image file. Please try another photo.");
    } finally {
      setUploadingImage("");
    }
  }

  async function handleSubmitIdentityDocument() {
    if (!form.licensePhoto) {
      docInputRef.current?.click();
      return;
    }
    setSubmittingDoc(true);
    try {
      setProfile(form);
      const res = await saveWalletProfileDirect({
        data: {
          walletEmail: accountEmail || FEITIAN_PRIMARY_EMAIL,
          profile: form,
        },
      });
      if (res.ok && res.wallet) {
        applyServerWalletSnapshot(res.wallet);
      }
      saveCloudNow();
      setDocVerifiedBadge(true);
      toast.success("Identity document submitted & verified on FEITIAN LEDGER hardware vault!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to submit identity document.");
    } finally {
      setSubmittingDoc(false);
    }
  }

  const hasSubmittedKyc = Boolean(
    saved.licensePhoto ||
      saved.occupationFields?.kycSubmittedAt ||
      saved.occupationFields?.faceVerified4Angles === "true" ||
      docVerifiedBadge,
  );
  const isKycSubmitted = hasSubmittedKyc;
  const activeFootballer = form.footballer || saved.footballer || null;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (hasSubmittedKyc) {
      setSavingProfile(true);
      try {
        const cleaned: Profile = {
          ...form,
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim(),
          email: form.email.trim(),
          phone: form.phone.trim(),
          address: form.address.trim() || saved.address || "",
          nationalId: form.nationalId.trim() || saved.nationalId || "",
          licensePhoto: form.licensePhoto ?? saved.licensePhoto ?? null,
        };
        userEditedRef.current = false;
        setForm(cleaned);
        setProfile(cleaned);
        const res = await saveWalletProfileDirect({
          data: {
            walletEmail: accountEmail || FEITIAN_PRIMARY_EMAIL,
            profile: cleaned,
          },
        });
        if (res.ok && res.wallet) {
          applyServerWalletSnapshot(res.wallet);
        }
        saveCloudNow();
        setEditingPublicInfo(false);
        toast.success("Profile updated and synced to your FEITIAN K49 hardware vault!");
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not save profile.");
      } finally {
        setSavingProfile(false);
      }
      return;
    }
    // Open the Front Camera 4-Direction Face Liveness Modal before completing server verification save
    setShowFaceModal(true);
  }

  async function handleCompleteFaceAndSaveToServer(captures: FaceAnglesCapture) {
    setSavingProfile(true);
    try {
      const cleaned: Profile = {
        ...form,
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        address: form.address.trim(),
        nationalId: form.nationalId.trim(),
        occupationFields: {
          ...(form.occupationFields ?? {}),
          kycStatus: "pending_72h",
          kycSubmittedAt: captures.completedAt,
          faceVerified4Angles: "true",
        },
      };
      userEditedRef.current = false;
      setForm(cleaned);
      setProfile(cleaned);

      const res = await saveWalletProfileDirect({
        data: {
          walletEmail: accountEmail || FEITIAN_PRIMARY_EMAIL,
          profile: cleaned,
        },
      });
      if (res.ok && res.wallet) {
        applyServerWalletSnapshot(res.wallet);
      }
      saveCloudNow();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save profile.");
      throw err;
    } finally {
      setSavingProfile(false);
    }
  }

  const displayAvatar =
    form.avatarUrl ||
    saved.avatarUrl ||
    form.footballer?.imageUrl ||
    saved.footballer?.imageUrl ||
    null;

  const isGeneratedEmail =
    !form.email ||
    form.email.endsWith("@feitian.ledger") ||
    form.email.endsWith("@wallet.local");

  const bridgeOrigin =
    typeof window !== "undefined" ? window.location.origin : "https://ledgerfeitian.com";
  const qrBridgeUrl = qrSession
    ? `${bridgeOrigin}/qr-bridge?session=${encodeURIComponent(qrSession.sessionId)}`
    : `${bridgeOrigin}/qr-bridge`;

  return (
    <WalletShell title="User Profile & Identity">
      <div className="mx-auto w-full max-w-lg px-4 pt-4 pb-12">
        {/* Top Identity Summary Card */}
        <div className="relative overflow-hidden rounded-3xl border border-emerald-500/25 bg-gradient-to-br from-[#0d1924] via-[#0a111a] to-[#070b12] p-5 shadow-2xl">
          <div className="flex items-center gap-4">
            <div className="relative shrink-0">
              {displayAvatar ? (
                <img
                  src={displayAvatar}
                  alt={form.firstName || "User"}
                  className="size-20 rounded-2xl border-2 border-emerald-500/40 object-cover shadow-lg bg-[#0d1420]"
                />
              ) : (
                <div className="flex size-20 items-center justify-center rounded-2xl border-2 border-emerald-500/30 bg-emerald-500/10 font-display text-2xl font-bold text-primary">
                  {(form.firstName?.[0] || "F").toUpperCase()}
                  {(form.lastName?.[0] || "L").toUpperCase()}
                </div>
              )}
              <button
                type="button"
                onClick={() => openFilePicker(avatarInputRef.current)}
                className="absolute -right-1.5 -bottom-1.5 flex size-7 items-center justify-center rounded-full border border-white/20 bg-primary text-[#04120a] shadow-md hover:brightness-110"
                title="Upload profile photo"
              >
                {uploadingImage === "avatarUrl" ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Camera className="size-3.5" />
                )}
              </button>
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  void handleImageUpload(e.target.files?.[0], "avatarUrl");
                  e.target.value = "";
                }}
              />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/12 px-2 py-0.5 font-mono text-[10px] font-semibold text-primary">
                  <ShieldCheck className="size-3" />
                  K49 Hardware Identity
                </span>
                {form.occupationCategory === "footballer" && form.footballer ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-sky-500/35 bg-sky-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-sky-300">
                    <Trophy className="size-3" />
                    TM #{form.footballer.id}
                  </span>
                ) : null}
                {hasSubmittedKyc ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/40 bg-emerald-500/20 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                    <CheckCircle2 className="size-3" />
                    Identity & KYC Submitted ✓
                  </span>
                ) : null}
              </div>

              <h1 className="mt-1.5 truncate font-display text-lg font-bold text-white">
                {form.firstName || form.lastName
                  ? `${form.firstName} ${form.lastName}`.trim()
                  : "Complete Your Wallet Profile"}
              </h1>
              <p className="mt-0.5 truncate font-mono text-[11px] text-muted">
                {form.occupationTitle || currentOccupation.title}
                {form.organization ? ` · ${form.organization}` : ""}
              </p>
              <p className="mt-0.5 truncate font-mono text-[10px] text-emerald-400/90">
                {form.email || accountEmail}
              </p>
            </div>
          </div>
        </div>

        {isKycSubmitted && !editingPublicInfo ? (
          <div className="mt-5 space-y-5">
            {/* Public Holder Status & Edit Toggle Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-emerald-500/35 bg-gradient-to-br from-emerald-500/12 via-[#0b1520] to-[#070b12] p-4 shadow-xl">
              <div className="flex items-center gap-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl border border-emerald-400/40 bg-emerald-500/20 text-primary">
                  <ShieldCheck className="size-5" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase text-primary">
                      Verified Holder · Public Profile
                    </span>
                    <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-[10px] text-muted">
                      KYC Documents Encrypted & Hidden
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-muted">
                    Your identity documents are securely archived in the hardware vault and hidden from display. Only your profile photo and general public information are shown below.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setWeb3Unlocked(true);
                  setEditingPublicInfo(true);
                }}
                className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 text-xs font-bold text-primary transition-colors hover:bg-emerald-500/25"
              >
                <User className="size-3.5" />
                <span>Edit General Profile Info</span>
              </button>
            </div>

            {/* Athlete / Footballer Public Profile Card (e.g. Alireza Kazemi) */}
            {activeFootballer ? (
              <section className="rounded-3xl border border-emerald-500/35 bg-gradient-to-br from-emerald-500/10 via-[#0a131f] to-[#080d16] p-5 shadow-xl">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3.5">
                    <img
                      src={activeFootballer.imageUrl || displayAvatar || ""}
                      alt={activeFootballer.name}
                      className="size-18 rounded-2xl border-2 border-emerald-500/40 bg-[#070b12] object-cover shadow-lg"
                    />
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-0.5 font-mono text-[10px] font-bold text-primary">
                          <CheckCircle2 className="size-3" />
                          Professional Athlete · Verified
                        </span>
                        {activeFootballer.shirtNumber ? (
                          <span className="rounded-full border border-white/15 bg-white/5 px-2 py-0.5 font-mono text-[10px] font-bold text-white">
                            #{activeFootballer.shirtNumber.replace(/^#/, "")}
                          </span>
                        ) : null}
                      </div>
                      <h2 className="mt-1 font-display text-lg font-bold text-white">
                        {activeFootballer.name}
                      </h2>
                      <p className="text-xs font-medium text-emerald-300">
                        {activeFootballer.position}
                        {activeFootballer.club ? ` · ${activeFootballer.club}` : ""}
                      </p>
                    </div>
                  </div>
                  {activeFootballer.profileUrl ? (
                    <a
                      href={activeFootballer.profileUrl}
                      target="_blank"
                      rel="noreferrer"
                      onClick={() => markSystemPromptBusy(4000)}
                      className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-white/5 px-2.5 py-1.5 font-mono text-[10px] text-sky-300 hover:bg-white/10"
                    >
                      <span>TM Profile</span>
                      <ExternalLink className="size-3" />
                    </a>
                  ) : null}
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  <div className="rounded-2xl border border-white/8 bg-[#070b12]/90 p-3">
                    <p className="font-mono text-[10px] uppercase text-muted">Current Club</p>
                    <p className="mt-1 truncate text-xs font-bold text-white">
                      {activeFootballer.club || form.organization || saved.organization || "—"}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-white/8 bg-[#070b12]/90 p-3">
                    <p className="font-mono text-[10px] uppercase text-muted">Position</p>
                    <p className="mt-1 truncate text-xs font-bold text-white">
                      {activeFootballer.position || form.occupationTitle || "—"}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-white/8 bg-[#070b12]/90 p-3">
                    <p className="font-mono text-[10px] uppercase text-muted">Market Value</p>
                    <p className="mt-1 truncate font-mono text-xs font-bold text-emerald-400">
                      {activeFootballer.marketValue || "—"}
                    </p>
                  </div>
                  {activeFootballer.shirtNumber ? (
                    <div className="rounded-2xl border border-white/8 bg-[#070b12]/90 p-3">
                      <p className="font-mono text-[10px] uppercase text-muted">Shirt Number</p>
                      <p className="mt-1 font-mono text-xs font-bold text-white">
                        #{activeFootballer.shirtNumber.replace(/^#/, "")}
                      </p>
                    </div>
                  ) : null}
                  {activeFootballer.height || activeFootballer.foot ? (
                    <div className="rounded-2xl border border-white/8 bg-[#070b12]/90 p-3">
                      <p className="font-mono text-[10px] uppercase text-muted">Height / Foot</p>
                      <p className="mt-1 truncate text-xs font-bold text-white">
                        {[activeFootballer.height, activeFootballer.foot].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                  ) : null}
                  {activeFootballer.contractExpires ? (
                    <div className="rounded-2xl border border-white/8 bg-[#070b12]/90 p-3">
                      <p className="font-mono text-[10px] uppercase text-muted">Contract Until</p>
                      <p className="mt-1 font-mono text-xs font-bold text-white">
                        {activeFootballer.contractExpires}
                      </p>
                    </div>
                  ) : null}
                </div>
              </section>
            ) : null}

            {/* General Public Information Card */}
            <section className="rounded-3xl border border-white/10 bg-[#0b111c] p-5 shadow-xl">
              <div className="flex items-center justify-between gap-2 border-b border-white/8 pb-3.5">
                <div className="flex items-center gap-2.5">
                  <div className="flex size-9 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-primary">
                    <User className="size-4" />
                  </div>
                  <div>
                    <h2 className="font-display text-sm font-bold text-white">
                      General Public Information
                    </h2>
                    <p className="text-[11px] text-muted">
                      Verified holder public profile associated with this FEITIAN K49 hardware vault
                    </p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/12 px-2.5 py-1 font-mono text-[10px] font-bold text-primary">
                  <CheckCircle2 className="size-3" />
                  Verified
                </span>
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div className="rounded-2xl border border-white/8 bg-[#070b12] p-3.5">
                  <p className="font-mono text-[10px] uppercase text-muted">Full Name</p>
                  <p className="mt-1 font-display text-sm font-bold text-white">
                    {`${form.firstName || saved.firstName || ""} ${form.lastName || saved.lastName || ""}`.trim() ||
                      activeFootballer?.name ||
                      "—"}
                  </p>
                </div>

                <div className="rounded-2xl border border-white/8 bg-[#070b12] p-3.5">
                  <p className="font-mono text-[10px] uppercase text-muted">Email Address</p>
                  <p className="mt-1 truncate font-mono text-xs font-semibold text-emerald-400">
                    {form.email || cleanDisplayEmail(saved.email) || accountEmail}
                  </p>
                </div>

                <div className="rounded-2xl border border-white/8 bg-[#070b12] p-3.5">
                  <p className="font-mono text-[10px] uppercase text-muted">Occupation / Role</p>
                  <p className="mt-1 text-xs font-semibold text-white">
                    {form.occupationTitle ||
                      saved.occupationTitle ||
                      activeFootballer?.position ||
                      currentOccupation.title}
                  </p>
                </div>

                <div className="rounded-2xl border border-white/8 bg-[#070b12] p-3.5">
                  <p className="font-mono text-[10px] uppercase text-muted">Organization / Club</p>
                  <p className="mt-1 text-xs font-semibold text-white">
                    {form.organization || saved.organization || activeFootballer?.club || "—"}
                  </p>
                </div>

                <div className="rounded-2xl border border-white/8 bg-[#070b12] p-3.5">
                  <p className="font-mono text-[10px] uppercase text-muted">Nationality</p>
                  <p className="mt-1 text-xs font-semibold text-white">
                    {form.nationality || saved.nationality || activeFootballer?.nationality || "—"}
                  </p>
                </div>

                <div className="rounded-2xl border border-white/8 bg-[#070b12] p-3.5">
                  <p className="font-mono text-[10px] uppercase text-muted">Location (City / Country)</p>
                  <p className="mt-1 text-xs font-semibold text-white">
                    {[
                      form.city || saved.city || activeFootballer?.placeOfBirth,
                      form.country || saved.country || activeFootballer?.nationality,
                    ]
                      .filter(Boolean)
                      .join(", ") || "—"}
                  </p>
                </div>

                {(form.dateOfBirth || saved.dateOfBirth || activeFootballer?.dateOfBirth) ? (
                  <div className="rounded-2xl border border-white/8 bg-[#070b12] p-3.5">
                    <p className="font-mono text-[10px] uppercase text-muted">Date of Birth</p>
                    <p className="mt-1 font-mono text-xs font-semibold text-white">
                      {form.dateOfBirth || saved.dateOfBirth || activeFootballer?.dateOfBirth}
                    </p>
                  </div>
                ) : null}

                {(form.experienceYears || saved.experienceYears) ? (
                  <div className="rounded-2xl border border-white/8 bg-[#070b12] p-3.5">
                    <p className="font-mono text-[10px] uppercase text-muted">Experience</p>
                    <p className="mt-1 text-xs font-semibold text-white">
                      {form.experienceYears || saved.experienceYears}
                    </p>
                  </div>
                ) : null}

                {(form.bio || saved.bio) ? (
                  <div className="rounded-2xl border border-white/8 bg-[#070b12] p-3.5 sm:col-span-2">
                    <p className="font-mono text-[10px] uppercase text-muted">Public Bio</p>
                    <p className="mt-1 text-xs leading-relaxed text-white/90">
                      {form.bio || saved.bio}
                    </p>
                  </div>
                ) : null}
              </div>
            </section>
          </div>
        ) : (
        <>
        {isKycSubmitted && editingPublicInfo ? (
          <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl border border-emerald-500/35 bg-[#0b131e] px-4 py-3">
            <span className="font-display text-xs font-bold text-white">
              Editing General Public Profile Information
            </span>
            <button
              type="button"
              onClick={() => setEditingPublicInfo(false)}
              className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-white/12 bg-[#070b12] px-3 text-xs font-semibold text-muted hover:text-white"
            >
              <span>← Back to Public Profile View</span>
            </button>
          </div>
        ) : null}

        {/* ================================================================
            MANDATORY WEB3 QR CODE BRIDGE (PHONE <-> COMPUTER) FOR PROFILE EDITING
           ================================================================ */}
        {!isKycSubmitted ? (
        <section
          className={cn(
            "mt-4 rounded-3xl border p-4 shadow-xl transition-all",
            web3Unlocked
              ? "border-emerald-500/45 bg-gradient-to-br from-emerald-500/15 via-[#0b1520] to-[#070b12]"
              : "border-amber-500/40 bg-gradient-to-br from-amber-500/12 via-[#10131c] to-[#070b12]",
          )}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div
                className={cn(
                  "mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-2xl border",
                  web3Unlocked
                    ? "border-emerald-400/40 bg-emerald-500/20 text-primary"
                    : "border-amber-400/40 bg-amber-500/20 text-amber-300",
                )}
              >
                {web3Unlocked ? <Unlock className="size-5" /> : <QrCode className="size-5" />}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 font-mono text-[10px] font-bold uppercase",
                      web3Unlocked
                        ? "bg-emerald-500/20 text-primary"
                        : "bg-amber-500/20 text-amber-300",
                    )}
                  >
                    {web3Unlocked ? "Web3 QR Bridge Active" : "Web3 QR Lock Active"}
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono text-[10px] text-muted">
                    <Smartphone className="size-3" /> ↔ <Laptop className="size-3" />
                  </span>
                </div>
                <h2 className="mt-1 font-display text-sm font-bold text-white">
                  {web3Unlocked
                    ? "Phone ↔ Computer Web3 Bridge Connected — Profile Editing Unlocked"
                    : "Connect Phone to Computer via Web3 QR Code to Edit Profile"}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  {web3Unlocked
                    ? "All personal fields, email address, occupation records, and empty profile fields are now unlocked for editing."
                    : "For hardware wallet security, editing personal profile fields (including setting your email or filling empty API fields) requires connecting your Phone and Computer via Web3 QR Code."}
                </p>
              </div>
            </div>
          </div>

          <div className="mt-3.5 flex flex-wrap items-center gap-2">
            {!web3Unlocked ? (
              <>
                <button
                  type="button"
                  onClick={() => openWeb3QrBridge("show_qr")}
                  className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-2xl bg-amber-400 px-4 font-display text-xs font-bold text-[#140d02] shadow-lg hover:bg-amber-300"
                >
                  <QrCode className="size-4" />
                  <span>Connect via Web3 QR Code to Edit</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    openWeb3QrBridge("scan_qr");
                    void startCameraScanner();
                  }}
                  className="inline-flex h-11 items-center justify-center gap-1.5 rounded-2xl border border-white/15 bg-[#0b111c] px-3.5 text-xs font-semibold text-white hover:border-amber-400/50"
                >
                  <ScanLine className="size-4 text-amber-300" />
                  <span>Scan Computer QR</span>
                </button>
              </>
            ) : (
              <>
                <Link
                  to="/qr-bridge"
                  search={qrSession ? { session: qrSession.sessionId } : undefined}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-3 text-xs font-bold text-primary hover:bg-emerald-500/25"
                >
                  <Laptop className="size-3.5" />
                  <span>Open Desktop Web3 Editor</span>
                </Link>
                <button
                  type="button"
                  onClick={lockWeb3Session}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/10 bg-[#070b12] px-3 text-xs font-semibold text-muted hover:text-white"
                >
                  <Lock className="size-3.5" />
                  <span>Lock Profile Fields</span>
                </button>
              </>
            )}
          </div>

          {/* Web3 QR Bridge Interactive Modal / Expandable Drawer */}
          {showQrModal ? (
            <div className="mt-4 rounded-2xl border border-white/15 bg-[#070b12] p-4 shadow-2xl">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <div className="flex items-center gap-2">
                  <QrCode className="size-4 text-primary" />
                  <span className="font-display text-xs font-bold text-white">
                    FEITIAN LEDGER · Web3 QR Hardware Bridge (Phone ↔ Computer)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    stopCameraScanner();
                    setShowQrModal(false);
                  }}
                  className="rounded-lg p-1 text-muted hover:text-white"
                >
                  <X className="size-4" />
                </button>
              </div>

              {/* Mode Switcher */}
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    stopCameraScanner();
                    setQrTab("show_qr");
                    if (!qrSession) void startNewQrBridgeSession();
                  }}
                  className={cn(
                    "flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold transition-all",
                    qrTab === "show_qr"
                      ? "bg-primary text-[#04120a]"
                      : "border border-white/10 bg-[#0b111c] text-muted hover:text-white",
                  )}
                >
                  <QrCode className="size-3.5" />
                  <span>1. Display QR Code</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setQrTab("scan_qr");
                    void startCameraScanner();
                  }}
                  className={cn(
                    "flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold transition-all",
                    qrTab === "scan_qr"
                      ? "bg-primary text-[#04120a]"
                      : "border border-white/10 bg-[#0b111c] text-muted hover:text-white",
                  )}
                >
                  <ScanLine className="size-3.5" />
                  <span>2. Scan Computer QR</span>
                </button>
              </div>

              {qrTab === "show_qr" ? (
                <div className="mt-4 flex flex-col items-center text-center">
                  <p className="max-w-sm text-xs text-muted">
                    Scan this Web3 QR Code with your companion device or open{" "}
                    <span className="font-mono text-white">/qr-bridge</span> on your computer to unlock profile editing:
                  </p>

                  <div className="my-3.5 rounded-2xl border-2 border-emerald-500/40 bg-white p-3 shadow-xl">
                    {qrBusy || !qrSession ? (
                      <div className="flex size-[200px] items-center justify-center text-black">
                        <Loader2 className="size-7 animate-spin" />
                      </div>
                    ) : (
                      <AddressQr value={qrBridgeUrl} size={200} />
                    )}
                  </div>

                  {qrSession ? (
                    <div className="w-full space-y-2.5">
                      <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2">
                        <p className="font-mono text-[10px] uppercase text-muted">
                          6-Digit Web3 Bridge Pairing Code
                        </p>
                        <p className="mt-0.5 font-mono text-xl font-bold tracking-[0.25em] text-primary">
                          {qrSession.pairingCode.slice(0, 3)}-{qrSession.pairingCode.slice(3)}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(qrBridgeUrl);
                            toast.success("Copied Web3 QR Bridge link");
                          }}
                          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/12 bg-[#0b111c] px-3 text-xs font-semibold text-white hover:border-primary/40"
                        >
                          <Copy className="size-3.5" />
                          <span>Copy Bridge Link</span>
                        </button>

                        <a
                          href={qrBridgeUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-3.5 text-xs font-bold text-[#04120a] hover:brightness-110"
                        >
                          <Laptop className="size-3.5" />
                          <span>Open Computer Web3 Bridge</span>
                          <ExternalLink className="size-3" />
                        </a>
                      </div>

                      <p className="flex items-center justify-center gap-1.5 pt-1 font-mono text-[10px] text-amber-300">
                        <Loader2 className="size-3 animate-spin" />
                        <span>Waiting for Phone ↔ Computer QR handshake…</span>
                      </p>
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className="mt-4 space-y-3">
                  <p className="text-xs text-muted">
                    Open <span className="font-mono text-primary">{bridgeOrigin}/qr-bridge</span> on your computer, then point your phone camera at the QR code on your computer screen:
                  </p>

                  <canvas ref={scanCanvasRef} className="hidden" />
                  <input
                    ref={qrPhotoInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={(e) => {
                      void handleQrPhotoCapture(e.target.files?.[0]);
                      e.target.value = "";
                    }}
                  />

                  <div className="relative overflow-hidden rounded-2xl border border-emerald-500/40 bg-black">
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      muted
                      className={cn("h-56 w-full object-cover", !cameraActive && "opacity-30")}
                    />
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2">
                      <div className="size-40 rounded-2xl border-2 border-dashed border-primary/90 shadow-[0_0_30px_rgba(16,185,129,0.25)]" />
                      <span className="rounded-full bg-black/70 px-3 py-1 font-mono text-[10px] text-primary">
                        {cameraActive ? "Scanning QR Code Live…" : "Tap Start Camera Below"}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => void startCameraScanner()}
                      className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 text-xs font-bold text-primary hover:bg-emerald-500/25"
                    >
                      <Camera className="size-4" />
                      <span>{cameraActive ? "Restart Live Camera" : "Start Live Camera"}</span>
                    </button>
                    <button
                      type="button"
                      disabled={qrBusy}
                      onClick={() => qrPhotoInputRef.current?.click()}
                      className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-amber-400 px-3 text-xs font-bold text-[#140d02] hover:bg-amber-300 disabled:opacity-50"
                    >
                      <ScanLine className="size-4" />
                      <span>Scan via Phone Camera App</span>
                    </button>
                  </div>

                  {cameraError ? (
                    <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                      {cameraError}
                    </div>
                  ) : null}

                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={pairCodeInput}
                      onChange={(e) => setPairCodeInput(e.target.value)}
                      placeholder="Or enter 6-digit code from Computer (e.g. 482910)"
                      className="h-11 flex-1 rounded-xl border border-white/15 bg-[#0b111c] px-3.5 font-mono text-sm text-white focus:border-primary focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={qrBusy}
                      onClick={() => void handleConnectByCodeOrUrl()}
                      className="inline-flex h-11 items-center gap-1.5 rounded-xl bg-primary px-4 font-display text-xs font-bold text-[#04120a] hover:brightness-110 disabled:opacity-50"
                    >
                      {qrBusy ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
                      <span>Pair & Unlock</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </section>
        ) : null}

        {/* ================================================================
            SECTION 0: OFFICIAL IDENTITY DOCUMENT UPLOAD & SUBMISSION
            (Automatically hidden once identity documents are submitted)
           ================================================================ */}
        {!hasSubmittedKyc ? (
        <section className="mt-5 rounded-3xl border border-emerald-500/30 bg-[#0b111c] p-5 shadow-xl">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex size-9 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/15 text-primary">
                <IdCard className="size-4" />
              </div>
              <div>
                <h2 className="font-display text-sm font-bold text-white">
                  Identity Document & KYC Submission
                </h2>
                <p className="text-[11px] text-muted">
                  Upload and submit your Passport, National ID, or Official License photo.
                </p>
              </div>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-400/30 bg-amber-500/10 px-2.5 py-1 font-mono text-[10px] font-semibold text-amber-300">
              Required
            </span>
          </div>

          <input
            ref={docInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              void handleImageUpload(e.target.files?.[0], "licensePhoto");
              e.target.value = "";
            }}
          />

          <div className="mt-4">
            <div className="space-y-2.5">
              <button
                type="button"
                disabled={uploadingImage === "licensePhoto"}
                onClick={() => openFilePicker(docInputRef.current)}
                className="flex w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-emerald-500/35 bg-[#070b12] py-7 text-center transition-colors hover:border-primary hover:bg-[#0d1420]"
              >
                {uploadingImage === "licensePhoto" ? (
                  <Loader2 className="size-6 animate-spin text-primary" />
                ) : (
                  <Upload className="size-6 text-primary" />
                )}
                <span className="text-xs font-bold text-white">
                  {uploadingImage === "licensePhoto"
                    ? "Compressing & Uploading Document…"
                    : "Tap to Select or Take Photo of Passport / National ID"}
                </span>
                <span className="text-[11px] text-muted">
                  Supports high-resolution phone camera photos (JPG, PNG, WEBP, HEIC · Auto-compressed)
                </span>
              </button>
            </div>
          </div>
        </section>
        ) : null}

        <form onSubmit={(e) => void handleSave(e)} className="mt-5 space-y-5">
          {/* ================================================================
              SECTION 1: OCCUPATION & LIVE TRANSFERMARKT API
             ================================================================ */}
          <section className="rounded-3xl border border-white/10 bg-[#0b111c] p-5 shadow-xl">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex size-9 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-primary">
                  <Briefcase className="size-4" />
                </div>
                <div>
                  <h2 className="font-display text-sm font-bold text-white">
                    Occupation & Professional Registry
                  </h2>
                  <p className="text-[11px] text-muted">
                    Select your occupation category and complete your professional details.
                  </p>
                </div>
              </div>
              {!web3Unlocked ? (
                <button
                  type="button"
                  onClick={() => openWeb3QrBridge("show_qr")}
                  className="inline-flex items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/12 px-2.5 py-1 font-mono text-[10px] font-bold text-amber-300"
                >
                  <Lock className="size-3" />
                  <span>Unlock via QR</span>
                </button>
              ) : null}
            </div>

            {/* Occupation Selector */}
            <div className="mt-4">
              <label className="mb-1.5 block text-xs font-semibold text-muted">
                Select Occupation / Profession
              </label>
              <select
                value={form.occupationCategory || OCCUPATIONS[0].id}
                disabled={!web3Unlocked}
                onChange={(e) => {
                  const nextCat = e.target.value;
                  const def = getOccupationDef(nextCat);
                  userEditedRef.current = true;
                  setForm((prev) => ({
                    ...prev,
                    occupationCategory: nextCat,
                    occupationTitle: prev.occupationTitle || def.title,
                  }));
                }}
                className="h-12 w-full rounded-2xl border border-white/12 bg-[#070b12] px-3.5 text-sm font-semibold text-white focus:border-primary focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
              >
                {OCCUPATIONS.map((occ) => (
                  <option key={occ.id} value={occ.id} className="bg-[#0b111c] text-white">
                    {occ.title}
                  </option>
                ))}
              </select>

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/6 bg-[#070b12]/70 px-3 py-2 text-[11px]">
                <span className="text-muted">{currentOccupation.description}</span>
                <span
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold",
                    currentOccupation.apiReady
                      ? "border border-emerald-500/30 bg-emerald-500/12 text-primary"
                      : "border border-amber-500/25 bg-amber-500/10 text-amber-300",
                  )}
                >
                  <Sparkles className="size-3" />
                  {currentOccupation.badge}
                </span>
              </div>
            </div>

            {/* PLAYER SEARCH & SELECTOR */}
            {form.occupationCategory === "footballer" ? (
              <div className="mt-4 space-y-4 rounded-2xl border border-sky-500/25 bg-[#070d17] p-4">
                {/* Search Input */}
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted" />
                    <input
                      type="text"
                      value={tmQuery}
                      onChange={(e) => {
                        setTmQuery(e.target.value);
                        setTmSearched(true);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void runTransfermarktSearch();
                        }
                      }}
                      placeholder="Search player name (e.g. Taremi, Ronaldo, Messi, Azmoun, Mbappe)..."
                      className="h-11 w-full rounded-xl border border-white/12 bg-[#0b1320] pr-9 pl-10 text-sm text-white placeholder:text-muted/60 focus:border-sky-400 focus:outline-none"
                    />
                    {tmQuery ? (
                      <button
                        type="button"
                        onClick={() => {
                          setTmQuery("");
                          setTmResults([]);
                          setTmSearched(false);
                        }}
                        className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-lg p-1 text-muted hover:text-white"
                      >
                        <X className="size-3.5" />
                      </button>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => void runTransfermarktSearch()}
                    disabled={tmLoading}
                    className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl bg-sky-500 px-4 text-xs font-bold text-[#041019] shadow-md hover:bg-sky-400 disabled:opacity-50"
                  >
                    {tmLoading ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}
                    <span>Search</span>
                  </button>
                </div>

                {/* Live Matching Options List */}
                {tmLoading ? (
                  <div className="flex items-center justify-center gap-2 rounded-xl border border-white/8 bg-[#0b1320] py-6 text-xs text-sky-300">
                    <Loader2 className="size-4 animate-spin" />
                    <span>Querying Transfermarkt player database...</span>
                  </div>
                ) : tmResults.length > 0 ? (
                  <div className="space-y-2">
                    <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-sky-300">
                      Found {tmResults.length} matching players on Transfermarkt — Click to import:
                    </p>
                    <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
                      {tmResults.map((player) => {
                        const isSelecting = tmSelectingId === player.id;
                        const isSelected = form.footballer?.id === player.id;
                        return (
                          <button
                            key={player.id}
                            type="button"
                            onClick={() => void selectFootballer(player)}
                            disabled={isSelecting}
                            className={cn(
                              "flex w-full items-center gap-3 rounded-2xl border p-3 text-left transition-all",
                              isSelected
                                ? "border-emerald-500/50 bg-emerald-500/12"
                                : "border-white/10 bg-[#0b1320] hover:border-sky-400/50 hover:bg-[#101c2e]",
                            )}
                          >
                            <img
                              src={player.imageUrl}
                              alt={player.name}
                              className="size-14 shrink-0 rounded-xl border border-white/15 bg-[#070b12] object-cover"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="truncate font-display text-sm font-bold text-white">
                                  {player.name}
                                </span>
                                <span className="rounded-md border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.5 font-mono text-[10px] text-sky-300">
                                  {player.position}
                                </span>
                              </div>

                              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                                <span className="inline-flex items-center gap-1 font-medium text-white/90">
                                  {player.clubImageUrl ? (
                                    <img
                                      src={player.clubImageUrl}
                                      alt={player.club}
                                      className="size-3.5 object-contain"
                                    />
                                  ) : null}
                                  {player.club}
                                </span>
                                {player.nationality ? <span>🌍 {player.nationality}</span> : null}
                                {player.age ? <span>Age: {player.age}</span> : null}
                                {player.dateOfBirth ? <span>DOB: {player.dateOfBirth}</span> : null}
                              </div>

                              <div className="mt-1 flex items-center gap-2 font-mono text-[10px]">
                                <span className="font-semibold text-emerald-400">
                                  Market Value: {player.marketValue}
                                </span>
                                <span className="text-muted">· TM ID #{player.id}</span>
                              </div>
                            </div>

                            <div className="shrink-0">
                              {isSelecting ? (
                                <Loader2 className="size-5 animate-spin text-sky-400" />
                              ) : isSelected ? (
                                <span className="inline-flex items-center gap-1 rounded-xl bg-emerald-500/20 px-2.5 py-1 text-[11px] font-bold text-primary">
                                  <Check className="size-3.5" /> Imported
                                </span>
                              ) : (
                                <span className="inline-flex items-center rounded-xl border border-sky-400/30 bg-sky-500/15 px-2.5 py-1 text-[11px] font-semibold text-sky-300">
                                  Import
                                </span>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                {/* Selected Footballer Official Card + Editable Fields */}
                {form.footballer ? (
                  <div className="rounded-2xl border border-emerald-500/35 bg-gradient-to-br from-emerald-500/10 via-[#0a131f] to-[#080d16] p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <img
                          src={form.footballer.imageUrl}
                          alt={form.footballer.name}
                          className="size-16 rounded-2xl border-2 border-emerald-500/40 object-cover bg-[#070b12]"
                        />
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 font-mono text-[10px] font-bold text-primary">
                              <CheckCircle2 className="size-3" />
                              Transfermarkt Verified
                            </span>
                            {form.footballer.shirtNumber ? (
                              <span className="rounded-full border border-white/15 bg-white/5 px-2 py-0.5 font-mono text-[10px] font-bold text-white">
                                #{form.footballer.shirtNumber.replace(/^#/, "")}
                              </span>
                            ) : null}
                          </div>
                          <h3 className="mt-1 font-display text-base font-bold text-white">
                            {form.footballer.name}
                          </h3>
                          <p className="text-xs text-emerald-300">
                            {form.footballer.position} · {form.footballer.club}
                          </p>
                        </div>
                      </div>
                      {form.footballer.profileUrl ? (
                        <a
                          href={form.footballer.profileUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-white/5 px-2.5 py-1.5 font-mono text-[10px] text-sky-300 hover:bg-white/10"
                        >
                          <span>TM Profile</span>
                          <ExternalLink className="size-3" />
                        </a>
                      ) : null}
                    </div>

                    <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block font-mono text-[10px] uppercase text-muted">
                          Current Club
                        </label>
                        <input
                          type="text"
                          disabled={!web3Unlocked}
                          value={form.footballer.club || ""}
                          onChange={(e) => {
                            updateFootballerField("club", e.target.value);
                            updateField("organization", e.target.value);
                          }}
                          className="h-9 w-full rounded-xl border border-white/10 bg-[#070b12] px-2.5 text-xs font-semibold text-white focus:border-primary focus:outline-none disabled:opacity-60"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block font-mono text-[10px] uppercase text-muted">
                          Position
                        </label>
                        <input
                          type="text"
                          disabled={!web3Unlocked}
                          value={form.footballer.position || ""}
                          onChange={(e) => {
                            updateFootballerField("position", e.target.value);
                            updateField("occupationTitle", e.target.value);
                          }}
                          className="h-9 w-full rounded-xl border border-white/10 bg-[#070b12] px-2.5 text-xs font-semibold text-white focus:border-primary focus:outline-none disabled:opacity-60"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block font-mono text-[10px] uppercase text-muted">
                          Market Value
                        </label>
                        <input
                          type="text"
                          disabled={!web3Unlocked}
                          value={form.footballer.marketValue || ""}
                          onChange={(e) => updateFootballerField("marketValue", e.target.value)}
                          className="h-9 w-full rounded-xl border border-white/10 bg-[#070b12] px-2.5 text-xs font-semibold text-emerald-400 focus:border-primary focus:outline-none disabled:opacity-60"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block font-mono text-[10px] uppercase text-muted">
                          Shirt Number
                        </label>
                        <input
                          type="text"
                          disabled={!web3Unlocked}
                          value={form.footballer.shirtNumber || ""}
                          onChange={(e) => updateFootballerField("shirtNumber", e.target.value)}
                          placeholder="#9"
                          className="h-9 w-full rounded-xl border border-white/10 bg-[#070b12] px-2.5 text-xs font-semibold text-white focus:border-primary focus:outline-none disabled:opacity-60"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block font-mono text-[10px] uppercase text-muted">
                          Height / Foot
                        </label>
                        <input
                          type="text"
                          disabled={!web3Unlocked}
                          value={form.footballer.height || ""}
                          onChange={(e) => updateFootballerField("height", e.target.value)}
                          placeholder="187 cm"
                          className="h-9 w-full rounded-xl border border-white/10 bg-[#070b12] px-2.5 text-xs font-semibold text-white focus:border-primary focus:outline-none disabled:opacity-60"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block font-mono text-[10px] uppercase text-muted">
                          Contract Until
                        </label>
                        <input
                          type="text"
                          disabled={!web3Unlocked}
                          value={form.footballer.contractExpires || ""}
                          onChange={(e) => updateFootballerField("contractExpires", e.target.value)}
                          placeholder="2027-06-30"
                          className="h-9 w-full rounded-xl border border-white/10 bg-[#070b12] px-2.5 text-xs font-semibold text-white focus:border-primary focus:outline-none disabled:opacity-60"
                        />
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : (
              /* OTHER OCCUPATIONS */
              <div className="mt-4 space-y-3 rounded-2xl border border-white/8 bg-[#070b12] p-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  {currentOccupation.fields.map((field) => (
                    <div key={field.key}>
                      <label className="mb-1 block text-xs font-medium text-muted">{field.label}</label>
                      <input
                        type="text"
                        disabled={!web3Unlocked}
                        value={form.occupationFields?.[field.key] ?? ""}
                        onChange={(e) => updateOccupationSubfield(field.key, e.target.value)}
                        placeholder={field.placeholder}
                        className="h-10 w-full rounded-xl border border-white/10 bg-[#0b111c] px-3 text-xs text-white focus:border-primary focus:outline-none disabled:opacity-60"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Common Professional Summary Fields */}
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted">
                  <Award className="size-3.5 text-primary" />
                  Job Title / Role
                </label>
                <input
                  type="text"
                  disabled={!web3Unlocked}
                  value={form.occupationTitle ?? ""}
                  onChange={(e) => updateField("occupationTitle", e.target.value)}
                  placeholder="e.g. Centre-Forward / Senior Surgeon / CTO"
                  className="h-11 w-full rounded-xl border border-white/10 bg-[#070b12] px-3.5 text-sm text-white focus:border-primary focus:outline-none disabled:opacity-60"
                />
              </div>
              <div>
                <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted">
                  <Building2 className="size-3.5 text-primary" />
                  Club / Organization / Company
                </label>
                <input
                  type="text"
                  disabled={!web3Unlocked}
                  value={form.organization ?? ""}
                  onChange={(e) => updateField("organization", e.target.value)}
                  placeholder="e.g. Inter Milan / Al-Wasl SC / Company"
                  className="h-11 w-full rounded-xl border border-white/10 bg-[#070b12] px-3.5 text-sm text-white focus:border-primary focus:outline-none disabled:opacity-60"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-muted">
                  Years of Experience
                </label>
                <input
                  type="text"
                  disabled={!web3Unlocked}
                  value={form.experienceYears ?? ""}
                  onChange={(e) => updateField("experienceYears", e.target.value)}
                  placeholder="e.g. 12 Years Professional"
                  className="h-11 w-full rounded-xl border border-white/10 bg-[#070b12] px-3.5 text-sm text-white focus:border-primary focus:outline-none disabled:opacity-60"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-muted">
                  Annual Income / Contract Tier
                </label>
                <select
                  disabled={!web3Unlocked}
                  value={form.annualIncome ?? ""}
                  onChange={(e) => updateField("annualIncome", e.target.value)}
                  className="h-11 w-full rounded-xl border border-white/10 bg-[#070b12] px-3 text-sm text-white focus:border-primary focus:outline-none disabled:opacity-60"
                >
                  <option value="" className="bg-[#0b111c]">
                    Select Annual Income Tier...
                  </option>
                  {INCOME_TIERS.map((tier) => (
                    <option key={tier} value={tier} className="bg-[#0b111c]">
                      {tier}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>

          {/* ================================================================
              SECTION 2: PERSONAL & IDENTITY INFORMATION (EMAIL + EMPTY FIELDS)
             ================================================================ */}
          <section className="rounded-3xl border border-white/10 bg-[#0b111c] p-5 shadow-xl">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex size-9 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-primary">
                  <User className="size-4" />
                </div>
                <div>
                  <h2 className="font-display text-sm font-bold text-white">
                    Personal & Identity Details
                  </h2>
                  <p className="text-[11px] text-muted">
                    {web3Unlocked
                      ? "Web3 QR Bridge Active — Edit your email and fill in any empty fields below."
                      : "Locked — Connect Phone to Computer via Web3 QR Code above to edit these fields."}
                  </p>
                </div>
              </div>

              {!web3Unlocked ? (
                <button
                  type="button"
                  onClick={() => openWeb3QrBridge("show_qr")}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-3 py-1.5 font-display text-[11px] font-bold text-[#140d02] hover:bg-amber-300"
                >
                  <QrCode className="size-3.5" />
                  <span>Unlock with QR Code</span>
                </button>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-1 font-mono text-[10px] font-bold text-primary">
                  <Unlock className="size-3" />
                  Unlocked for Editing
                </span>
              )}
            </div>

            <div className="mt-4 grid gap-3.5 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-muted">First Name</label>
                <input
                  type="text"
                  disabled={!web3Unlocked}
                  value={form.firstName}
                  onChange={(e) => updateField("firstName", e.target.value)}
                  placeholder="First name"
                  className="h-11 w-full rounded-xl border border-white/10 bg-[#070b12] px-3.5 text-sm text-white focus:border-primary focus:outline-none disabled:opacity-60"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-muted">Last Name</label>
                <input
                  type="text"
                  disabled={!web3Unlocked}
                  value={form.lastName}
                  onChange={(e) => updateField("lastName", e.target.value)}
                  placeholder="Last name"
                  className="h-11 w-full rounded-xl border border-white/10 bg-[#070b12] px-3.5 text-sm text-white focus:border-primary focus:outline-none disabled:opacity-60"
                />
              </div>

              <div className="sm:col-span-2">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label className="flex items-center gap-1.5 text-xs font-medium text-muted">
                    <Mail className="size-3.5 text-primary" />
                    Email Address
                  </label>
                  {isGeneratedEmail ? (
                    <span className="rounded-full border border-amber-500/35 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] text-amber-300">
                      {web3Unlocked ? "Generated Email — Replace Now" : "Generated Email — Connect QR to Edit"}
                    </span>
                  ) : null}
                </div>
                <input
                  type="email"
                  disabled={!web3Unlocked}
                  value={form.email}
                  onChange={(e) => updateField("email", e.target.value)}
                  placeholder="Enter your personal or official email address"
                  className={cn(
                    "h-11 w-full rounded-xl border bg-[#070b12] px-3.5 text-sm text-white focus:border-primary focus:outline-none disabled:opacity-60",
                    isGeneratedEmail ? "border-amber-500/40" : "border-white/10",
                  )}
                />
              </div>

              <div>
                <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted">
                  <Calendar className="size-3.5 text-primary" />
                  Date of Birth
                </label>
                <input
                  type="text"
                  disabled={!web3Unlocked}
                  value={form.dateOfBirth ?? ""}
                  onChange={(e) => updateField("dateOfBirth", e.target.value)}
                  placeholder="YYYY-MM-DD"
                  className="h-11 w-full rounded-xl border border-white/10 bg-[#070b12] px-3.5 text-sm text-white focus:border-primary focus:outline-none disabled:opacity-60"
                />
              </div>

              <div>
                <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted">
                  <Globe className="size-3.5 text-primary" />
                  Nationality
                </label>
                <input
                  type="text"
                  disabled={!web3Unlocked}
                  value={form.nationality ?? ""}
                  onChange={(e) => updateField("nationality", e.target.value)}
                  placeholder="e.g. Portugal, Argentina, UAE, UK"
                  className="h-11 w-full rounded-xl border border-white/10 bg-[#070b12] px-3.5 text-sm text-white focus:border-primary focus:outline-none disabled:opacity-60"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-muted">
                  City / Place of Birth
                </label>
                <input
                  type="text"
                  disabled={!web3Unlocked}
                  value={form.city ?? ""}
                  onChange={(e) => updateField("city", e.target.value)}
                  placeholder="e.g. London, Dubai, Milan"
                  className="h-11 w-full rounded-xl border border-white/10 bg-[#070b12] px-3.5 text-sm text-white focus:border-primary focus:outline-none disabled:opacity-60"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-muted">
                  Country of Residence
                </label>
                <input
                  type="text"
                  disabled={!web3Unlocked}
                  value={form.country ?? ""}
                  onChange={(e) => updateField("country", e.target.value)}
                  placeholder="e.g. Italy, United Kingdom, UAE"
                  className="h-11 w-full rounded-xl border border-white/10 bg-[#070b12] px-3.5 text-sm text-white focus:border-primary focus:outline-none disabled:opacity-60"
                />
              </div>

              {!hasSubmittedKyc ? (
                <>
                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <label className="flex items-center gap-1.5 text-xs font-medium text-muted">
                        <Phone className="size-3.5 text-primary" />
                        Phone / Mobile Number
                      </label>
                      {!form.phone ? (
                        <span className="font-mono text-[10px] text-amber-300">Empty</span>
                      ) : null}
                    </div>
                    <input
                      type="tel"
                      disabled={!web3Unlocked}
                      value={form.phone}
                      onChange={(e) => updateField("phone", e.target.value)}
                      placeholder="+1 ... / +44 ... / +971 ..."
                      className="h-11 w-full rounded-xl border border-white/10 bg-[#070b12] px-3.5 text-sm text-white focus:border-primary focus:outline-none disabled:opacity-60"
                    />
                  </div>

                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <label className="flex items-center gap-1.5 text-xs font-medium text-muted">
                        <IdCard className="size-3.5 text-primary" />
                        National ID / Passport No.
                      </label>
                      {!form.nationalId ? (
                        <span className="font-mono text-[10px] text-amber-300">Empty</span>
                      ) : null}
                    </div>
                    <input
                      type="text"
                      disabled={!web3Unlocked}
                      value={form.nationalId}
                      onChange={(e) => updateField("nationalId", e.target.value)}
                      placeholder="Passport or National ID number"
                      className="h-11 w-full rounded-xl border border-white/10 bg-[#070b12] px-3.5 font-mono text-sm text-white focus:border-primary focus:outline-none disabled:opacity-60"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <div className="mb-1.5 flex items-center justify-between">
                      <label className="flex items-center gap-1.5 text-xs font-medium text-muted">
                        <MapPin className="size-3.5 text-primary" />
                        Full Residential Address
                      </label>
                      {!form.address ? (
                        <span className="font-mono text-[10px] text-amber-300">Empty</span>
                      ) : null}
                    </div>
                    <input
                      type="text"
                      disabled={!web3Unlocked}
                      value={form.address}
                      onChange={(e) => updateField("address", e.target.value)}
                      placeholder="Street address, building, apartment, city, country"
                      className="h-11 w-full rounded-xl border border-white/10 bg-[#070b12] px-3.5 text-sm text-white focus:border-primary focus:outline-none disabled:opacity-60"
                    />
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-muted">
                      Postal / ZIP Code
                    </label>
                    <input
                      type="text"
                      disabled={!web3Unlocked}
                      value={form.postalCode ?? ""}
                      onChange={(e) => updateField("postalCode", e.target.value)}
                      placeholder="Postal code"
                      className="h-11 w-full rounded-xl border border-white/10 bg-[#070b12] px-3.5 font-mono text-sm text-white focus:border-primary focus:outline-none disabled:opacity-60"
                    />
                  </div>
                </>
              ) : null}

              <div className="sm:col-span-2">
                <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted">
                  <FileText className="size-3.5 text-primary" />
                  Professional Bio / Verification Notes
                </label>
                <textarea
                  rows={2}
                  disabled={!web3Unlocked}
                  value={form.bio ?? ""}
                  onChange={(e) => updateField("bio", e.target.value)}
                  placeholder="Optional notes, biography, or hardware vault holder declaration..."
                  className="w-full rounded-xl border border-white/10 bg-[#070b12] p-3 text-sm text-white focus:border-primary focus:outline-none disabled:opacity-60"
                />
              </div>
            </div>
          </section>

          {/* ================================================================
              SECTION 3: 4-ANGLE FRONT CAMERA BIOMETRIC FACE VERIFICATION
              (Hidden once identity & KYC verification has been submitted)
             ================================================================ */}
          {!hasSubmittedKyc ? (
            <section className="rounded-3xl border border-emerald-500/30 bg-gradient-to-br from-[#0c1822] via-[#0a111a] to-[#070b12] p-5 shadow-xl">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5">
                  <div className="flex size-10 items-center justify-center rounded-2xl border border-emerald-500/35 bg-emerald-500/15 text-primary">
                    <Camera className="size-5" />
                  </div>
                  <div>
                    <h2 className="font-display text-sm font-bold text-white">
                      Front Camera 4-Angle Face Verification
                    </h2>
                    <p className="text-[11px] text-muted">
                      Required upon saving: Left · Right · Up · Down inside the oval frame
                    </p>
                  </div>
                </div>

                <span className="inline-flex items-center gap-1 rounded-full border border-sky-400/35 bg-sky-500/15 px-2.5 py-1 font-mono text-[10px] font-bold text-sky-300">
                  4 Angles Required
                </span>
              </div>

              <div className="mt-3.5 grid grid-cols-4 gap-2 text-center">
                {[
                  { label: "1. Left", sub: "Turn Left ←" },
                  { label: "2. Right", sub: "Turn Right →" },
                  { label: "3. Up", sub: "Tilt Up ↑" },
                  { label: "4. Down", sub: "Tilt Down ↓" },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="rounded-xl border border-white/10 bg-[#070b12] py-2 px-1 text-white/85"
                  >
                    <p className="font-mono text-[10px] font-bold">{item.label}</p>
                    <p className="mt-0.5 text-[9px] text-muted">{item.sub}</p>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          <button
            type="submit"
            disabled={savingProfile}
            className="flex h-13 w-full items-center justify-center gap-2 rounded-2xl bg-primary font-display text-sm font-bold text-[#04120a] shadow-lg shadow-emerald-500/20 transition-all hover:brightness-110 disabled:opacity-50"
          >
            {savingProfile ? (
              <Loader2 className="size-4 animate-spin" />
            ) : hasSubmittedKyc ? (
              <CheckCircle2 className="size-4" />
            ) : (
              <Camera className="size-4" />
            )}
            <span>
              {savingProfile
                ? "Saving Profile to Server…"
                : hasSubmittedKyc
                  ? "Save Profile Changes to Hardware Vault"
                  : "Save Profile & Start 4-Angle Face Verification"}
            </span>
          </button>
        </form>
        </>
        )}

        <FaceLivenessModal
          open={showFaceModal}
          saving={savingProfile}
          onClose={() => setShowFaceModal(false)}
          onCompleteAndSubmit={handleCompleteFaceAndSaveToServer}
        />
      </div>
    </WalletShell>
  );
}
export { WalletProfileScreen as default };
