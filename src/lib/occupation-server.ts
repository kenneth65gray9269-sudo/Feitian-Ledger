import type { FootballerProfile } from "@/lib/store";

/**
 * ============================================================================
 * EXTENSIBLE OCCUPATION API REGISTRY
 * ============================================================================
 * Add or customize the external API endpoint & API key for any profession below.
 * "footballer" is pre-wired to the live Transfermarkt API out of the box.
 */
export interface OccupationApiConfig {
  occupationId: string;
  providerName: string;
  enabled: boolean;
  searchEndpoint: string;
  detailEndpoint?: string;
  apiKey?: string;
  headers?: Record<string, string>;
}

export const OCCUPATION_API_REGISTRY: Record<string, OccupationApiConfig> = {
  footballer: {
    occupationId: "footballer",
    providerName: "Transfermarkt Live API",
    enabled: true,
    searchEndpoint: "https://transfermarkt-api.fly.dev/players/search/{query}",
    detailEndpoint: "https://tmapi-alpha.transfermarkt.technology/player/{id}",
  },
  doctor: {
    occupationId: "doctor",
    providerName: "Medical Registry / NPI API",
    enabled: false,
    searchEndpoint: process.env.DOCTOR_API_URL || "",
    apiKey: process.env.DOCTOR_API_KEY || "",
  },
  engineer: {
    occupationId: "engineer",
    providerName: "Engineering / Developer Directory API",
    enabled: false,
    searchEndpoint: process.env.ENGINEER_API_URL || "",
    apiKey: process.env.ENGINEER_API_KEY || "",
  },
  lawyer: {
    occupationId: "lawyer",
    providerName: "Bar Association Registry API",
    enabled: false,
    searchEndpoint: process.env.LAWYER_API_URL || "",
    apiKey: process.env.LAWYER_API_KEY || "",
  },
  executive: {
    occupationId: "executive",
    providerName: "Corporate & Executive Registry API",
    enabled: false,
    searchEndpoint: process.env.EXECUTIVE_API_URL || "",
    apiKey: process.env.EXECUTIVE_API_KEY || "",
  },
  finance: {
    occupationId: "finance",
    providerName: "Financial / BrokerCheck API",
    enabled: false,
    searchEndpoint: process.env.FINANCE_API_URL || "",
    apiKey: process.env.FINANCE_API_KEY || "",
  },
  pilot: {
    occupationId: "pilot",
    providerName: "Aviation Airmen Registry API",
    enabled: false,
    searchEndpoint: process.env.PILOT_API_URL || "",
    apiKey: process.env.PILOT_API_KEY || "",
  },
  architect: {
    occupationId: "architect",
    providerName: "Architectural Board Registry API",
    enabled: false,
    searchEndpoint: process.env.ARCHITECT_API_URL || "",
    apiKey: process.env.ARCHITECT_API_KEY || "",
  },
  academic: {
    occupationId: "academic",
    providerName: "ORCID / Academic Scholar API",
    enabled: false,
    searchEndpoint: process.env.ACADEMIC_API_URL || "",
    apiKey: process.env.ACADEMIC_API_KEY || "",
  },
  artist: {
    occupationId: "artist",
    providerName: "Media & Creators Registry API",
    enabled: false,
    searchEndpoint: process.env.ARTIST_API_URL || "",
    apiKey: process.env.ARTIST_API_KEY || "",
  },
  government: {
    occupationId: "government",
    providerName: "Civil Service Verification API",
    enabled: false,
    searchEndpoint: process.env.GOVERNMENT_API_URL || "",
    apiKey: process.env.GOVERNMENT_API_KEY || "",
  },
};

function formatMarketValue(raw: unknown): string {
  const num = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(num) || num <= 0) return "—";
  if (num >= 1_000_000) {
    return `€${(num / 1_000_000).toFixed(2)}m`;
  }
  if (num >= 1_000) {
    return `€${Math.round(num / 1_000)}k`;
  }
  return `€${num}`;
}

function englishOnly(text?: string | null): string {
  if (!text) return "";
  if (/[^\u0000-\u024F]/.test(text)) return "";
  return text.trim();
}

function mapPositionShort(pos?: string | null): string {
  if (!pos) return "Footballer";
  const map: Record<string, string> = {
    GK: "Goalkeeper (GK)",
    CB: "Centre-Back (CB)",
    LB: "Left-Back (LB)",
    RB: "Right-Back (RB)",
    DM: "Defensive Midfield (DM)",
    CM: "Central Midfield (CM)",
    AM: "Attacking Midfield (AM)",
    LM: "Left Midfield (LM)",
    RM: "Right Midfield (RM)",
    LW: "Left Winger (LW)",
    RW: "Right Winger (RW)",
    SS: "Second Striker (SS)",
    CF: "Centre-Forward (CF)",
  };
  return map[pos.toUpperCase()] || pos;
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 6500): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "FeitianLedger/2.0 (Transfermarkt-Integration)",
        Accept: "application/json",
      },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

