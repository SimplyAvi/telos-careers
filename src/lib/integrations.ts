export interface IntegrationDefinition {
  name: string;
  purpose: string;
  source: string;
  licenseOrTerms: string;
  launchUse: string;
}

import type { AvailabilitySlot, IntegrationStatus, Invoice, PaymentCapability, PaymentProviderMode, PaymentReadiness, PaymentRecord, ProviderCredentialStatus, ProviderDataMode, ProviderReadiness, ProviderResponseMetadata, TrainingProgram, WorkforceResource } from "@/types/domain";
import { demoTrainingProgram } from "@/data/seed";
import { demoResources } from "@/data/demo";
import type { ProviderProvenance } from "@/types/domain";

export interface LaborMarketSnapshot { source: string; wageMedian: number; outlook: string; seriesId: string; provenance: ProviderProvenance; }
export interface LaborMarketProvider { getOccupationSnapshot(occupation: string, location: string): Promise<LaborMarketSnapshot | null>; }
export interface ProviderSearchFilters { keyword?: string; provider?: string; tag?: string; }
export interface WorkforceResourceProvider { searchResources(location: string, filters?: ProviderSearchFilters): Promise<WorkforceResource[]>; }
export interface GeocodingProvider { geocode(location: string): Promise<{ latitude: number; longitude: number; provenance: ProviderProvenance } | null>; }
export type BLSOEWSProvider = LaborMarketProvider;
export interface ONETProvider { getOccupationSkills(occupation: string): Promise<{ occupation: string; skills: string[]; provenance: ProviderProvenance } | null>; }
export type CareerOneStopProvider = WorkforceResourceProvider & { searchTraining(location: string, filters?: ProviderSearchFilters): Promise<TrainingProgram[]> };
export type MapsProvider = GeocodingProvider;
export interface PaymentProvider {
  createInvoice(invoice: Invoice): Promise<{ externalId: string; status: Invoice["status"]; provenance: ProviderProvenance }>;
  recordPayment(input: Pick<PaymentRecord, "invoiceId" | "amount" | "currency" | "recordedAt">): Promise<{ externalId: string; status: PaymentRecord["status"]; provenance: ProviderProvenance }>;
}
export interface SchedulingProvider { listAvailability(applicationId: string): Promise<{ applicationId: string; slots: AvailabilitySlot[]; provenance: ProviderProvenance }>; }

export interface IntegrationEnvironment {
  APP_BASE_URL?: string;
  AUTH_PROVIDER?: string;
  SESSION_SECRET?: string;
  AUTH_SESSION_SECRET?: string;
  TELOS_RUNTIME_MODE?: string;
  TELOS_ENABLE_LIVE_PROVIDERS?: string;
  TELOS_ENABLE_PAYMENTS?: string;
  TELOS_ENABLE_SCHEDULING?: string;
  TELOS_ENABLE_DOCUMENTS?: string;
  BLS_API_KEY?: string;
  BLS_API_URL?: string;
  BLS_SERIES_ID?: string;
  BLS_SERIES_OCCUPATION?: string;
  BLS_SERIES_LOCATION?: string;
  ONET_API_KEY?: string;
  ONET_API_URL?: string;
  CAREERONESTOP_API_KEY?: string;
  CAREERONESTOP_USER_ID?: string;
  CAREERONESTOP_API_URL?: string;
  MAPS_PROVIDER?: string;
  MAPS_API_KEY?: string;
  MAPS_API_URL?: string;
  PROVIDER_TIMEOUT_MS?: string;
  PAYMENTS_PROVIDER?: string;
  STRIPE_SECRET_KEY?: string;
  SCHEDULING_PROVIDER?: string;
  SCHEDULING_API_URL?: string;
  SCHEDULING_API_KEY?: string;
}

type ProviderEnvironment = Readonly<Record<string, string | undefined>>;
type FetchImplementation = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export class ProviderRequestError extends Error {
  constructor(public readonly code: "timeout" | "http" | "invalid-response" | "network", message: string) {
    super(message);
    this.name = "ProviderRequestError";
  }
}

