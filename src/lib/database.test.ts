import { describe, expect, it } from "vitest";
import { getLiveValidationStatus, readDatabaseConfig, redactDatabaseUrl } from "@/lib/database-config";
import { DryRunMigrationAdapter, discoverMigrations, runMigrations, UnimplementedDatabaseMigrationAdapter } from "@/lib/migrations";
import { createRepositoryBackend } from "@/lib/repository-factory";

describe("database configuration", () => {
  it("defaults to demo mode and reports an explicit live-validation skip", () => {
    const config = readDatabaseConfig({});
    expect(config.mode).toBe("demo");
    expect(config.databaseUrlConfigured).toBe(false);
    expect(config.testDatabaseUrlConfigured).toBe(false);
    expect(getLiveValidationStatus(config)).toEqual({
      configured: false,
      status: "not-configured",
      message: "Skipped: TELOS_TEST_DATABASE_URL is not configured.",
    });
  });

  it("selects configured application and test database modes without exposing credentials", () => {
    const config = readDatabaseConfig({
      DATABASE_URL: "postgresql://REDACTED:REDACTED@example.invalid/telos?sslmode=REDACTED&options=REDACTED#REDACTED",
      TELOS_TEST_DATABASE_URL: "postgresql://REDACTED:REDACTED@example.invalid/telos_test",
    });
    expect(config.mode).toBe("postgres");
    expect(config.liveValidationConfigured).toBe(true);
    expect(config.diagnostics.redactedConnectionUrl).toContain("redacted:redacted@example.invalid");
    expect(config.diagnostics.redactedConnectionUrl).toContain("sslmode=redacted");
    expect(config.diagnostics.redactedConnectionUrl).toContain("options=redacted");
    expect(config.diagnostics.redactedConnectionUrl).toContain("#redacted");
    expect(config.diagnostics.redactedConnectionUrl).not.toContain("REDACTED");
    expect(redactDatabaseUrl("not-a-url")).toBe("[redacted connection string]");
  });

  it("recognizes a test database configuration when no application URL is present", () => {
    expect(readDatabaseConfig({ TELOS_TEST_DATABASE_URL: "postgresql://REDACTED:REDACTED@example.invalid/telos_test" }).mode).toBe("test-postgres");
  });

  it("uses the test database for diagnostics when the application URL is blank", () => {
    const config = readDatabaseConfig({
      DATABASE_URL: "   ",
      TELOS_TEST_DATABASE_URL: "postgresql://REDACTED:REDACTED@example.invalid/telos_test",
    });
    expect(config.mode).toBe("test-postgres");
    expect(config.diagnostics.redactedConnectionUrl).toContain("example.invalid/telos_test");
  });

  it("keeps production-like runtime variants out of demo persistence", () => {
    expect(readDatabaseConfig({ APP_ENV: "prod" }).mode).toBe("production-missing");
    expect(readDatabaseConfig({ TELOS_RUNTIME_MODE: "PRODUCTION" }).mode).toBe("production-missing");
    expect(readDatabaseConfig({ APP_ENV: "PRODUCTION" }).mode).toBe("production-missing");
  });
});

