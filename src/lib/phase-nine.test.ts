import { describe, expect, it, vi } from "vitest";
import { createProviderRegistry, invokeProvider } from "@/lib/integrations";

describe("Phase 9 provider registry", () => {
  it("keeps readiness diagnostics secret-safe and separates readiness from data mode", () => {
    const configuredValue = "configured-value";
    const statuses = createProviderRegistry({
      BLS_API_KEY: configuredValue,
      BLS_API_URL: "https://provider.example.test/wages?value=configured-value",
      BLS_SERIES_ID: "OEUM001234567890",
      BLS_SERIES_OCCUPATION: "IT Support Specialist",
      BLS_SERIES_LOCATION: "Chicago, IL",
      MAPS_PROVIDER: "Mapbox",
    }).statuses;
    const serialized = JSON.stringify(statuses);
    expect(serialized).not.toContain(configuredValue);
    expect(statuses.find((status) => status.name === "BLS OEWS")).toMatchObject({
      configured: true,
      credentialStatus: "ready",
      readiness: "ready",
      dataMode: "live",
    });
    expect(statuses.find((status) => status.name === "Maps")?.dataMode).toBe("demo");
    expect(statuses.find((status) => status.name === "Maps")?.readiness).toBe("missing");
    expect(statuses.find((status) => status.name === "Maps")?.source).toBe("Mapbox");
    expect(statuses.find((status) => status.name === "Payments")?.liveCapable).toBe(false);
    expect(statuses.find((status) => status.name === "Scheduling")?.liveCapable).toBe(false);
  });

  it("uses a mocked live client without putting credentials in the request URL", async () => {
    const configuredValue = "configured-value";
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ occupation: "IT Support Specialist", skills: ["ticketing"] }), { status: 200 }));
    const registry = createProviderRegistry({ ONET_API_KEY: configuredValue, ONET_API_URL: "https://onet.example.test/skills?region=midwest" }, fetchMock);
    const result = await invokeProvider(registry.onet, (provider) => provider.getOccupationSkills("IT Support Specialist"));
    expect(result.metadata).toMatchObject({ dataMode: "live", readiness: "ready", provider: "O*NET Web Services" });
    expect(result.value).toMatchObject({ skills: ["ticketing"], provenance: { dataMode: "live" } });
    expect(String(fetchMock.mock.calls[0]?.[0])).not.toContain(configuredValue);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("region=midwest");
    expect((fetchMock.mock.calls[0]?.[1] as RequestInit).headers).toMatchObject({ "X-API-Key": configuredValue });
  });

  it("does not construct or call live providers when disabled", async () => {
    const fetchMock = vi.fn();
    const registry = createProviderRegistry({
      TELOS_ENABLE_LIVE_PROVIDERS: "false",
      ONET_API_KEY: "configured-value",
      ONET_API_URL: "https://onet.example.test/skills",
    }, fetchMock);

    expect(registry.onet.live).toBeUndefined();
    expect(registry.onet.status).toMatchObject({ readiness: "disabled", dataMode: "demo", fallbackReason: "Live providers are disabled by TELOS_ENABLE_LIVE_PROVIDERS." });
    const result = await invokeProvider(registry.onet, (provider) => provider.getOccupationSkills("IT Support Specialist"));

    expect(result.metadata.dataMode).toBe("demo");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("parses an official BLS timeseries response", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      status: "REQUEST_SUCCEEDED",
      Results: { series: [{ seriesID: "OEUM001234567890", data: [{ year: "2025", period: "A01", value: "74500" }] }] },
    }), { status: 200 }));
    const registry = createProviderRegistry({ BLS_API_URL: "https://api.bls.gov/publicAPI/v2/timeseries/data/", BLS_SERIES_ID: "OEUM001234567890", BLS_SERIES_OCCUPATION: "IT Support Specialist", BLS_SERIES_LOCATION: "Chicago, IL" }, fetchMock);
    const result = await invokeProvider(registry.bls, (provider) => provider.getOccupationSnapshot("IT Support Specialist", "Chicago, IL"));
    expect(result.value).not.toBeNull();
    if (result.value === null) return;
    expect(result.value).toMatchObject({ wageMedian: 74500, outlook: "Not provided by BLS timeseries", provenance: { dataMode: "live" } });
    expect(JSON.parse((fetchMock.mock.calls[0]?.[1] as RequestInit).body as string).seriesid).toEqual(["OEUM001234567890"]);
  });

  it("falls back when BLS reports a request failure", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: "REQUEST_FAILED", message: ["Invalid series id"] }), { status: 200 }));
    const registry = createProviderRegistry({ BLS_API_URL: "https://api.bls.gov/publicAPI/v2/timeseries/data/", BLS_SERIES_ID: "invalid", BLS_SERIES_OCCUPATION: "IT Support Specialist", BLS_SERIES_LOCATION: "Chicago, IL" }, fetchMock);
    const result = await invokeProvider(registry.bls, (provider) => provider.getOccupationSnapshot("IT Support Specialist", "Chicago, IL"));
    expect(result.value).not.toBeNull();
    if (result.value === null) return;
    expect(result.value.provenance.dataMode).toBe("demo");
    expect(result.metadata.fallbackReason).toContain("rejected");
  });

  it("rejects non-positive BLS wages", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      status: "REQUEST_SUCCEEDED",
      Results: { series: [{ seriesID: "OEUM001234567890", data: [{ value: "-1" }] }] },
    }), { status: 200 }));
    const registry = createProviderRegistry({ BLS_API_URL: "https://api.bls.gov/publicAPI/v2/timeseries/data/", BLS_SERIES_ID: "OEUM001234567890", BLS_SERIES_OCCUPATION: "IT Support Specialist", BLS_SERIES_LOCATION: "Chicago, IL" }, fetchMock);
    const result = await invokeProvider(registry.bls, (provider) => provider.getOccupationSnapshot("IT Support Specialist", "Chicago, IL"));
    expect(result.value).not.toBeNull();
    if (result.value === null) return;
    expect(result.value.provenance.dataMode).toBe("demo");
    expect(result.metadata.fallbackReason).toContain("invalid timeseries");
  });

  it("does not label an unmapped BLS request as live", async () => {
    const fetchMock = vi.fn();
    const registry = createProviderRegistry({ BLS_API_URL: "https://api.bls.gov/publicAPI/v2/timeseries/data/", BLS_SERIES_ID: "OEUM001234567890", BLS_SERIES_OCCUPATION: "IT Support Specialist", BLS_SERIES_LOCATION: "Chicago, IL" }, fetchMock);
    const result = await invokeProvider(registry.bls, (provider) => provider.getOccupationSnapshot("Nurse", "New York"));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.value).toBeNull();
    expect(result.metadata.dataMode).toBe("demo");
    expect(result.metadata.fallbackReason).toContain("no configured series");
  });

  it("normalizes a live provider timeout and returns labeled demo fallback data", async () => {
    const fetchMock = vi.fn((_input: string | URL | Request, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
    }));
    const registry = createProviderRegistry({ BLS_API_URL: "https://api.bls.gov/publicAPI/v2/timeseries/data/", BLS_SERIES_ID: "OEUM001234567890", BLS_SERIES_OCCUPATION: "IT Support Specialist", BLS_SERIES_LOCATION: "Chicago, IL", PROVIDER_TIMEOUT_MS: "100" }, fetchMock);
    const result = await invokeProvider(registry.bls, (provider) => provider.getOccupationSnapshot("IT Support Specialist", "Chicago, IL"));
    expect(result.value).toMatchObject({ provenance: { dataMode: "demo", provider: "BLS/O*NET demo" } });
    expect(result.metadata).toMatchObject({ dataMode: "demo", readiness: "ready" });
    expect(result.metadata.fallbackReason).toContain("timed out");
  });

  it("falls back on an invalid live payload without exposing provider internals", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ unexpected: true }), { status: 200 }));
    const registry = createProviderRegistry({ ONET_API_KEY: "runtime-value", ONET_API_URL: "https://onet.example.test/skills" }, fetchMock);
    const result = await invokeProvider(registry.onet, (provider) => provider.getOccupationSkills("IT Support Specialist"));
    expect(result.value).toMatchObject({ provenance: { dataMode: "demo" } });
    expect(result.metadata.fallbackReason).toContain("incomplete response");
    expect(result.metadata.fallbackReason).not.toContain("runtime-value");
  });

  it("normalizes null O*NET and out-of-range map payloads as invalid responses", async () => {
    const onetFetch = vi.fn().mockResolvedValue(new Response("null", { status: 200 }));
    const onetRegistry = createProviderRegistry({ ONET_API_KEY: "runtime-value", ONET_API_URL: "https://onet.example.test/skills" }, onetFetch);
    const onetResult = await invokeProvider(onetRegistry.onet, (provider) => provider.getOccupationSkills("IT Support Specialist"));
    expect(onetResult.metadata.fallbackReason).toContain("incomplete response");

    const mapsFetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ latitude: 999, longitude: 0 }), { status: 200 }));
    const mapsRegistry = createProviderRegistry({ MAPS_PROVIDER: "Mapbox", MAPS_API_URL: "https://maps.example.test/geocode" }, mapsFetch);
    const mapsResult = await invokeProvider(mapsRegistry.maps, (provider) => provider.geocode("Chicago, IL"));
    expect(mapsResult.metadata.fallbackReason).toContain("incomplete response");
  });

  it("rejects malformed CareerOneStop records before radius filtering", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify([{ id: "resource-without-fields" }]), { status: 200 }));
    const registry = createProviderRegistry({
      CAREERONESTOP_API_KEY: "runtime-value",
      CAREERONESTOP_USER_ID: "runtime-user",
      CAREERONESTOP_API_URL: "https://careeronestop.example.test",
    }, fetchMock);
    const result = await invokeProvider(registry.careerOneStop, (provider) => provider.searchResources("Chicago"));
    expect(result.value).toEqual(expect.any(Array));
    expect(result.value[0]?.provenance.dataMode).toBe("demo");
    expect(result.metadata.fallbackReason).toContain("incomplete resource response");
  });

  it("allowlists public CareerOneStop fields", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify([{
      id: "resource-1",
      name: "American Job Center",
      type: "american-job-center",
      location: "Chicago, IL",
      latitude: 41.8781,
      longitude: -87.6298,
      tags: ["job search"],
      url: "https://example.test/resource",
      candidateId: "candidate-private",
      notes: "private note",
      credentials: { token: "secret" },
    }]), { status: 200 }));
    const registry = createProviderRegistry({
      CAREERONESTOP_API_KEY: "runtime-value",
      CAREERONESTOP_USER_ID: "runtime-user",
      CAREERONESTOP_API_URL: "https://careeronestop.example.test",
    }, fetchMock);
    const result = await invokeProvider(registry.careerOneStop, (provider) => provider.searchResources("Chicago"));
    expect(result.value[0]).toMatchObject({ id: "resource-1", name: "American Job Center", provenance: { dataMode: "live" } });
    expect(result.value[0]).not.toHaveProperty("candidateId");
    expect(result.value[0]).not.toHaveProperty("notes");
    expect(result.value[0]).not.toHaveProperty("credentials");
  });

  it("rejects mismatched resource types and strips unsafe URL data", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify([
      {
        id: "training-as-resource",
        name: "Training",
        type: "wioa-training",
        location: "Chicago, IL",
        latitude: 41.8781,
        longitude: -87.6298,
        tags: [],
        url: "https://example.test/training",
      },
    ]), { status: 200 }));
    const registry = createProviderRegistry({ CAREERONESTOP_API_KEY: "key", CAREERONESTOP_USER_ID: "user", CAREERONESTOP_API_URL: "https://careeronestop.example.test" }, fetchMock);
    const mismatched = await invokeProvider(registry.careerOneStop, (provider) => provider.searchResources("Chicago"));
    expect(mismatched.value[0]?.provenance.dataMode).toBe("demo");

    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify([{
      id: "resource-unsafe-url",
      name: "Resource",
      type: "nonprofit",
      location: "Chicago, IL",
      latitude: 41.8781,
      longitude: -87.6298,
      tags: [],
      url: "https://example.test/resource?token=secret",
    }]), { status: 200 }));
    const unsafeUrl = await invokeProvider(registry.careerOneStop, (provider) => provider.searchResources("Chicago"));
    expect(unsafeUrl.value[0]?.provenance.dataMode).toBe("live");
    expect(unsafeUrl.value[0]?.url).toBe("https://example.test/resource");
    expect(JSON.stringify(unsafeUrl.value)).not.toContain("secret");

    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify([{
      id: "resource-private-host",
      name: "Private",
      type: "nonprofit",
      location: "Chicago, IL",
      latitude: 41.8781,
      longitude: -87.6298,
      tags: [],
      url: "http://169.254.169.254/latest/meta-data",
    }]), { status: 200 }));
    const privateUrl = await invokeProvider(registry.careerOneStop, (provider) => provider.searchResources("Chicago"));
    expect(privateUrl.value[0]?.provenance.dataMode).toBe("demo");
  });
});
