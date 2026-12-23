import type { DatabaseConfig } from "@/lib/database-config";
import { readDatabaseConfig } from "@/lib/database-config";
import { getDemoRepositories } from "@/lib/demo-store";
import type { DemoRepositories, Repository } from "@/lib/repositories";
import { createPostgresRepositories, getPostgresAdapterReadiness, LiveRepositoryUnavailableError } from "@/lib/postgres-repositories";
import { NextResponse } from "next/server";

class UnimplementedPostgresRepository<T extends { id: string }> implements Repository<T> {
  constructor(private readonly resourceName: string) {}

  list(): T[] { throw new Error(`Postgres repository for ${this.resourceName} is unavailable or not implemented; no data was read.`); }
  get(): T | undefined { throw new Error(`Postgres repository for ${this.resourceName} is unavailable or not implemented; no data was read.`); }
  save(): T { throw new Error(`Postgres repository for ${this.resourceName} is unavailable or not implemented; no write was persisted.`); }
}

function createUnimplementedPostgresRepositories(): DemoRepositories {
  return {
    authMode: "live",
    demoAccounts: new UnimplementedPostgresRepository("demo accounts"),
    authUsers: new UnimplementedPostgresRepository("auth users"),
    authAccounts: new UnimplementedPostgresRepository("auth accounts"),
    authSessions: new UnimplementedPostgresRepository("auth sessions"),
    organizations: new UnimplementedPostgresRepository("organizations"),
    organizationMemberships: new UnimplementedPostgresRepository("organization memberships"),
    organizationInvitations: new UnimplementedPostgresRepository("organization invitations"),
    verificationRequests: new UnimplementedPostgresRepository("verification requests"),
    authEvents: new UnimplementedPostgresRepository("auth events"),
    accessAudit: new UnimplementedPostgresRepository("access audit"),
    candidates: new UnimplementedPostgresRepository("candidates"), resumes: new UnimplementedPostgresRepository("resumes"), resumeVersions: new UnimplementedPostgresRepository("resume versions"), resumeSkillEvidence: new UnimplementedPostgresRepository("resume skill evidence"), jobs: new UnimplementedPostgresRepository("jobs"),
    employers: new UnimplementedPostgresRepository("employers"), recruiters: new UnimplementedPostgresRepository("recruiters"), agencies: new UnimplementedPostgresRepository("agencies"),
    jobOrders: new UnimplementedPostgresRepository("job orders"), applications: new UnimplementedPostgresRepository("applications"), submissions: new UnimplementedPostgresRepository("submissions"),
    interviews: new UnimplementedPostgresRepository("interviews"), placements: new UnimplementedPostgresRepository("placements"), invoices: new UnimplementedPostgresRepository("invoices"),
    agreements: new UnimplementedPostgresRepository("agreements"), feeTerms: new UnimplementedPostgresRepository("fee terms"), paymentPlans: new UnimplementedPostgresRepository("payment plans"), paymentRecords: new UnimplementedPostgresRepository("payment records"), documents: new UnimplementedPostgresRepository("documents"),
    resources: new UnimplementedPostgresRepository("resources"), events: new UnimplementedPostgresRepository("events"), trainingPrograms: new UnimplementedPostgresRepository("training programs"),
    rsvps: new UnimplementedPostgresRepository("rsvps"), eventAttendees: new UnimplementedPostgresRepository("event attendees"), eventFollowUps: new UnimplementedPostgresRepository("event follow-ups"),
    followUpTasks: new UnimplementedPostgresRepository("follow-up tasks"), employerReviews: new UnimplementedPostgresRepository("employer reviews"),
    activityEvents: new UnimplementedPostgresRepository("activity events"), applicationPackets: new UnimplementedPostgresRepository("application packets"),
    coverLetterVersions: new UnimplementedPostgresRepository("cover letter versions"), applicationAudit: new UnimplementedPostgresRepository("application audit"),
  };
}

export type RepositoryBackend =
  | { kind: "demo"; config: DatabaseConfig; repositories: DemoRepositories; persistence: "in-memory" }
  | { kind: "postgres"; config: DatabaseConfig; repositories: DemoRepositories; persistence: "postgres-live-partial" }
  | { kind: "postgres"; config: DatabaseConfig; repositories: DemoRepositories; persistence: "adapter-unavailable"; unavailableReason: string };

const readinessCacheTtlMs = 30_000;
let readinessCache: { databaseUrl: string; checkedAt: number; result: ReturnType<typeof getPostgresAdapterReadiness> } | undefined;

function cachedPostgresReadiness(databaseUrl: string | undefined): ReturnType<typeof getPostgresAdapterReadiness> {
  const now = Date.now();
  if (readinessCache && readinessCache.databaseUrl === databaseUrl && now - readinessCache.checkedAt < readinessCacheTtlMs) return readinessCache.result;
  const result = getPostgresAdapterReadiness(databaseUrl);
  if (databaseUrl) readinessCache = { databaseUrl, checkedAt: now, result };
  return result;
}

export function createRepositoryBackend(environment: Readonly<Record<string, string | undefined>> = process.env): RepositoryBackend {
  const config = readDatabaseConfig(environment);
  if (config.mode === "demo") return { kind: "demo", config, repositories: getDemoRepositories(), persistence: "in-memory" };
  if (config.mode === "production-missing") return { kind: "postgres", config, repositories: createUnimplementedPostgresRepositories(), persistence: "adapter-unavailable", unavailableReason: "Production database is not configured." };
  if (config.mode === "test-postgres") return { kind: "postgres", config, repositories: createUnimplementedPostgresRepositories(), persistence: "adapter-unavailable", unavailableReason: "TELOS_TEST_DATABASE_URL is reserved for migration validation and is not used for application persistence." };
  const databaseUrl = environment.DATABASE_URL;
  const readiness = cachedPostgresReadiness(databaseUrl);
  if (!readiness.ready) return { kind: "postgres", config, repositories: createUnimplementedPostgresRepositories(), persistence: "adapter-unavailable", unavailableReason: readiness.reason };
  return { kind: "postgres", config, repositories: createPostgresRepositories(databaseUrl!), persistence: "postgres-live-partial" };
}

export function getRepositoryBackend(): RepositoryBackend {
  return createRepositoryBackend();
}

export function repositoryUnavailableResponse(backend: RepositoryBackend): NextResponse | undefined {
  if (backend.kind === "demo") return undefined;
  if (backend.persistence === "postgres-live-partial") return undefined;
  return NextResponse.json({
    error: backend.unavailableReason,
    dataMode: backend.config.mode,
    persistence: backend.persistence,
  }, { status: 503 });
}

export function repositoryErrorResponse(error: unknown): NextResponse | undefined {
  if (!(error instanceof LiveRepositoryUnavailableError)) return undefined;
  return NextResponse.json({ error: error.message, code: error.code, persistence: "adapter-unavailable" }, { status: error.code === "duplicate_email" ? 409 : 503 });
}

export function withRepositoryErrorBoundary<Args extends unknown[]>(handler: (...args: Args) => Response | Promise<Response>) {
  return async (...args: Args): Promise<Response> => {
    try {
      return await handler(...args);
    } catch (error) {
      const response = repositoryErrorResponse(error);
      if (response) return response;
      throw error;
    }
  };
}