type TmSearchRow = {
  id: string;
  name: string;
  position?: string | null;
  club?: { id?: string; name?: string } | null;
  age?: number | null;
  nationalities?: string[];
  marketValue?: number | null;
};

type TmAlphaPlayerResponse = {
  success?: boolean;
  data?: {
    id?: string;
    name?: string;
    firstName?: string;
    lastName?: string;
    lifeDates?: {
      age?: number;
      dateOfBirth?: string;
    };
    birthPlaceDetails?: {
      placeOfBirth?: string;
    };
    nationalityDetails?: {
      passportName?: string;
    };
    attributes?: {
      height?: number;
      contractUntil?: string;
      preferredFoot?: { name?: string };
      outfitter?: { name?: string };
      position?: { name?: string; shortName?: string };
      firstSidePosition?: { name?: string };
      secondSidePosition?: { name?: string };
    };
    portraitUrl?: string;
    relativeUrl?: string;
  };
};

type TmFlyProfileResponse = {
  id?: string;
  url?: string;
  name?: string;
  nameInHomeCountry?: string | null;
  imageUrl?: string | null;
  dateOfBirth?: string | null;
  placeOfBirth?: { city?: string | null; country?: string | null } | null;
  age?: number | null;
  height?: number | null;
  citizenship?: string[];
  position?: { main?: string | null; other?: string[] } | null;
  foot?: string | null;
  shirtNumber?: string | null;
  club?: {
    id?: string | null;
    name?: string | null;
    contractExpires?: string | null;
  } | null;
  marketValue?: number | null;
  marketValueDetails?: {
    highest?: { value?: number | null } | null;
  } | null;
  agent?: { name?: string | null } | null;
  outfitter?: string | null;
};

async function resolveWikidataFootballers(query: string): Promise<{ tmIds: string[]; englishNames: string[] }> {
  const hasNonAscii = /[^\u0000-\u007f]/.test(query);
  const lang = hasNonAscii ? "fa" : "en";
  const searchUrl = `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(
    query,
  )}&language=${lang}&uselang=en&type=item&limit=8&format=json`;
  const searchRes = await fetchJsonWithTimeout<{ search?: { id: string; label?: string }[] }>(searchUrl, 4500);
  const ids = (searchRes?.search ?? []).map((x) => x.id).filter(Boolean);
  if (!ids.length) return { tmIds: [], englishNames: [] };

  const entUrl = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${ids.join(
    "|",
  )}&props=claims|labels&languages=en|fa&format=json`;
  const entRes = await fetchJsonWithTimeout<{
    entities?: Record<
      string,
      {
        labels?: { en?: { value?: string }; fa?: { value?: string } };
        claims?: {
          P2446?: { mainsnak?: { datavalue?: { value?: string } } }[];
        };
      }
    >;
  }>(entUrl, 4500);

  const tmIds: string[] = [];
  const englishNames: string[] = [];
  for (const id of ids) {
    const ent = entRes?.entities?.[id];
    const tmId = ent?.claims?.P2446?.[0]?.mainsnak?.datavalue?.value;
    const enLabel = ent?.labels?.en?.value;
    if (tmId && /^\d+$/.test(String(tmId))) {
      tmIds.push(String(tmId));
    }
    if (enLabel && !englishNames.includes(enLabel)) {
      englishNames.push(enLabel);
    }
  }
  return { tmIds, englishNames };
}

async function enrichWithAlphaApi(base: FootballerProfile): Promise<FootballerProfile> {
  const alpha = await fetchJsonWithTimeout<TmAlphaPlayerResponse>(
    `https://tmapi-alpha.transfermarkt.technology/player/${encodeURIComponent(base.id)}`,
    4500,
  );
  const d = alpha?.data;
  if (!d) return base;

  const secondary: string[] = [];
  if (d.attributes?.firstSidePosition?.name) secondary.push(d.attributes.firstSidePosition.name);
  if (d.attributes?.secondSidePosition?.name) secondary.push(d.attributes.secondSidePosition.name);

  const heightMeters = d.attributes?.height;
  const heightStr =
    typeof heightMeters === "number" && heightMeters > 0 ? `${Math.round(heightMeters * 100)} cm (${heightMeters.toFixed(2)}m)` : base.height;

  const posMain = d.attributes?.position?.name
    ? d.attributes.position.shortName
      ? `${d.attributes.position.name} (${d.attributes.position.shortName})`
      : d.attributes.position.name
    : base.position;

  const nameParts = (d.name || base.name).split(" ");
  const firstName = d.firstName || nameParts[0] || "";
  const lastName = d.lastName || nameParts.slice(1).join(" ") || "";

  return {
    ...base,
    name: d.name || base.name,
    firstName,
    lastName,
    nativeName: englishOnly(d.nationalityDetails?.passportName) || englishOnly(base.nativeName) || "",
    imageUrl: d.portraitUrl || base.imageUrl,
    position: posMain || base.position,
    secondaryPositions: secondary.length ? secondary : base.secondaryPositions,
    dateOfBirth: d.lifeDates?.dateOfBirth || base.dateOfBirth || "",
    age: typeof d.lifeDates?.age === "number" ? d.lifeDates.age : base.age,
    placeOfBirth: d.birthPlaceDetails?.placeOfBirth || base.placeOfBirth || "",
    height: heightStr || "",
    foot: d.attributes?.preferredFoot?.name || base.foot || "",
    outfitter: d.attributes?.outfitter?.name || base.outfitter || "",
    contractExpires:
      d.attributes?.contractUntil && d.attributes.contractUntil !== "0000-00-00"
        ? d.attributes.contractUntil
        : base.contractExpires || "",
    profileUrl: d.relativeUrl
      ? `https://www.transfermarkt.com${d.relativeUrl}`
      : base.profileUrl || `https://www.transfermarkt.com/profil/spieler/${base.id}`,
  };
}

