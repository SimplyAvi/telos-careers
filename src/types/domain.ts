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
export type PaymentProviderMode = "demo" | "live";
export type PaymentReadiness = "ready" | "not-configured" | "disabled";
export type DocumentKind = "candidate-submission-consent" | "employer-service-agreement" | "placement-invoice-agreement" | "attorney-review";
export type DocumentStatus = "draft" | "generated" | "sent" | "under-review" | "signed" | "rejected" | "expired";
export type DocumentSignerRole = "candidate" | "employer" | "recruiter" | "attorney";
export type ProviderDataMode = "demo" | "live";
export type ProviderReadiness = "ready" | "missing" | "disabled";
export type ProviderCredentialStatus = "ready" | "missing" | "not-required";
export type AuthRole = "candidate" | "recruiter" | "admin" | "employer" | "auditor" | "service";
/** Roles that belong to the platform itself rather than to a candidate or an organization. */
export type PlatformRole = Extract<AuthRole, "admin" | "auditor" | "service">;
export type AuthMode = "demo" | "provider";
export type DemoAccountSource = "seeded" | "created";
export type AccountType = "candidate" | "organization";
export type OrganizationType = "employer" | "recruiter";
export type OrganizationRole = "owner" | "admin" | "member";
export type VerificationStatus = "unverified" | "pending" | "verified" | "not-configured";
export type CredentialMode = "password" | "demo-placeholder" | "provider-managed" | "not-configured";
export type InvitationStatus = "pending" | "accepted" | "revoked" | "expired";
export type AuthEventType = "sign-up" | "sign-in" | "sign-in-locked" | "sign-out" | "session-recovery" | "verification-requested" | "invitation-created" | "organization-created" | "access-denied";

export type ActivityStatus = "started" | "waiting" | "success" | "warning" | "failed" | "blocked";
export type ActivitySeverity = "info" | "success" | "warning" | "error";
export type ActivityVisibility = "workspace" | "aggregate";
export type ActivityOperation =
  | "resume-analysis"
  | "job-matching"
  | "resource-search"
  | "provider-call"
  | "consent-submission"
  | "payment"
  | "document-generation"
  | "readiness-check"
  | "candidate-intake"
  | "account-onboarding"
  | "crm-workflow"
  | "employer-review"
  | "application-pipeline"
  | "system";

export interface ActivityScope {
  candidateId?: string;
  employerId?: string;
  recruiterId?: string;
  entityId?: string;
  entityType?: string;
}

export interface ActivityActor {
  id: string;
  role: AuthRole;
}

export interface ApplicationEvent {
  id: string;
  operationId: string;
  timestamp: string;
  occurredAt: string;
  actor?: ActivityActor;
  audience: AuthRole[];
  visibility: ActivityVisibility;
  scope?: ActivityScope;
  operation: ActivityOperation;
  status: ActivityStatus;
  severity: ActivitySeverity;
  title: string;
  message: string;
  technicalCode: string;
  retryable: boolean;
  nextAction: string;
  metadata: Record<string, string | number | boolean | null>;
}

export interface AuthActor {
  id: string;
  displayName: string;
  role: AuthRole;
  candidateId?: string;
  recruiterId?: string;
  employerId?: string;
  userId?: string;
  organizationId?: string;
  organizationRole?: OrganizationRole;
}

export interface AuthSession {
  actor: AuthActor;
  mode: AuthMode;
  persona: string;
}

/** Provider-neutral identity records. Passwords and raw verification tokens are never stored here. */
export interface AuthUser {
  id: string;
  displayName: string;
  email: string;
  emailVerificationStatus: VerificationStatus;
  credentialMode: CredentialMode;
  /** scrypt hash string; the plain password is never stored or logged. */
  passwordHash?: string;
  /** Set for platform admin, auditor and service accounts, which have no candidate or organization scope. */
  platformRole?: PlatformRole;
  /** SHA-256 of a service account's API key; the key itself is shown once at creation. */
  apiKeyHash?: string;
  failedSignIns?: number;
  lockedUntil?: string;
  /** Hex secret for the admin one-time code (RFC 6238 TOTP); totpLastStep blocks reusing a code. */
  totpSecret?: string;
  totpLastStep?: number;
  candidateId?: string;
  employerId?: string;
  recruiterId?: string;
  createdAt: string;
  updatedAt: string;
}

