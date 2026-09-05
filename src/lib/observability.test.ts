import { describe, expect, it, vi } from "vitest";
import { createRepositories } from "@/lib/repositories";
import { createActivityTracker, logOperationalEvent, recordActivityEvent, visibleActivityEvents } from "@/lib/observability";
import type { AuthSession } from "@/types/domain";

const candidateSession: AuthSession = { mode: "demo", persona: "candidate", actor: { id: "cand-demo", displayName: "Candidate", role: "candidate", candidateId: "cand-demo" } };
const otherCandidateSession: AuthSession = { mode: "demo", persona: "candidate:other", actor: { id: "cand-other", displayName: "Other candidate", role: "candidate", candidateId: "cand-other" } };
const adminSession: AuthSession = { mode: "demo", persona: "admin", actor: { id: "admin-demo", displayName: "Operations", role: "admin" } };

describe("activity observability boundary", () => {
  it("keeps private content out of structured diagnostics", () => {
    const output = vi.spyOn(console, "info").mockImplementation(() => undefined);
    logOperationalEvent("info", "workflow", { resumeText: "private candidate text", providerStatus: "missing" });
    expect(output.mock.calls[0]?.[0]).not.toContain("private candidate text");
    expect(output.mock.calls[0]?.[0]).toContain("providerStatus");
    output.mockRestore();
  });

  it("records typed transitions with redacted user-facing content and metadata", () => {
    const repositories = createRepositories();
    const tracker = createActivityTracker(repositories, {
      actor: { id: "cand-demo", role: "candidate" },
      audience: ["candidate"],
      scope: { candidateId: "cand-demo" },
      operation: "resume-analysis",
      title: "Resume review",
      message: "Resume review is underway.",
      technicalCode: "resume_review",
      nextAction: "Keep this tab open.",
      metadata: { providerStatus: "missing", resumeText: "private content", token: "example-token" },
    });
    tracker.start();
    const completed = tracker.transition({ status: "success", severity: "success", title: "Resume review ready", message: "Your review is ready.", technicalCode: "resume_review_ready", nextAction: "Review the suggestions." });

    expect(completed).toMatchObject({ operation: "resume-analysis", status: "success", occurredAt: expect.stringMatching(/Z$/), operationId: tracker.operationId });
    expect(completed.metadata).toEqual({ providerStatus: "missing" });
    expect(JSON.stringify(completed)).not.toContain("private content");
    expect(JSON.stringify(completed)).not.toContain("example-token");
    expect(repositories.activityEvents.list()).toHaveLength(2);
  });

  it("filters workspace scope by role and exposes only aggregate events to admins", () => {
    const repositories = createRepositories();
    recordActivityEvent(repositories, { actor: { id: "cand-demo", role: "candidate" }, audience: ["candidate"], scope: { candidateId: "cand-demo" }, operation: "job-matching", status: "success", title: "Candidate match ready", message: "Your match is ready.", technicalCode: "match_ready", nextAction: "Review it." });
    recordActivityEvent(repositories, { audience: ["admin", "recruiter"], visibility: "aggregate", operation: "provider-call", status: "warning", title: "Provider fallback", message: "Demo data was used.", technicalCode: "provider_fallback", nextAction: "Retry later." });
    recordActivityEvent(repositories, { actor: { id: "cand-other", role: "candidate" }, audience: ["candidate"], scope: { candidateId: "cand-other" }, operation: "job-matching", status: "success", title: "Other match", message: "Not for this person.", technicalCode: "other_match", nextAction: "No action." });

    expect(visibleActivityEvents(candidateSession, repositories).map((event) => event.technicalCode)).toContain("match_ready");
    expect(visibleActivityEvents(candidateSession, repositories).map((event) => event.technicalCode)).not.toContain("other_match");
    expect(visibleActivityEvents(otherCandidateSession, repositories).map((event) => event.technicalCode)).toEqual(["other_match"]);
    expect(visibleActivityEvents(adminSession, repositories).map((event) => event.technicalCode)).toEqual(["provider_fallback"]);
  });
});