export async function searchTransfermarktServer(rawQuery: string): Promise<{
  ok: true;
  query: string;
  players: FootballerProfile[];
}> {
  const clean = rawQuery.trim().slice(0, 80);
  if (clean.length < 2) {
    return { ok: true, query: clean, players: [] };
  }

  const hasNonAscii = /[^\u0000-\u007f]/.test(clean);
  let searchQuery = clean;
  let extraTmIds: string[] = [];

  if (hasNonAscii) {
    const wiki = await resolveWikidataFootballers(clean);
    extraTmIds = wiki.tmIds;
    if (wiki.englishNames[0]) {
      searchQuery = wiki.englishNames[0];
    }
  }

  const searchRes = await fetchJsonWithTimeout<{ results?: TmSearchRow[] }>(
    `https://transfermarkt-api.fly.dev/players/search/${encodeURIComponent(searchQuery)}`,
    6500,
  );

  const rawRows: TmSearchRow[] = Array.isArray(searchRes?.results) ? searchRes.results.slice(0, 12) : [];

  // If primary search returned nothing or user searched a specific name, also check Wikidata
  if (rawRows.length === 0 && !hasNonAscii) {
    const wiki = await resolveWikidataFootballers(clean);
    extraTmIds = wiki.tmIds;
  }

  const seen = new Set<string>();
  const baseCandidates: FootballerProfile[] = [];

  for (const row of rawRows) {
    if (!row?.id || seen.has(String(row.id))) continue;
    seen.add(String(row.id));
    const clubId = row.club?.id ? String(row.club.id) : "";
    const clubName = row.club?.name || "Without Club";
    const clubImageUrl =
      clubId && clubId !== "123" && clubId !== "515"
        ? `https://tmssl.akamaized.net/images/wappen/head/${clubId}.png`
        : "";
    const nat = Array.isArray(row.nationalities) && row.nationalities[0] ? row.nationalities[0] : "";
    const secondNat = Array.isArray(row.nationalities) && row.nationalities[1] ? row.nationalities[1] : "";
    const parts = (row.name || "").split(" ");
    baseCandidates.push({
      id: String(row.id),
      name: row.name || `Player #${row.id}`,
      firstName: parts[0] || "",
      lastName: parts.slice(1).join(" ") || "",
      imageUrl: "https://img.a.transfermarkt.technology/portrait/big/default.jpg",
      position: mapPositionShort(row.position),
      club: clubName,
      clubId,
      clubImageUrl,
      nationality: nat,
      secondNationality: secondNat || undefined,
      age: typeof row.age === "number" ? row.age : null,
      marketValue: formatMarketValue(row.marketValue),
      profileUrl: `https://www.transfermarkt.com/profil/spieler/${row.id}`,
    });
  }

  for (const tmId of extraTmIds) {
    if (seen.has(tmId)) continue;
    seen.add(tmId);
    baseCandidates.push({
      id: tmId,
      name: `Player #${tmId}`,
      imageUrl: "https://img.a.transfermarkt.technology/portrait/big/default.jpg",
      position: "Footballer",
      club: "Transfermarkt Verified",
      nationality: "",
      marketValue: "—",
      profileUrl: `https://www.transfermarkt.com/profil/spieler/${tmId}`,
    });
  }

  // Enrich the top 8 results in parallel via Transfermarkt's fast alpha player endpoint
  const toEnrich = baseCandidates.slice(0, 8);
  const rest = baseCandidates.slice(8);
  const enrichedTop = await Promise.all(toEnrich.map((candidate) => enrichWithAlphaApi(candidate)));

  return {
    ok: true,
    query: clean,
    players: [...enrichedTop, ...rest],
  };
}

