export interface IntegrationDefinition {
  name: string;
  purpose: string;
  source: string;
  licenseOrTerms: string;
  launchUse: string;
}

import type { IntegrationStatus, WorkforceResource } from "@/types/domain";
import { demoResources } from "@/data/demo";
import type { ProviderProvenance } from "@/types/domain";

export interface LaborMarketProvider { getOccupationSnapshot(occupation: string, location: string): Promise<{ source: string; wageMedian: number; outlook: string; provenance: ProviderProvenance } | null>; }
export interface WorkforceResourceProvider { searchResources(location: string): Promise<WorkforceResource[]>; }
export interface GeocodingProvider { geocode(location: string): Promise<{ latitude: number; longitude: number; provenance: ProviderProvenance } | null>; }

const supportsDemoResourceLocation = (location: string) => {
  const normalized = location.trim().toLowerCase();
  return normalized === "chicago" || normalized === "chicago, il" || normalized === "illinois";
};

const supportsDemoGeocodingLocation = (location: string) => {
  const normalized = location.trim().toLowerCase();
  return normalized === "chicago" || normalized === "chicago, il";
};

export function getIntegrationStatuses(env: Record<string, string | undefined> = process.env): IntegrationStatus[] {
  const configuredValue = (value: string | undefined) => value?.trim() || undefined;
  const blsApiKey = configuredValue(env.BLS_API_KEY);
  const onetApiKey = configuredValue(env.ONET_API_KEY);
  const careerOneStopApiKey = configuredValue(env.CAREERONESTOP_API_KEY);
  const mapsProvider = configuredValue(env.MAPS_PROVIDER);
  return [
    { name: "BLS OEWS", configured: Boolean(blsApiKey), configurationStatus: blsApiKey ? "configured" : "missing", dataMode: "demo", source: "BLS OEWS", message: blsApiKey ? "Credentials are configured; this MVP endpoint still serves demo data." : "Uses public wage data; demo mode is safe when credentials are absent." },
    { name: "O*NET", configured: Boolean(onetApiKey), configurationStatus: onetApiKey ? "configured" : "missing", dataMode: "demo", source: "O*NET Web Services", message: onetApiKey ? "Credentials are configured; this MVP endpoint still serves demo data." : "Skill and occupation enrichment is stubbed until runtime configuration is supplied." },
    { name: "CareerOneStop", configured: Boolean(careerOneStopApiKey), configurationStatus: careerOneStopApiKey ? "configured" : "missing", dataMode: "demo", source: "CareerOneStop", message: careerOneStopApiKey ? "Credentials are configured; this MVP endpoint still serves demo data." : "Resource and training search returns demo data without an API key." },
    { name: "Maps", configured: Boolean(mapsProvider), configurationStatus: mapsProvider ? "configured" : "missing", dataMode: "demo", source: mapsProvider ? "Maps provider" : "OpenStreetMap-compatible boundary", message: mapsProvider ? "A provider is configured; this MVP endpoint still serves demo data." : "No paid map provider is required for the MVP." },
  ];
}

export function createDemoLaborMarketProvider(): LaborMarketProvider {
  return { async getOccupationSnapshot(occupation, location) {
    const supportedOccupation = ["support", "it support specialist", "help desk analyst"].includes(occupation.trim().toLowerCase());
    return supportedOccupation && supportsDemoResourceLocation(location)
      ? { source: `demo BLS/O*NET snapshot for ${occupation} in ${location}`, wageMedian: 62000, outlook: "Review live source before making a decision", provenance: { provider: "BLS/O*NET demo", dataMode: "demo", retrievedAt: "2026-09-04T00:00:00Z", sourceContext: `Demo snapshot for ${location}` } }
      : null;
  } };
}

export function createDemoWorkforceResourceProvider(): WorkforceResourceProvider {
  return { async searchResources(location) {
    const normalized = location.trim().toLowerCase();
    if (!supportsDemoResourceLocation(location)) return [];
    if (normalized === "illinois") return demoResources.filter((resource) => resource.location.trim().toLowerCase() === "illinois");
    return demoResources;
  } };
}

export function createDemoGeocodingProvider(): GeocodingProvider {
  return { async geocode(location) { return supportsDemoGeocodingLocation(location) ? { latitude: 41.8781, longitude: -87.6298, provenance: { provider: "Maps demo", dataMode: "demo", retrievedAt: "2026-09-04T00:00:00Z", sourceContext: `Demo coordinates for ${location}` } } : null; } };
}

export const integrationCatalog: IntegrationDefinition[] = [
  {
    name: "BLS OEWS API",
    purpose: "Occupation wage and employment data by national, state, metro, and nonmetro areas.",
    source: "https://api.bls.gov/oes/",
    licenseOrTerms: "Public government data, but API terms and attribution should be reviewed.",
    launchUse: "Power salary range and regional demand widgets.",
  },
  {
    name: "O*NET Web Services",
    purpose: "Skills, tasks, technology skills, occupations, and job zones.",
    source: "https://services.onetcenter.org/reference/online/occupation",
    licenseOrTerms: "Requires review of O*NET terms and attribution requirements.",
    launchUse: "Normalize skills and connect resumes to occupation models.",
  },
  {
    name: "CareerOneStop",
    purpose: "American Job Centers, WIOA training, and occupation labor-market information.",
    source: "https://www.careeronestop.org/Developers/WebAPI/",
    licenseOrTerms: "API access and usage terms require account and review.",
    launchUse: "Map local workforce resources and training options.",
  },
  {
    name: "PostGIS",
    purpose: "Geospatial storage and radius search.",
    source: "https://postgis.net/",
    licenseOrTerms: "GPL-compatible open-source extension in the PostgreSQL ecosystem; review deployment obligations.",
    launchUse: "Find jobs, events, workforce centers, and training near a candidate.",
  },
  {
    name: "pgvector",
    purpose: "Vector similarity search inside PostgreSQL.",
    source: "https://github.com/pgvector/pgvector",
    licenseOrTerms: "PostgreSQL-style permissive license.",
    launchUse: "Resume-to-job semantic matching.",
  },
  {
    name: "Apache Tika",
    purpose: "Text extraction from resumes and documents.",
    source: "https://tika.apache.org/",
    licenseOrTerms: "Apache 2.0.",
    launchUse: "Extract resume text before skill parsing.",
  },
  {
    name: "Stripe",
    purpose: "Payments, invoices, and payment plans.",
    source: "https://stripe.com/",
    licenseOrTerms: "Commercial API terms.",
    launchUse: "Collect candidate service payments and employer placement invoices.",
  },
];