const nowUtc = () => new Date().toISOString();
const configured = (value: string | undefined) => value?.trim() || undefined;
const liveProvidersEnabled = (environment: ProviderEnvironment): boolean => !["0", "false", "no", "off", "disabled"].includes(environment.TELOS_ENABLE_LIVE_PROVIDERS?.trim().toLowerCase() ?? "");
const providerTimeout = (environment: ProviderEnvironment) => {
  const value = Number(environment.PROVIDER_TIMEOUT_MS ?? 5_000);
  return Number.isFinite(value) && value >= 100 && value <= 30_000 ? value : 5_000;
};

function endpoint(value: string | undefined, redactQuery: boolean): string | undefined {
  const candidate = configured(value);
  if (!candidate) return undefined;
  try {
    const url = new URL(candidate);
    if (!["http:", "https:"].includes(url.protocol)) return undefined;
    url.username = "";
    url.password = "";
    if (redactQuery) url.search = "";
    url.hash = "";
    return url.toString();
  } catch {
    return undefined;
  }
}

const safeEndpoint = (value: string | undefined) => endpoint(value, true);
const requestEndpoint = (value: string | undefined) => endpoint(value, false);
const safeProviderLabel = (value: string | undefined, fallback: string) => {
  const candidate = configured(value);
  return candidate && !/[?&=]/.test(candidate) && !candidate.includes("://") ? candidate : fallback;
};

function responseMetadata(status: IntegrationStatus, dataMode: ProviderDataMode, fallbackReason?: string): ProviderResponseMetadata {
  return {
    provider: status.source,
    dataMode,
    readiness: status.readiness,
    credentialStatus: status.credentialStatus,
    retrievedAt: nowUtc(),
    ...(fallbackReason ? { fallbackReason } : {}),
  };
}

export interface ProviderSelection<T> {
  status: IntegrationStatus;
  active: T;
  fallback: T;
  live?: T;
}

export interface ProviderRegistry {
  statuses: IntegrationStatus[];
  bls: ProviderSelection<LaborMarketProvider>;
  onet: ProviderSelection<ONETProvider>;
  careerOneStop: ProviderSelection<CareerOneStopProvider>;
  maps: ProviderSelection<MapsProvider>;
}

export interface ProviderCallResult<T> {
  value: T;
  metadata: ProviderResponseMetadata;
}

export async function invokeProvider<T, R>(selection: ProviderSelection<T>, operation: (provider: T) => Promise<R>): Promise<ProviderCallResult<R>> {
  if (!selection.live || selection.status.readiness !== "ready") {
    return {
      value: await operation(selection.fallback),
      metadata: responseMetadata(selection.status, "demo", selection.status.fallbackReason),
    };
  }
  try {
    return { value: await operation(selection.live), metadata: responseMetadata(selection.status, "live") };
  } catch (error) {
    const normalized = normalizeProviderError(error);
    return {
      value: await operation(selection.fallback),
      metadata: responseMetadata(selection.status, "demo", normalized.message),
    };
  }
}

export function normalizeProviderError(error: unknown): ProviderRequestError {
  if (error instanceof ProviderRequestError) return error;
  return new ProviderRequestError("network", "Provider is temporarily unavailable; demo fallback is active.");
}

async function fetchProviderJson(endpoint: string, init: RequestInit, fetchImplementation: FetchImplementation, timeoutMs: number): Promise<unknown> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let response: Response;
    try {
      response = await fetchImplementation(endpoint, { ...init, signal: controller.signal });
    } catch {
      if (controller.signal.aborted) throw new ProviderRequestError("timeout", "Provider request timed out; demo fallback is active.");
      throw new ProviderRequestError("network", "Provider is temporarily unavailable; demo fallback is active.");
    }
    if (!response.ok) throw new ProviderRequestError("http", `Provider returned HTTP ${response.status}; demo fallback is active.`);
    try {
      return await response.json();
    } catch {
      throw new ProviderRequestError("invalid-response", "Provider returned an invalid response; demo fallback is active.");
    }
  } finally {
    clearTimeout(timeout);
  }
}

