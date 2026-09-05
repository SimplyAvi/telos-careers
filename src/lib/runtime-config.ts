import packageJson from "../../package.json";
import { getIntegrationStatuses, getPaymentCapability } from "@/lib/integrations";
import { readDatabaseConfig } from "@/lib/database-config";
import type { IntegrationStatus } from "@/types/domain";

export type RuntimeMode = "demo" | "production";
export type ReadinessState = "demo" | "configured" | "live-capable" | "missing-credentials" | "unimplemented" | "invalid";
type Environment = Readonly<Record<string, string | undefined>>;

export interface ConfigurationIssue {
  variable?: string;
  severity: "error" | "warning";
  message: string;
}

export interface FeatureFlagStatus {
  enabled: boolean;
  source: "default" | "environment";
}

export interface RuntimeConfigStatus {
  mode: RuntimeMode;
  valid: boolean;
  appBaseUrl: { configured: boolean; valid: boolean; state: ReadinessState; protocol?: "http" | "https" };
  database: { configured: boolean; valid: boolean; mode: string; state: ReadinessState; liveAdapterImplemented: false };
  auth: { configured: boolean; providerConfigured: boolean; sessionSecretConfigured: boolean; sessionSecretValid: boolean; state: ReadinessState; demoOnly: boolean };
  payments: { configured: boolean; providerConfigured: boolean; credentialConfigured: boolean; state: ReadinessState; liveClientEnabled: false; demoOnly: boolean };
  scheduling: { configured: boolean; providerConfigured: boolean; endpointConfigured: boolean; credentialConfigured: boolean; state: ReadinessState; liveClientEnabled: false; demoOnly: boolean };
  documents: { state: ReadinessState; attorneyReviewRequired: true; productionTemplatesImplemented: false };
  providers: Array<{
    name: string;
    source: string;
    state: ReadinessState;
    configured: boolean;
    endpointConfigured: boolean;
    credentialStatus: IntegrationStatus["credentialStatus"];
    liveCapable: boolean;
    dataMode: IntegrationStatus["dataMode"];
    capabilities: string[];
  }>;
  featureFlags: Record<string, FeatureFlagStatus>;
  errors: ConfigurationIssue[];
  warnings: ConfigurationIssue[];
}

const configured = (value: string | undefined) => value?.trim() || undefined;
const isTruthy = (value: string | undefined): boolean => ["1", "true", "yes", "on", "enabled"].includes(value?.trim().toLowerCase() ?? "");
const isFalsy = (value: string | undefined): boolean => ["0", "false", "no", "off", "disabled"].includes(value?.trim().toLowerCase() ?? "");

function featureFlag(environment: Environment, name: string, defaultValue: boolean): FeatureFlagStatus {
  const value = configured(environment[name]);
  return { enabled: value ? (isTruthy(value) ? true : isFalsy(value) ? false : defaultValue) : defaultValue, source: value ? "environment" : "default" };
}

function validBaseUrl(value: string | undefined, mode: RuntimeMode): { configured: boolean; valid: boolean; state: ReadinessState; protocol?: "http" | "https" } {
  const candidate = configured(value);
  if (!candidate) return { configured: false, valid: false, state: mode === "production" ? "missing-credentials" : "demo" };
  try {
    const url = new URL(candidate);
    const protocol = url.protocol === "http:" ? "http" : url.protocol === "https:" ? "https" : undefined;
    const valid = Boolean(protocol) && !url.username && !url.password && !url.search && !url.hash && (mode !== "production" || protocol === "https");
    return { configured: true, valid, state: valid ? "configured" : "invalid", ...(protocol ? { protocol } : {}) };
  } catch {
    return { configured: true, valid: false, state: "invalid" };
  }
}

function validDatabaseUrl(value: string | undefined): boolean {
  const candidate = configured(value);
  if (!candidate) return false;
  try {
    const url = new URL(candidate);
    return ["postgres:", "postgresql:"].includes(url.protocol) && Boolean(url.hostname);
  } catch {
    return false;
  }
}

function providerState(status: IntegrationStatus, mode: RuntimeMode): ReadinessState {
  if (status.readiness === "ready") return "live-capable";
  if (!status.configured) return mode === "production" ? "missing-credentials" : "demo";
  if (status.liveCapable === false) return "unimplemented";
  if (status.credentialStatus === "missing") return "missing-credentials";
  return "configured";
}

function buildVersion(environment: Environment): string {
  const candidate = configured(environment.BUILD_VERSION) ?? configured(environment.NEXT_PUBLIC_BUILD_VERSION) ?? configured(environment.VERCEL_GIT_COMMIT_SHA);
  if (candidate && /^(?:v?\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?|[0-9a-f]{7,64})$/i.test(candidate)) return candidate;
  return packageJson.version;
}

