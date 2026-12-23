import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetDemoRepositories } from "@/lib/demo-store";
import { guarded } from "@/lib/route-guard";

beforeEach(() => {
  vi.stubEnv("TELOS_ALLOW_DEMO_PERSONAS", "1");
  resetDemoRepositories();
});
afterEach(() => vi.unstubAllEnvs());

// Source: review finding F5, a protected route must fail closed when the database is configured but unusable.
describe("guarded with an unavailable database", () => {
  it("answers 503 for a protected route without calling its handler", async () => {
    vi.stubEnv("DATABASE_URL", "configured-database-placeholder");
    const handler = vi.fn(() => new Response("private rows"));
    const response = await guarded("GET /api/crm-pipeline", handler)(new Request("http://localhost/api/crm-pipeline", { headers: { "x-telos-demo-persona": "recruiter" } }));
    expect(response.status).toBe(503);
    expect(handler).not.toHaveBeenCalled();
  });

  it("still hands a status route to its own handler while the database is unavailable", async () => {
    vi.stubEnv("DATABASE_URL", "configured-database-placeholder");
    const handler = vi.fn(() => new Response("status", { status: 401 }));
    const response = await guarded("GET /api/database/status", handler)(new Request("http://localhost/api/database/status"));
    expect(response.status).toBe(401);
    expect(handler).toHaveBeenCalledOnce();
  });
});