const apiHeaders = (apiKey: string | undefined, additional: Record<string, string> = {}) => ({
  Accept: "application/json",
  ...(apiKey ? { "X-API-Key": apiKey } : {}),
  ...additional,
});

interface BLSSeriesSelection { seriesId: string; occupation: string; location: string; }

export function createLiveBLSProvider(endpoint: string, apiKey: string | undefined, fetchImplementation: FetchImplementation = fetch, timeoutMs = 5_000, selection: BLSSeriesSelection = { seriesId: "", occupation: "", location: "" }): LaborMarketProvider {
  return { async getOccupationSnapshot(occupation, location) {
    const matchesRequest = selection.occupation.trim().toLowerCase() === occupation.trim().toLowerCase()
      && selection.location.trim().toLowerCase() === location.trim().toLowerCase();
    if (!selection.seriesId || !matchesRequest) throw new ProviderRequestError("invalid-response", "BLS has no configured series for this occupation and location; demo fallback is active.");
    const body = await fetchProviderJson(endpoint, {
      method: "POST",
      headers: apiHeaders(apiKey, { "Content-Type": "application/json" }),
      body: JSON.stringify({ seriesid: [selection.seriesId], startyear: String(new Date().getUTCFullYear() - 1), endyear: String(new Date().getUTCFullYear()) }),
    }, fetchImplementation, timeoutMs);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new ProviderRequestError("invalid-response", "BLS returned an incomplete response; demo fallback is active.");
    const response = body as { status?: unknown; Results?: { series?: unknown } };
    if (response.status !== "REQUEST_SUCCEEDED") throw new ProviderRequestError("http", "BLS rejected the timeseries request; demo fallback is active.");
    const series = response.Results && Array.isArray(response.Results.series) ? response.Results.series[0] : undefined;
    const data = series && typeof series === "object" && !Array.isArray(series) && Array.isArray((series as { data?: unknown }).data)
      ? (series as { data: unknown[] }).data[0] : undefined;
    const returnedSeriesId = series && typeof series === "object" && !Array.isArray(series) ? (series as { seriesID?: unknown }).seriesID : undefined;
    const value = data && typeof data === "object" && !Array.isArray(data) ? (data as { value?: unknown }).value : undefined;
    const wageMedian = typeof value === "string" ? Number(value) : NaN;
    if (returnedSeriesId !== selection.seriesId || !Number.isFinite(wageMedian) || wageMedian <= 0) throw new ProviderRequestError("invalid-response", "BLS returned an incomplete or invalid timeseries response; demo fallback is active.");
    return { source: "BLS OEWS", wageMedian, outlook: "Not provided by BLS timeseries", seriesId: selection.seriesId, provenance: { provider: "BLS OEWS", dataMode: "live", retrievedAt: nowUtc(), sourceContext: `BLS series ${selection.seriesId} for ${occupation} in ${location}` } };
  } };
}

const resourceTypes = new Set(["american-job-center", "nonprofit", "recruiter"]);
const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const publicUrl = (value: unknown): string | undefined => {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value);
    const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    const octets = hostname.split(".").map(Number);
    const ipv4 = octets.length === 4 && octets.every((octet) => Number.isInteger(octet) && octet >= 0 && octet <= 255);
    const privateIpv4 = ipv4 && (octets[0] === 0 || octets[0] === 10 || octets[0] === 127 || (octets[0] === 169 && octets[1] === 254)
      || (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) || (octets[0] === 192 && octets[1] === 168)
      || (octets[0] === 100 && octets[1] >= 64 && octets[1] <= 127) || (octets[0] === 198 && (octets[1] === 18 || octets[1] === 19))
      || octets[0] >= 224);
    const privateIpv6 = hostname === "::" || hostname === "::1" || hostname.startsWith("fe8") || hostname.startsWith("fe9")
      || hostname.startsWith("fea") || hostname.startsWith("feb") || hostname.startsWith("fc") || hostname.startsWith("fd")
      || hostname.startsWith("::ffff:127.") || hostname.startsWith("::ffff:10.") || hostname.startsWith("::ffff:192.168.");
    const privateDns = hostname === "localhost" || hostname.endsWith(".local") || hostname.endsWith(".internal") || hostname.endsWith(".lan") || hostname.endsWith(".home");
    const privateHost = privateIpv4 || privateIpv6 || privateDns;
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || privateHost) return undefined;
    url.search = "";
    url.hash = "";
    return url.toString();
  } catch {
    return undefined;
  }
};
const hasCoordinates = (value: Record<string, unknown>) => typeof value.latitude === "number" && Number.isFinite(value.latitude) && value.latitude >= -90 && value.latitude <= 90
  && typeof value.longitude === "number" && Number.isFinite(value.longitude) && value.longitude >= -180 && value.longitude <= 180;
