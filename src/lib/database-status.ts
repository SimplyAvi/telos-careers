import { getLiveValidationStatus, readDatabaseConfig } from "@/lib/database-config";
import { getMigrationStatus } from "@/lib/migrations";
import { getPostgresAdapterReadiness } from "@/lib/postgres-repositories";

export async function getDatabaseStatus(environment: Readonly<Record<string, string | undefined>> = process.env) {
  const config = readDatabaseConfig(environment);
  const migrations = await getMigrationStatus();
  const adapterReadiness = config.mode === "postgres" ? getPostgresAdapterReadiness(environment.DATABASE_URL) : { ready: false as const, reason: config.mode === "demo" ? "Demo mode uses in-memory repositories." : config.mode === "test-postgres" ? "TELOS_TEST_DATABASE_URL is reserved for migration validation." : "Production database is not configured." };
  const adapterAvailable = config.mode === "postgres" && adapterReadiness.ready;
  const livePersistenceReady = adapterAvailable && migrations.execution === "live" && migrations.ready;
  return {
    mode: config.mode,
    readiness: config.mode === "demo" ? "demo" : adapterAvailable ? "adapter-available-migration-evidence-required" : config.mode === "production-missing" ? "missing-credentials" : "unavailable",
    persistence: config.mode === "demo" ? "demo-in-memory" : adapterAvailable ? "postgres-live-partial" : config.mode === "production-missing" ? "production-database-required" : "configured-database-adapter-unavailable",
    livePersistenceReady,
    adapter: adapterReadiness.ready ? { ready: true, scope: "accounts organizations candidates resumes resume_versions resume_skill_evidence" } : { ready: false, reason: adapterReadiness.reason },
    databaseUrlConfigured: config.databaseUrlConfigured,
    testDatabaseUrlConfigured: config.testDatabaseUrlConfigured,
    connection: config.diagnostics,
    liveValidation: getLiveValidationStatus(config),
    migrations: {
      ready: migrations.ready,
      count: migrations.migrationCount,
      appliedCount: migrations.appliedCount,
      pendingCount: migrations.pendingCount,
      checksums: migrations.migrations.map(({ id, checksum }) => ({ id, checksum })),
      execution: migrations.execution,
      dryRunValidated: migrations.execution === "dry-run",
      liveEvidence: migrations.execution === "live" && migrations.ready,
    },
  };
}
