import { z } from "zod";
import { isValidDateTime, isValidEmail } from "@/lib/validation";
import type { ActivityOperation, ActivitySeverity, ActivityStatus, ResourceSearchCategory, ResourceType } from "@/types/domain";

export const pipelineStageSchema = z.enum(["new", "review", "consent", "submitted", "interview", "offer", "placed", "closed"]);
const canonicalTimestampSchema = z.string().refine(isValidDateTime, "Timestamp must be canonical UTC with a Z suffix");

export const authorizedSubmissionSchema = z.object({
  reason: z.string().trim().min(1),
  actor: z.string().trim().min(1),
  timestamp: canonicalTimestampSchema,
  consentSource: z.string().trim().min(1),
});

const crmAdvanceSchema = z.object({
  applicationId: z.string().trim().min(1),
  nextStage: pipelineStageSchema,
  authorization: authorizedSubmissionSchema.optional(),
  transitionAt: canonicalTimestampSchema.optional(),
}).strict();

export const crmTransitionRequestSchema = z.union([
  crmAdvanceSchema,
  z.object({ action: z.literal("review"), applicationId: z.string().trim().min(1), transitionAt: canonicalTimestampSchema.optional() }).strict(),
  z.object({ action: z.literal("shortlist"), candidateId: z.string().trim().min(1), jobId: z.string().trim().min(1), reason: z.string().trim().min(1).max(500), transitionAt: canonicalTimestampSchema.optional() }).strict(),
  z.object({ action: z.literal("request-consent"), applicationId: z.string().trim().min(1), transitionAt: canonicalTimestampSchema.optional() }).strict(),
  z.object({ action: z.literal("record-consent"), applicationId: z.string().trim().min(1), consentSource: z.string().trim().min(1).max(200), consentAt: canonicalTimestampSchema, reason: z.string().trim().min(1).max(500), transitionAt: canonicalTimestampSchema.optional() }).strict(),
  z.object({ action: z.literal("create-follow-up"), applicationId: z.string().trim().min(1), contactId: z.string().trim().min(1), contactType: z.enum(["candidate", "employer"]), dueAt: canonicalTimestampSchema, channel: z.enum(["call", "email", "message"]), note: z.string().trim().min(1).max(500), transitionAt: canonicalTimestampSchema.optional() }).strict(),
  z.object({ action: z.literal("schedule-interview"), applicationId: z.string().trim().min(1), scheduledAt: canonicalTimestampSchema, format: z.enum(["phone", "video", "onsite"]), transitionAt: canonicalTimestampSchema.optional() }).strict(),
]);

export const employerReviewActionSchema = z.object({
  action: z.enum(["interested", "rejected"]),
  applicationId: z.string().trim().min(1),
  reason: z.string().trim().max(500).optional(),
  occurredAt: canonicalTimestampSchema.optional(),
});

export const documentKindSchema = z.enum(["candidate-submission-consent", "employer-service-agreement", "placement-invoice-agreement", "attorney-review"]);
export const financeDocumentRequestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("initiate-payment"), invoiceId: z.string().trim().min(1) }).strict(),
  z.object({ action: z.literal("record-demo-payment"), invoiceId: z.string().trim().min(1), paymentPlanId: z.string().trim().min(1).optional(), installmentId: z.string().trim().min(1).optional(), amount: z.number().finite(), recordedAt: canonicalTimestampSchema.optional() }).strict(),
  z.object({ action: z.literal("generate-document"), kind: documentKindSchema, versionLabel: z.string().trim().min(1).max(80), candidateId: z.string().trim().min(1).optional(), employerId: z.string().trim().min(1).optional(), jobId: z.string().trim().min(1).optional(), applicationId: z.string().trim().min(1).optional(), placementId: z.string().trim().min(1).optional(), invoiceId: z.string().trim().min(1).optional(), generatedAt: canonicalTimestampSchema.optional() }).strict(),
  z.object({ action: z.literal("review-document"), documentId: z.string().trim().min(1), decision: z.enum(["approve", "reject"]), note: z.string().trim().min(1).max(500), reviewedAt: canonicalTimestampSchema.optional() }).strict(),
]);

