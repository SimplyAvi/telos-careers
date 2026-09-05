export interface IntegrationDefinition {
  name: string;
  purpose: string;
  source: string;
  licenseOrTerms: string;
  launchUse: string;
}

import type { AvailabilitySlot, IntegrationStatus, Invoice, TrainingProgram, WorkforceResource } from "@/types/domain";
import { demoTrainingProgram } from "@/data/seed";
import { demoResources } from "@/data/demo";
import type { ProviderProvenance } from "@/types/domain";

export interface LaborMarketProvider { getOccupationSnapshot(occupation: string, location: string): Promise<{ source: string; wageMedian: number; outlook: string; provenance: ProviderProvenance } | null>; }
export interface ProviderSearchFilters { keyword?: string; provider?: string; tag?: string; }
export interface WorkforceResourceProvider { searchResources(location: string, filters?: ProviderSearchFilters): Promise<WorkforceResource[]>; }
export interface GeocodingProvider { geocode(location: string): Promise<{ latitude: number; longitude: number; provenance: ProviderProvenance } | null>; }
export type BLSOEWSProvider = LaborMarketProvider;
export interface ONETProvider { getOccupationSkills(occupation: string): Promise<{ occupation: string; skills: string[]; provenance: ProviderProvenance } | null>; }
export type CareerOneStopProvider = WorkforceResourceProvider & { searchTraining(location: string, filters?: ProviderSearchFilters): Promise<TrainingProgram[]> };
export type MapsProvider = GeocodingProvider;
export interface PaymentProvider { createInvoice(invoice: Invoice): Promise<{ externalId: string; status: Invoice["status"]; provenance: ProviderProvenance }>; }
export interface SchedulingProvider { listAvailability(applicationId: string): Promise<{ applicationId: string; slots: AvailabilitySlot[]; provenance: ProviderProvenance }>; }

export interface IntegrationEnvironment {
  BLS_API_KEY?: string;
  ONET_API_KEY?: string;
  CAREERONESTOP_API_KEY?: string;
  MAPS_PROVIDER?: string;
  PAYMENTS_PROVIDER?: string;
  SCHEDULING_PROVIDER?: string;
}

const supportsDemoResourceLocation = (location: string) => {
  const normalized = location.trim().toLowerCase();
  return normalized === "chicago" || normalized === "chicago, il" || normalized === "60601" || normalized === "illinois";
};

const demoGeocodingLocations = new Map([
  ["chicago", { latitude: 41.8781, longitude: -87.6298 }],
  ["chicago, il", { latitude: 41.8781, longitude: -87.6298 }],
  ["60601", { latitude: 41.8864, longitude: -87.6186 }],
  ["illinois", { latitude: 40.6331, longitude: -89.3985 }],
]);

