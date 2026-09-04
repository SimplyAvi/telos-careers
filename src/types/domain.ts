export type WorkMode = "remote" | "hybrid" | "onsite";

export type CareerStage =
  | "student"
  | "early-career"
  | "career-switcher"
  | "laid-off"
  | "returning-worker"
  | "veteran"
  | "late-career";

export type ResourceType =
  | "american-job-center"
  | "wioa-training"
  | "apprenticeship"
  | "community-college"
  | "nonprofit"
  | "recruiter"
  | "event";

export interface CandidateProfile {
  id: string;
  name: string;
  location: string;
  targetTitle: string;
  careerStage: CareerStage;
  workModes: WorkMode[];
  skills: string[];
  salaryTarget: number;
}

export interface JobPosting {
  id: string;
  title: string;
  employer: string;
  location: string;
  workMode: WorkMode;
  salaryMin: number;
  salaryMax: number;
  level: string;
  requiredSkills: string[];
  preferredSkills: string[];
  source: string;
}

export interface WorkforceResource {
  id: string;
  name: string;
  type: ResourceType;
  location: string;
  latitude: number;
  longitude: number;
  tags: string[];
  url: string;
}

export interface MatchResult {
  job: JobPosting;
  score: number;
  matchedSkills: string[];
  missingRequiredSkills: string[];
  salaryFit: "below-target" | "overlaps-target" | "above-target";
  explanation: string[];
}
