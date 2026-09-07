/** Operational helpers that keep diagnostics useful without copying secrets. */

import { randomUUID } from "node:crypto";
import type { AuthRole, AuthSession, ApplicationEvent, ActivityActor, ActivityOperation, ActivityScope, ActivitySeverity, ActivityStatus, ActivityVisibility } from "@/types/domain";
import type { DemoRepositories } from "@/lib/repositories";
export { latestActivityStates } from "@/lib/activity-state";

const SECRET_KEY = /^(?:(?:[a-z0-9]+[_-])*(?:secret|token|api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|session[_-]?secret|auth[_-]?session[_-]?secret|password|passwd|private[_-]?key|authorization|cookie|connection[_-]?string|database[_-]?url|webhook[_-]?secret)(?:[_-][a-z0-9]+)*)$/i;
const SAFE_STATUS_KEY = /(?:configured|valid|status|enabled|only)$/i;
const BEARER_TOKEN = /\bBearer\s+[^\s,;]+/gi;
const ASSIGNMENT_SECRET = /((?:[a-z0-9]+[_-])*(?:secret|token|api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|session[_-]?secret|auth[_-]?session[_-]?secret|password|passwd|private[_-]?key|authorization|cookie|connection[_-]?string|database[_-]?url|webhook[_-]?secret|credential)(?:[_-][a-z0-9]+)*[=:])("[^"]*"|'[^']*'|[^\s]+)/gi;

