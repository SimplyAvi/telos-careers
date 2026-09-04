export type DatabaseMode = "demo" | "postgres" | "test-postgres";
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

const SENSITIVE_QUERY_KEYS = /^(?:password|pass|token|secret|api[-_]?key|key)$/i;

/** Redacts URL credentials and sensitive query parameters without returning the original value. */
export function redactDatabaseUrl(value: string | undefined): string | undefined {
  const candidate = value?.trim();
  if (!candidate) return undefined;

  try {
    const parsed = new URL(candidate);
    const hadCredentials = Boolean(parsed.username || parsed.password);
    if (hadCredentials) {
      parsed.username = "redacted";
      parsed.password = "redacted";
    }
    for (const [key] of [...parsed.searchParams]) {
      if (SENSITIVE_QUERY_KEYS.test(key)) parsed.searchParams.set(key, "redacted");
    }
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

  const mode: DatabaseMode = databaseUrlConfigured
    ? "postgres"
    : testDatabaseUrlConfigured
      ? "test-postgres"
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
      redactedConnectionUrl: redactDatabaseUrl(databaseUrl ?? testDatabaseUrl),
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