export function getBuildVersion(environment: Environment = process.env): string {
  return buildVersion(environment);
}

export function getRuntimeMode(environment: Environment = process.env): RuntimeMode {
  const explicit = configured(environment.TELOS_RUNTIME_MODE) ?? configured(environment.APP_ENV);
  if (explicit === "production" || explicit === "prod") return "production";
  return environment.NODE_ENV === "production" ? "production" : "demo";
}

export function getRuntimeConfigStatus(environment: Environment = process.env): RuntimeConfigStatus {
  const mode = getRuntimeMode(environment);
  const errors: ConfigurationIssue[] = [];
  const warnings: ConfigurationIssue[] = [];
  const appBaseUrl = validBaseUrl(environment.APP_BASE_URL, mode);
  const databaseConfig = readDatabaseConfig(environment);
  const databaseUrlValid = validDatabaseUrl(environment.DATABASE_URL);
  const providerStatuses = getIntegrationStatuses(environment);
  const authProvider = configured(environment.AUTH_PROVIDER);
  const sessionSecret = configured(environment.SESSION_SECRET) ?? configured(environment.AUTH_SESSION_SECRET);
  const sessionSecretConfigured = Boolean(sessionSecret);
  const sessionSecretValid = Boolean(sessionSecret && sessionSecret.length >= 32);
  const auth = {
    configured: Boolean(authProvider || sessionSecretConfigured),
    providerConfigured: Boolean(authProvider),
    sessionSecretConfigured,
    sessionSecretValid,
    state: mode === "demo" && (!authProvider || authProvider.toLowerCase() === "demo") ? "demo" as const : !authProvider || !sessionSecretValid ? "missing-credentials" as const : "unimplemented" as const,
    demoOnly: !authProvider || authProvider.toLowerCase() === "demo",
  };
  const paymentProvider = configured(environment.PAYMENTS_PROVIDER);
  const paymentCredential = configured(environment.STRIPE_SECRET_KEY);
  const paymentCapability = getPaymentCapability(environment);
  const payments = {
    configured: Boolean(paymentProvider || paymentCredential),
    providerConfigured: Boolean(paymentProvider),
    credentialConfigured: Boolean(paymentCredential),
    state: !paymentProvider && !paymentCredential ? (mode === "production" ? "missing-credentials" : "demo") as ReadinessState : !paymentCredential ? "missing-credentials" as const : "unimplemented" as const,
    liveClientEnabled: false as const,
    demoOnly: true,
  };
  const schedulingProvider = configured(environment.SCHEDULING_PROVIDER);
  const schedulingEndpoint = configured(environment.SCHEDULING_API_URL);
  const schedulingCredential = configured(environment.SCHEDULING_API_KEY);
  const scheduling = {
    configured: Boolean(schedulingProvider || schedulingEndpoint || schedulingCredential),
    providerConfigured: Boolean(schedulingProvider),
    endpointConfigured: Boolean(schedulingEndpoint),
    credentialConfigured: Boolean(schedulingCredential),
    state: !schedulingProvider && !schedulingEndpoint && !schedulingCredential ? (mode === "production" ? "missing-credentials" : "demo") as ReadinessState : !schedulingProvider || !schedulingEndpoint ? "missing-credentials" as const : "unimplemented" as const,
    liveClientEnabled: false as const,
    demoOnly: true,
  };
  const configuredFlags = ["TELOS_ENABLE_LIVE_PROVIDERS", "TELOS_ENABLE_PAYMENTS", "TELOS_ENABLE_SCHEDULING", "TELOS_ENABLE_DOCUMENTS"];
  for (const variable of configuredFlags) {
    const value = configured(environment[variable]);
    if (value && !isTruthy(value) && !isFalsy(value)) warnings.push({ variable, severity: "warning", message: `${variable} must use a boolean value; its safe default is active.` });
  }
  for (const provider of providerStatuses) {
    if (provider.configured && provider.readiness !== "ready" && provider.liveCapable) warnings.push({ severity: "warning", message: `${provider.name} is partially configured; its live client is not selected until the required endpoint and credentials are complete.` });
  }

  if (mode === "production") {
    const explicitMode = configured(environment.TELOS_RUNTIME_MODE) ?? configured(environment.APP_ENV);
    if (explicitMode && !["demo", "production", "prod"].includes(explicitMode.toLowerCase())) errors.push({ variable: "TELOS_RUNTIME_MODE", severity: "error", message: "TELOS_RUNTIME_MODE must be demo or production." });
    if (!appBaseUrl.configured) errors.push({ variable: "APP_BASE_URL", severity: "error", message: "APP_BASE_URL is required in production." });
    else if (!appBaseUrl.valid) errors.push({ variable: "APP_BASE_URL", severity: "error", message: "APP_BASE_URL must be an HTTPS URL without credentials, query parameters, or fragments in production." });
    if (auth.demoOnly) errors.push({ variable: "AUTH_PROVIDER", severity: "error", message: "A reviewed production AUTH_PROVIDER and secure session configuration are required; demo personas are not production authentication." });
    else if (auth.state === "missing-credentials") errors.push({ variable: "SESSION_SECRET", severity: "error", message: "AUTH_PROVIDER and a session secret with at least 32 characters are required in production." });
    if (!databaseConfig.databaseUrlConfigured) errors.push({ variable: "DATABASE_URL", severity: "error", message: "DATABASE_URL is required in production; demo in-memory persistence is not a production mode." });
    else if (!databaseUrlValid) errors.push({ variable: "DATABASE_URL", severity: "error", message: "DATABASE_URL must be a valid PostgreSQL URL." });
    else errors.push({ variable: "DATABASE_URL", severity: "error", message: "The PostgreSQL repository adapter is not implemented; production persistence remains fail-closed." });
    if (payments.state === "missing-credentials" && featureFlag(environment, "TELOS_ENABLE_PAYMENTS", false).enabled) errors.push({ variable: "STRIPE_SECRET_KEY", severity: "error", message: "Payment credentials are required only when the payments feature is enabled." });
    if (scheduling.state === "missing-credentials" && featureFlag(environment, "TELOS_ENABLE_SCHEDULING", false).enabled) errors.push({ variable: "SCHEDULING_PROVIDER", severity: "error", message: "Scheduling provider, endpoint, and credentials are required only when scheduling is enabled." });
  } else {
    const explicitMode = configured(environment.TELOS_RUNTIME_MODE) ?? configured(environment.APP_ENV);
    if (explicitMode && !["demo", "production", "prod"].includes(explicitMode.toLowerCase())) warnings.push({ variable: "TELOS_RUNTIME_MODE", severity: "warning", message: "TELOS_RUNTIME_MODE is invalid and the safe demo mode is active." });
    warnings.push({ variable: "TELOS_RUNTIME_MODE", severity: "warning", message: "Demo runtime mode is active; authentication, persistence, payments, scheduling, and document workflows are not production services." });
  }
  if (configured(environment.PROVIDER_TIMEOUT_MS) && (Number.isNaN(Number(environment.PROVIDER_TIMEOUT_MS)) || Number(environment.PROVIDER_TIMEOUT_MS) < 100 || Number(environment.PROVIDER_TIMEOUT_MS) > 30_000)) {
    warnings.push({ variable: "PROVIDER_TIMEOUT_MS", severity: "warning", message: "PROVIDER_TIMEOUT_MS is invalid and will use the safe default." });
  }
  const documents = { state: mode === "demo" ? "demo" as const : "unimplemented" as const, attorneyReviewRequired: true as const, productionTemplatesImplemented: false as const };
  const databaseState: ReadinessState = databaseConfig.mode === "demo" ? "demo" : databaseConfig.mode === "production-missing" ? "missing-credentials" : databaseUrlValid ? "unimplemented" : "invalid";
  return {
    mode,
    valid: errors.length === 0,
    appBaseUrl,
    database: { configured: databaseConfig.databaseUrlConfigured, valid: databaseConfig.mode === "demo" ? true : databaseUrlValid, mode: databaseConfig.mode, state: databaseState, liveAdapterImplemented: false },
    auth,
    payments: { ...payments, state: paymentCapability.demoOnly ? payments.state : "unimplemented" },
    scheduling,
    documents,
    providers: providerStatuses.map((status) => ({ name: status.name, source: status.source, state: providerState(status, mode), configured: status.configured, endpointConfigured: status.endpointConfigured, credentialStatus: status.credentialStatus, liveCapable: status.liveCapable, dataMode: status.dataMode, capabilities: status.capabilities })),
    featureFlags: {
      demoMode: { enabled: mode === "demo", source: "default" },
      liveProviders: featureFlag(environment, "TELOS_ENABLE_LIVE_PROVIDERS", true),
      payments: featureFlag(environment, "TELOS_ENABLE_PAYMENTS", false),
      scheduling: featureFlag(environment, "TELOS_ENABLE_SCHEDULING", false),
      documents: featureFlag(environment, "TELOS_ENABLE_DOCUMENTS", true),
    },
    errors,
    warnings,
  };
}
