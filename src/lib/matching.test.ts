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
});
