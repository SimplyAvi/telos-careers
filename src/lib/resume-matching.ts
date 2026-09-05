import { rankJobs } from "@/lib/matching";
import { analyzeResume, type ResumeAnalysisOptions } from "@/lib/resume-intelligence";
import type { CandidateProfile, JobPosting, Resume } from "@/types/domain";

export function mergeSkills(...skillLists: string[][]): string[] {
  const merged = new Map<string, string>();
  for (const skills of skillLists) {
    for (const skill of skills) {
      const trimmed = skill.trim();
      if (trimmed) merged.set(trimmed.toLowerCase(), merged.get(trimmed.toLowerCase()) ?? trimmed);
    }
  }
  return [...merged.values()];
}

export function analyzeAndRankResume(
  candidate: CandidateProfile,
  resume: Resume,
  analysisJob: JobPosting,
  jobs: JobPosting[],
  options: ResumeAnalysisOptions = {},
  matchingSkills = options.reviewedSkills,
) {
  const analysis = analyzeResume(resume, analysisJob, options);
  const matchingCandidate = { ...candidate, skills: matchingSkills ?? analysis.skills };
  return { analysis, matches: rankJobs(matchingCandidate, jobs) };
}
