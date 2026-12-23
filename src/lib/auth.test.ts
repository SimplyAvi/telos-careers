import { describe, expect, it } from "vitest";
import { canEmployerAccessApplication, canReadCandidate, getAuthSession, hasAuthorizedSubmission, isRecruiterWorkflow, requireCandidateOwnership } from "@/lib/auth";
import { getDemoRepositories } from "@/lib/demo-store";

describe("demo auth and authorization boundary", () => {
  it("resolves named personas without accepting arbitrary roles", () => {
    const repositories = getDemoRepositories();
    expect(getAuthSession(new Request("http://localhost"), repositories)?.actor.role).toBe("candidate");
    expect(getAuthSession(new Request("http://localhost", { headers: { "x-telos-demo-persona": "recruiter" } }), repositories)?.actor.role).toBe("recruiter");
    expect(getAuthSession(new Request("http://localhost", { headers: { "x-telos-demo-persona": "candidate:made-up" } }), repositories)).toBeNull();
    expect(getAuthSession(new Request("http://localhost", { headers: { "x-telos-demo-persona": "role:admin" } }), repositories)).toBeNull();
  });

  it("does not use demo personas when repositories are marked live", () => {
    const repositories = getDemoRepositories();
    const previousMode = repositories.authMode;
    repositories.authMode = "live";
    try {
      expect(getAuthSession(new Request("http://localhost", { headers: { "x-telos-demo-persona": "employer" } }), repositories)).toBeNull();
      expect(getAuthSession(new Request("http://localhost"), repositories)).toBeNull();
    } finally {
      repositories.authMode = previousMode;
    }
  });

  it("keeps candidate profile access self-owned while allowing recruiter workflow reads", () => {
    const repositories = getDemoRepositories();
    const candidate = getAuthSession(new Request("http://localhost"), repositories);
    const recruiter = getAuthSession(new Request("http://localhost", { headers: { "x-telos-demo-persona": "recruiter" } }), repositories);
    expect(requireCandidateOwnership(candidate, "cand-demo").allowed).toBe(true);
    expect(requireCandidateOwnership(candidate, "another-candidate").allowed).toBe(false);
    expect(canReadCandidate(recruiter, "cand-demo", repositories).allowed).toBe(true);
    expect(canReadCandidate(recruiter, "cand-not-on-any-application", repositories).allowed).toBe(false);
    expect(isRecruiterWorkflow(candidate).allowed).toBe(false);
    expect(isRecruiterWorkflow(recruiter).allowed).toBe(true);
  });

  it("requires consent evidence and employer/job ownership before exposing an application", () => {
    const repositories = getDemoRepositories();
    const application = repositories.applications.get("app-1")!;
    const employer = getAuthSession(new Request("http://localhost", { headers: { "x-telos-demo-persona": "employer" } }), repositories);
    expect(hasAuthorizedSubmission(application, repositories)).toBe(true);
    expect(canEmployerAccessApplication(employer, application, repositories).allowed).toBe(true);
    expect(hasAuthorizedSubmission({ ...application, consentReason: undefined }, repositories)).toBe(false);

    const pending = repositories.applications.get("app-2")!;
    expect(hasAuthorizedSubmission(pending, repositories)).toBe(false);
    expect(canEmployerAccessApplication(employer, pending, repositories).allowed).toBe(false);
  });
});