export const applicationPipelineRequestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create-packet"), candidateId: z.string().trim().min(1), jobId: z.string().trim().min(1), occurredAt: canonicalTimestampSchema.optional() }).strict(),
  z.object({ action: z.literal("save-cover-letter"), packetId: z.string().trim().min(1), content: z.string().trim().min(1).max(8_000), label: z.string().trim().min(1).max(100).optional(), occurredAt: canonicalTimestampSchema.optional() }).strict(),
  z.object({ action: z.literal("regenerate-cover-letter"), packetId: z.string().trim().min(1), occurredAt: canonicalTimestampSchema.optional() }).strict(),
  z.object({ action: z.literal("request-approval"), packetId: z.string().trim().min(1), occurredAt: canonicalTimestampSchema.optional() }).strict(),
  z.object({ action: z.literal("approve"), packetId: z.string().trim().min(1), approvalSource: z.literal("candidate_review"), approvedAt: canonicalTimestampSchema.optional() }).strict(),
  z.object({ action: z.literal("batch-approve"), packetIds: z.array(z.string().trim().min(1)).min(1).max(50), approvalSource: z.literal("selected_batch_review"), approvedAt: canonicalTimestampSchema.optional() }).strict(),
  z.object({ action: z.literal("submit"), packetId: z.string().trim().min(1), submittedAt: canonicalTimestampSchema.optional() }).strict(),
  z.object({ action: z.literal("retry"), packetId: z.string().trim().min(1), occurredAt: canonicalTimestampSchema.optional() }).strict(),
  z.object({ action: z.literal("cancel"), packetId: z.string().trim().min(1), occurredAt: canonicalTimestampSchema.optional() }).strict(),
]);

export const eventActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("rsvp"), eventId: z.string().trim().min(1), candidateId: z.string().trim().min(1) }),
  z.object({
    action: z.literal("follow-up"),
    eventId: z.string().trim().min(1),
    dueAt: canonicalTimestampSchema,
    contacts: z.array(z.object({ contactId: z.string().trim().min(1), contactType: z.enum(["candidate", "employer"]) })).min(1),
  }),
]);

export const activityStatusSchema = z.enum(["started", "waiting", "success", "warning", "failed", "blocked"] satisfies [ActivityStatus, ...ActivityStatus[]]);
export const activitySeveritySchema = z.enum(["info", "success", "warning", "error"] satisfies [ActivitySeverity, ...ActivitySeverity[]]);
export const activityOperationSchema = z.enum(["resume-analysis", "job-matching", "resource-search", "provider-call", "consent-submission", "payment", "document-generation", "readiness-check", "candidate-intake", "account-onboarding", "crm-workflow", "employer-review", "application-pipeline", "system"] satisfies [ActivityOperation, ...ActivityOperation[]]);
export const activityEventRequestSchema = z.object({
  operation: activityOperationSchema,
  status: activityStatusSchema,
  severity: activitySeveritySchema.optional(),
  title: z.string().trim().min(1).max(160),
  message: z.string().trim().min(1).max(500),
  technicalCode: z.string().trim().min(1).max(80).regex(/^[a-zA-Z0-9_.-]+$/),
  retryable: z.boolean().default(false),
  nextAction: z.string().trim().min(1).max(240),
  operationId: z.string().trim().min(1).max(100).optional(),
}).strict();

export const resourceTypeSchema = z.enum(["american-job-center", "wioa-training", "apprenticeship", "community-college", "nonprofit", "recruiter", "event"] satisfies [ResourceType, ...ResourceType[]]);
export const resourceCategorySchema = z.enum(["all", "resources", "training", "events"] satisfies [ResourceSearchCategory, ...ResourceSearchCategory[]]);
const resourceRadiusSchema = z.preprocess(
  (value) => value === undefined ? 25 : value,
  z.union([
    z.number(),
    z.string().trim().refine((value) => Number.isFinite(Number(value)), "Radius must be a number").transform(Number),
  ]).pipe(z.number().finite("Radius must be a number").min(1, "Radius must be at least 1 mile").max(250, "Radius cannot exceed 250 miles")),
);
export const resourceSearchQuerySchema = z.object({
  location: z.string().trim().min(2, "Location or ZIP must be at least 2 characters").max(120, "Location must be 120 characters or fewer").default("Chicago, IL"),
  radiusMiles: resourceRadiusSchema,
  type: z.array(resourceTypeSchema).max(7, "Too many resource types").default([]),
  category: resourceCategorySchema.default("all"),
  keyword: z.string().trim().max(120, "Keyword must be 120 characters or fewer").optional(),
  provider: z.string().trim().max(120, "Provider must be 120 characters or fewer").optional(),
  tag: z.string().trim().max(80, "Tag must be 80 characters or fewer").optional(),
}).strict();

export const resumeAnalysisRequestSchema = z.object({
  candidateId: z.string().trim().min(1).optional(),
  text: z.string().trim().min(1).max(100_000),
  jobId: z.string().trim().min(1).optional(),
});

const skillListSchema = z.array(z.string().trim().min(1).max(80)).max(40);

export const candidateIntakeSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(120),
  email: z.string().trim().refine(isValidEmail, "Enter a valid email address").max(254),
  location: z.string().trim().min(2, "Location or ZIP is required").max(120),
  targetRoles: z.array(z.string().trim().min(1).max(100)).min(1, "Add at least one target role").max(8),
  skills: skillListSchema.min(1, "Add at least one skill"),
  workModes: z.array(z.enum(["remote", "hybrid", "onsite"])).min(1, "Choose at least one work preference"),
  notes: z.string().trim().max(2_000).optional().default(""),
});