/** Append-only, hash-chained record of an access decision. Holds identifiers only, never emails or record contents. */
export interface AccessAuditRecord {
  id: string;
  sequence: number;
  occurredAt: string;
  decision: "allow" | "deny";
  reason: string;
  permission: string;
  method: string;
  path: string;
  actorUserId?: string;
  actorRole?: AuthRole;
  organizationId?: string;
  organizationRole?: OrganizationRole;
  authMethod?: "session" | "api-key" | "demo-persona";
  resourceType?: string;
  resourceId?: string;
  previousHash: string;
  hash: string;
}

export interface AuthAccount {
  id: string;
  userId: string;
  type: AccountType;
  organizationId?: string;
  provider: string;
  providerSubject?: string;
  createdAt: string;
}

export interface AuthSessionRecord {
  id: string;
  userId: string;
  organizationId?: string;
  role: AuthRole;
  organizationRole?: OrganizationRole;
  mode: AuthMode;
  createdAt: string;
  expiresAt: string;
}

export interface Organization {
  id: string;
  type: OrganizationType;
  name: string;
  ownerUserId: string;
  hiringIntent?: string;
  recruitingFocus?: string;
  geography?: string;
  createdAt: string;
  updatedAt: string;
}

export interface OrganizationMembership {
  id: string;
  organizationId: string;
  userId: string;
  role: OrganizationRole;
  status: "active" | "invited" | "removed";
  createdAt: string;
}

export interface OrganizationInvitation {
  id: string;
  organizationId: string;
  email: string;
  role: Exclude<OrganizationRole, "owner">;
  invitedByUserId: string;
  status: InvitationStatus;
  delivery: "simulated" | "provider" | "not-configured";
  createdAt: string;
  expiresAt: string;
}

export interface VerificationRequest {
  id: string;
  userId: string;
  email: string;
  status: VerificationStatus;
  delivery: "simulated" | "provider" | "not-configured";
  requestedAt: string;
  expiresAt: string;
}

export interface AuthEvent {
  id: string;
  type: AuthEventType;
  userId?: string;
  organizationId?: string;
  outcome: "success" | "failed" | "blocked" | "not-configured";
  occurredAt: string;
  metadata: Record<string, string | number | boolean | null>;
}

export interface DemoAccount {
  id: string;
  persona: string;
  role: AuthRole;
  displayName: string;
  initials: string;
  source: DemoAccountSource;
  createdAt: string;
  email?: string;
  candidateId?: string;
  employerId?: string;
  recruiterId?: string;
  authAccountId?: string;
  organizationId?: string;
}

export interface GeoPoint {
  latitude: number;
  longitude: number;
}

export interface PersistenceMetadata {
  createdAt: string;
  updatedAt: string;
  version: number;
}

export type Persisted<T extends { id: string }> = T & PersistenceMetadata;

export interface ProviderProvenance {
  provider: string;
  dataMode: ProviderDataMode;
  retrievedAt: string;
  sourceContext: string;
}