export async function getTransfermarktPlayerDetailsServer(playerId: string): Promise<{
  ok: boolean;
  player: FootballerProfile | null;
}> {
  const cleanId = playerId.trim().replace(/[^\d]/g, "");
  if (!cleanId) return { ok: false, player: null };

  const [alphaBuilt, flyProfile] = await Promise.all([
    enrichWithAlphaApi({
      id: cleanId,
      name: "",
      imageUrl: "https://img.a.transfermarkt.technology/portrait/big/default.jpg",
      position: "Footballer",
      club: "",
      nationality: "",
      marketValue: "—",
    }),
    fetchJsonWithTimeout<TmFlyProfileResponse>(
      `https://transfermarkt-api.fly.dev/players/${encodeURIComponent(cleanId)}/profile`,
      6000,
    ),
  ]);

  if (!alphaBuilt.name && !flyProfile?.name) {
    return { ok: false, player: null };
  }

  const clubId = flyProfile?.club?.id || alphaBuilt.clubId || "";
  const clubImageUrl =
    clubId && clubId !== "123" && clubId !== "515"
      ? `https://tmssl.akamaized.net/images/wappen/head/${clubId}.png`
      : alphaBuilt.clubImageUrl || "";

  const name = alphaBuilt.name || flyProfile?.name || "";
  const parts = name.split(" ");

  const merged: FootballerProfile = {
    ...alphaBuilt,
    id: cleanId,
    name,
    firstName: alphaBuilt.firstName || parts[0] || "",
    lastName: alphaBuilt.lastName || parts.slice(1).join(" ") || "",
    nativeName: englishOnly(alphaBuilt.nativeName) || englishOnly(flyProfile?.nameInHomeCountry) || "",
    imageUrl: alphaBuilt.imageUrl || flyProfile?.imageUrl || "https://img.a.transfermarkt.technology/portrait/big/default.jpg",
    position: alphaBuilt.position || flyProfile?.position?.main || "Footballer",
    secondaryPositions:
      alphaBuilt.secondaryPositions?.length
        ? alphaBuilt.secondaryPositions
        : flyProfile?.position?.other ?? [],
    club: flyProfile?.club?.name || alphaBuilt.club || "Without Club",
    clubId,
    clubImageUrl,
    nationality:
      (Array.isArray(flyProfile?.citizenship) && flyProfile.citizenship[0]) ||
      alphaBuilt.nationality ||
      flyProfile?.placeOfBirth?.country ||
      "",
    secondNationality:
      (Array.isArray(flyProfile?.citizenship) && flyProfile.citizenship[1]) ||
      alphaBuilt.secondNationality ||
      undefined,
    placeOfBirth: alphaBuilt.placeOfBirth || flyProfile?.placeOfBirth?.city || "",
    dateOfBirth: alphaBuilt.dateOfBirth || flyProfile?.dateOfBirth || "",
    age: alphaBuilt.age ?? flyProfile?.age ?? null,
    height:
      alphaBuilt.height ||
      (typeof flyProfile?.height === "number" && flyProfile.height > 0 ? `${flyProfile.height} cm` : ""),
    foot: alphaBuilt.foot || flyProfile?.foot || "",
    shirtNumber: flyProfile?.shirtNumber || alphaBuilt.shirtNumber || "",
    marketValue:
      flyProfile?.marketValue != null ? formatMarketValue(flyProfile.marketValue) : alphaBuilt.marketValue || "—",
    highestMarketValue:
      flyProfile?.marketValueDetails?.highest?.value != null
        ? formatMarketValue(flyProfile.marketValueDetails.highest.value)
        : undefined,
    contractExpires: alphaBuilt.contractExpires || flyProfile?.club?.contractExpires || "",
    outfitter: alphaBuilt.outfitter || flyProfile?.outfitter || "",
    agent: flyProfile?.agent?.name || alphaBuilt.agent || "",
    profileUrl: flyProfile?.url || alphaBuilt.profileUrl || `https://www.transfermarkt.com/profil/spieler/${cleanId}`,
  };

  return { ok: true, player: merged };
}
