"use client";

import { FormEvent, useEffect, useId, useState } from "react";
import { DEMO_EVENT_SOURCE, distanceMiles } from "@/lib/discovery";
import type { CareerEvent, ResourceSearchCategory, TrainingProgram, WorkforceResource } from "@/types/domain";

type Audience = "candidate" | "recruiter" | "admin";
type ResourceTypeFilter = "" | "american-job-center" | "wioa-training" | "apprenticeship" | "community-college" | "nonprofit" | "recruiter" | "event";

interface SearchResponse {
  request: { location: string; radiusMiles: number; category?: ResourceSearchCategory; keyword?: string; provider?: string };
  center: { latitude: number; longitude: number } | null;
  resources: WorkforceResource[];
  trainingPrograms: TrainingProgram[];
  events: CareerEvent[];
  dataMode: "demo" | "live";
  source: string;
  message: string;
}

interface ResourceSearchProps {
  audience: Audience;
  initialLocation: string;
  targetRoles?: string[];
}

const categories: Array<{ value: ResourceSearchCategory; label: string }> = [
  { value: "all", label: "All support" },
  { value: "resources", label: "Workforce resources" },
  { value: "training", label: "Training programs" },
  { value: "events", label: "Networking events" },
];

const resourceTypes: Array<{ value: ResourceTypeFilter; label: string }> = [
  { value: "", label: "Any resource type" },
  { value: "american-job-center", label: "American Job Center" },
  { value: "wioa-training", label: "WIOA training search" },
  { value: "apprenticeship", label: "Apprenticeship" },
  { value: "community-college", label: "Community college" },
  { value: "nonprofit", label: "Nonprofit support" },
  { value: "recruiter", label: "Recruiter support" },
  { value: "event", label: "Event resource" },
];

