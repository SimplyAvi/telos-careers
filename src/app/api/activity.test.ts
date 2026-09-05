import { beforeEach, describe, expect, it, afterEach, vi } from "vitest";
import { GET as activityGET, POST as activityPOST } from "@/app/api/activity/route";
import { DEMO_PERSONA_HEADER } from "@/lib/auth";
import { resetDemoRepositories } from "@/lib/demo-store";

const request = (url: string, persona: string, init?: RequestInit) => new Request(url, { ...init, headers: { ...(init?.headers ?? {}), [DEMO_PERSONA_HEADER]: persona } });

describe("activity API", () => {
  beforeEach(() => {
    resetDemoRepositories();
    vi.stubEnv("DATABASE_URL", undefined);
    vi.stubEnv("TELOS_TEST_DATABASE_URL", undefined);
  });

  afterEach(() => vi.unstubAllEnvs());

  it("records and lists a safe event for the current role", async () => {
    const recorded = await activityPOST(request("http://localhost/api/activity", "candidate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ operation: "resume-analysis", status: "waiting", title: "Resume review is waiting", message: "The review is waiting for the next step.", technicalCode: "resume_waiting", retryable: true, nextAction: "Keep the tab open." }) }));
    expect(recorded.status).toBe(201);
    const recordedBody = await recorded.json();
    expect(recordedBody.event).toMatchObject({ status: "waiting", actor: { role: "candidate" } });
    expect(JSON.stringify(recordedBody)).not.toContain("stack");

    const candidate = await activityGET(request("http://localhost/api/activity?filter=in-progress", "candidate"));
    expect(candidate.status).toBe(200);
    expect((await candidate.json()).events).toHaveLength(1);

    const employer = await activityGET(request("http://localhost/api/activity", "employer"));
    expect(employer.status).toBe(200);
    expect((await employer.json()).events).toHaveLength(0);
  });

  it("does not expose demo activity as configured live persistence", async () => {
    vi.stubEnv("DATABASE_URL", "configured-database-placeholder");
    const response = await activityGET(request("http://localhost/api/activity", "candidate"));
    expect(response.status).toBe(503);
    expect((await response.json()).dataMode).toBe("postgres");
  });
});
