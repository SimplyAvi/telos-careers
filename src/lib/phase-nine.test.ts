import { describe, expect, it, vi } from "vitest";
import { createProviderRegistry, invokeProvider } from "@/lib/integrations";

describe("Phase 9 provider registry", () => {
  it("keeps readiness diagnostics secret-safe and separates readiness from data mode", () => {
    const configuredValue = "configured-value";
    const statuses = createProviderRegistry({
      BLS_API_KEY: configuredValue,
      BLS_API_URL: "https://provider.example.test/wages?value=configured-value",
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
  });

  it("uses a mocked live client without putting credentials in the request URL", async () => {
    const configuredValue = "configured-value";
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ occupation: "IT Support Specialist", skills: ["ticketing"] }), { status: 200 }));
    const registry = createProviderRegistry({ ONET_API_KEY: configuredValue, ONET_API_URL: "https://onet.example.test/skills?value=configured-value" }, fetchMock);
    const result = await invokeProvider(registry.onet, (provider) => provider.getOccupationSkills("IT Support Specialist"));
    expect(result.metadata).toMatchObject({ dataMode: "live", readiness: "ready", provider: "O*NET Web Services" });
    expect(result.value).toMatchObject({ skills: ["ticketing"], provenance: { dataMode: "live" } });
    expect(String(fetchMock.mock.calls[0]?.[0])).not.toContain(configuredValue);
    expect((fetchMock.mock.calls[0]?.[1] as RequestInit).headers).toMatchObject({ "X-API-Key": configuredValue });
  });

  it("normalizes a live provider timeout and returns labeled demo fallback data", async () => {
    const fetchMock = vi.fn((_input: string | URL | Request, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
    }));
    const registry = createProviderRegistry({ BLS_LIVE_ENABLED: "true", PROVIDER_TIMEOUT_MS: "100" }, fetchMock);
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
});
