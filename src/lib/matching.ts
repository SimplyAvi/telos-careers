import type { CandidateProfile, JobPosting, MatchResult } from "@/types/domain";

const normalize = (value: string) => value.trim().toLowerCase();

export function scoreJobMatch(candidate: CandidateProfile, job: JobPosting): MatchResult {
  const candidateSkills = new Set(candidate.skills.map(normalize));
  const required = job.requiredSkills.map(normalize);
  const preferred = job.preferredSkills.map(normalize);

  const matchedRequired = required.filter((skill) => candidateSkills.has(skill));
  const matchedPreferred = preferred.filter((skill) => candidateSkills.has(skill));
  const missingRequiredSkills = required.filter((skill) => !candidateSkills.has(skill));

  const requiredScore = required.length === 0 ? 30 : (matchedRequired.length / required.length) * 30;
  const preferredScore = preferred.length === 0 ? 10 : (matchedPreferred.length / preferred.length) * 10;
  const salaryScore = candidate.salaryTarget <= job.salaryMax ? 15 : 0;
  const workModeScore = candidate.workModes.includes(job.workMode) ? 15 : 0;
  const normalizedJobTitle = normalize(job.title);
  const primaryRoleMatches = normalizedJobTitle.includes(normalize(candidate.targetTitle));
  const targetRoles = [...new Set((candidate.targetRoles ?? []).map(normalize).filter(Boolean))];
  const alternativeRoleMatches = targetRoles.some((role) => role !== normalize(candidate.targetTitle) && normalizedJobTitle.includes(role));
  const titleMatches = primaryRoleMatches || alternativeRoleMatches;
  const titleScore = primaryRoleMatches ? 30 : titleMatches ? 20 : 10;
  const score = Math.round(requiredScore + preferredScore + salaryScore + workModeScore + titleScore);

  const salaryFit =
    candidate.salaryTarget < job.salaryMin
      ? "above-target"
      : candidate.salaryTarget <= job.salaryMax
        ? "overlaps-target"
        : "below-target";

  return {
    job,
    score,
    matchedSkills: [...matchedRequired, ...matchedPreferred],
    missingRequiredSkills,
    salaryFit,
    explanation: [
      `${matchedRequired.length} of ${required.length} required skills matched`,
      `${matchedPreferred.length} of ${preferred.length} preferred skills matched`,
      `Title ${titleMatches ? "aligns with" : "does not align with"} a candidate target role`,
      `${job.workMode} work mode is ${candidate.workModes.includes(job.workMode) ? "compatible" : "not preferred"}`,
      `Salary range ${salaryFit === "below-target" ? "does not meet" : "can support"} the candidate target`,
    ],
  };
}

export function rankJobs(candidate: CandidateProfile, jobs: JobPosting[]): MatchResult[] {
  return jobs
    .map((job) => scoreJobMatch(candidate, job))
    .sort((a, b) => b.score - a.score || a.job.title.localeCompare(b.job.title));
}
