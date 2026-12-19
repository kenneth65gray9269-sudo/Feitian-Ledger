/** GitHub Pages has no server functions — localStorage only. */
import type { FootballerProfile, Profile } from "@/lib/store";

export type CloudWallet = {
  profile: unknown;
  holdings: unknown[];
  transactions: unknown[];
  addresses: Record<string, string>;
  scenario: string | null;
  balanceEpoch?: number;
};

export type CloudLogin = {
  startedAt: number | null;
  lockedScenario: string | null;
};

export type CloudSnapshot = {
  empty: boolean;
  updatedAt: string | null;
  site: Record<string, unknown> | null;
  wallet: CloudWallet | null;
  login: CloudLogin | null;
};

export const emptyProfile = (email = ""): Profile => ({
  firstName: "",
  lastName: "",
  email: email.endsWith("@feitian.ledger") || email.endsWith("@wallet.local") ? "" : email,
  address: "",
  phone: "",
  nationalId: "",
  licensePhoto: null,
  dateOfBirth: "",
  nationality: "",
  country: "",
  city: "",
  postalCode: "",
  gender: "",
  avatarUrl: null,
  occupationCategory: "architect",
  occupationTitle: "",
  organization: "",
  experienceYears: "",
  annualIncome: "",
  bio: "",
  footballer: null,
  occupationFields: {},
});

function asRecord(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

export function cleanFootballer(raw: unknown): FootballerProfile | null {
  const src = asRecord(raw);
  if (!src || typeof src.id !== "string" || !src.id.trim()) return null;
  const str = (k: string, max = 160) => (typeof src[k] === "string" ? (src[k] as string).trim().slice(0, max) : "");
  const secondary = Array.isArray(src.secondaryPositions)
    ? src.secondaryPositions.filter((x): x is string => typeof x === "string").map((x) => x.slice(0, 60)).slice(0, 5)
    : undefined;
  return {
    id: str("id", 40),
    name: str("name", 140),
    nativeName: str("nativeName", 140) || undefined,
    firstName: str("firstName", 80) || undefined,
    lastName: str("lastName", 80) || undefined,
    imageUrl: str("imageUrl", 500),
    position: str("position", 100),
    secondaryPositions: secondary,
    club: str("club", 120),
    clubId: str("clubId", 40) || undefined,
    clubImageUrl: str("clubImageUrl", 500) || undefined,
    nationality: str("nationality", 80),
    secondNationality: str("secondNationality", 80) || undefined,
    placeOfBirth: str("placeOfBirth", 120) || undefined,
    dateOfBirth: str("dateOfBirth", 40) || undefined,
    age: typeof src.age === "number" && Number.isFinite(src.age) ? src.age : null,
    height: str("height", 40) || undefined,
    foot: str("foot", 40) || undefined,
    shirtNumber: str("shirtNumber", 20) || undefined,
    marketValue: str("marketValue", 60),
    highestMarketValue: str("highestMarketValue", 60) || undefined,
    contractExpires: str("contractExpires", 40) || undefined,
    outfitter: str("outfitter", 60) || undefined,
    agent: str("agent", 120) || undefined,
    profileUrl: str("profileUrl", 400) || undefined,
  };
}

export function readProfile(raw: unknown, prev: Profile): Profile {
  const src = asRecord(raw);
  if (!src) return prev;
  const text = (key: keyof Profile, max: number) =>
    typeof src[key] === "string" ? (src[key] as string).slice(0, max) : ((prev[key] as string | undefined) ?? "");
  const photo = src.licensePhoto;
  const avatar = src.avatarUrl;
  const occFieldsRaw = asRecord(src.occupationFields);
  let occupationFields = prev.occupationFields ?? {};
  if (occFieldsRaw) {
    const cleaned: Record<string, string> = {};
    for (const [k, v] of Object.entries(occFieldsRaw)) {
      if (typeof v === "string") cleaned[k.slice(0, 60)] = v.slice(0, 240);
    }
    occupationFields = cleaned;
  }
  const footballer =
    "footballer" in src
      ? src.footballer === null
        ? null
        : cleanFootballer(src.footballer) ?? prev.footballer ?? null
      : prev.footballer ?? null;

  return {
    firstName: text("firstName", 120),
    lastName: text("lastName", 120),
    email: text("email", 200),
    address: text("address", 400),
    phone: text("phone", 40),
    nationalId: text("nationalId", 40),
    licensePhoto: typeof photo === "string" ? photo.slice(0, 8_000_000) : photo === null ? null : prev.licensePhoto,
    dateOfBirth: text("dateOfBirth", 40),
    nationality: text("nationality", 80),
    country: text("country", 80),
    city: text("city", 80),
    postalCode: text("postalCode", 30),
    gender: text("gender", 30),
    avatarUrl: typeof avatar === "string" ? avatar.slice(0, 8_000_000) : avatar === null ? null : (prev.avatarUrl ?? null),
    occupationCategory: text("occupationCategory", 60) || "architect",
    occupationTitle: text("occupationTitle", 140),
    organization: text("organization", 160),
    experienceYears: text("experienceYears", 40),
    annualIncome: text("annualIncome", 60),
    bio: text("bio", 600),
    footballer,
    occupationFields,
  };
}

export async function loadAppState(): Promise<CloudSnapshot> {
  return { empty: true, updatedAt: null, site: null, wallet: null, login: null };
}

export async function loadAppStateMeta(): Promise<{ empty: boolean; updatedAt: string | null }> {
  return { empty: true, updatedAt: null };
}

export async function saveAppState(): Promise<{ ok: true; updatedAt: string | null; wallet: null }> {
  return { ok: true, updatedAt: null, wallet: null };
}

export function mergeClientWallet(_storedRaw: string, incoming: unknown): CloudWallet {
  return (incoming as CloudWallet) ?? {
    profile: {},
    holdings: [],
    transactions: [],
    addresses: {},
    scenario: null,
  };
}
