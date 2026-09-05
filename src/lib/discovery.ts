import type { CareerEvent, EventDiscoveryResult, GeoPoint, ResourceSearchRequest, ResourceSearchResult, ResourceType, TrainingProgram, WorkforceResource } from "@/types/domain";
import type { GeocodingProvider, ProviderSearchFilters, WorkforceResourceProvider } from "@/lib/integrations";

const EARTH_RADIUS_MILES = 3958.8;
export const DEMO_EVENT_SOURCE = "Telos Careers demo event calendar";

const toRadians = (degrees: number) => degrees * (Math.PI / 180);

export function distanceMiles(a: GeoPoint, b: GeoPoint): number {
  const latitudeDelta = toRadians(b.latitude - a.latitude);
  const longitudeDelta = toRadians(b.longitude - a.longitude);
  const haversine = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(toRadians(a.latitude)) * Math.cos(toRadians(b.latitude)) * Math.sin(longitudeDelta / 2) ** 2;
  return 2 * EARTH_RADIUS_MILES * Math.asin(Math.sqrt(haversine));
}

export function filterByRadius<T extends GeoPoint>(records: T[], center: GeoPoint, radiusMiles: number): T[] {
  return records
    .map((record) => ({ record, distance: distanceMiles(center, record) }))
    .filter(({ distance }) => distance <= radiusMiles)
    .sort((a, b) => a.distance - b.distance)
    .map(({ record }) => record);
}

export async function searchResourcesNear(
  request: ResourceSearchRequest,
  providers: { geocoder: GeocodingProvider; resources: WorkforceResourceProvider; training?: { searchTraining: (location: string, filters?: ProviderSearchFilters) => Promise<TrainingProgram[]> } },
): Promise<ResourceSearchResult> {
  const center = await providers.geocoder.geocode(request.location);
  if (!center) {
    return { request, center: null, resources: [], trainingPrograms: [], dataMode: "demo", source: "maps demo", message: "Location is not available in the configured demo geocoder." };
  }
  const filters: ProviderSearchFilters = { keyword: request.keyword, provider: request.provider, tag: request.tag };
  const category = request.category ?? "all";
  const candidates = category === "training" || category === "events" ? [] : await providers.resources.searchResources(request.location, filters);
  const resources = filterByRadius(candidates, center, request.radiusMiles)
    .filter((resource) => resource.type !== "event")
    .filter((resource) => !request.resourceTypes?.length || request.resourceTypes.includes(resource.type));
  const trainingCandidates = category !== "all" && category !== "training" || !providers.training ? [] : await providers.training.searchTraining(request.location, filters);
  const trainingTypes = new Set(["wioa-training", "apprenticeship", "community-college"]);
  const trainingPrograms = filterByRadius(trainingCandidates, center, request.radiusMiles)
    .filter(() => !request.resourceTypes?.length || request.resourceTypes.some((type) => trainingTypes.has(type)));
  const totalMatches = resources.length + trainingPrograms.length;
  return {
    request, center, resources, trainingPrograms, dataMode: center.provenance.dataMode,
    source: `${center.provenance.provider} + resource providers`,
    message: totalMatches ? "Results are ordered by distance from the requested location." : "No resources or training programs matched the location and filters.",
  };
}

export async function discoverEventsNear(
  events: CareerEvent[], location: string, radiusMiles: number, geocoder: GeocodingProvider, filters: Pick<ProviderSearchFilters, "keyword" | "provider"> = {},
): Promise<EventDiscoveryResult> {
  const center = await geocoder.geocode(location);
  if (!center) return { location, radiusMiles, center: null, events: [], dataMode: "demo", source: DEMO_EVENT_SOURCE };
  const keyword = filters.keyword?.trim().toLowerCase();
  const provider = filters.provider?.trim().toLowerCase();
  const filteredEvents = events.filter((event) => {
    const searchable = [event.name, event.host, event.location, ...event.tags].join(" ").toLowerCase();
    return (!keyword || searchable.includes(keyword)) && (!provider || event.host.toLowerCase().includes(provider) || DEMO_EVENT_SOURCE.toLowerCase().includes(provider));
  });
  return { location, radiusMiles, center, events: filterByRadius(filteredEvents, center, radiusMiles), dataMode: center.provenance.dataMode, source: DEMO_EVENT_SOURCE };
}

export const supportedResourceTypes: ResourceType[] = ["american-job-center", "wioa-training", "apprenticeship", "community-college", "nonprofit", "recruiter", "event"];

export function resourceCoordinates(resources: WorkforceResource[]): GeoPoint[] {
  return resources.map(({ latitude, longitude }) => ({ latitude, longitude }));
}
