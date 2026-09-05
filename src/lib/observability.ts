/** Operational helpers that keep diagnostics useful without copying secrets. */

const SECRET_KEY = /^(?:(?:[a-z0-9]+[_-])*(?:secret|token|api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|session[_-]?secret|auth[_-]?session[_-]?secret|password|passwd|private[_-]?key|authorization|cookie|connection[_-]?string|database[_-]?url|webhook[_-]?secret)(?:[_-][a-z0-9]+)*)$/i;
const SAFE_STATUS_KEY = /(?:configured|valid|status|enabled|only)$/i;
const BEARER_TOKEN = /\bBearer\s+[^\s,;]+/gi;
const ASSIGNMENT_SECRET = /((?:[a-z0-9]+[_-])*(?:secret|token|api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|session[_-]?secret|auth[_-]?session[_-]?secret|password|passwd|private[_-]?key|authorization|cookie|connection[_-]?string|database[_-]?url|webhook[_-]?secret|credential)(?:[_-][a-z0-9]+)*[=:])("[^"]*"|'[^']*'|[^\s]+)/gi;

export const REDACTED_VALUE = "[redacted]";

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
    for (const [childKey, childValue] of Object.entries(value)) output[childKey] = redactSecrets(childValue, childKey);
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
