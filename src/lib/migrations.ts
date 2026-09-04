import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

export interface MigrationContract {
  database: "postgresql";
  minimumPostgresVersion: number;
  minimumPostgisVersion: number;
}

export interface Migration {
  id: string;
  version: number;
  name: string;
  filename: string;
  sql: string;
  checksum: string;
  contract: MigrationContract;
}

export interface AppliedMigration {
  id: string;
  checksum: string;
}

export interface MigrationAdapter {
  readonly execution: "dry-run" | "live";
  begin(): Promise<void>;
  getAppliedMigrations(): Promise<readonly AppliedMigration[]>;
  applyMigration(migration: Migration): Promise<void>;
  commit(): Promise<void>;
  rollback(): Promise<void>;
}

const MIGRATION_FILENAME = /^(\d+)_([a-z0-9][a-z0-9_-]*)\.sql$/;
const MIGRATION_METADATA = /^\s*--\s*telos:migration\s+id=(\S+)\s*$/im;
const CONTRACT_METADATA = /^\s*--\s*telos:contract\s+database=(\S+)\s+min_postgres=(\d+)\s+postgis=(\d+)\s*$/im;

function parseMigration(filename: string, sql: string): Migration {
  const filenameMatch = MIGRATION_FILENAME.exec(filename);
  if (!filenameMatch) throw new Error(`Invalid migration filename: ${filename}`);
  const version = Number(filenameMatch[1]);
  const id = `${filenameMatch[1]}_${filenameMatch[2]}`;
  const metadata = MIGRATION_METADATA.exec(sql);
  if (!metadata || metadata[1] !== id) throw new Error(`Migration ${filename} is missing matching telos:migration metadata.`);
  const contractMetadata = CONTRACT_METADATA.exec(sql);
  if (!contractMetadata || contractMetadata[1] !== "postgresql") {
    throw new Error(`Migration ${filename} is missing a PostgreSQL contract declaration.`);
  }

  return {
    id,
    version,
    name: filenameMatch[2],
    filename,
    sql,
    checksum: createHash("sha256").update(sql, "utf8").digest("hex"),
    contract: {
      database: "postgresql",
      minimumPostgresVersion: Number(contractMetadata[2]),
      minimumPostgisVersion: Number(contractMetadata[3]),
    },
  };
}

export function validateMigrationSet(migrations: readonly Migration[]): Migration[] {
  const ordered = [...migrations].sort((left, right) => left.version - right.version);
  const ids = new Set<string>();
  const versions = new Set<number>();
  for (const migration of ordered) {
    if (ids.has(migration.id)) throw new Error(`Duplicate migration id: ${migration.id}`);
    if (versions.has(migration.version)) throw new Error(`Duplicate migration version: ${migration.version}`);
    ids.add(migration.id);
    versions.add(migration.version);
  }
  return ordered;
}

export function discoverMigrations(directory = resolve(process.cwd(), "db/migrations")): Migration[] {
  const files = readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".sql"))
    .map((entry) => entry.name)
    .sort();
  return validateMigrationSet(files.map((filename) => parseMigration(filename, readFileSync(join(directory, filename), "utf8"))));
}

export interface MigrationRunResult {
  execution: "dry-run" | "live";
  ready: boolean;
  migrationCount: number;
  appliedCount: number;
  pendingCount: number;
  migrations: Array<{ id: string; checksum: string; status: "applied" | "pending" }>;
}

export async function runMigrations(adapter: MigrationAdapter, migrations = discoverMigrations()): Promise<MigrationRunResult> {
  const ordered = validateMigrationSet(migrations);
  const applied = await adapter.getAppliedMigrations();
  const appliedById = new Map<string, AppliedMigration>();
  for (const record of applied) {
    if (appliedById.has(record.id)) throw new Error(`Duplicate applied migration id: ${record.id}`);
    appliedById.set(record.id, record);
  }

  for (const record of applied) {
    const migration = ordered.find((candidate) => candidate.id === record.id);
    if (!migration) throw new Error(`Applied migration is not present in the migration directory: ${record.id}`);
    if (migration.checksum !== record.checksum) throw new Error(`Checksum mismatch for applied migration: ${record.id}`);
  }

  const pending = ordered.filter((migration) => !appliedById.has(migration.id));
  await adapter.begin();
  try {
    for (const migration of pending) await adapter.applyMigration(migration);
    await adapter.commit();
  } catch (error) {
    await adapter.rollback();
    throw error;
  }

  const appliedAfterRun = adapter.execution === "dry-run"
    ? appliedById
    : new Map((await adapter.getAppliedMigrations()).map((record) => [record.id, record]));

  return {
    execution: adapter.execution,
    ready: true,
    migrationCount: ordered.length,
    appliedCount: ordered.filter((migration) => appliedAfterRun.has(migration.id)).length,
    pendingCount: ordered.filter((migration) => !appliedAfterRun.has(migration.id)).length,
    migrations: ordered.map((migration) => ({ id: migration.id, checksum: migration.checksum, status: appliedAfterRun.has(migration.id) ? "applied" : "pending" })),
  };
}

/** A no-network adapter that validates and records migration plans without executing SQL. */
export class DryRunMigrationAdapter implements MigrationAdapter {
  readonly execution = "dry-run" as const;
  private readonly applied = new Map<string, AppliedMigration>();
  private transactionSnapshot: Map<string, AppliedMigration> | undefined;

  constructor(applied: readonly AppliedMigration[] = []) {
    applied.forEach((migration) => this.applied.set(migration.id, migration));
  }

  async begin(): Promise<void> { this.transactionSnapshot = new Map(this.applied); }
  async getAppliedMigrations(): Promise<readonly AppliedMigration[]> { return [...this.applied.values()]; }
  async applyMigration(migration: Migration): Promise<void> {
    if (!migration.sql.trim()) throw new Error(`Migration ${migration.id} has no SQL.`);
    this.applied.set(migration.id, { id: migration.id, checksum: migration.checksum });
  }
  async commit(): Promise<void> { this.transactionSnapshot = undefined; }
  async rollback(): Promise<void> {
    if (!this.transactionSnapshot) return;
    this.applied.clear();
    this.transactionSnapshot.forEach((migration, id) => this.applied.set(id, migration));
    this.transactionSnapshot = undefined;
  }
}

/** Boundary for the future PostgreSQL adapter. It never claims to execute or persist anything. */
export class UnimplementedDatabaseMigrationAdapter implements MigrationAdapter {
  readonly execution = "live" as const;
  private unavailable(): never {
    throw new Error("Live database migration adapter is not implemented; no SQL was executed.");
  }

  async begin(): Promise<void> { this.unavailable(); }
  async getAppliedMigrations(): Promise<readonly AppliedMigration[]> { this.unavailable(); }
  async applyMigration(): Promise<void> { this.unavailable(); }
  async commit(): Promise<void> { this.unavailable(); }
  async rollback(): Promise<void> { this.unavailable(); }
}

export async function getMigrationStatus(): Promise<MigrationRunResult> {
  return runMigrations(new DryRunMigrationAdapter());
}
