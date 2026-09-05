import { rankJobs } from "@/lib/matching";
import { analyzeResume, type ResumeAnalysisOptions } from "@/lib/resume-intelligence";
import type { CandidateProfile, JobPosting, Resume } from "@/types/domain";

export function analyzeAndRankResume(
  candidate: CandidateProfile,
  resume: Resume,
  analysisJob: JobPosting,
  jobs: JobPosting[],
  options: ResumeAnalysisOptions = {},
) {
  const analysis = analyzeResume(resume, analysisJob, options);
  const matchingCandidate = { ...candidate, skills: analysis.skills };
  return { analysis, matches: rankJobs(matchingCandidate, jobs) };
}