const validResource = (value: unknown): value is WorkforceResource => isRecord(value)
  && typeof value.id === "string" && typeof value.name === "string" && typeof value.type === "string" && resourceTypes.has(value.type)
  && typeof value.location === "string" && hasCoordinates(value) && Array.isArray(value.tags) && value.tags.every((tag) => typeof tag === "string") && publicUrl(value.url) !== undefined;
const validTraining = (value: unknown): value is TrainingProgram => isRecord(value)
  && typeof value.id === "string" && typeof value.name === "string" && typeof value.provider === "string" && typeof value.credential === "string"
  && typeof value.duration === "string" && ["online", "in-person", "hybrid"].includes(value.mode as string) && typeof value.location === "string"
  && hasCoordinates(value) && Array.isArray(value.eligibilityTags) && value.eligibilityTags.every((tag) => typeof tag === "string")
  && Array.isArray(value.occupations) && value.occupations.every((occupation) => typeof occupation === "string") && Array.isArray(value.funding)
  && value.funding.every((item) => typeof item === "string") && publicUrl(value.url) !== undefined
  && (!("cost" in value) || (typeof value.cost === "number" && Number.isFinite(value.cost)));

const liveResource = (resource: WorkforceResource, location: string): WorkforceResource => ({
  id: resource.id,
  name: resource.name,
  type: resource.type,
  location: resource.location,
  latitude: resource.latitude,
  longitude: resource.longitude,
  tags: [...resource.tags],
  url: publicUrl(resource.url)!,
  provenance: { provider: "CareerOneStop", dataMode: "live", retrievedAt: nowUtc(), sourceContext: `Workforce resources near ${location}` },
});

const liveTraining = (program: TrainingProgram, location: string): TrainingProgram => ({
  id: program.id,
  name: program.name,
  provider: program.provider,
  credential: program.credential,
  duration: program.duration,
  ...(typeof program.cost === "number" ? { cost: program.cost } : {}),
  mode: program.mode,
  location: program.location,
  latitude: program.latitude,
  longitude: program.longitude,
  eligibilityTags: [...program.eligibilityTags],
  occupations: [...program.occupations],
  funding: [...program.funding],
  url: publicUrl(program.url)!,
  provenance: { provider: "CareerOneStop", dataMode: "live", retrievedAt: nowUtc(), sourceContext: `Training programs near ${location}` },
  dataMode: "live",
});

export function createLiveONETProvider(endpoint: string, apiKey: string, fetchImplementation: FetchImplementation = fetch, timeoutMs = 5_000): ONETProvider {
  return { async getOccupationSkills(occupation) {
    const url = new URL(endpoint);
    url.searchParams.set("occupation", occupation);
    const body = await fetchProviderJson(url.toString(), { headers: apiHeaders(apiKey) }, fetchImplementation, timeoutMs);
    if (!isRecord(body)) throw new ProviderRequestError("invalid-response", "O*NET returned an incomplete response; demo fallback is active.");
    const skills = Array.isArray(body.skills) && body.skills.every((skill) => typeof skill === "string") ? body.skills : null;
    if (!skills) throw new ProviderRequestError("invalid-response", "O*NET returned an incomplete response; demo fallback is active.");
    return { occupation: typeof body.occupation === "string" ? body.occupation : occupation, skills, provenance: { provider: "O*NET Web Services", dataMode: "live", retrievedAt: nowUtc(), sourceContext: `Occupation skills for ${occupation}` } };
  } };
}

