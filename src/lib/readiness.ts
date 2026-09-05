import { getDatabaseStatus } from "@/lib/database-status";
import { redactSecrets } from "@/lib/observability";
import { getBuildVersion, getRuntimeConfigStatus } from "@/lib/runtime-config";

export async function getReadinessStatus(environment: Readonly<Record<string, string | undefined>> = process.env) {
  const config = getRuntimeConfigStatus(environment);
  const database = await getDatabaseStatus(environment);
  return redactSecrets({
    status: config.mode === "demo" && database.mode === "demo" ? "demo" : config.valid && database.livePersistenceReady ? "ready" : "not-ready",
    service: "telos-careers",
    build: { version: getBuildVersion(environment) },
    runtimeMode: config.mode,
    configuration: { valid: config.valid, errors: config.errors, warnings: config.warnings },
    database: {
      mode: database.mode,
      state: config.database.state,
      persistence: database.persistence,
      ready: database.livePersistenceReady,
      migration: {
        ready: database.migrations.ready,
        execution: database.migrations.execution,
        dryRunValidated: database.migrations.dryRunValidated,
        liveEvidence: database.migrations.execution === "live" && database.livePersistenceReady,
        count: database.migrations.count,
        appliedCount: database.migrations.appliedCount,
        pendingCount: database.migrations.pendingCount,
      },
    },
    providers: config.providers,
    auth: config.auth,
    payments: config.payments,
    scheduling: config.scheduling,
    documents: config.documents,
    featureFlags: config.featureFlags,
    retrievedAt: new Date().toISOString(),
  });
}