function labelize(value: string): string {
  return value.replaceAll("-", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function resultDistance(center: SearchResponse["center"], record: { latitude: number; longitude: number }): string {
  return center ? `${distanceMiles(center, record).toFixed(1)} mi` : "Distance unavailable";
}

function coordinateLabel(record: { latitude: number; longitude: number }): string {
  return `${record.latitude.toFixed(4)}, ${record.longitude.toFixed(4)}`;
}

function mapPosition(center: SearchResponse["center"], record: { latitude: number; longitude: number }, index: number): { left: string; top: string } {
  if (!center) return { left: `${25 + ((index * 29) % 55)}%`, top: `${24 + ((index * 41) % 52)}%` };
  const left = Math.max(14, Math.min(86, 50 + ((record.longitude - center.longitude) / 0.35) * 35));
  const top = Math.max(14, Math.min(86, 50 - ((record.latitude - center.latitude) / 0.25) * 35));
  return { left: `${left}%`, top: `${top}%` };
}

export function ResourceSearch({ audience, initialLocation, targetRoles = [] }: ResourceSearchProps) {
  const locationId = useId();
  const radiusId = useId();
  const categoryId = useId();
  const typeId = useId();
  const keywordId = useId();
  const providerId = useId();
  const [location, setLocation] = useState(initialLocation);
  const [radius, setRadius] = useState("25");
  const [category, setCategory] = useState<ResourceSearchCategory>("all");
  const [resourceType, setResourceType] = useState<ResourceTypeFilter>("");
  const [keyword, setKeyword] = useState("");
  const [provider, setProvider] = useState("");
  const [results, setResults] = useState<SearchResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function runSearch(next?: { location?: string; radius?: string; category?: ResourceSearchCategory; resourceType?: ResourceTypeFilter; keyword?: string; provider?: string }) {
    const searchLocation = next?.location ?? location;
    const searchRadius = next?.radius ?? radius;
    const searchCategory = next?.category ?? category;
    const searchResourceType = searchCategory === "training" || searchCategory === "events" ? "" : next?.resourceType ?? resourceType;
    const searchKeyword = next?.keyword ?? keyword;
    const searchProvider = next?.provider ?? provider;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({ location: searchLocation, radiusMiles: searchRadius, category: searchCategory });
    if (searchResourceType) params.set("type", searchResourceType);
    if (searchKeyword.trim()) params.set("keyword", searchKeyword.trim());
    if (searchProvider.trim()) params.set("provider", searchProvider.trim());
    try {
      const response = await fetch(`/api/resources-events?${params.toString()}`, { headers: { accept: "application/json" } });
      const body = await response.json() as SearchResponse & { error?: string; details?: string };
      if (!response.ok) throw new Error(body.details ? `${body.error}: ${body.details}` : body.error ?? "Resource search failed");
      setResults(body);
    } catch (searchError) {
      setResults(null);
      setError(searchError instanceof Error ? searchError.message : "Resource search failed. Try again.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void runSearch(); /* initialLocation is intentionally the first search center */ }, []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void runSearch();
  }

  const resourceCount = results?.resources.length ?? 0;
  const trainingCount = results?.trainingPrograms.length ?? 0;
  const eventCount = results?.events.length ?? 0;
  const totalCount = resourceCount + trainingCount + eventCount;

  return (
    <section className="resourceSearch card" aria-labelledby="resource-search-title">
      <div className="dashboardHeading">
        <div>
          <p className="eyebrow">Local workforce support</p>
          <h2 id="resource-search-title">Find your next practical step</h2>
          <p>{audience === "candidate" ? "Explore job centers, training, and networking options near your location and target roles." : "Discover workforce support options for planning, referrals, and local outreach."}</p>
        </div>
        <span className={`dataBadge ${results?.dataMode === "live" ? "" : "dataBadgeWarm"}`}>{results?.dataMode === "live" ? "Live provider" : "Demo data"}</span>
      </div>

      <form className="resourceSearchForm" onSubmit={submit} aria-describedby="resource-search-note">
        <div className="resourceSearchField resourceSearchLocation">
          <label htmlFor={locationId}>ZIP or location</label>
          <input id={locationId} value={location} onChange={(event) => setLocation(event.target.value)} placeholder="60601 or Chicago, IL" required />
        </div>
        <div className="resourceSearchField">
          <label htmlFor={radiusId}>Radius</label>
          <select id={radiusId} value={radius} onChange={(event) => setRadius(event.target.value)}>
            <option value="5">5 miles</option><option value="10">10 miles</option><option value="25">25 miles</option><option value="50">50 miles</option><option value="100">100 miles</option>
          </select>
        </div>
        <div className="resourceSearchField">
          <label htmlFor={categoryId}>Show</label>
          <select id={categoryId} value={category} onChange={(event) => setCategory(event.target.value as ResourceSearchCategory)}>
            {categories.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </div>
        <div className="resourceSearchField">
          <label htmlFor={typeId}>Resource type <span className="fieldHint">optional</span></label>
          <select id={typeId} value={resourceType} onChange={(event) => setResourceType(event.target.value as ResourceTypeFilter)} disabled={category === "training" || category === "events"}>
            {resourceTypes.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </div>
        <div className="resourceSearchField">
          <label htmlFor={keywordId}>Keyword <span className="fieldHint">role, skill, or need</span></label>
          <input id={keywordId} value={keyword} onChange={(event) => setKeyword(event.target.value)} placeholder="IT support, resume help" />
        </div>
        <div className="resourceSearchField">
          <label htmlFor={providerId}>Provider or source <span className="fieldHint">optional</span></label>
          <input id={providerId} value={provider} onChange={(event) => setProvider(event.target.value)} placeholder="CareerOneStop" />
        </div>
        <button className="primaryButton resourceSearchButton" type="submit" disabled={loading}>{loading ? "Searching..." : "Search nearby"}</button>
      </form>
      <p id="resource-search-note" className="resourceSearchNote">{targetRoles.length > 0 ? `Suggested for ${targetRoles.join(" and ")}. ` : ""}Results are ordered by distance. Demo coordinates are static and clearly labeled.</p>

      {error ? <div className="formAlert error" role="alert">{error}</div> : null}
      {loading && !results ? <p className="dashboardLoading" role="status">Checking nearby support options...</p> : null}
      {!loading && results && totalCount === 0 ? <div className="resourceEmpty" role="status"><strong>No matching support options found.</strong><span>{results.message} Try a larger radius, a broader category, or remove the keyword.</span></div> : null}

      {results && totalCount > 0 ? <div className="resourceResults">
        <div className="resourceResultsHeader"><div><span className="panelKicker">Search results</span><h3>{totalCount} option{totalCount === 1 ? "" : "s"} near {results.request.location}</h3></div><small>{results.source}. Retrieved demo metadata is not a live provider claim.</small></div>
        {results.center ? <div className="resourceMapLayout">
          <div className="resourceMap" role="img" aria-label={`Map-like preview showing ${totalCount} workforce options near ${results.request.location}`}>
            <div className="mapGrid" />
            <div className="mapCenter" style={{ left: "50%", top: "50%" }}><span className="mapDot centerDot" /><span>You</span></div>
            {[...results.resources, ...results.trainingPrograms, ...results.events].map((record, index) => {
              const position = mapPosition(results.center, record, index);
              return <div className="mapPin" key={record.id} style={position} title={record.name}><span className="mapDot" /><span className="srOnly">{record.name}</span></div>;
            })}
            <div className="mapLegend"><span><i className="mapDot centerDot" /> Search center</span><span><i className="mapDot" /> Result</span></div>
          </div>
          <div className="resourceResultColumns">
            {resourceCount > 0 ? <div><div className="resourceColumnHeading"><h3>Workforce resources</h3><span>{resourceCount}</span></div><div className="resourceCardList">{results.resources.map((resource) => <article className="resourceResultCard" key={resource.id}><div className="resourceResultTop"><span className="resourceType">{labelize(resource.type)}</span><span className="resourceDistance">{resultDistance(results.center, resource)}</span></div><h4>{resource.name}</h4><p>{resource.location}</p><div className="resourceTags">{resource.tags.slice(0, 3).map((tag) => <span key={tag}>{tag}</span>)}</div><footer><span>Source: {resource.provenance.provider} · {coordinateLabel(resource)}</span><a href={resource.url} target="_blank" rel="noreferrer">Open source <span aria-hidden="true">↗</span></a></footer></article>)}</div></div> : null}
            {trainingCount > 0 ? <div><div className="resourceColumnHeading"><h3>Training programs</h3><span>{trainingCount}</span></div><div className="resourceCardList">{results.trainingPrograms.map((training) => <article className="resourceResultCard trainingResultCard" key={training.id}><div className="resourceResultTop"><span className="resourceType">{training.credential}</span><span className="resourceDistance">{resultDistance(results.center, training)}</span></div><h4>{training.name}</h4><p>{training.provider} · {training.mode} · {training.duration}</p><div className="resourceTags">{training.funding.slice(0, 2).map((tag) => <span key={tag}>{tag}</span>)}</div><footer><span>Source: {training.provenance.provider} · {coordinateLabel(training)}</span><a href={training.url} target="_blank" rel="noreferrer">Program details <span aria-hidden="true">↗</span></a></footer></article>)}</div></div> : null}
            {eventCount > 0 ? <div><div className="resourceColumnHeading"><h3>Networking events</h3><span>{eventCount}</span></div><div className="resourceCardList">{results.events.map((event) => <article className="resourceResultCard eventResultCard" key={event.id}><div className="resourceResultTop"><span className="resourceType">Networking event</span><span className="resourceDistance">{resultDistance(results.center, event)}</span></div><h4>{event.name}</h4><p>{event.host} · {event.location}</p><div className="resourceTags">{event.tags.slice(0, 3).map((tag) => <span key={tag}>{tag}</span>)}</div><footer><span>Source: {DEMO_EVENT_SOURCE} · {coordinateLabel(event)}</span>{event.registrationUrl ? <a href={event.registrationUrl} target="_blank" rel="noreferrer">Event details <span aria-hidden="true">↗</span></a> : null}</footer></article>)}</div></div> : null}
          </div>
        </div> : null}
      </div> : null}
    </section>
  );
}
