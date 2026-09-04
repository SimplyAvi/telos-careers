import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { createDemoRepositories } from "@/data/seed";
import { assertValidConsentEvidence, assertValidDate, assertValidDateTime, assertValidId, assertValidMoney, isValidMoney, validateProviderProvenance } from "@/lib/validation";
import type { Application } from "@/types/domain";

const migration = readFileSync(resolve(process.cwd(), "db/migrations/001_initial.sql"), "utf8");

describe("database migration contract", () => {
  it("covers the domain tables and geospatial indexes", () => {
    const tables = [...migration.matchAll(/CREATE TABLE (\w+)/g)].map((match) => match[1]);
    expect(new Set(tables)).toEqual(new Set([
      "candidates", "resumes", "agencies", "recruiters", "employers", "fee_terms", "job_orders", "job_postings",
      "applications", "submissions", "interviews", "placements", "agreements", "invoices", "payment_plans",
      "payment_plan_installments", "workforce_resources", "events", "training_programs", "rsvps", "event_attendees", "event_follow_ups",
    ]));
    expect(migration).toContain("CREATE EXTENSION IF NOT EXISTS postgis");
    expect(migration).toContain("workforce_resources_coordinates_gix");
    expect(migration).toContain("events_coordinates_gix");
    expect(migration).toContain("REFERENCES candidates(id)");
    expect(migration).toContain("REFERENCES applications(id)");
  });
});

describe("repository contract", () => {
  it("supports seeded reads, replacement writes, and ID validation", () => {
    const repositories = createDemoRepositories();
    const candidate = repositories.candidates.get("cand-demo")!;
    expect(repositories.candidates.list()).toContain(candidate);
    const updated = repositories.candidates.save({ ...candidate, name: "Jordan Updated" });
    expect(repositories.candidates.get(candidate.id)?.name).toBe(updated.name);
    expect(() => repositories.candidates.save({ ...candidate, id: "Bad ID" })).toThrow("lowercase kebab-case");
  });
});

describe("persistence validation helpers", () => {
  it("validates IDs, dates, money, provenance, and consent evidence", () => {
    expect(() => assertValidId("candidate-1")).not.toThrow();
    expect(() => assertValidId("candidate_1")).toThrow();
    expect(() => assertValidDate("2026-09-04")).not.toThrow();
    expect(() => assertValidDate("2026-02-30")).toThrow();
    expect(() => assertValidDateTime("2026-09-04T12:00:00Z")).not.toThrow();
    expect(isValidMoney(10.25)).toBe(true);
    expect(isValidMoney(0.29)).toBe(true);
    expect(isValidMoney(10.255)).toBe(false);
    expect(() => assertValidMoney(-1)).toThrow();
    expect(validateProviderProvenance({ provider: "CareerOneStop", dataMode: "demo", retrievedAt: "2026-09-04T00:00:00Z", sourceContext: "fixture" })).toEqual([]);
    expect(validateProviderProvenance({ provider: "", dataMode: "live", retrievedAt: "bad", sourceContext: "" })).toHaveLength(3);
  });

  it("requires candidate-owned, non-future consent evidence", () => {
    const application: Application = {
      id: "application-1", candidateId: "candidate-1", jobId: "job-1", stage: "consent", appliedAt: "2026-09-01",
      ownerId: "recruiter-1", notes: [], consentStatus: "granted", consentSource: "signed representation agreement",
      consentActor: "candidate-1", consentAt: "2026-09-04T12:00:00Z",
    };
    expect(() => assertValidConsentEvidence(application, "2026-09-04T13:00:00Z")).not.toThrow();
    expect(() => assertValidConsentEvidence({ ...application, consentActor: "recruiter-1" }, "2026-09-04T13:00:00Z")).toThrow("candidate");
    expect(() => assertValidConsentEvidence(application, "2026-09-04T11:00:00Z")).toThrow("future");
  });
});
