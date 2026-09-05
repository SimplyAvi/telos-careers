import { z } from "zod";
import { isValidDateTime } from "@/lib/validation";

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

export const eventActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("rsvp"), eventId: z.string().trim().min(1), candidateId: z.string().trim().min(1) }),
  z.object({
    action: z.literal("follow-up"),
    eventId: z.string().trim().min(1),
    dueAt: canonicalTimestampSchema,
    contacts: z.array(z.object({ contactId: z.string().trim().min(1), contactType: z.enum(["candidate", "employer"]) })).min(1),
  }),
]);

export const resumeAnalysisRequestSchema = z.object({
  candidateId: z.string().trim().min(1).optional(),
  text: z.string().trim().min(1).max(100_000),
  jobId: z.string().trim().min(1).optional(),
});

const skillListSchema = z.array(z.string().trim().min(1).max(80)).max(40);

export const candidateIntakeSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(120),
  email: z.string().trim().email("Enter a valid email address").max(254),
  location: z.string().trim().min(2, "Location or ZIP is required").max(120),
  targetRoles: z.array(z.string().trim().min(1).max(100)).min(1, "Add at least one target role").max(8),
  skills: skillListSchema.min(1, "Add at least one skill"),
  workModes: z.array(z.enum(["remote", "hybrid", "onsite"])).min(1, "Choose at least one work preference"),
  notes: z.string().trim().max(2_000).optional().default(""),
});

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
