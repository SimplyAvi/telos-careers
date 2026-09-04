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

export const crmTransitionRequestSchema = z.object({
  applicationId: z.string().trim().min(1),
  nextStage: pipelineStageSchema,
  authorization: authorizedSubmissionSchema.optional(),
  transitionAt: canonicalTimestampSchema.optional(),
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
  text: z.string().trim().min(1).max(100_000),
  jobId: z.string().trim().min(1).optional(),
});

export type CRMTransitionRequest = z.infer<typeof crmTransitionRequestSchema>;
export type EventActionRequest = z.infer<typeof eventActionSchema>;
