import { describe, expect, it } from "vitest";
import { demoCandidate, demoJobs } from "@/data/demo";
import { rankJobs, scoreJobMatch } from "@/lib/matching";

describe("resume to job matching", () => {
  it("ranks the strongest matching job first", () => {
    const matches = rankJobs(demoCandidate, demoJobs);
    expect(matches[0]?.job.id).toBe("job-1");
    expect(matches[0]?.score).toBeGreaterThan(matches[1]?.score ?? 0);
  });

  it("explains missing required skills", () => {
    const adminMatch = scoreJobMatch(demoCandidate, demoJobs[2]!);
    expect(adminMatch.missingRequiredSkills).toEqual(["active directory", "networking", "powershell"]);
    expect(adminMatch.explanation.some((line) => line.includes("required skills"))).toBe(true);
  });

  it("uses later target roles as title-matching alternatives", () => {
    const multiRoleCandidate = { ...demoCandidate, targetTitle: "Data Analyst", targetRoles: ["Data Analyst", "Help Desk Analyst"] };
    const singleRoleCandidate = { ...multiRoleCandidate, targetRoles: ["Data Analyst"] };
    const multiRoleMatch = scoreJobMatch(multiRoleCandidate, demoJobs[1]!);
    const singleRoleMatch = scoreJobMatch(singleRoleCandidate, demoJobs[1]!);

    expect(multiRoleMatch.score).toBe(singleRoleMatch.score + 10);
    expect(multiRoleMatch.explanation).toContain("Title aligns with a candidate target role");
  });

  it("falls back to targetTitle when target roles are empty", () => {
    const withEmptyRoles = scoreJobMatch({ ...demoCandidate, targetRoles: [] }, demoJobs[0]!);
    const withoutRoles = scoreJobMatch({ ...demoCandidate, targetRoles: undefined }, demoJobs[0]!);

    expect(withEmptyRoles.score).toBe(withoutRoles.score);
  });
});
