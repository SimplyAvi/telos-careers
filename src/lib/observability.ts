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
  return safe;
}

function safeNotificationText(value: string, operation: ActivityOperation, status: ActivityStatus, field: "title" | "message" | "nextAction"): string {
  const operationLabel: Record<ActivityOperation, string> = {
    "resume-analysis": "resume review",
    "job-matching": "job matching",
    "resource-search": "resource search",
    "provider-call": "provider check",
    "consent-submission": "consent workflow",
    payment: "payment workflow",
    "document-generation": "document workflow",
    "readiness-check": "readiness check",
    "candidate-intake": "candidate intake",
    "crm-workflow": "recruiter workflow",
    "employer-review": "employer review",
    system: "system operation",
  }[operation];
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
    technicalCode: safeUserText(input.technicalCode, "operation_update").replace(/[^a-zA-Z0-9_.-]/g, "_").slice(0, 80),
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
  return repositories.activityEvents.list()
    .filter((event) => event.audience.includes(session.actor.role))
    .filter((event) => session.actor.role !== "admin" || event.visibility === "aggregate")
    .filter((event) => matchesScope(session, event))
    .sort((left, right) => right.occurredAt.localeCompare(left.occurredAt))
    .slice(0, Math.max(1, Math.min(100, limit)));
}
