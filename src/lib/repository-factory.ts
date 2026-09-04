import type { DatabaseConfig } from "@/lib/database-config";
import { readDatabaseConfig } from "@/lib/database-config";
import { createRepositories, type DemoRepositories, type Repository } from "@/lib/repositories";

class UnimplementedPostgresRepository<T extends { id: string }> implements Repository<T> {
  constructor(private readonly resourceName: string) {}

  list(): T[] { throw new Error(`Postgres repository for ${this.resourceName} is not implemented; no data was read.`); }
  get(): T | undefined { throw new Error(`Postgres repository for ${this.resourceName} is not implemented; no data was read.`); }
  save(): T { throw new Error(`Postgres repository for ${this.resourceName} is not implemented; no write was persisted.`); }
}

function createUnimplementedPostgresRepositories(): DemoRepositories {
  return {
    candidates: new UnimplementedPostgresRepository("candidates"), resumes: new UnimplementedPostgresRepository("resumes"), jobs: new UnimplementedPostgresRepository("jobs"),
    employers: new UnimplementedPostgresRepository("employers"), recruiters: new UnimplementedPostgresRepository("recruiters"), agencies: new UnimplementedPostgresRepository("agencies"),
    jobOrders: new UnimplementedPostgresRepository("job orders"), applications: new UnimplementedPostgresRepository("applications"), submissions: new UnimplementedPostgresRepository("submissions"),
    interviews: new UnimplementedPostgresRepository("interviews"), placements: new UnimplementedPostgresRepository("placements"), invoices: new UnimplementedPostgresRepository("invoices"),
    agreements: new UnimplementedPostgresRepository("agreements"), feeTerms: new UnimplementedPostgresRepository("fee terms"), paymentPlans: new UnimplementedPostgresRepository("payment plans"),
    resources: new UnimplementedPostgresRepository("resources"), events: new UnimplementedPostgresRepository("events"), trainingPrograms: new UnimplementedPostgresRepository("training programs"),
    rsvps: new UnimplementedPostgresRepository("rsvps"), eventAttendees: new UnimplementedPostgresRepository("event attendees"), eventFollowUps: new UnimplementedPostgresRepository("event follow-ups"),
  };
}

export type RepositoryBackend =
  | { kind: "demo"; config: DatabaseConfig; repositories: DemoRepositories; persistence: "in-memory" }
  | { kind: "postgres"; config: DatabaseConfig; repositories: DemoRepositories; persistence: "adapter-not-implemented" };

export function createRepositoryBackend(environment: Readonly<Record<string, string | undefined>> = process.env): RepositoryBackend {
  const config = readDatabaseConfig(environment);
  if (config.mode === "demo") return { kind: "demo", config, repositories: createRepositories(), persistence: "in-memory" };
  return { kind: "postgres", config, repositories: createUnimplementedPostgresRepositories(), persistence: "adapter-not-implemented" };
}