export const REDACTED_VALUE = "[redacted]";
const PRIVATE_FIELD = /(?:resume|raw|payload|stack|candidate[_-]?details?|private|notes?|document[_-]?text|content)/i;
const SAFE_METADATA_KEY = /(?:count|status|mode|type|source|step|attempt|duration|result|category|enabled|configured)$/i;
const SAFE_METADATA_VALUE = /^[a-zA-Z0-9_.:/-]{1,80}$/;
const SAFE_OPERATION_ID = /^[a-zA-Z0-9_.:-]{1,100}$/;
const MAX_USER_TEXT = 240;
const SAFE_TECHNICAL_CODES = new Set([
  "operation_update", "resume_waiting", "resume_save_completed", "resume_save_job_missing", "resume_save_started", "resume_save_validation",
  "candidate_intake_saved", "candidate_intake_started", "candidate_intake_validation", "crm_workflow_validation", "employer_review_validation", "finance_workflow_validation",
  "market_intelligence_started", "market_intelligence_degraded", "market_intelligence_completed", "job_matching_completed", "job_matching_started", "job_matching_validation", "match_ready", "other_match", "provider_fallback",
  "resource_search_started", "resource_search_validation", "resource_search_degraded", "resource_search_completed", "resume_analysis_job_missing", "resume_analysis_ready", "resume_analysis_started", "resume_analysis_validation",
  "crm_workflow_started", "crm_shortlist_completed", "crm_review_completed", "crm_interview_scheduled", "consent_request_pending", "consent_evidence_recorded", "crm_follow_up_created", "consent_submission_completed", "crm_transition_completed", "crm_workflow_failed",
  "finance_workflow_started", "payment_demo_ready", "payment_demo_recorded", "document_workflow_generated", "document_review_recorded", "finance_workflow_failed",
  "employer_interest_recorded", "employer_review_recorded", "readiness_check_passed", "readiness_check_review",
  "application_packet_prepared", "application_approval_requested", "application_packet_approved", "application_batch_approved", "application_submission_ready", "application_submission_completed", "application_submission_failed", "application_packet_cancelled", "application_cover_letter_saved", "account_onboarding_started", "account_onboarding_saved", "account_onboarding_validation",
]);
const SAFE_NOTIFICATION_COPY = new Set([
  "Resume review needs a quick fix", "Resume text is required before Telos can start the review.", "Add resume text and try again.",
  "Reviewing your resume", "Telos is extracting skills and comparing them with the selected role.", "Keep this tab open while the review finishes.",
  "Resume review needs attention", "The selected role is no longer available for this review.", "Choose another role and try again.",
  "Resume review ready", "Your skills, development gaps, and explainable role matches are ready to review.", "Review the suggested skills and remove anything that does not look right.",
  "Job matching needs a quick fix", "Some profile details are missing or invalid.", "Review the profile fields and try again.",
  "Ranking job matches", "Telos is comparing the profile with available roles.", "Keep this tab open while matches are ranked.",
  "Job matches are ready", "Explainable role matches are ready to review.", "Review the matched skills and development gaps.",
  "Searching workforce support", "Telos is checking maps, workforce resources, training, and event sources.", "Keep this search open while provider results are checked.",
  "Search filters need a quick fix", "One or more search filters are not valid.", "Review the search filters and try again.",
  "Search completed with demo support", "Some provider sources were unavailable, so clearly labeled demo results may be included.", "Review the source labels and try again later for a fresh provider response.",
  "Workforce search completed", "Nearby workforce support results are ready to review.", "Review the results and open the source that fits your next step.",
  "Checking labor market sources", "Telos is checking configured labor, skills, and training providers.", "Keep this view open while sources respond.",
  "Market sources used fallback data", "One or more providers were unavailable, so the response is labeled demo or fallback data.", "Use the source labels before making a decision and retry later.",
  "Market sources are ready", "Labor, skills, and training source summaries are ready.", "Review the source metadata before using the summary.",
  "Profile needs a quick fix", "Some profile details are missing or need a different format.", "Review the highlighted fields and submit again.",
  "Saving your profile", "Your profile details are being checked and saved in the current demo workspace.", "Keep this tab open while the profile is saved.",
  "Profile saved", "Your profile is ready for resume review and job matching.", "Continue to resume review when you are ready.",
  "Account setup needs a quick fix", "Check the highlighted account details and try again.", "Review the account details and submit again.",
  "That demo email is already in use. Choose a different email or select an existing demo account.", "Use a different email or select an existing demo account.",
  "Creating your demo account", "Telos is creating a role-scoped demo workspace from the details you provided.", "Keep this tab open while the account is created.",
  "Demo account created", "Your role-scoped demo workspace is ready.", "Continue to your workspace and choose your next step.",
  "Demo account onboarding completed", "A role-scoped demo account was created.", "Review aggregate onboarding activity.",
  "Reviewed resume needs a quick fix", "Resume text or reviewed skills are missing or invalid.", "Review the resume fields and try again.",
  "Saving your reviewed resume profile", "Your reviewed skills are being saved before matching is refreshed.",
  "Reviewed resume profile saved", "Your reviewed skills are saved and your role matches have been refreshed.", "Review the refreshed matches and choose your next step.",
  "Employer review needs a quick fix", "The review action is missing required information.", "Candidate interest recorded", "Candidate review recorded", "Your interest is recorded for this consent-backed submission.", "Your review decision is recorded for this consent-backed submission.", "Wait for the recruiter to coordinate the next step.", "Review other authorized submissions when ready.",
  "Recruiter workflow needs a quick fix", "The workflow action is missing required information.", "Review the action fields and try again.",
  "Payment or document workflow needs a quick fix", "Payment or document workflow needs attention", "The workflow could not be completed with the information provided.", "Review the required links and try again.",
  "Review the workflow requirements and try again.", "Telos recorded a safe workflow update without exposing private details.", "The workflow update is ready to review.", "Review the update and continue with the next step.",
  "Application packet ready for review", "Your application packet is prepared with reviewed profile, resume evidence, and job-match context.", "Review the packet and cover letter before approval.",
  "Candidate approval is waiting", "A candidate must review and approve this packet before any submission can be recorded.", "Open the packet, review the details, and approve or edit it.",
  "Application packet approved", "Candidate approval is recorded for this application packet.", "Review the destination readiness before submitting.",
  "Application batch approved", "The selected application packets have candidate approval recorded.", "Review the destination list and submit only through supported paths.",
  "Application is ready to submit", "This destination needs a user-controlled step; Telos did not submit the application.", "Complete the guided next action in the destination site.",
  "Application submitted", "A labeled demo submission was recorded after candidate approval.", "Review the submission audit and wait for employer activity.",
  "Application submission failed", "The application could not be submitted through the available demo path.", "Review the failure state and retry when the destination is ready.",
  "Application packet cancelled", "The application packet is cancelled and no submission was made.", "Create a new packet if you want to revisit this role.",
  "Cover letter version saved", "A cover letter version is saved for candidate review.", "Review the wording and approve the packet when ready.",
]);
const lastEventAt = new WeakMap<object, number>();

export function newActivityOperationId(prefix: string): string {
  return `${prefix}-${randomUUID()}`;
}

export function redactSecretText(value: string): string {
  return value.replace(BEARER_TOKEN, `Bearer ${REDACTED_VALUE}`).replace(ASSIGNMENT_SECRET, `$1${REDACTED_VALUE}`);
}

