import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export interface OccupationFieldSpec {
  key: string;
  label: string;
  placeholder: string;
}

export interface OccupationDefinition {
  id: string;
  title: string;
  badge: string;
  apiReady: boolean;
  apiProviderLabel: string;
  description: string;
  fields: OccupationFieldSpec[];
}

/**
 * Full Occupation Directory for FEITIAN LEDGER User Profile (Sorted Alphabetically A–Z).
 */
export const OCCUPATIONS: OccupationDefinition[] = [
  {
    id: "architect",
    title: "Architect / Civil & Urban Engineer",
    badge: "Engineering Board API Slot",
    apiReady: false,
    apiProviderLabel: "Architectural & Civil Engineering Registry API",
    description: "Architectural license, studio or construction firm, and project specialization.",
    fields: [
      { key: "engineeringLicense", label: "Architecture / Civil License No.", placeholder: "e.g. ARC-558291" },
      { key: "studio", label: "Architecture Studio / Firm", placeholder: "e.g. Foster + Partners / Design Studio" },
      { key: "projectType", label: "Specialization", placeholder: "e.g. Commercial Towers, Urban Masterplanning" },
    ],
  },
  {
    id: "artist",
    title: "Artist / Media, Cinema & Music",
    badge: "IMDb / ISNI API Slot",
    apiReady: false,
    apiProviderLabel: "IMDb / ISNI / Creator Registry API",
    description: "Artistic discipline, agency or label, and public credit / profile link.",
    fields: [
      { key: "discipline", label: "Artistic Discipline", placeholder: "e.g. Film Director, Actor, Musician, Visual Artist" },
      { key: "agencyOrLabel", label: "Agency / Studio / Label", placeholder: "e.g. CAA, Universal, Independent Studio" },
      { key: "creditUrl", label: "IMDb / Official Portfolio URL", placeholder: "e.g. imdb.com/name/nm..." },
    ],
  },
  {
    id: "lawyer",
    title: "Attorney / Legal Counsel",
    badge: "Bar Registry API Slot",
    apiReady: false,
    apiProviderLabel: "Bar Association Verification API",
    description: "Bar association membership, practice area, law firm, and jurisdiction.",
    fields: [
      { key: "barNumber", label: "Bar Association License No.", placeholder: "e.g. BAR-449102" },
      { key: "jurisdiction", label: "Jurisdiction / Country", placeholder: "e.g. International / UK / US / UAE" },
      { key: "practiceArea", label: "Primary Practice Area", placeholder: "e.g. Corporate Law, Financial Regulation, Arbitration" },
      { key: "lawFirm", label: "Law Firm / Chambers", placeholder: "e.g. Baker McKenzie / Independent Counsel" },
    ],
  },
  {
    id: "pilot",
    title: "Commercial Pilot / Aviation Officer",
    badge: "ICAO / FAA API Slot",
    apiReady: false,
    apiProviderLabel: "FAA / ICAO Airmen Registry API",
    description: "Pilot license number, aircraft type rating, airline, and flight hours.",
    fields: [
      { key: "pilotLicense", label: "ATPL / FAA / ICAO License No.", placeholder: "e.g. ATPL-392019" },
      { key: "airline", label: "Airline / Operator", placeholder: "e.g. Emirates, Qatar Airways, Lufthansa" },
      { key: "typeRating", label: "Aircraft Type Rating", placeholder: "e.g. Boeing 777 / Airbus A350" },
      { key: "flightHours", label: "Total Flight Hours", placeholder: "e.g. 8,500 hrs" },
    ],
  },
  {
    id: "government",
    title: "Diplomat / Public & Civil Service",
    badge: "Official Credential Slot",
    apiReady: false,
    apiProviderLabel: "Civil Service Directory API",
    description: "Ministry, department, diplomatic or civil rank, and official assignment.",
    fields: [
      { key: "ministry", label: "Ministry / Institution", placeholder: "e.g. Ministry of Foreign Affairs / Central Bank" },
      { key: "officialRank", label: "Official Position / Rank", placeholder: "e.g. Senior Advisor / Envoy" },
      { key: "departmentCode", label: "Department / Credential ID", placeholder: "e.g. GOV-20491" },
    ],
  },
  {
    id: "finance",
    title: "Financial Analyst / Quantitative Trader",
    badge: "FINRA / CFA API Slot",
    apiReady: false,
    apiProviderLabel: "Financial Authority / CFA Registry API",
    description: "Institutional trading desk, asset classes, regulatory license, and fund affiliation.",
    fields: [
      { key: "institution", label: "Fund / Financial Institution", placeholder: "e.g. Citadel, BlackRock, Private Family Office" },
      { key: "licenseId", label: "CFA / FINRA / Regulatory ID", placeholder: "e.g. CRD-782910" },
      { key: "assetFocus", label: "Primary Asset Classes", placeholder: "e.g. Digital Assets, FX, Derivatives, Equities" },
      { key: "aumTier", label: "Portfolio / Trading Volume Tier", placeholder: "e.g. Institutional ($10M+)" },
    ],
  },
  {
    id: "executive",
    title: "Founder / C-Level Executive / Business Owner",
    badge: "Corporate Registry API Slot",
    apiReady: false,
    apiProviderLabel: "OpenCorporates / Chamber of Commerce API",
    description: "Company ownership, corporate registration number, industry sector, and executive title.",
    fields: [
      { key: "companyName", label: "Company / Enterprise Name", placeholder: "e.g. Apex Holdings Ltd." },
      { key: "registrationNo", label: "Corporate Registration / Tax ID", placeholder: "e.g. REG-9948102" },
      { key: "industry", label: "Industry Sector", placeholder: "e.g. FinTech, Real Estate, International Trade" },
      { key: "executiveRole", label: "Executive Title", placeholder: "e.g. Founder & CEO / Managing Director" },
    ],
  },
  {
    id: "other",
    title: "Other Profession / Independent Specialist",
    badge: "Custom Occupation API Slot",
    apiReady: false,
    apiProviderLabel: "Custom External Occupation API",
    description: "Specify your custom profession, organization, and professional registration details.",
    fields: [
      { key: "customOccupation", label: "Occupation Title", placeholder: "Enter your profession or occupation" },
      { key: "organization", label: "Organization / Workplace", placeholder: "Enter company or workplace" },
      { key: "licenseOrId", label: "Professional ID / Registration", placeholder: "Optional license or member ID" },
    ],
  },
  {
    id: "doctor",
    title: "Physician / Medical Specialist",
    badge: "Medical Registry API Slot",
    apiReady: false,
    apiProviderLabel: "Medical Council / NPI Registry API",
    description: "Medical license, specialty, hospital affiliation, and board registration details.",
    fields: [
      { key: "specialty", label: "Medical Specialty", placeholder: "e.g. Cardiology, Neurosurgery, General Medicine" },
      { key: "licenseNumber", label: "Medical Council / NPI Number", placeholder: "e.g. MC-84920 / NPI-109384" },
      { key: "hospital", label: "Hospital / Clinic Affiliation", placeholder: "e.g. Johns Hopkins / Cleveland Clinic" },
      { key: "boardCertification", label: "Board Certification", placeholder: "e.g. Fellow of the Royal College" },
    ],
  },
  {
    id: "footballer",
    title: "Professional Footballer / Athlete",
    badge: "Professional Registry API",
    apiReady: true,
    apiProviderLabel: "Official Player Database",
    description: "Search your name to verify your club, position, market value, nationality, and player ID.",
    fields: [
      { key: "club", label: "Current Club / Team", placeholder: "e.g. Inter Milan / Al-Wasl / Real Madrid" },
      { key: "position", label: "Primary Position", placeholder: "e.g. Centre-Forward (CF)" },
      { key: "shirtNumber", label: "Squad / Shirt Number", placeholder: "e.g. #9" },
      { key: "marketValue", label: "Market Value", placeholder: "e.g. €10.00m" },
      { key: "contractExpires", label: "Contract Until", placeholder: "e.g. 2027-06-30" },
      { key: "transfermarktId", label: "Official Player ID", placeholder: "e.g. 307058" },
    ],
  },
  {
    id: "academic",
    title: "Professor / Scientific Researcher",
    badge: "ORCID / Scholar API Slot",
    apiReady: false,
    apiProviderLabel: "ORCID / Google Scholar API",
    description: "University, academic department, ORCID identifier, and research domain.",
    fields: [
      { key: "university", label: "University / Research Institute", placeholder: "e.g. MIT, Stanford, Oxford University" },
      { key: "department", label: "Department / Faculty", placeholder: "e.g. Computer Science, Physics, Economics" },
      { key: "orcid", label: "ORCID / Researcher ID", placeholder: "e.g. 0000-0002-1825-0097" },
    ],
  },
  {
    id: "engineer",
    title: "Software & Systems Engineer",
    badge: "Developer API Slot",
    apiReady: false,
    apiProviderLabel: "Engineering / GitHub / IEEE API",
    description: "Engineering discipline, technical specialization, organization, and registration.",
    fields: [
      { key: "specialization", label: "Engineering Specialization", placeholder: "e.g. Blockchain, AI/ML, Cloud Architecture" },
      { key: "company", label: "Company / Organization", placeholder: "e.g. Google, OpenAI, Independent" },
      { key: "roleLevel", label: "Seniority / Role", placeholder: "e.g. Principal Engineer / CTO" },
      { key: "handleOrId", label: "GitHub / Engineering License ID", placeholder: "e.g. github.com/username" },
    ],
  },
];

export function getOccupationDef(id?: string | null): OccupationDefinition {
  return OCCUPATIONS.find((o) => o.id === id) ?? OCCUPATIONS[0];
}

export const searchTransfermarktPlayers = createServerFn({ method: "POST" })
  .validator(z.object({ query: z.string().min(1).max(100) }))
  .handler(async ({ data }) => {
    const { searchTransfermarktServer } = await import("./occupation-server");
    return searchTransfermarktServer(data.query);
  });

export const getTransfermarktPlayerDetails = createServerFn({ method: "POST" })
  .validator(z.object({ playerId: z.string().min(1).max(40) }))
  .handler(async ({ data }) => {
    const { getTransfermarktPlayerDetailsServer } = await import("./occupation-server");
    return getTransfermarktPlayerDetailsServer(data.playerId);
  });