describe("migration runner foundation", () => {
  const migration = (id: string, version: number) => ({
    id,
    version,
    name: id,
    filename: `${id}.sql`,
    sql: `-- ${id}`,
    checksum: `${version}`.repeat(64),
    contract: { database: "postgresql" as const, minimumPostgresVersion: 15, minimumPostgisVersion: 3 },
  });

  it("runs pending migrations in version order even when supplied out of order", async () => {
    const adapter = new DryRunMigrationAdapter();
    const result = await runMigrations(adapter, [migration("002_second", 2), migration("001_first", 1)]);
    expect(result.migrations.map((item) => item.id)).toEqual(["001_first", "002_second"]);
  });

  it("discovers ordered migrations with contract metadata and SHA-256 checksums", async () => {
    const migrations = discoverMigrations();
    expect(migrations).toHaveLength(2);
    expect(migrations[0]).toMatchObject({
      id: "001_initial",
      version: 1,
      contract: { database: "postgresql", minimumPostgresVersion: 15, minimumPostgisVersion: 3 },
    });
    expect(migrations[0]!.checksum).toMatch(/^[a-f0-9]{64}$/);

    const adapter = new DryRunMigrationAdapter();
    const result = await runMigrations(adapter, [...migrations].reverse());
    expect(result).toMatchObject({ ready: true, migrationCount: 2, appliedCount: 0, pendingCount: 2 });
    expect(result.execution).toBe("dry-run");
    expect(result.migrations[0]).toMatchObject({ id: "001_initial", status: "pending" });
    expect(await adapter.getAppliedMigrations()).toEqual([]);
    const repeated = await runMigrations(adapter, migrations);
    expect(repeated).toMatchObject({ appliedCount: 0, pendingCount: 2 });
  });

  it("rejects a changed checksum for an already-applied migration", async () => {
    const [migration] = discoverMigrations();
    const adapter = new DryRunMigrationAdapter([{ id: migration!.id, checksum: "0".repeat(64) }]);
    await expect(runMigrations(adapter, [migration!])).rejects.toThrow("Checksum mismatch for applied migration: 001_initial");
  });

  it("rejects duplicate applied migration state", () => {
    expect(() => new DryRunMigrationAdapter([
      { id: "001_initial", checksum: "0".repeat(64) },
      { id: "001_initial", checksum: "1".repeat(64) },
    ])).toThrow("Duplicate applied migration id: 001_initial");
  });

  it("restores dry-run state when a migration transaction fails", async () => {
    const adapter = new DryRunMigrationAdapter();
    const first = migration("001_first", 1);
    const failing = { ...migration("002_failing", 2), sql: "   " };
    await expect(runMigrations(adapter, [first, failing])).rejects.toThrow("has no SQL");
    expect(await adapter.getAppliedMigrations()).toEqual([]);
  });

  it("keeps the configured live migration boundary non-operational", async () => {
    await expect(runMigrations(new UnimplementedDatabaseMigrationAdapter())).rejects.toThrow("no SQL was executed");
  });
});

describe("repository backend selection", () => {
  it("uses in-memory repositories by default", () => {
    const backend = createRepositoryBackend({});
    expect(backend.kind).toBe("demo");
    expect(backend.persistence).toBe("in-memory");
  });

  it("selects the Postgres placeholder and refuses unimplemented writes", () => {
    const backend = createRepositoryBackend({ DATABASE_URL: "postgresql://REDACTED:REDACTED@example.invalid/telos" });
    expect(backend.kind).toBe("postgres");
    expect(backend.persistence).toBe("adapter-not-implemented");
    expect(() => backend.repositories.jobs.save({
      id: "job-1", title: "Test", employer: "Test", location: "Chicago, IL", workMode: "hybrid",
      salaryMin: 1, salaryMax: 2, level: "entry", requiredSkills: [], preferredSkills: [], source: "test",
    })).toThrow("no write was persisted");
  });

  it("keeps configured identity repositories fail-closed until live persistence is implemented", () => {
    const backend = createRepositoryBackend({ DATABASE_URL: "postgresql://REDACTED:REDACTED@example.invalid/telos" });
    expect(() => backend.repositories.authUsers.list()).toThrow("Postgres repository for auth users is not implemented; no data was read.");
    expect(() => backend.repositories.organizations.get("org-employer-demo")).toThrow("Postgres repository for organizations is not implemented; no data was read.");
    expect(() => backend.repositories.organizationMemberships.save({
      id: "membership-live-test",
      organizationId: "org-live-test",
      userId: "user-live-test",
      role: "member",
      status: "active",
      createdAt: "2026-09-15T00:00:00.000Z",
    })).toThrow("Postgres repository for organization memberships is not implemented; no write was persisted.");
    expect(() => backend.repositories.authEvents.save({
      id: "auth-event-live-test",
      type: "access-denied",
      outcome: "failed",
      occurredAt: "2026-09-15T00:00:00.000Z",
      metadata: { reason: "live_adapter_missing" },
    })).toThrow("Postgres repository for auth events is not implemented; no write was persisted.");
  });
});