export function createLiveCareerOneStopProvider(endpoint: string, apiKey: string, userId: string, fetchImplementation: FetchImplementation = fetch, timeoutMs = 5_000): CareerOneStopProvider {
  const request = async <T>(path: string, location: string, filters: ProviderSearchFilters = {}) => {
    const url = new URL(endpoint);
    url.pathname = `${url.pathname.replace(/\/$/, "")}/${path}`;
    url.searchParams.set("location", location);
    if (filters.keyword) url.searchParams.set("keyword", filters.keyword);
    if (filters.provider) url.searchParams.set("provider", filters.provider);
    if (filters.tag) url.searchParams.set("tag", filters.tag);
    return fetchProviderJson(url.toString(), { headers: apiHeaders(apiKey, { "X-User-ID": userId }) }, fetchImplementation, timeoutMs) as Promise<T>;
  };
  return {
    async searchResources(location, filters = {}) {
      const body = await request<unknown>("resources", location, filters);
      if (!Array.isArray(body)) throw new ProviderRequestError("invalid-response", "CareerOneStop returned an incomplete resource response; demo fallback is active.");
      if (!body.every(validResource)) throw new ProviderRequestError("invalid-response", "CareerOneStop returned an incomplete resource response; demo fallback is active.");
      return body.map((resource) => liveResource(resource, location));
    },
    async searchTraining(location, filters = {}) {
      const body = await request<unknown>("training", location, filters);
      if (!Array.isArray(body)) throw new ProviderRequestError("invalid-response", "CareerOneStop returned an incomplete training response; demo fallback is active.");
      if (!body.every(validTraining)) throw new ProviderRequestError("invalid-response", "CareerOneStop returned an incomplete training response; demo fallback is active.");
      return body.map((program) => liveTraining(program, location));
    },
  };
}

