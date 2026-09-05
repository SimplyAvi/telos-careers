export type DatabaseMode = "demo" | "postgres" | "test-postgres" | "production-missing";
export type DatabaseConnectionSource = "none" | "DATABASE_URL" | "TELOS_TEST_DATABASE_URL";

type Environment = Readonly<Record<string, string | undefined>>;

export interface DatabaseConfig {
  mode: DatabaseMode;
  databaseUrlConfigured: boolean;
  testDatabaseUrlConfigured: boolean;
  liveValidationConfigured: boolean;
  diagnostics: {
    connectionSource: DatabaseConnectionSource;
    redactedConnectionUrl?: string;
  };
}

/** Redacts URL credentials and sensitive query parameters without returning the original value. */
export function redactDatabaseUrl(value: string | undefined): string | undefined {
  const candidate = value?.trim();
  if (!candidate) return undefined;

  try {
    const parsed = new URL(candidate);
    if (parsed.username || parsed.password) {
      parsed.username = "redacted";
      parsed.password = "redacted";
    }
    for (const [key] of [...parsed.searchParams]) parsed.searchParams.set(key, "redacted");
    if (parsed.hash) parsed.hash = "#redacted";
    return parsed.toString();
  } catch {
    return "[redacted connection string]";
  }
}

export function readDatabaseConfig(environment: Environment = process.env): DatabaseConfig {
  const databaseUrl = environment.DATABASE_URL?.trim();
  const testDatabaseUrl = environment.TELOS_TEST_DATABASE_URL?.trim();
  const databaseUrlConfigured = Boolean(databaseUrl);
  const testDatabaseUrlConfigured = Boolean(testDatabaseUrl);

  const productionRuntime = environment.NODE_ENV === "production" || ["production", "prod"].includes(environment.TELOS_RUNTIME_MODE?.trim().toLowerCase() ?? "") || environment.APP_ENV === "production";
  const mode: DatabaseMode = databaseUrlConfigured
    ? "postgres"
    : testDatabaseUrlConfigured
      ? "test-postgres"
      : productionRuntime
        ? "production-missing"
        : "demo";
  const connectionSource: DatabaseConnectionSource = databaseUrlConfigured
    ? "DATABASE_URL"
    : testDatabaseUrlConfigured
      ? "TELOS_TEST_DATABASE_URL"
      : "none";

  return {
    mode,
    databaseUrlConfigured,
    testDatabaseUrlConfigured,
    liveValidationConfigured: testDatabaseUrlConfigured,
    diagnostics: {
      connectionSource,
      redactedConnectionUrl: redactDatabaseUrl(databaseUrl || testDatabaseUrl),
    },
  };
}

export interface LiveValidationStatus {
  configured: boolean;
  status: "configured" | "not-configured";
  message: string;
}

export function getLiveValidationStatus(config: DatabaseConfig = readDatabaseConfig()): LiveValidationStatus {
  return config.liveValidationConfigured
    ? { configured: true, status: "configured", message: "Optional live migration validation is configured." }
    : { configured: false, status: "not-configured", message: "Skipped: TELOS_TEST_DATABASE_URL is not configured." };
}
