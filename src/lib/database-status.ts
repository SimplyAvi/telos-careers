import { getLiveValidationStatus, readDatabaseConfig } from "@/lib/database-config";
import { getMigrationStatus } from "@/lib/migrations";

export async function getDatabaseStatus(environment: Readonly<Record<string, string | undefined>> = process.env) {
  const config = readDatabaseConfig(environment);
  const migrations = await getMigrationStatus();
  return {
    mode: config.mode,
    readiness: config.mode === "demo" ? "demo" : config.mode === "production-missing" ? "missing-credentials" : "unimplemented",
    persistence: config.mode === "demo" ? "demo-in-memory" : config.mode === "production-missing" ? "production-database-required" : "configured-database-adapter-pending",
    livePersistenceReady: false,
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
