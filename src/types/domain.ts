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

export type RecordStatus = "draft" | "active" | "paused" | "archived";
export type PipelineStage = "new" | "review" | "consent" | "submitted" | "interview" | "offer" | "placed" | "closed";
export type PaymentStatus = "not-billed" | "pending" | "paid" | "overdue" | "waived";
export type AgreementStatus = "not-started" | "sent" | "under-review" | "signed" | "expired";
export type ProviderDataMode = "demo" | "live";

export interface ProviderProvenance {
  provider: string;
  dataMode: ProviderDataMode;
  retrievedAt: string;
  sourceContext: string;
}

export interface AuthorizedSubmission {
  reason: string;
  actor: string;
  timestamp: string;
  consentSource: string;
}

export interface CandidateProfile {
  id: string;
  name: string;
  location: string;
  targetTitle: string;
  careerStage: CareerStage;
  workModes: WorkMode[];
  skills: string[];
  salaryTarget: number;
  email?: string;
  resumeId?: string;
  consentStatus?: "requested" | "granted" | "declined" | "expired";
}

export interface Resume {
  id: string;
  candidateId: string;
  fileName: string;
  text: string;
  skills: string[];
  titles: string[];
  updatedAt: string;
  source: "upload" | "profile-import" | "demo";
}

export interface Employer { id: string; name: string; industry: string; location: string; contactName: string; status: RecordStatus; }
export interface Recruiter { id: string; name: string; email: string; agencyId: string; active: boolean; }
export interface Agency { id: string; name: string; recruiters: string[]; placementFeePercent: number; }
export interface JobOrder { id: string; employerId: string; title: string; openings: number; status: RecordStatus; feeTermsId?: string; }
export interface Application { id: string; candidateId: string; jobId: string; stage: PipelineStage; appliedAt: string; ownerId: string; notes: string[]; consentStatus?: "requested" | "granted" | "declined" | "expired"; consentSource?: string; consentActor?: string; consentAt?: string; authorizedSubmission?: AuthorizedSubmission; }
export interface Submission { id: string; applicationId: string; employerId: string; consentAt?: string; submittedAt?: string; status: "pending-consent" | "submitted" | "rejected"; }
export interface Interview { id: string; applicationId: string; scheduledAt: string; format: "phone" | "video" | "onsite"; status: "scheduled" | "completed" | "cancelled"; }
export interface Placement { id: string; applicationId: string; startDate: string; salary: number; feeAmount: number; guaranteeDays: number; status: "active" | "ended"; }
export interface Invoice { id: string; placementId: string; amount: number; dueDate: string; status: PaymentStatus; }
export interface Agreement { id: string; kind: "representation" | "employer-placement"; partyId: string; status: AgreementStatus; attorneyReviewRequired: boolean; termsSummary: string; }
export interface PaymentPlan { id: string; invoiceId: string; installments: number; nextDueDate: string; status: PaymentStatus; }

export interface CareerEvent { id: string; name: string; host: string; startsAt: string; location: string; latitude: number; longitude: number; tags: string[]; capacity: number; }
export interface RSVP { id: string; eventId: string; candidateId: string; status: "going" | "waitlisted" | "cancelled"; checkedIn: boolean; }
export interface EventFollowUp { id: string; eventId: string; contactId: string; contactType: "candidate" | "employer"; dueAt: string; channel: "call" | "email" | "message"; status: "open" | "done"; }
export interface TrainingProgram { id: string; name: string; provider: string; location: string; occupations: string[]; funding: string[]; url: string; }
export interface IntegrationStatus { name: string; configured: boolean; configurationStatus: "configured" | "missing"; dataMode: "demo"; source: string; message: string; }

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
  provenance: ProviderProvenance;
}

export interface MatchResult {
  job: JobPosting;
  score: number;
  matchedSkills: string[];
  missingRequiredSkills: string[];
  salaryFit: "below-target" | "overlaps-target" | "above-target";
  explanation: string[];
}
