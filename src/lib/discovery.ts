import type { CareerEvent, EventDiscoveryResult, GeoPoint, ResourceSearchRequest, ResourceSearchResult, ResourceType, WorkforceResource } from "@/types/domain";
import type { GeocodingProvider, WorkforceResourceProvider } from "@/lib/integrations";

const EARTH_RADIUS_MILES = 3958.8;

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
  providers: { geocoder: GeocodingProvider; resources: WorkforceResourceProvider },
): Promise<ResourceSearchResult> {
  const center = await providers.geocoder.geocode(request.location);
  if (!center) {
    return { request, center: null, resources: [], dataMode: "demo", source: "maps demo", message: "Location is not available in the configured demo geocoder." };
  }
  const candidates = await providers.resources.searchResources(request.location);
  const resources = filterByRadius(candidates, center, request.radiusMiles)
    .filter((resource) => !request.resourceTypes?.length || request.resourceTypes.includes(resource.type))
    .filter((resource) => !request.tag || resource.tags.some((tag) => tag.toLowerCase() === request.tag?.toLowerCase()));
  return {
    request, center, resources, dataMode: center.provenance.dataMode,
    source: `${center.provenance.provider} + resource provider`,
    message: resources.length ? "Resources are ordered by distance from the requested location." : "No resources matched the location and filters.",
  };
}

export async function discoverEventsNear(
  events: CareerEvent[], location: string, radiusMiles: number, geocoder: GeocodingProvider,
): Promise<EventDiscoveryResult> {
  const center = await geocoder.geocode(location);
  if (!center) return { location, radiusMiles, center: null, events: [], dataMode: "demo", source: "maps demo" };
  return { location, radiusMiles, center, events: filterByRadius(events, center, radiusMiles), dataMode: center.provenance.dataMode, source: center.provenance.provider };
}

export const supportedResourceTypes: ResourceType[] = ["american-job-center", "wioa-training", "apprenticeship", "community-college", "nonprofit", "recruiter", "event"];

export function resourceCoordinates(resources: WorkforceResource[]): GeoPoint[] {
  return resources.map(({ latitude, longitude }) => ({ latitude, longitude }));
}
