import { readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDemoRepositories, resetDemoRepositories } from "@/lib/demo-store";
import { ROUTE_POLICIES } from "@/lib/route-policy";

const apiRoot = join(process.cwd(), "src", "app", "api");
const methods = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

function routeFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) return routeFiles(path);
    return entry === "route.ts" ? [path] : [];
  });
}

const files = routeFiles(apiRoot).sort();
/** These files re-export another route's handlers, so they share its policy. */
const reExports: Record<string, string> = { accounts: "onboarding", notifications: "activity" };
const routeName = (file: string) => relative(apiRoot, file).split(sep).join("/").replace(/\/?route\.ts$/, "");

// Source: the captain's ask for "auth on every route". A route added later must either guard
// itself or be declared public in ROUTE_POLICIES, otherwise this test fails.
describe("every API route requires authentication", () => {
  beforeEach(() => {
    vi.stubEnv("DATABASE_URL", undefined);
    vi.stubEnv("TELOS_TEST_DATABASE_URL", undefined);
    vi.stubEnv("TELOS_ALLOW_DEMO_PERSONAS", "0");
    resetDemoRepositories();
  });
  afterEach(() => vi.unstubAllEnvs());

  it("finds the route files this test is meant to cover", () => {
    expect(files.length).toBeGreaterThanOrEqual(20);
  });

  it.each(files.map((file) => [routeName(file), file] as const))("/api/%s answers 401 to an anonymous caller unless declared public", async (name, file) => {
    const module = await import(/* @vite-ignore */ file) as Record<string, unknown>;
    const exported = methods.filter((method) => typeof module[method] === "function");
    expect(exported.length).toBeGreaterThan(0);
    for (const method of exported) {
      const key = `${method} /api/${reExports[name] ?? name}`;
      const auditedBefore = getDemoRepositories().accessAudit.list().length;
      const response = await (module[method] as (request: Request, context: unknown) => Promise<Response>)(
        // The persona header is a forged identity: it must not authenticate anyone.
        new Request(`http://localhost/api/${name}`, { method, headers: { "content-type": "application/json", "x-telos-demo-persona": "admin" }, ...(method === "GET" ? {} : { body: "{}" }) }),
        { params: Promise.resolve({ candidateId: "cand-demo" }) },
      );
      if (ROUTE_POLICIES[key]?.public) {
        expect(response.status, key).toBeLessThan(500);
        expect(response.status, key).not.toBe(403);
      } else {
        expect(response.status, key).toBe(401);
        // Only guarded() records the denial, so a handler that checks auth itself but skips the guard fails here.
        expect(getDemoRepositories().accessAudit.list().length, `${key} audit`).toBe(auditedBefore + 1);
      }
    }
  });

  // Source: the captain's ask for "auth on every route"; adding a public route is a decision that must change this list.
  it("declares only health, session sign-in and sign-up as public", () => {
    expect(Object.entries(ROUTE_POLICIES).filter(([, policy]) => policy.public).map(([key]) => key).sort()).toEqual(["GET /api/health", "GET /api/session", "POST /api/onboarding", "POST /api/session"]);
  });

  it("registers a policy for every handler that is not a re-export", async () => {
    for (const file of files.filter((candidate) => !(routeName(candidate) in reExports))) {
      const module = await import(/* @vite-ignore */ file) as Record<string, unknown>;
      for (const method of methods.filter((candidate) => typeof module[candidate] === "function")) {
        expect(ROUTE_POLICIES, `${method} /api/${routeName(file)}`).toHaveProperty([`${method} /api/${routeName(file)}`]);
      }
    }
  });
});