export function getIntegrationStatuses(env: Record<string, string | undefined> = process.env): IntegrationStatus[] {
  const configuredValue = (value: string | undefined) => value?.trim() || undefined;
  const blsApiKey = configuredValue(env.BLS_API_KEY);
  const onetApiKey = configuredValue(env.ONET_API_KEY);
  const careerOneStopApiKey = configuredValue(env.CAREERONESTOP_API_KEY);
  const mapsProvider = configuredValue(env.MAPS_PROVIDER);
  const paymentsProvider = configuredValue(env.PAYMENTS_PROVIDER);
  const schedulingProvider = configuredValue(env.SCHEDULING_PROVIDER);
  return [
    { name: "BLS OEWS", configured: Boolean(blsApiKey), configurationStatus: blsApiKey ? "configured" : "missing", dataMode: "demo", source: "BLS OEWS", capabilities: ["regional wages", "occupation outlook"], message: blsApiKey ? "Credentials are configured; this MVP endpoint still serves demo data." : "Uses public wage data; demo mode is safe when credentials are absent." },
    { name: "O*NET", configured: Boolean(onetApiKey), configurationStatus: onetApiKey ? "configured" : "missing", dataMode: "demo", source: "O*NET Web Services", capabilities: ["skill normalization", "occupation enrichment"], message: onetApiKey ? "Credentials are configured; this MVP endpoint still serves demo data." : "Skill and occupation enrichment is stubbed until runtime configuration is supplied." },
    { name: "CareerOneStop", configured: Boolean(careerOneStopApiKey), configurationStatus: careerOneStopApiKey ? "configured" : "missing", dataMode: "demo", source: "CareerOneStop", capabilities: ["workforce centers", "training programs"], message: careerOneStopApiKey ? "Credentials are configured; this MVP endpoint still serves demo data." : "Resource and training search returns demo data without an API key." },
    { name: "Maps", configured: Boolean(mapsProvider), configurationStatus: mapsProvider ? "configured" : "missing", dataMode: "demo", source: mapsProvider ? "Maps provider" : "OpenStreetMap-compatible boundary", capabilities: ["geocoding", "radius search"], message: mapsProvider ? "A provider is configured; this MVP endpoint still serves demo data." : "No paid map provider is required for the MVP." },
    { name: "Payments", configured: Boolean(paymentsProvider), configurationStatus: paymentsProvider ? "configured" : "missing", dataMode: "demo", source: paymentsProvider ? "Payment provider" : "Provider-neutral billing boundary", capabilities: ["invoices", "payment plans"], message: paymentsProvider ? "A provider is configured; this MVP endpoint still serves demo data." : "Invoices and payment plans remain demo records until a processor is approved." },
    { name: "Scheduling", configured: Boolean(schedulingProvider), configurationStatus: schedulingProvider ? "configured" : "missing", dataMode: "demo", source: schedulingProvider ? "Scheduling provider" : "Provider-neutral scheduling boundary", capabilities: ["availability", "interview coordination"], message: schedulingProvider ? "A provider is configured; this MVP endpoint still serves demo data." : "Interview records are demo data until a scheduling provider is approved." },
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
  return { async searchResources(location, filters = {}) {
    const normalized = location.trim().toLowerCase();
    if (!supportsDemoResourceLocation(location)) return [];
    const locationResults = normalized === "illinois"
      ? demoResources.filter((resource) => resource.location.trim().toLowerCase() === "illinois")
      : demoResources;
    const keyword = filters.keyword?.trim().toLowerCase();
    const provider = filters.provider?.trim().toLowerCase();
    const tag = filters.tag?.trim().toLowerCase();
    return locationResults.filter((resource) => {
      const searchable = [resource.name, resource.location, resource.type, ...resource.tags].join(" ").toLowerCase();
      return (!keyword || searchable.includes(keyword))
        && (!provider || resource.provenance.provider.toLowerCase().includes(provider))
        && (!tag || resource.tags.some((item) => item.toLowerCase() === tag));
    });
  } };
}

export function createDemoGeocodingProvider(): GeocodingProvider {
  return { async geocode(location) {
    const coordinates = demoGeocodingLocations.get(location.trim().toLowerCase());
    return coordinates ? { ...coordinates, provenance: { provider: "Maps demo", dataMode: "demo", retrievedAt: "2026-09-04T00:00:00Z", sourceContext: `Demo coordinates for ${location}` } } : null;
  } };
}

export function createDemoONETProvider(): ONETProvider {
  return { async getOccupationSkills(occupation) {
    if (!occupation.trim() || !["it support specialist", "help desk analyst", "support"].includes(occupation.trim().toLowerCase())) return null;
    return { occupation, skills: ["troubleshooting", "customer support", "ticketing", "communication"], provenance: { provider: "O*NET demo", dataMode: "demo", retrievedAt: "2026-09-04T00:00:00Z", sourceContext: `Demo occupation skills for ${occupation}` } };
  } };
}

export function createDemoCareerOneStopProvider(): CareerOneStopProvider {
  const resourceProvider = createDemoWorkforceResourceProvider();
  return { searchResources: resourceProvider.searchResources, async searchTraining(location, filters = {}) {
    if (!supportsDemoResourceLocation(location)) return [];
    const keyword = filters.keyword?.trim().toLowerCase();
    const provider = filters.provider?.trim().toLowerCase();
    const tag = filters.tag?.trim().toLowerCase();
    const searchable = [demoTrainingProgram.name, demoTrainingProgram.provider, demoTrainingProgram.credential, demoTrainingProgram.location, ...demoTrainingProgram.eligibilityTags, ...demoTrainingProgram.occupations, ...demoTrainingProgram.funding].join(" ").toLowerCase();
    return (!keyword || searchable.includes(keyword))
      && (!provider || demoTrainingProgram.provenance.provider.toLowerCase().includes(provider) || demoTrainingProgram.provider.toLowerCase().includes(provider))
      && (!tag || [...demoTrainingProgram.eligibilityTags, ...demoTrainingProgram.occupations].some((item) => item.toLowerCase() === tag))
      ? [demoTrainingProgram]
      : [];
  } };
}

export function createDemoPaymentProvider(): PaymentProvider {
  return { async createInvoice(invoice) { return { externalId: `demo-${invoice.id}`, status: invoice.status, provenance: { provider: "Payments demo", dataMode: "demo", retrievedAt: "2026-09-04T00:00:00Z", sourceContext: `Demo invoice for ${invoice.placementId}` } }; } };
}

export function createDemoSchedulingProvider(): SchedulingProvider {
  return { async listAvailability(applicationId) { return { applicationId, slots: [{ id: "slot-demo-1", startsAt: "2026-09-10T15:00:00Z", endsAt: "2026-09-10T15:30:00Z", timezone: "America/Chicago" }], provenance: { provider: "Scheduling demo", dataMode: "demo", retrievedAt: "2026-09-04T00:00:00Z", sourceContext: `Demo availability for ${applicationId}` } }; } };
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
  {
    name: "Scheduling provider boundary",
    purpose: "Interview availability and follow-up coordination without binding the MVP to a vendor.",
    source: "Provider-neutral interface",
    licenseOrTerms: "Vendor terms and data retention require review before connection.",
    launchUse: "Offer recruiter and employer interview slots from a controlled adapter.",
  },
];
