import type { Application, ProviderProvenance } from "@/types/domain";

const identifierPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const emailPattern = /^[A-Z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?\.)+[A-Z]{2,}$/i;

/** Shared client/server validation for account email addresses. */
export function isValidEmail(value: string): boolean {
  return typeof value === "string" && emailPattern.test(value.trim()) && value.trim().length <= 254;
}

export function isValidId(value: string): boolean {
  return typeof value === "string" && identifierPattern.test(value);
}

export function assertValidId(value: string, label = "id"): void {
  if (!isValidId(value)) throw new Error(`${label} must be a lowercase kebab-case identifier`);
}

export function isValidDate(value: string): boolean {
  if (!datePattern.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function isValidDateTime(value: string): boolean {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)) return false;
  const parsed = new Date(value);
  const canonical = value.includes(".") ? value : value.replace("Z", ".000Z");
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString() === canonical;
}

export function assertValidDate(value: string, label = "date"): void {
  if (!isValidDate(value)) throw new Error(`${label} must be a valid YYYY-MM-DD date`);
}

export function assertValidDateTime(value: string, label = "timestamp"): void {
  if (!isValidDateTime(value)) throw new Error(`${label} must be an ISO-8601 timestamp with timezone`);
}

export function isValidMoney(value: number): boolean {
  if (!Number.isFinite(value) || value < 0) return false;
  const cents = value * 100;
  return Math.abs(Math.round(cents) - cents) <= Number.EPSILON * Math.max(1, Math.abs(cents));
}

export function assertValidMoney(value: number, label = "amount"): void {
  if (!isValidMoney(value)) throw new Error(`${label} must be a non-negative amount with at most two decimals`);
}

export function validateProviderProvenance(provenance: ProviderProvenance): string[] {
  const errors: string[] = [];
  if (!provenance.provider.trim()) errors.push("provider is required");
  if (provenance.dataMode !== "demo" && provenance.dataMode !== "live") errors.push("dataMode must be demo or live");
  if (!isValidDateTime(provenance.retrievedAt)) errors.push("retrievedAt must be an ISO-8601 timestamp with timezone");
  if (!provenance.sourceContext.trim()) errors.push("sourceContext is required");
  return errors;
}

export function validateConsentEvidence(application: Pick<Application, "candidateId" | "consentStatus" | "consentSource" | "consentActor" | "consentAt" | "consentReason">, asOf = new Date().toISOString()): string[] {
  const errors: string[] = [];
  if (application.consentStatus !== "granted") errors.push("consentStatus must be granted");
  if (!application.consentSource?.trim()) errors.push("consentSource is required");
  if (!application.consentReason?.trim()) errors.push("consentReason is required");
  if (!application.consentActor?.trim()) errors.push("consentActor is required");
  if (application.consentActor && application.consentActor !== application.candidateId) errors.push("consentActor must identify the candidate");
  if (!application.consentAt || !isValidDateTime(application.consentAt)) errors.push("consentAt must be a valid timestamp");
  if (!isValidDateTime(asOf)) errors.push("asOf must be a valid timestamp");
  if (application.consentAt && isValidDateTime(application.consentAt) && isValidDateTime(asOf) && Date.parse(application.consentAt) > Date.parse(asOf)) errors.push("consentAt cannot be in the future");
  return errors;
}

export function assertValidConsentEvidence(application: Pick<Application, "candidateId" | "consentStatus" | "consentSource" | "consentActor" | "consentAt" | "consentReason">, asOf = new Date().toISOString()): void {
  const errors = validateConsentEvidence(application, asOf);
  if (errors.length) throw new Error(`Invalid consent evidence: ${errors.join(", ")}`);
}
