import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as healthGET } from "@/app/api/health/route";
import { GET as readinessGET } from "@/app/api/readiness/route";
import { DEMO_PERSONA_HEADER } from "@/lib/auth";

const request = (url: string, persona?: string) => new Request(url, persona ? { headers: { [DEMO_PERSONA_HEADER]: persona } } : undefined);

describe("health and readiness endpoints", () => {
  beforeEach(() => {
    vi.stubEnv("BUILD_VERSION", "abcdef1234567");
    vi.stubEnv("DATABASE_URL", "postgresql://runtime-user:placeholder@db.example.invalid/telos?password=placeholder");
  });

  afterEach(() => vi.unstubAllEnvs());

  it("keeps public health non-secret and independent of dependency readiness", async () => {
    const response = await healthGET(request("http://localhost/api/health"));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body).toMatchObject({ status: "ok", service: "telos-careers", build: { version: "abcdef1234567" }, runtimeMode: "demo" });
    expect(body).not.toHaveProperty("database");
    expect(JSON.stringify(body)).not.toContain("placeholder");
    expect(response.headers.get("cache-control")).toBe("no-store, max-age=0");
  });

  it("protects detailed readiness and returns aggregate safe states", async () => {
    const denied = await readinessGET(request("http://localhost/api/readiness", "candidate"));
    expect([401, 403]).toContain(denied.status);

    const response = await readinessGET(request("http://localhost/api/readiness", "recruiter"));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body).toMatchObject({ status: "not-ready", runtimeMode: "demo", database: { state: "unimplemented", ready: false, migration: { execution: "dry-run", liveEvidence: false } } });
    expect(body.auth).toMatchObject({ state: "demo", demoOnly: true });
    expect(body.payments).toMatchObject({ state: "demo", demoOnly: true });
    expect(body.providers[0]).toHaveProperty("state", "demo");
    expect(JSON.stringify(body)).not.toContain("placeholder");
  });

  it("supports protected detail mode on the public health route", async () => {
    const response = await healthGET(request("http://localhost/api/health?detail=true", "admin"));
    expect(response.status).toBe(200);
    expect((await response.json()).configuration).toBeDefined();
  });

  it("rejects demo persona authorization for detailed readiness in production", async () => {
    vi.stubEnv("TELOS_RUNTIME_MODE", "production");

    const response = await readinessGET(request("http://localhost/api/readiness", "admin"));
    const body = await response.json();
    const publicResponse = await healthGET(request("http://localhost/api/health", "admin"));
    const publicBody = await publicResponse.json();

    expect(response.status).toBe(503);
    expect(body).toEqual({
      error: "Detailed readiness is unavailable until a production authentication provider is configured.",
      code: "readiness_unavailable",
    });
    expect(JSON.stringify(body)).not.toContain("DATABASE_URL");
    expect(JSON.stringify(body)).not.toContain("placeholder");
    expect(publicResponse.status).toBe(200);
    expect(publicBody).toMatchObject({ status: "ok", runtimeMode: "production" });
    expect(publicBody).not.toHaveProperty("database");
    expect(JSON.stringify(publicBody)).not.toContain("placeholder");
  });
});