const onboardingBaseSchema = z.object({
  role: z.enum(["candidate", "employer", "recruiter"]),
  email: z.string().trim().refine(isValidEmail, "Enter a valid work email address").max(254),
  password: z.string().min(12, "Use at least 12 characters").max(128, "Use at most 128 characters"),
}).strict();

export const onboardingRequestSchema = z.discriminatedUnion("role", [
  onboardingBaseSchema.extend({
    role: z.literal("candidate"),
    name: z.string().trim().min(2, "Name must be at least 2 characters").max(120),
    location: z.string().trim().min(2, "Location or ZIP is required").max(120),
    targetRoles: z.array(z.string().trim().min(1).max(100)).min(1, "Add at least one target role").max(8),
    workModes: z.array(z.enum(["remote", "hybrid", "onsite"])).min(1, "Choose at least one work preference"),
  }),
  onboardingBaseSchema.extend({
    role: z.literal("employer"),
    companyName: z.string().trim().min(2, "Company name is required").max(160),
    contactName: z.string().trim().min(2, "Contact name is required").max(120),
    location: z.string().trim().min(2, "Hiring location is required").max(120),
    hiringNeed: z.string().trim().min(2, "Add a role or hiring need").max(160),
    notes: z.string().trim().max(2_000).optional().default(""),
  }),
  onboardingBaseSchema.extend({
    role: z.literal("recruiter"),
    name: z.string().trim().min(2, "Recruiter or agency name is required").max(160),
    focus: z.string().trim().min(2, "Add a recruiting focus").max(160),
    geography: z.string().trim().min(2, "Add a target geography").max(120),
    connectionNeeds: z.string().trim().min(2, "Describe the connection need").max(240),
    notes: z.string().trim().max(2_000).optional().default(""),
  }),
]);

export const organizationCreateRequestSchema = z.object({
  type: z.enum(["employer", "recruiter"]),
  name: z.string().trim().min(2, "Organization name is required").max(160),
  hiringIntent: z.string().trim().min(2).max(160).optional(),
  recruitingFocus: z.string().trim().min(2).max(160).optional(),
  geography: z.string().trim().min(2).max(120).optional(),
}).strict();

export const invitationCreateRequestSchema = z.object({
  organizationId: z.string().trim().min(1),
  email: z.string().trim().refine(isValidEmail, "Enter a valid invitation email address").max(254),
  role: z.enum(["admin", "member"]),
}).strict();

const employerJobPostingBaseSchema = z.object({
  title: z.string().trim().min(2, "Job title is required").max(160),
  location: z.string().trim().min(2, "Hiring location is required").max(120),
  workMode: z.enum(["remote", "hybrid", "onsite"]).default("hybrid"),
  salaryMin: z.number().finite().min(0).max(1_000_000),
  salaryMax: z.number().finite().min(0).max(1_000_000),
  level: z.string().trim().min(2).max(80).default("not specified"),
  requiredSkills: skillListSchema.default([]),
  preferredSkills: skillListSchema.default([]),
  openings: z.number().int().min(1).max(100).default(1),
  status: z.enum(["draft", "active", "paused", "archived"]).default("draft"),
}).strict();

export const employerJobPostingSchema = employerJobPostingBaseSchema.refine((value) => value.salaryMax >= value.salaryMin, "Maximum salary must be greater than or equal to minimum salary");

export const employerJobPostingUpdateSchema = employerJobPostingBaseSchema.partial().extend({
  id: z.string().trim().min(1),
  status: z.enum(["draft", "active", "paused", "archived"]).optional(),
}).strict().refine((value) => value.salaryMin === undefined || value.salaryMax === undefined || value.salaryMax >= value.salaryMin, "Maximum salary must be greater than or equal to minimum salary");

export const signInRequestSchema = z.object({
  email: z.string().trim().max(254),
  password: z.string().min(1).max(128),
  code: z.string().regex(/^\d{6}$/).optional(),
}).strict();

export const verificationRequestSchema = z.object({
  action: z.enum(["request", "readiness"]).default("readiness"),
}).strict();

export const resumeSaveSchema = z.object({
  text: z.string().trim().min(1, "Resume text is required").max(100_000),
  fileName: z.string().trim().min(1).max(120).default("resume.txt"),
  skills: skillListSchema,
  jobId: z.string().trim().min(1).optional(),
});

export type CRMTransitionRequest = z.infer<typeof crmTransitionRequestSchema>;
export type EventActionRequest = z.infer<typeof eventActionSchema>;
export type CandidateIntakeRequest = z.infer<typeof candidateIntakeSchema>;
export type ResumeSaveRequest = z.infer<typeof resumeSaveSchema>;
export type ApplicationPipelineRequest = z.infer<typeof applicationPipelineRequestSchema>;
export type EmployerJobPostingRequest = z.infer<typeof employerJobPostingSchema>;
export type EmployerJobPostingUpdateRequest = z.infer<typeof employerJobPostingUpdateSchema>;