export interface ProviderResponseMetadata {
  provider: string;
  dataMode: ProviderDataMode;
  readiness: ProviderReadiness;
  credentialStatus: ProviderCredentialStatus;
  retrievedAt: string;
  fallbackReason?: string;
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
  targetRoles?: string[];
  careerStage: CareerStage;
  workModes: WorkMode[];
  skills: string[];
  salaryTarget: number;
  email?: string;
  notes?: string;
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

export interface ResumeVersion {
  id: string;
  resumeId: string;
  candidateId: string;
  version: number;
  fileName: string;
  text: string;
  skills: string[];
  titles: string[];
  source: Resume["source"];
  createdAt: string;
  updatedAt: string;
}

export interface ResumeSkillEvidence {
  id: string;
  resumeId: string;
  resumeVersionId: string;
  candidateId: string;
  skill: string;
  evidenceText: string;
  status: "candidate-reviewed" | "accepted" | "rejected";
  source: "resume-text" | "candidate-review";
  createdAt: string;
  updatedAt: string;
}

export interface Employer { id: string; organizationId?: string; name: string; industry: string; location: string; contactName: string; status: RecordStatus; workEmail?: string; hiringNeed?: string; notes?: string; }
export interface Recruiter { id: string; organizationId?: string; name: string; email: string; agencyId: string; active: boolean; focus?: string; geography?: string; connectionNeeds?: string; notes?: string; }
export interface Agency { id: string; organizationId?: string; name: string; recruiters: string[]; placementFeePercent: number; }
export interface JobOrder { id: string; organizationId?: string; creatorUserId?: string; employerId: string; title: string; openings: number; status: RecordStatus; recruiterId?: string; jobId?: string; feeTermsId?: string; requiredSkills?: string[]; salaryMin?: number; salaryMax?: number; workMode?: WorkMode; createdAt?: string; updatedAt?: string; }
export interface Application { id: string; organizationId?: string; candidateId: string; jobId: string; stage: PipelineStage; appliedAt: string; ownerId: string; notes: string[]; consentStatus?: "requested" | "granted" | "declined" | "expired"; consentSource?: string; consentActor?: string; consentAt?: string; consentReason?: string; authorizedSubmission?: AuthorizedSubmission; }
export interface Submission { id: string; applicationId: string; employerId: string; consentAt?: string; submittedAt?: string; status: "pending-consent" | "submitted" | "rejected"; reason?: string; }
export type ApplicationPacketStatus = "draft" | "ready_for_review" | "approved_by_candidate" | "submitted" | "failed" | "cancelled";
export type ApplicationDestinationCapability = "demo" | "supported_api" | "assisted_form_fill" | "unsupported" | "needs_user_login";
export type ApplicationSubmissionStatus = "not_started" | "ready_to_submit" | "submitted" | "failed" | "cancelled";
export type ApplicationApprovalSource = "candidate_review" | "selected_batch_review" | "recruiter_request";

export interface ApplicationDestination {
  id: string;
  label: string;
  kind: "internal_job_board" | "external_job_board_api" | "company_site";
  provider: string;
  capability: ApplicationDestinationCapability;
  dataMode: ProviderDataMode;
  ready: boolean;
  requiresUserLogin: boolean;
  supportsSubmission: boolean;
  message: string;
  nextAction: string;
}

export interface CoverLetterVersion {
  id: string;
  applicationId: string;
  version: number;
  label: string;
  content: string;
  source: "deterministic_demo" | "live_provider" | "candidate_edited";
  evidence: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ApplicationPacket {
  id: string;
  applicationId: string;
  candidateId: string;
  jobId: string;
  employerId?: string;
  packetVersion: number;
  status: ApplicationPacketStatus;
  destination: ApplicationDestination;
  candidateSummary: { name: string; email?: string; location: string; targetRoles: string[] };
  resumeEvidenceSummary: string[];
  reviewedSkills: string[];
  workPreferences: WorkMode[];
  availability?: string;
  salaryExpectation?: number;
  matchRationale: string[];
  attachments: Array<{ kind: "resume" | "portfolio" | "other"; fileName: string; source: "profile" | "candidate" | "demo"; included: boolean }>;
  coverLetterVersionId?: string;
  approvedPacketVersion?: number;
  approvedCoverLetterVersionId?: string;
  approvedDestinationId?: string;
  submissionStatus: ApplicationSubmissionStatus;
  failureReason?: string;
  retryable: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ApplicationAuditRecord {
  id: string;
  applicationId: string;
  candidateId: string;
  jobId: string;
  employerId?: string;
  destinationId: string;
  packetVersion: number;
  coverLetterVersion?: string;
  actorId: string;
  actorRole: AuthRole;
  timestamp: string;
  action: "prepared" | "cover_letter_saved" | "approval_requested" | "approved" | "batch_approved" | "submission_attempted" | "submitted" | "failed" | "cancelled";
  approvalSource?: ApplicationApprovalSource;
  submissionStatus: ApplicationSubmissionStatus;
  failureReason?: string;
  retryable: boolean;
}

export interface AssistedFormField {
  field: string;
  value: string;
  source: "candidate_profile" | "resume_evidence" | "job_context" | "candidate_input" | "not_available";
  required: boolean;
}

export interface AssistedFormFillGuide {
  destination: ApplicationDestination;
  fields: AssistedFormField[];
  checklist: string[];
}
export interface Interview { id: string; applicationId: string; eventId?: string; scheduledAt: string; format: "phone" | "video" | "onsite"; status: "scheduled" | "completed" | "cancelled"; }
export interface Placement { id: string; applicationId: string; eventId?: string; startDate: string; salary: number; feeAmount: number; guaranteeDays: number; status: "active" | "ended"; }
export interface FeeTerms { id: string; basis: "salary-percent" | "flat-fee"; percent?: number; flatAmount?: number; currency: "USD"; guaranteeDays: number; payer: "employer" | "candidate"; attorneyReviewRequired: boolean; }
export interface Invoice { id: string; placementId: string; amount: number; currency?: "USD"; issuedAt?: string; dueDate: string; status: PaymentStatus; feeTermsId?: string; }
export interface Agreement { id: string; kind: "representation" | "employer-placement"; partyId: string; status: AgreementStatus; attorneyReviewRequired: boolean; termsSummary: string; reviewNotes?: string[]; }
export interface PaymentPlanInstallment { id: string; paymentPlanId: string; installmentNumber: number; amount: number; dueDate: string; status: PaymentStatus; }
export interface PaymentPlan { id: string; invoiceId: string; installments: number; installmentAmount?: number; installmentAmounts?: number[]; installmentSchedule: PaymentPlanInstallment[]; nextDueDate?: string; status: PaymentStatus; }
export interface PaymentRecord { id: string; invoiceId: string; paymentPlanId?: string; installmentId?: string; amount: number; currency: "USD"; status: "initiated" | "succeeded" | "failed"; recordedAt: string; providerMode: PaymentProviderMode; providerReference: string; }
export interface PaymentCapability { provider: string; mode: PaymentProviderMode; readiness: PaymentReadiness; dataMode: ProviderDataMode; liveClientEnabled: boolean; demoOnly: boolean; fallbackReason: string; }
export interface WorkflowDocument {
  id: string;
  kind: DocumentKind;
  status: DocumentStatus;
  versionLabel: string;
  generatedAt: string;
  requiredSignerRole: DocumentSignerRole;
  templateLabel: string;
  candidateId?: string;
  employerId?: string;
  jobId?: string;
  applicationId?: string;
  placementId?: string;
  invoiceId?: string;
  attorneyReviewRequired: boolean;
  attorneyReviewed: boolean;
  attorneyReviewedAt?: string;
  reviewNotes: string[];
}

export interface CareerEvent { id: string; name: string; host: string; startsAt: string; location: string; latitude: number; longitude: number; tags: string[]; capacity: number; registrationUrl?: string; }
export interface RSVP { id: string; eventId: string; candidateId: string; status: "going" | "waitlisted" | "cancelled"; checkedIn: boolean; }
export interface EventFollowUp { id: string; eventId: string; contactId: string; contactType: "candidate" | "employer"; dueAt: string; channel: "call" | "email" | "message"; status: "open" | "done"; }
export interface FollowUpTask { id: string; applicationId: string; contactId: string; contactType: "candidate" | "employer"; dueAt: string; channel: "call" | "email" | "message"; status: "open" | "done"; note: string; createdBy: string; createdAt: string; }
export interface EmployerReview { id: string; applicationId: string; employerId: string; action: "interested" | "rejected"; reason?: string; actor: string; createdAt: string; }
export interface EventAttendee { id: string; eventId: string; contactId: string; contactType: "candidate" | "employer"; tags: string[]; checkedIn: boolean; notes?: string[]; }
export interface EventOutcome { eventId: string; attendeeCount: number; employerLeads: number; candidateReferrals: number; interviewsScheduled: number; placementsAttributed: number; }
export interface TrainingProgram {
  id: string;
  name: string;
  provider: string;
  credential: string;
  duration: string;
  cost?: number;
  mode: "online" | "in-person" | "hybrid";
  location: string;
  latitude: number;
  longitude: number;
  eligibilityTags: string[];
  occupations: string[];
  funding: string[];
  url: string;
  provenance: ProviderProvenance;
  dataMode: ProviderDataMode;
}
export interface IntegrationStatus {
  name: string;
  configured: boolean;
  configurationStatus: "configured" | "missing";
  credentialStatus: ProviderCredentialStatus;
  readiness: ProviderReadiness;
  endpointConfigured: boolean;
  liveCapable: boolean;
  dataMode: ProviderDataMode;
  source: string;
  message: string;
  fallbackReason?: string;
  capabilities: string[];
}

export type ResourceSearchCategory = "all" | "resources" | "training" | "events";
export interface ResourceSearchRequest {
  location: string;
  radiusMiles: number;
  resourceTypes?: ResourceType[];
  category?: ResourceSearchCategory;
  keyword?: string;
  provider?: string;
  tag?: string;
}
export interface ResourceSearchResult {
  request: ResourceSearchRequest;
  center: GeoPoint | null;
  resources: WorkforceResource[];
  trainingPrograms: TrainingProgram[];
  dataMode: ProviderDataMode;
  source: string;
  message: string;
}
export interface EventDiscoveryResult { location: string; radiusMiles: number; center: GeoPoint | null; events: CareerEvent[]; dataMode: ProviderDataMode; source: string; }
export interface PipelineSummary { counts: Record<PipelineStage, number>; total: number; active: number; nextActions: Array<{ applicationId: string; stage: PipelineStage; action: string }>; }
export interface AvailabilitySlot { id: string; startsAt: string; endsAt: string; timezone: string; }

export interface JobPosting {
  id: string;
  organizationId?: string;
  employerId?: string;
  recruiterId?: string;
  creatorUserId?: string;
  status?: RecordStatus;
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
  createdAt?: string;
  updatedAt?: string;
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