export function redactSecrets<T>(value: T, key?: string): T {
  const normalizedKey = key?.replace(/([a-z])([A-Z])/g, "$1_$2");
  if (normalizedKey && !SAFE_STATUS_KEY.test(normalizedKey) && SECRET_KEY.test(normalizedKey)) return REDACTED_VALUE as T;
  if (typeof value === "string") return redactSecretText(value) as T;
  if (Array.isArray(value)) return value.map((item) => redactSecrets(item)) as T;
  if (value && typeof value === "object") {
    const output: Record<string, unknown> = {};
    for (const [childKey, childValue] of Object.entries(value)) output[childKey] = PRIVATE_FIELD.test(childKey) ? REDACTED_VALUE : redactSecrets(childValue, childKey);
    return output as T;
  }
  return value;
}

export function safeErrorMessage(error: unknown, fallback = "Unexpected operational error."): string {
  const message = error instanceof Error ? error.message : fallback;
  const safe = redactSecretText(message).trim();
  return safe || fallback;
}

export interface OperationalError {
  code: string;
  message: string;
  retryable: boolean;
}

export function operationalError(code: string, message: string, retryable = false): OperationalError {
  return { code, message: redactSecretText(message), retryable };
}

export function logOperationalEvent(level: "info" | "warn" | "error", event: string, context: Record<string, unknown> = {}): void {
  const payload = JSON.stringify(redactSecrets({ event, ...context, at: new Date().toISOString() }));
  console[level](payload);
}

function safeUserText(value: string, fallback: string): string {
  const printable = [...redactSecretText(value)].filter((character) => {
    const code = character.charCodeAt(0);
    return code >= 32 && code !== 127;
  }).join("");
  const redacted = printable.trim();
  return redacted.slice(0, MAX_USER_TEXT) || fallback;
}

function safeNotificationCopy(value: string, fallback: string): string {
  const safe = safeUserText(value, fallback);
  const words = safe.split(/\s+/).filter(Boolean);
  if (/\r|\n|[<>[\]{}]|(?:https?:\/\/|www\.)|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/i.test(safe) || words.length > 32 || /(?:stack trace|exception|payload|private key|authorization:)/i.test(safe)) return fallback;
  return SAFE_NOTIFICATION_COPY.has(safe) ? safe : fallback;
}

function safeNotificationText(value: string, operation: ActivityOperation, status: ActivityStatus, field: "title" | "message" | "nextAction"): string {
  const operationLabels: Record<ActivityOperation, string> = {
    "resume-analysis": "resume review",
    "job-matching": "job matching",
    "resource-search": "resource search",
    "provider-call": "provider check",
    "consent-submission": "consent workflow",
    payment: "payment workflow",
    "document-generation": "document workflow",
    "readiness-check": "readiness check",
    "candidate-intake": "candidate intake",
    "account-onboarding": "account onboarding",
    "crm-workflow": "recruiter workflow",
    "employer-review": "employer review",
    "application-pipeline": "application pipeline",
    system: "system operation",
  };
  const operationLabel = operationLabels[operation];
  const statusLabel = status === "started" ? "started" : status === "waiting" ? "is waiting" : status === "success" ? "completed" : status === "warning" ? "needs review" : status === "blocked" ? "is blocked" : "needs attention";
  const fallback = field === "title"
    ? `${operationLabel} ${statusLabel}`
    : field === "message"
      ? status === "success" ? "The workflow update is ready to review." : "Telos recorded a safe workflow update without exposing private details."
      : status === "success" ? "Review the update and continue with the next step." : "Review the workflow requirements and try again if needed.";
  return safeNotificationCopy(value, fallback);
}

function safeMetadata(metadata: Record<string, unknown> | undefined): Record<string, string | number | boolean | null> {
  if (!metadata) return {};
  const output: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(metadata)) {
    const normalizedKey = key.replace(/([a-z])([A-Z])/g, "$1_$2");
    if (PRIVATE_FIELD.test(key) || SECRET_KEY.test(normalizedKey) || !SAFE_METADATA_KEY.test(normalizedKey)) continue;
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean" || value === null) {
      if (typeof value === "string" && !SAFE_METADATA_VALUE.test(value)) continue;
      output[key] = value;
    }
  }
  return output;
}

export interface ActivityEventInput {
  operationId?: string;
  actor?: ActivityActor;
  audience?: AuthRole[];
  visibility?: ActivityVisibility;
  scope?: ActivityScope;
  operation: ActivityOperation;
  status: ActivityStatus;
  severity?: ActivitySeverity;
  title: string;
  message: string;
  technicalCode: string;
  retryable?: boolean;
  nextAction: string;
  metadata?: Record<string, unknown>;
  occurredAt?: string;
}