export function createLiveMapsProvider(provider: string, endpoint: string, apiKey: string | undefined, fetchImplementation: FetchImplementation = fetch, timeoutMs = 5_000): MapsProvider {
  return { async geocode(location) {
    const url = new URL(endpoint);
    url.searchParams.set("q", location);
    const body = await fetchProviderJson(url.toString(), { headers: apiHeaders(apiKey) }, fetchImplementation, timeoutMs);
    if (!isRecord(body)) throw new ProviderRequestError("invalid-response", "Map provider returned an incomplete response; demo fallback is active.");
    const latitude = typeof body.latitude === "number" ? body.latitude : NaN;
    const longitude = typeof body.longitude === "number" ? body.longitude : NaN;
    if (!hasCoordinates({ latitude, longitude })) throw new ProviderRequestError("invalid-response", "Map provider returned an incomplete response; demo fallback is active.");
    return { latitude, longitude, provenance: { provider, dataMode: "live", retrievedAt: nowUtc(), sourceContext: `Geocoded location ${location}` } };
  } };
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

function externalStatus({
  name,
  source,
  configured: isConfigured,
  endpointConfigured,
  credentialStatus,
  readiness,
  capabilities,
  readyMessage,
  missingMessage,
  fallbackReason,
  liveCapable = true,
}: {
  name: string;
  source: string;
  configured: boolean;
  endpointConfigured: boolean;
  credentialStatus: ProviderCredentialStatus;
  readiness: ProviderReadiness;
  capabilities: string[];
  readyMessage: string;
  missingMessage: string;
  fallbackReason: string;
  liveCapable?: boolean;
}): IntegrationStatus {
  return {
    name,
    configured: isConfigured,
    configurationStatus: isConfigured ? "configured" : "missing",
    credentialStatus,
    readiness,
    endpointConfigured,
    liveCapable,
    dataMode: readiness === "ready" ? "live" : "demo",
    source,
    capabilities,
    fallbackReason: readiness === "ready" ? undefined : fallbackReason,
    message: readiness === "ready" ? readyMessage : missingMessage,
  };
}

export function getIntegrationStatuses(env: ProviderEnvironment = process.env): IntegrationStatus[] {
  const blsKey = configured(env.BLS_API_KEY);
  const blsEndpoint = safeEndpoint(env.BLS_API_URL);
  const blsSeriesId = configured(env.BLS_SERIES_ID);
  const onetKey = configured(env.ONET_API_KEY);
  const onetEndpoint = safeEndpoint(env.ONET_API_URL);
  const careerOneStopKey = configured(env.CAREERONESTOP_API_KEY);
  const careerOneStopUser = configured(env.CAREERONESTOP_USER_ID);
  const careerOneStopEndpoint = safeEndpoint(env.CAREERONESTOP_API_URL);
  const mapsProvider = configured(env.MAPS_PROVIDER);
  const mapsKey = configured(env.MAPS_API_KEY);
  const mapsEndpoint = safeEndpoint(env.MAPS_API_URL);
  const paymentsProvider = configured(env.PAYMENTS_PROVIDER);
  const schedulingProvider = configured(env.SCHEDULING_PROVIDER);

  const statuses = [
    externalStatus({
      name: "BLS OEWS", source: "BLS OEWS", configured: Boolean(blsKey || blsEndpoint || blsSeriesId), endpointConfigured: Boolean(blsEndpoint),
      credentialStatus: blsKey ? "ready" : "not-required", readiness: blsEndpoint && blsSeriesId && configured(env.BLS_SERIES_OCCUPATION) && configured(env.BLS_SERIES_LOCATION) ? "ready" : "disabled",
      capabilities: ["regional wages", "occupation outlook"], readyMessage: "Live BLS requests are enabled; responses are labeled with live provenance.",
      missingMessage: blsKey ? "BLS credentials are present, but BLS_API_URL, BLS_SERIES_ID, BLS_SERIES_OCCUPATION, and BLS_SERIES_LOCATION are required; demo mode fallback is active." : "BLS uses safe demo data until the BLS endpoint and an occupation/location series mapping are supplied; demo mode is active.",
      fallbackReason: "BLS live endpoint is not enabled.",
    }),
    externalStatus({
      name: "O*NET", source: "O*NET Web Services", configured: Boolean(onetKey || onetEndpoint), endpointConfigured: Boolean(onetEndpoint),
      credentialStatus: onetKey ? "ready" : "missing", readiness: onetEndpoint && onetKey ? "ready" : "missing",
      capabilities: ["skill normalization", "occupation enrichment"], readyMessage: "O*NET credentials and endpoint are ready for live occupation enrichment.",
      missingMessage: onetKey ? "O*NET credentials are present, but ONET_API_URL is missing; demo fallback is active." : "O*NET occupation enrichment returns demo data until runtime credentials and endpoint are supplied.",
      fallbackReason: onetKey ? "O*NET live endpoint is not configured." : "O*NET credentials are missing.",
    }),
    externalStatus({
      name: "CareerOneStop", source: "CareerOneStop", configured: Boolean(careerOneStopKey || careerOneStopUser || careerOneStopEndpoint), endpointConfigured: Boolean(careerOneStopEndpoint),
      credentialStatus: careerOneStopKey && careerOneStopUser ? "ready" : "missing", readiness: careerOneStopEndpoint && careerOneStopKey && careerOneStopUser ? "ready" : "missing",
      capabilities: ["workforce centers", "training programs"], readyMessage: "CareerOneStop credentials and endpoint are ready for live resource and training search.",
      missingMessage: "CareerOneStop search returns explicitly labeled demo data until API key, user ID, and endpoint are supplied.",
      fallbackReason: "CareerOneStop credentials or live endpoint are missing.",
    }),
    externalStatus({
      name: "Maps", source: mapsProvider ? safeProviderLabel(mapsProvider, "Configured maps provider") : "OpenStreetMap-compatible boundary", configured: Boolean(mapsProvider || mapsKey || mapsEndpoint), endpointConfigured: Boolean(mapsEndpoint),
      credentialStatus: mapsKey ? "ready" : "not-required", readiness: mapsEndpoint && mapsProvider ? "ready" : mapsProvider || mapsKey ? "missing" : "disabled",
      capabilities: ["geocoding", "radius search"], readyMessage: "Map provider endpoint is ready for live geocoding.",
      missingMessage: mapsProvider || mapsKey ? "Map configuration is present, but MAPS_PROVIDER and MAPS_API_URL are both required; demo geocoding is active." : "No paid map provider is required; bounded demo geocoding is active.",
      fallbackReason: "Map provider endpoint is not configured.",
    }),
    externalStatus({
      name: "Payments", source: paymentsProvider ? "Payment provider" : "Provider-neutral billing boundary", configured: Boolean(paymentsProvider), endpointConfigured: false,
      credentialStatus: paymentsProvider ? "ready" : "missing", readiness: "disabled", capabilities: ["invoices", "payment plans"],
      readyMessage: "Payment provider configuration is recorded but no payment client is enabled in this phase.",
      missingMessage: paymentsProvider ? "Payment provider is configured, but the live client remains disabled; demo records are active." : "Invoices and payment plans remain demo records until a processor is approved.",
      fallbackReason: "Payment live client is not enabled in this phase.",
      liveCapable: false,
    }),
    externalStatus({
      name: "Scheduling", source: schedulingProvider ? "Scheduling provider" : "Provider-neutral scheduling boundary", configured: Boolean(schedulingProvider), endpointConfigured: false,
      credentialStatus: schedulingProvider ? "ready" : "missing", readiness: "disabled", capabilities: ["availability", "interview coordination"],
      readyMessage: "Scheduling provider configuration is recorded but no scheduling client is enabled in this phase.",
      missingMessage: schedulingProvider ? "Scheduling provider is configured, but the live client remains disabled; demo records are active." : "Interview records remain demo data until a scheduling provider is approved.",
      fallbackReason: "Scheduling live client is not enabled in this phase.",
      liveCapable: false,
    }),
  ];
  if (liveProvidersEnabled(env)) return statuses;
  return statuses.map((status) => status.liveCapable && status.readiness === "ready"
    ? { ...status, readiness: "disabled" as const, dataMode: "demo" as const, message: "Live provider calls are disabled by feature flag; demo fallback is active.", fallbackReason: "Live providers are disabled by TELOS_ENABLE_LIVE_PROVIDERS." }
    : status);
}

export function getPaymentCapability(environment: ProviderEnvironment = process.env): PaymentCapability {
  const status = getIntegrationStatuses(environment).find((item) => item.name === "Payments");
  const configured = Boolean(environment.PAYMENTS_PROVIDER?.trim());
  const readiness: PaymentReadiness = status?.readiness === "ready" ? "ready" : configured ? "disabled" : "not-configured";
  const mode: PaymentProviderMode = "demo";
  return {
    provider: status?.source ?? "Provider-neutral billing boundary",
    mode,
    readiness,
    dataMode: "demo",
    liveClientEnabled: false,
    demoOnly: true,
    fallbackReason: "No live payment client is enabled; demo payment state is not processor activity.",
  };
}

export function createProviderRegistry(environment: ProviderEnvironment = process.env, fetchImplementation: FetchImplementation = fetch): ProviderRegistry {
  const statuses = getIntegrationStatuses(environment);
  const allowLiveProviders = liveProvidersEnabled(environment);
  const status = (name: string) => statuses.find((item) => item.name === name)!;
  const timeoutMs = providerTimeout(environment);
  const demoBls = createDemoLaborMarketProvider();
  const demoONET = createDemoONETProvider();
  const demoCareerOneStop = createDemoCareerOneStopProvider();
  const demoMaps = createDemoGeocodingProvider();
  const blsEndpoint = requestEndpoint(environment.BLS_API_URL);
  const onetEndpoint = requestEndpoint(environment.ONET_API_URL);
  const careerOneStopEndpoint = requestEndpoint(environment.CAREERONESTOP_API_URL);
  const mapsEndpoint = requestEndpoint(environment.MAPS_API_URL);
  const blsLive = allowLiveProviders && status("BLS OEWS").readiness === "ready" && blsEndpoint && configured(environment.BLS_SERIES_ID) && configured(environment.BLS_SERIES_OCCUPATION) && configured(environment.BLS_SERIES_LOCATION)
    ? createLiveBLSProvider(blsEndpoint, configured(environment.BLS_API_KEY), fetchImplementation, timeoutMs, { seriesId: configured(environment.BLS_SERIES_ID)!, occupation: configured(environment.BLS_SERIES_OCCUPATION)!, location: configured(environment.BLS_SERIES_LOCATION)! }) : undefined;
  const onetLive = allowLiveProviders && status("O*NET").readiness === "ready" && onetEndpoint && configured(environment.ONET_API_KEY) ? createLiveONETProvider(onetEndpoint, configured(environment.ONET_API_KEY)!, fetchImplementation, timeoutMs) : undefined;
  const careerOneStopLive = allowLiveProviders && status("CareerOneStop").readiness === "ready" && careerOneStopEndpoint && configured(environment.CAREERONESTOP_API_KEY) && configured(environment.CAREERONESTOP_USER_ID)
    ? createLiveCareerOneStopProvider(careerOneStopEndpoint, configured(environment.CAREERONESTOP_API_KEY)!, configured(environment.CAREERONESTOP_USER_ID)!, fetchImplementation, timeoutMs) : undefined;
  const mapsLive = allowLiveProviders && status("Maps").readiness === "ready" && mapsEndpoint ? createLiveMapsProvider(safeProviderLabel(configured(environment.MAPS_PROVIDER), "Maps provider"), mapsEndpoint, configured(environment.MAPS_API_KEY), fetchImplementation, timeoutMs) : undefined;
  return {
    statuses,
    bls: { status: status("BLS OEWS"), active: blsLive ?? demoBls, fallback: demoBls, live: blsLive },
    onet: { status: status("O*NET"), active: onetLive ?? demoONET, fallback: demoONET, live: onetLive },
    careerOneStop: { status: status("CareerOneStop"), active: careerOneStopLive ?? demoCareerOneStop, fallback: demoCareerOneStop, live: careerOneStopLive },
    maps: { status: status("Maps"), active: mapsLive ?? demoMaps, fallback: demoMaps, live: mapsLive },
  };
}

export function createDemoLaborMarketProvider(): LaborMarketProvider {
  return { async getOccupationSnapshot(occupation, location) {
    const supportedOccupation = ["support", "it support specialist", "help desk analyst"].includes(occupation.trim().toLowerCase());
    return supportedOccupation && supportsDemoResourceLocation(location)
      ? { source: `demo BLS/O*NET snapshot for ${occupation} in ${location}`, wageMedian: 62000, outlook: "Review live source before making a decision", seriesId: "demo", provenance: { provider: "BLS/O*NET demo", dataMode: "demo", retrievedAt: "2026-09-04T00:00:00Z", sourceContext: `Demo snapshot for ${location}` } }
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
  return {
    async createInvoice(invoice) { return { externalId: `demo-${invoice.id}`, status: invoice.status, provenance: { provider: "Payments demo", dataMode: "demo", retrievedAt: "2026-09-04T00:00:00Z", sourceContext: `Demo invoice for ${invoice.placementId}` } }; },
    async recordPayment(input) { return { externalId: `demo-payment-${input.invoiceId}-${input.recordedAt}`, status: "succeeded", provenance: { provider: "Payments demo", dataMode: "demo", retrievedAt: "2026-09-04T00:00:00Z", sourceContext: `Demo payment recording for ${input.invoiceId}` } }; },
  };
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