function severityFor(status: ActivityStatus): ActivitySeverity {
  if (status === "success") return "success";
  if (status === "warning") return "warning";
  if (status === "failed" || status === "blocked") return "error";
  return "info";
}

function uniqueRoles(roles: AuthRole[]): AuthRole[] {
  return [...new Set(roles)];
}

function eventTimestamp(repositories: DemoRepositories, requested?: string): string {
  const requestedAt = requested ? Date.parse(requested) : Date.now();
  const candidate = Number.isFinite(requestedAt) ? requestedAt : Date.now();
  const previous = lastEventAt.get(repositories) ?? 0;
  const timestamp = Math.max(candidate, previous + 1);
  lastEventAt.set(repositories, timestamp);
  return new Date(timestamp).toISOString();
}

/** Creates a safe user-facing event without accepting raw diagnostics as notification content. */
export function recordActivityEvent(repositories: DemoRepositories, input: ActivityEventInput): ApplicationEvent {
  const actor = input.actor;
  const timestamp = eventTimestamp(repositories, input.occurredAt);
  const event: ApplicationEvent = {
    id: `activity-${randomUUID().replaceAll("-", "").slice(0, 20)}`,
    operationId: input.operationId && SAFE_OPERATION_ID.test(input.operationId) ? input.operationId : `operation-${randomUUID().replaceAll("-", "").slice(0, 20)}`,
    timestamp,
    occurredAt: timestamp,
    actor,
    audience: uniqueRoles(input.audience ?? (actor ? [actor.role] : ["admin"])),
    visibility: input.visibility ?? (actor ? "workspace" : "aggregate"),
    scope: input.scope,
    operation: input.operation,
    status: input.status,
    severity: input.severity ?? severityFor(input.status),
    title: safeNotificationText(input.title, input.operation, input.status, "title"),
    message: safeNotificationText(input.message, input.operation, input.status, "message"),
    technicalCode: SAFE_TECHNICAL_CODES.has(input.technicalCode) ? input.technicalCode : "operation_update",
    retryable: Boolean(input.retryable),
    nextAction: safeNotificationText(input.nextAction, input.operation, input.status, "nextAction"),
    metadata: safeMetadata(input.metadata),
  };
  try {
    repositories.activityEvents.save(event);
  } catch (error) {
    // Configured database mode is intentionally fail-closed. A placeholder repository
    // must not turn an operational event into demo persistence or break readiness.
    logOperationalEvent("warn", "activity_event_not_persisted", { operation: event.operation, status: event.status, reason: safeErrorMessage(error, "activity repository unavailable") });
  }
  return event;
}

export function createActivityTracker(repositories: DemoRepositories, input: Omit<ActivityEventInput, "status">): { operationId: string; start: () => ApplicationEvent; transition: (update: Omit<ActivityEventInput, "operationId" | "operation" | "actor" | "audience" | "visibility" | "scope" | "metadata"> & { metadata?: Record<string, unknown> }) => ApplicationEvent } {
  const operationId = input.operationId && SAFE_OPERATION_ID.test(input.operationId) ? input.operationId : `operation-${randomUUID().replaceAll("-", "").slice(0, 20)}`;
  return {
    operationId,
    start: () => recordActivityEvent(repositories, { ...input, operationId, status: "started" }),
    transition: (update) => recordActivityEvent(repositories, { ...input, ...update, operationId }),
  };
}

function matchesScope(session: AuthSession, event: ApplicationEvent): boolean {
  const scope = event.scope;
  if (!scope) return true;
  if (session.actor.role === "candidate" && scope.candidateId && scope.candidateId !== session.actor.candidateId) return false;
  if (session.actor.role === "employer" && scope.employerId && scope.employerId !== session.actor.employerId) return false;
  if (session.actor.role === "recruiter" && scope.recruiterId && scope.recruiterId !== session.actor.recruiterId) return false;
  return true;
}

/** Returns only events the current persona is allowed to see. Admins receive aggregate events by default. */
export function visibleActivityEvents(session: AuthSession, repositories: DemoRepositories, limit = 50): ApplicationEvent[] {
  const events = repositories.activityEvents.list()
    .filter((event) => event.audience.includes(session.actor.role))
    .filter((event) => session.actor.role !== "admin" || event.visibility === "aggregate")
    .filter((event) => matchesScope(session, event))
    .sort((left, right) => right.occurredAt.localeCompare(left.occurredAt))
    .slice(0, Math.max(1, Math.min(100, limit)));
  return session.actor.role === "admin" ? events.map((event) => ({ ...event, actor: undefined, scope: undefined })) : events;
}
