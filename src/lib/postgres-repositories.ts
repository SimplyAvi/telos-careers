import { execFileSync } from "node:child_process";
import { Buffer } from "node:buffer";
import type {
  Agency,
  Agreement,
  Application,
  ApplicationAuditRecord,
  ApplicationDestination,
  ApplicationPacket,
  AuthAccount,
  AuthEvent,
  AccessAuditRecord,
  AuthSessionRecord,
  AuthUser,
  AuthorizedSubmission,
  CandidateProfile,
  CoverLetterVersion,
  DemoAccount,
  Employer,
  EmployerReview,
  FeeTerms,
  FollowUpTask,
  Interview,
  Invoice,
  JobOrder,
  JobPosting,
  Organization,
  OrganizationInvitation,
  OrganizationMembership,
  PaymentPlan,
  PaymentPlanInstallment,
  PaymentRecord,
  Placement,
  Recruiter,
  Resume,
  ResumeSkillEvidence,
  ResumeVersion,
  Submission,
  VerificationRequest,
  WorkflowDocument,
} from "@/types/domain";
import type { DemoRepositories, Repository } from "@/lib/repositories";
import { assertValidId, isValidId } from "@/lib/validation";

export type DbValue = string | number | boolean | null | unknown[] | object;
export type DbRow = Record<string, DbValue>;

function jsonLiteral(value: unknown): string {
  return `${escapeSqlString(JSON.stringify(value))}::jsonb`;
}

export interface PostgresStore {
  list(table: string, orderBy?: string): DbRow[];
  get(table: string, id: string): DbRow | undefined;
  upsert(table: string, row: DbRow): void;
  nextResumeVersion(resumeId: string): number;
  insertResumeVersion?(row: DbRow): number;
  saveResumeWithHistory?(resume: DbRow, evidence: DbRow[]): number;
  withTransaction?<T>(callback: () => T): T;
}

export class LiveRepositoryUnavailableError extends Error {
  readonly code: "live_repository_unavailable" | "duplicate_email";

  constructor(message: string, options?: { cause?: unknown; code?: "live_repository_unavailable" | "duplicate_email" }) {
    super(message, options);
    this.name = "LiveRepositoryUnavailableError";
    this.code = options?.code ?? "live_repository_unavailable";
  }
}

function assertSafeSqlIdentifier(value: string): string {
  if (!/^[a-z_][a-z0-9_]*$/.test(value)) throw new LiveRepositoryUnavailableError("PostgreSQL adapter received an unsafe SQL identifier.");
  return value;
}

function escapeSqlString(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

function sqlLiteral(value: DbValue): string {
  if (value === null) return "NULL";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "NULL";
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  if (Array.isArray(value) || typeof value === "object") return `${escapeSqlString(JSON.stringify(value))}::jsonb`;
  return escapeSqlString(value);
}

function safePostgresError(error: unknown): LiveRepositoryUnavailableError {
  if (error instanceof LiveRepositoryUnavailableError) return error;
  const message = error instanceof Error ? error.message : "PostgreSQL command failed.";
  const withoutConnections = message
    .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, "[redacted database url]")
    .replace(/--dbname\s+\S+/gi, "--dbname [redacted]");
  const duplicateEmail = /duplicate key|unique constraint/i.test(message) && /auth_users|lower\(email\)/i.test(message);
  return new LiveRepositoryUnavailableError(duplicateEmail ? "That email is already linked to a Telos account." : withoutConnections || "PostgreSQL adapter is unavailable.", { cause: error, ...(duplicateEmail ? { code: "duplicate_email" as const } : {}) });
}

export interface RequestContext {
  role: string;
  userId?: string;
  organizationId?: string;
  organizationRole?: string;
  candidateId?: string;
  employerId?: string;
  recruiterId?: string;
}

const contextValuePattern = /^[A-Za-z0-9_-]{1,160}$/;

/**
 * Builds the libpq options that run every statement as the restricted telos_app role with the
 * telos.* settings the row-security policies read. Values are limited to identifier characters so
 * nothing can add a second option.
 */
export function rowSecurityOptions(context: RequestContext): string {
  const settings: Array<[string, string | undefined]> = [
    ["role", context.role], ["user_id", context.userId], ["org_id", context.organizationId], ["org_role", context.organizationRole],
    ["candidate_id", context.candidateId], ["employer_id", context.employerId], ["recruiter_id", context.recruiterId],
  ];
  for (const [name, value] of settings) if (value !== undefined && !contextValuePattern.test(value)) throw new LiveRepositoryUnavailableError(`Row-security context ${name} is not a safe identifier.`);
  return ["-c role=telos_app", ...settings.filter(([, value]) => value !== undefined).map(([name, value]) => `-c telos.${name}=${value}`)].join(" ");
}

export class PsqlPostgresStore implements PostgresStore {
  constructor(private readonly databaseUrl: string, private readonly context?: RequestContext) {}
  private transactionCommands: string[] | undefined;

  private run(command: string): string {
    try {
      return execFileSync("psql", [
        "--dbname", this.databaseUrl,
        "--set", "ON_ERROR_STOP=1",
        "--quiet",
        "--tuples-only",
        "--no-align",
        "--command", command,
      ], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...(this.context ? { env: { ...process.env, PGOPTIONS: rowSecurityOptions(this.context) } } : {}) });
    } catch (error) {
      throw safePostgresError(error);
    }
  }

  private execute(command: string): void {
    if (this.transactionCommands) this.transactionCommands.push(command);
    else this.run(command);
  }

  withTransaction<T>(callback: () => T): T {
    if (this.transactionCommands) throw new LiveRepositoryUnavailableError("Nested PostgreSQL transactions are not supported.");
    this.transactionCommands = [];
    try {
      const result = callback();
      const commands = this.transactionCommands;
      this.transactionCommands = undefined;
      if (commands.length > 0) this.run(`BEGIN; ${commands.join("; ")}; COMMIT;`);
      return result;
    } catch (error) {
      this.transactionCommands = undefined;
      throw error;
    }
  }

  private queryRows(selectSql: string): DbRow[] {
    const output = this.run(`SELECT COALESCE(json_agg(row_to_json(t)), '[]'::json)::text FROM (${selectSql}) t`);
    try {
      return JSON.parse(output.trim() || "[]") as DbRow[];
    } catch (error) {
      throw new LiveRepositoryUnavailableError("PostgreSQL adapter returned an unreadable JSON result.", { cause: error });
    }
  }

  list(table: string, orderBy = "id"): DbRow[] {
    return this.queryRows(`SELECT * FROM ${assertSafeSqlIdentifier(table)} ORDER BY ${assertSafeSqlIdentifier(orderBy)}`);
  }

  get(table: string, id: string): DbRow | undefined {
    return this.queryRows(`SELECT * FROM ${assertSafeSqlIdentifier(table)} WHERE id = ${sqlLiteral(id)} LIMIT 1`)[0];
  }

  upsert(table: string, row: DbRow): void {
    const safeTable = assertSafeSqlIdentifier(table);
    const entries = Object.entries(row);
    if (!entries.some(([column]) => column === "id")) throw new LiveRepositoryUnavailableError(`Cannot upsert ${safeTable} without an id column.`);
    const columns = entries.map(([column]) => assertSafeSqlIdentifier(column));
    const values = entries.map(([, value]) => sqlLiteral(value));
    const updates = entries
      .filter(([column]) => column !== "id")
      .map(([column]) => `${assertSafeSqlIdentifier(column)} = EXCLUDED.${assertSafeSqlIdentifier(column)}`);
    this.execute(`INSERT INTO ${safeTable} (${columns.join(", ")}) VALUES (${values.join(", ")}) ON CONFLICT (id) DO UPDATE SET ${updates.join(", ")}`);
  }

  nextResumeVersion(resumeId: string): number {
    const output = this.run(`SELECT COALESCE(MAX(version), 0) + 1 FROM resume_versions WHERE resume_id = ${sqlLiteral(resumeId)}`);
    const parsed = Number(output.trim());
    if (!Number.isInteger(parsed) || parsed < 1) throw new LiveRepositoryUnavailableError("PostgreSQL adapter returned an invalid resume version number.");
    return parsed;
  }

  insertResumeVersion(row: DbRow): number {
    const resumeId = sqlLiteral(row.resume_id);
    const command = `WITH locked AS (SELECT pg_advisory_xact_lock(hashtextextended(${resumeId}, 0))), next_version AS (SELECT COALESCE(MAX(version), 0) + 1 AS version FROM resume_versions, locked WHERE resume_id = ${resumeId}) INSERT INTO resume_versions (id, resume_id, candidate_id, version, file_name, text_content, skills, titles, source, created_at, updated_at) SELECT 'resume-version-' || resume_id || '-' || version, resume_id, ${sqlLiteral(row.candidate_id)}, version, ${sqlLiteral(row.file_name)}, ${sqlLiteral(row.text_content)}, ${sqlLiteral(row.skills)}, ${sqlLiteral(row.titles)}, ${sqlLiteral(row.source)}, ${sqlLiteral(row.created_at)}, ${sqlLiteral(row.updated_at)} FROM next_version CROSS JOIN (SELECT ${resumeId} AS resume_id) input RETURNING version`;
    if (this.transactionCommands) {
      const version = this.nextResumeVersion(String(row.resume_id));
      this.transactionCommands.push(command);
      return version;
    }
    const output = this.run(command);
    const parsed = Number(output.trim());
    if (!Number.isInteger(parsed) || parsed < 1) throw new LiveRepositoryUnavailableError("PostgreSQL adapter returned an invalid resume version number.");
    return parsed;
  }

  saveResumeWithHistory(resume: DbRow, evidence: DbRow[]): number {
    const resumeId = sqlLiteral(resume.id);
    const evidenceJson = jsonLiteral(evidence);
    const command = `WITH locked AS (SELECT pg_advisory_xact_lock(hashtextextended(${resumeId}, 0))), saved_resume AS (INSERT INTO resumes (id, candidate_id, file_name, text_content, skills, titles, source, updated_at) VALUES (${resumeId}, ${sqlLiteral(resume.candidate_id)}, ${sqlLiteral(resume.file_name)}, ${sqlLiteral(resume.text_content)}, ${sqlLiteral(resume.skills)}, ${sqlLiteral(resume.titles)}, ${sqlLiteral(resume.source)}, ${sqlLiteral(resume.updated_at)}) ON CONFLICT (id) DO UPDATE SET candidate_id = EXCLUDED.candidate_id, file_name = EXCLUDED.file_name, text_content = EXCLUDED.text_content, skills = EXCLUDED.skills, titles = EXCLUDED.titles, source = EXCLUDED.source, updated_at = EXCLUDED.updated_at RETURNING id), next_version AS (SELECT COALESCE(MAX(version), 0) + 1 AS version FROM resume_versions, locked WHERE resume_id = ${resumeId}), inserted_version AS (INSERT INTO resume_versions (id, resume_id, candidate_id, version, file_name, text_content, skills, titles, source, created_at, updated_at) SELECT 'resume-version-' || saved_resume.id || '-' || next_version.version, saved_resume.id, ${sqlLiteral(resume.candidate_id)}, next_version.version, ${sqlLiteral(resume.file_name)}, ${sqlLiteral(resume.text_content)}, ${sqlLiteral(resume.skills)}, ${sqlLiteral(resume.titles)}, ${sqlLiteral(resume.source)}, ${sqlLiteral(resume.updated_at)}, ${sqlLiteral(resume.updated_at)} FROM saved_resume CROSS JOIN next_version RETURNING id, resume_id, candidate_id, version), evidence_data AS (SELECT * FROM jsonb_to_recordset(${evidenceJson}) AS e(skill text, evidence_text text, source text, created_at text, updated_at text)), inserted_evidence AS (INSERT INTO resume_skill_evidence (id, resume_id, resume_version_id, candidate_id, skill, evidence_text, status, source, created_at, updated_at) SELECT 'resume-evidence-' || iv.id || '-' || COALESCE(NULLIF(encode(convert_to(e.skill, 'UTF8'), 'hex'), ''), 'skill'), iv.resume_id, iv.id, iv.candidate_id, e.skill, e.evidence_text, 'candidate-reviewed', e.source, e.created_at::timestamptz, e.updated_at::timestamptz FROM inserted_version iv CROSS JOIN evidence_data e) SELECT version FROM inserted_version`;
    if (this.transactionCommands) {
      this.transactionCommands.push(command);
      return 1;
    }
    const output = this.run(command);
    const parsed = Number(output.trim());
    if (!Number.isInteger(parsed) || parsed < 1) throw new LiveRepositoryUnavailableError("PostgreSQL adapter returned an invalid resume version number.");
    return parsed;
  }
}

export class ReadOnlyUnavailableRepository<T extends { id: string }> implements Repository<T> {
  constructor(private readonly resourceName: string, private readonly reason: string) {}
  list(): T[] { throw new LiveRepositoryUnavailableError(`PostgreSQL repository for ${this.resourceName} is unavailable: ${this.reason}`); }
  get(): T | undefined { throw new LiveRepositoryUnavailableError(`PostgreSQL repository for ${this.resourceName} is unavailable: ${this.reason}`); }
  save(): T { throw new LiveRepositoryUnavailableError(`PostgreSQL repository for ${this.resourceName} is unavailable: ${this.reason}`); }
}

class EmptyLiveDemoAccountRepository implements Repository<DemoAccount> {
  list(): DemoAccount[] { return []; }
  get(): DemoAccount | undefined { return undefined; }
  save(): DemoAccount { throw new LiveRepositoryUnavailableError("Demo account records are disabled in live database mode."); }
}

interface TableMapping<T extends { id: string }> {
  table: string;
  orderBy?: string;
  toRow(record: T): DbRow;
  fromRow(row: DbRow): T;
}

function asString(row: DbRow, key: string): string {
  const value = row[key];
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

function asOptionalString(row: DbRow, key: string): string | undefined {
  const value = asString(row, key).trim();
  return value || undefined;
}

function asNumber(row: DbRow, key: string): number {
  const value = row[key];
  return typeof value === "number" ? value : Number(value);
}

function asBoolean(row: DbRow, key: string): boolean {
  return row[key] === true || row[key] === "true";
}

function asStringArray(row: DbRow, key: string): string[] {
  const value = row[key];
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function asMetadata(row: DbRow, key: string): Record<string, string | number | boolean | null> {
  const value = row[key];
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, string | number | boolean | null>;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, string | number | boolean | null> : {};
    } catch {
      return {};
    }
  }
  return {};
}

function asJsonArray(row: DbRow, key: string): unknown[] {
  const value = row[key];
  if (Array.isArray(value)) return value;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function asJsonObject(row: DbRow, key: string): Record<string, unknown> | undefined {
  const value = row[key];
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : undefined;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function asOptionalNumber(row: DbRow, key: string): number | undefined {
  return row[key] == null ? undefined : asNumber(row, key);
}

function asAuthorizedSubmission(row: DbRow, key: string): AuthorizedSubmission | undefined {
  const value = asJsonObject(row, key);
  if (!value) return undefined;
  const reason = typeof value.reason === "string" ? value.reason : "";
  const actor = typeof value.actor === "string" ? value.actor : "";
  const timestampValue = typeof value.timestamp === "string" ? value.timestamp : "";
  const consentSource = typeof value.consentSource === "string" ? value.consentSource : "";
  return reason && actor && timestampValue && consentSource ? { reason, actor, timestamp: timestamp(timestampValue), consentSource } : undefined;
}

function timestamp(value: string): string {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : value;
}

class PostgresTableRepository<T extends { id: string }> implements Repository<T> {
  constructor(protected readonly store: PostgresStore, private readonly mapping: TableMapping<T>) {}

  list(): T[] {
    return this.store.list(this.mapping.table, this.mapping.orderBy).map((row) => this.mapping.fromRow(row));
  }

  get(id: string): T | undefined {
    if (!isValidId(id)) return undefined;
    const row = this.store.get(this.mapping.table, id);
    return row ? this.mapping.fromRow(row) : undefined;
  }

  save(record: T): T {
    assertValidId(record.id, `${this.mapping.table} id`);
    this.store.upsert(this.mapping.table, this.mapping.toRow(record));
    return record;
  }
}

function optional(value: string | undefined): string | null {
  return value?.trim() ? value : null;
}

const candidateMapping: TableMapping<CandidateProfile> = {
  table: "candidates",
  toRow: (record) => ({
    id: record.id,
    name: record.name,
    email: optional(record.email),
    location: record.location,
    target_title: record.targetTitle,
    target_roles: record.targetRoles ?? [],
    career_stage: record.careerStage,
    work_modes: record.workModes,
    skills: record.skills,
    salary_target: record.salaryTarget,
    notes: optional(record.notes),
    resume_id: optional(record.resumeId),
    consent_status: optional(record.consentStatus),
    updated_at: new Date().toISOString(),
  }),
  fromRow: (row) => ({
    id: asString(row, "id"),
    name: asString(row, "name"),
    location: asString(row, "location"),
    targetTitle: asString(row, "target_title"),
    targetRoles: asStringArray(row, "target_roles"),
    careerStage: asString(row, "career_stage") as CandidateProfile["careerStage"],
    workModes: asStringArray(row, "work_modes") as CandidateProfile["workModes"],
    skills: asStringArray(row, "skills"),
    salaryTarget: asNumber(row, "salary_target"),
    ...(asOptionalString(row, "email") ? { email: asOptionalString(row, "email") } : {}),
    ...(asOptionalString(row, "notes") ? { notes: asOptionalString(row, "notes") } : {}),
    ...(asOptionalString(row, "resume_id") ? { resumeId: asOptionalString(row, "resume_id") } : {}),
    ...(asOptionalString(row, "consent_status") ? { consentStatus: asOptionalString(row, "consent_status") as CandidateProfile["consentStatus"] } : {}),
  }),
};

const resumeVersionMapping: TableMapping<ResumeVersion> = {
  table: "resume_versions",
  orderBy: "updated_at",
  toRow: (record) => ({
    id: record.id,
    resume_id: record.resumeId,
    candidate_id: record.candidateId,
    version: record.version,
    file_name: record.fileName,
    text_content: record.text,
    skills: record.skills,
    titles: record.titles,
    source: record.source,
    created_at: record.createdAt,
    updated_at: record.updatedAt,
  }),
  fromRow: (row) => ({
    id: asString(row, "id"),
    resumeId: asString(row, "resume_id"),
    candidateId: asString(row, "candidate_id"),
    version: asNumber(row, "version"),
    fileName: asString(row, "file_name"),
    text: asString(row, "text_content"),
    skills: asStringArray(row, "skills"),
    titles: asStringArray(row, "titles"),
    source: asString(row, "source") as Resume["source"],
    createdAt: timestamp(asString(row, "created_at")),
    updatedAt: timestamp(asString(row, "updated_at")),
  }),
};

const resumeSkillEvidenceMapping: TableMapping<ResumeSkillEvidence> = {
  table: "resume_skill_evidence",
  orderBy: "updated_at",
  toRow: (record) => ({
    id: record.id,
    resume_id: record.resumeId,
    resume_version_id: record.resumeVersionId,
    candidate_id: record.candidateId,
    skill: record.skill,
    evidence_text: record.evidenceText,
    status: record.status,
    source: record.source,
    created_at: record.createdAt,
    updated_at: record.updatedAt,
  }),
  fromRow: (row) => ({
    id: asString(row, "id"),
    resumeId: asString(row, "resume_id"),
    resumeVersionId: asString(row, "resume_version_id"),
    candidateId: asString(row, "candidate_id"),
    skill: asString(row, "skill"),
    evidenceText: asString(row, "evidence_text"),
    status: asString(row, "status") as ResumeSkillEvidence["status"],
    source: asString(row, "source") as ResumeSkillEvidence["source"],
    createdAt: timestamp(asString(row, "created_at")),
    updatedAt: timestamp(asString(row, "updated_at")),
  }),
};

function evidenceId(resumeVersionId: string, skill: string): string {
  const slug = skill.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "skill";
  const encodedSkill = Buffer.from(skill, "utf8").toString("hex") || "skill";
  return `resume-evidence-${resumeVersionId}-${slug}-${encodedSkill}`;
}

function evidenceText(resumeText: string, skill: string): { text: string; source: ResumeSkillEvidence["source"] } {
  const sentence = resumeText.split(/(?<=[.!?])\s+|\n+/).find((item) => item.toLowerCase().includes(skill.toLowerCase()));
  if (sentence?.trim()) return { text: sentence.trim().slice(0, 500), source: "resume-text" };
  return { text: "Candidate reviewed this skill while saving the resume profile.", source: "candidate-review" };
}

class PostgresResumeRepository extends PostgresTableRepository<Resume> {
  constructor(store: PostgresStore, private readonly versions: Repository<ResumeVersion>, private readonly evidence: Repository<ResumeSkillEvidence>) {
    super(store, {
      table: "resumes",
      orderBy: "updated_at",
      toRow: (record) => ({
        id: record.id,
        candidate_id: record.candidateId,
        file_name: record.fileName,
        text_content: record.text,
        skills: record.skills,
        titles: record.titles,
        source: record.source,
        updated_at: record.updatedAt,
      }),
      fromRow: (row) => ({
        id: asString(row, "id"),
        candidateId: asString(row, "candidate_id"),
        fileName: asString(row, "file_name"),
        text: asString(row, "text_content"),
        skills: asStringArray(row, "skills"),
        titles: asStringArray(row, "titles"),
        updatedAt: timestamp(asString(row, "updated_at")),
        source: asString(row, "source") as Resume["source"],
      }),
    });
  }

  save(record: Resume): Resume {
    if (!this.store.saveResumeWithHistory) super.save(record);
    const createdAt = record.updatedAt;
    const versionSeed: ResumeVersion = {
      id: `resume-version-${record.id}-pending`,
      resumeId: record.id,
      candidateId: record.candidateId,
      version: 0,
      fileName: record.fileName,
      text: record.text,
      skills: record.skills,
      titles: record.titles,
      source: record.source,
      createdAt,
      updatedAt: record.updatedAt,
    };
    const evidenceRows = record.skills.map((skill) => {
      const evidence = evidenceText(record.text, skill);
      return { skill, evidence_text: evidence.text, source: evidence.source, created_at: createdAt, updated_at: record.updatedAt };
    });
    const versionNumber = this.store.saveResumeWithHistory
      ? this.store.saveResumeWithHistory({ id: record.id, candidate_id: record.candidateId, file_name: record.fileName, text_content: record.text, skills: record.skills, titles: record.titles, source: record.source, updated_at: record.updatedAt }, evidenceRows)
      : this.store.insertResumeVersion
      ? this.store.insertResumeVersion({
        resume_id: versionSeed.resumeId,
        candidate_id: versionSeed.candidateId,
        file_name: versionSeed.fileName,
        text_content: versionSeed.text,
        skills: versionSeed.skills,
        titles: versionSeed.titles,
        source: versionSeed.source,
        created_at: versionSeed.createdAt,
        updated_at: versionSeed.updatedAt,
      })
      : this.store.nextResumeVersion(record.id);
    const version: ResumeVersion = { ...versionSeed, id: `resume-version-${record.id}-${versionNumber}`, version: versionNumber };
    if (!this.store.saveResumeWithHistory && !this.store.insertResumeVersion) this.versions.save(version);
    if (!this.store.saveResumeWithHistory) for (const skill of record.skills) {
      const evidence = evidenceText(record.text, skill);
      this.evidence.save({
        id: evidenceId(version.id, skill),
        resumeId: record.id,
        resumeVersionId: version.id,
        candidateId: record.candidateId,
        skill,
        evidenceText: evidence.text,
        status: "candidate-reviewed",
        source: evidence.source,
        createdAt,
        updatedAt: record.updatedAt,
      });
    }
    return record;
  }
}

const authUserMapping: TableMapping<AuthUser> = {
  table: "auth_users",
  toRow: (record) => ({
    id: record.id,
    display_name: record.displayName,
    email: record.email,
    email_verification_status: record.emailVerificationStatus,
    credential_mode: record.credentialMode,
    password_hash: optional(record.passwordHash),
    platform_role: optional(record.platformRole),
    api_key_hash: optional(record.apiKeyHash),
    failed_sign_ins: record.failedSignIns ?? 0,
    locked_until: optional(record.lockedUntil),
    candidate_id: optional(record.candidateId),
    employer_id: optional(record.employerId),
    recruiter_id: optional(record.recruiterId),
    created_at: record.createdAt,
    updated_at: record.updatedAt,
  }),
  fromRow: (row) => ({
    id: asString(row, "id"),
    displayName: asString(row, "display_name"),
    email: asString(row, "email"),
    emailVerificationStatus: asString(row, "email_verification_status") as AuthUser["emailVerificationStatus"],
    credentialMode: asString(row, "credential_mode") as AuthUser["credentialMode"],
    ...(asOptionalString(row, "password_hash") ? { passwordHash: asOptionalString(row, "password_hash") } : {}),
    ...(asOptionalString(row, "platform_role") ? { platformRole: asOptionalString(row, "platform_role") as AuthUser["platformRole"] } : {}),
    ...(asOptionalString(row, "api_key_hash") ? { apiKeyHash: asOptionalString(row, "api_key_hash") } : {}),
    failedSignIns: Number(row.failed_sign_ins ?? 0),
    ...(asOptionalString(row, "locked_until") ? { lockedUntil: timestamp(asOptionalString(row, "locked_until")!) } : {}),
    ...(asOptionalString(row, "candidate_id") ? { candidateId: asOptionalString(row, "candidate_id") } : {}),
    ...(asOptionalString(row, "employer_id") ? { employerId: asOptionalString(row, "employer_id") } : {}),
    ...(asOptionalString(row, "recruiter_id") ? { recruiterId: asOptionalString(row, "recruiter_id") } : {}),
    createdAt: timestamp(asString(row, "created_at")),
    updatedAt: timestamp(asString(row, "updated_at")),
  }),
};

const authAccountMapping: TableMapping<AuthAccount> = {
  table: "auth_accounts",
  toRow: (record) => ({
    id: record.id,
    user_id: record.userId,
    type: record.type,
    organization_id: optional(record.organizationId),
    provider: record.provider,
    provider_subject: optional(record.providerSubject),
    created_at: record.createdAt,
  }),
  fromRow: (row) => ({
    id: asString(row, "id"),
    userId: asString(row, "user_id"),
    type: asString(row, "type") as AuthAccount["type"],
    provider: asString(row, "provider"),
    ...(asOptionalString(row, "organization_id") ? { organizationId: asOptionalString(row, "organization_id") } : {}),
    ...(asOptionalString(row, "provider_subject") ? { providerSubject: asOptionalString(row, "provider_subject") } : {}),
    createdAt: timestamp(asString(row, "created_at")),
  }),
};

const authSessionMapping: TableMapping<AuthSessionRecord> = {
  table: "auth_sessions",
  toRow: (record) => ({
    id: record.id,
    user_id: record.userId,
    organization_id: optional(record.organizationId),
    role: record.role,
    organization_role: optional(record.organizationRole),
    mode: record.mode,
    created_at: record.createdAt,
    expires_at: record.expiresAt,
  }),
  fromRow: (row) => ({
    id: asString(row, "id"),
    userId: asString(row, "user_id"),
    role: asString(row, "role") as AuthSessionRecord["role"],
    mode: asString(row, "mode") as AuthSessionRecord["mode"],
    ...(asOptionalString(row, "organization_id") ? { organizationId: asOptionalString(row, "organization_id") } : {}),
    ...(asOptionalString(row, "organization_role") ? { organizationRole: asOptionalString(row, "organization_role") as AuthSessionRecord["organizationRole"] } : {}),
    createdAt: timestamp(asString(row, "created_at")),
    expiresAt: timestamp(asString(row, "expires_at")),
  }),
};

const organizationMapping: TableMapping<Organization> = {
  table: "organizations",
  toRow: (record) => ({
    id: record.id,
    type: record.type,
    name: record.name,
    owner_user_id: record.ownerUserId,
    hiring_intent: optional(record.hiringIntent),
    recruiting_focus: optional(record.recruitingFocus),
    geography: optional(record.geography),
    created_at: record.createdAt,
    updated_at: record.updatedAt,
  }),
  fromRow: (row) => ({
    id: asString(row, "id"),
    type: asString(row, "type") as Organization["type"],
    name: asString(row, "name"),
    ownerUserId: asString(row, "owner_user_id"),
    ...(asOptionalString(row, "hiring_intent") ? { hiringIntent: asOptionalString(row, "hiring_intent") } : {}),
    ...(asOptionalString(row, "recruiting_focus") ? { recruitingFocus: asOptionalString(row, "recruiting_focus") } : {}),
    ...(asOptionalString(row, "geography") ? { geography: asOptionalString(row, "geography") } : {}),
    createdAt: timestamp(asString(row, "created_at")),
    updatedAt: timestamp(asString(row, "updated_at")),
  }),
};

const organizationMembershipMapping: TableMapping<OrganizationMembership> = {
  table: "organization_memberships",
  toRow: (record) => ({
    id: record.id,
    organization_id: record.organizationId,
    user_id: record.userId,
    role: record.role,
    status: record.status,
    created_at: record.createdAt,
  }),
  fromRow: (row) => ({
    id: asString(row, "id"),
    organizationId: asString(row, "organization_id"),
    userId: asString(row, "user_id"),
    role: asString(row, "role") as OrganizationMembership["role"],
    status: asString(row, "status") as OrganizationMembership["status"],
    createdAt: timestamp(asString(row, "created_at")),
  }),
};

const organizationInvitationMapping: TableMapping<OrganizationInvitation> = {
  table: "organization_invitations",
  toRow: (record) => ({
    id: record.id,
    organization_id: record.organizationId,
    email: record.email,
    role: record.role,
    invited_by_user_id: record.invitedByUserId,
    status: record.status,
    delivery: record.delivery,
    created_at: record.createdAt,
    expires_at: record.expiresAt,
  }),
  fromRow: (row) => ({
    id: asString(row, "id"),
    organizationId: asString(row, "organization_id"),
    email: asString(row, "email"),
    role: asString(row, "role") as OrganizationInvitation["role"],
    invitedByUserId: asString(row, "invited_by_user_id"),
    status: asString(row, "status") as OrganizationInvitation["status"],
    delivery: asString(row, "delivery") as OrganizationInvitation["delivery"],
    createdAt: timestamp(asString(row, "created_at")),
    expiresAt: timestamp(asString(row, "expires_at")),
  }),
};

const verificationRequestMapping: TableMapping<VerificationRequest> = {
  table: "verification_requests",
  orderBy: "requested_at",
  toRow: (record) => ({
    id: record.id,
    user_id: record.userId,
    email: record.email,
    status: record.status,
    delivery: record.delivery,
    requested_at: record.requestedAt,
    expires_at: record.expiresAt,
  }),
  fromRow: (row) => ({
    id: asString(row, "id"),
    userId: asString(row, "user_id"),
    email: asString(row, "email"),
    status: asString(row, "status") as VerificationRequest["status"],
    delivery: asString(row, "delivery") as VerificationRequest["delivery"],
    requestedAt: timestamp(asString(row, "requested_at")),
    expiresAt: timestamp(asString(row, "expires_at")),
  }),
};

const authEventMapping: TableMapping<AuthEvent> = {
  table: "auth_events",
  orderBy: "occurred_at",
  toRow: (record) => ({
    id: record.id,
    type: record.type,
    user_id: optional(record.userId),
    organization_id: optional(record.organizationId),
    outcome: record.outcome,
    occurred_at: record.occurredAt,
    metadata: record.metadata,
  }),
  fromRow: (row) => ({
    id: asString(row, "id"),
    type: asString(row, "type") as AuthEvent["type"],
    ...(asOptionalString(row, "user_id") ? { userId: asOptionalString(row, "user_id") } : {}),
    ...(asOptionalString(row, "organization_id") ? { organizationId: asOptionalString(row, "organization_id") } : {}),
    outcome: asString(row, "outcome") as AuthEvent["outcome"],
    occurredAt: timestamp(asString(row, "occurred_at")),
    metadata: asMetadata(row, "metadata"),
  }),
};

const accessAuditMapping: TableMapping<AccessAuditRecord> = {
  table: "access_audit",
  orderBy: "sequence",
  toRow: (record) => ({
    id: record.id,
    sequence: record.sequence,
    occurred_at: record.occurredAt,
    decision: record.decision,
    reason: record.reason,
    permission: record.permission,
    method: record.method,
    path: record.path,
    actor_user_id: optional(record.actorUserId),
    actor_role: optional(record.actorRole),
    organization_id: optional(record.organizationId),
    organization_role: optional(record.organizationRole),
    auth_method: optional(record.authMethod),
    resource_type: optional(record.resourceType),
    resource_id: optional(record.resourceId),
    previous_hash: record.previousHash,
    hash: record.hash,
  }),
  fromRow: (row) => ({
    id: asString(row, "id"),
    sequence: Number(row.sequence),
    occurredAt: timestamp(asString(row, "occurred_at")),
    decision: asString(row, "decision") as AccessAuditRecord["decision"],
    reason: asString(row, "reason"),
    permission: asString(row, "permission"),
    method: asString(row, "method"),
    path: asString(row, "path"),
    ...(asOptionalString(row, "actor_user_id") ? { actorUserId: asOptionalString(row, "actor_user_id") } : {}),
    ...(asOptionalString(row, "actor_role") ? { actorRole: asOptionalString(row, "actor_role") as AccessAuditRecord["actorRole"] } : {}),
    ...(asOptionalString(row, "organization_id") ? { organizationId: asOptionalString(row, "organization_id") } : {}),
    ...(asOptionalString(row, "organization_role") ? { organizationRole: asOptionalString(row, "organization_role") as AccessAuditRecord["organizationRole"] } : {}),
    ...(asOptionalString(row, "auth_method") ? { authMethod: asOptionalString(row, "auth_method") as AccessAuditRecord["authMethod"] } : {}),
    ...(asOptionalString(row, "resource_type") ? { resourceType: asOptionalString(row, "resource_type") } : {}),
    ...(asOptionalString(row, "resource_id") ? { resourceId: asOptionalString(row, "resource_id") } : {}),
    previousHash: asString(row, "previous_hash"),
    hash: asString(row, "hash"),
  }),
};

const employerMapping: TableMapping<Employer> = {
  table: "employers",
  toRow: (record) => ({
    id: record.id,
    organization_id: optional(record.organizationId),
    name: record.name,
    industry: record.industry,
    location: record.location,
    contact_name: record.contactName,
    status: record.status,
    work_email: optional(record.workEmail),
    hiring_need: optional(record.hiringNeed),
    notes: optional(record.notes),
    updated_at: new Date().toISOString(),
  }),
  fromRow: (row) => ({
    id: asString(row, "id"),
    ...(asOptionalString(row, "organization_id") ? { organizationId: asOptionalString(row, "organization_id") } : {}),
    name: asString(row, "name"),
    industry: asString(row, "industry"),
    location: asString(row, "location"),
    contactName: asString(row, "contact_name"),
    status: asString(row, "status") as Employer["status"],
    ...(asOptionalString(row, "work_email") ? { workEmail: asOptionalString(row, "work_email") } : {}),
    ...(asOptionalString(row, "hiring_need") ? { hiringNeed: asOptionalString(row, "hiring_need") } : {}),
    ...(asOptionalString(row, "notes") ? { notes: asOptionalString(row, "notes") } : {}),
  }),
};

const recruiterMapping: TableMapping<Recruiter> = {
  table: "recruiters",
  toRow: (record) => ({
    id: record.id,
    organization_id: optional(record.organizationId),
    name: record.name,
    email: record.email,
    agency_id: record.agencyId,
    active: record.active,
    focus: optional(record.focus),
    geography: optional(record.geography),
    connection_needs: optional(record.connectionNeeds),
    notes: optional(record.notes),
    updated_at: new Date().toISOString(),
  }),
  fromRow: (row) => ({
    id: asString(row, "id"),
    ...(asOptionalString(row, "organization_id") ? { organizationId: asOptionalString(row, "organization_id") } : {}),
    name: asString(row, "name"),
    email: asString(row, "email"),
    agencyId: asString(row, "agency_id"),
    active: asBoolean(row, "active"),
    ...(asOptionalString(row, "focus") ? { focus: asOptionalString(row, "focus") } : {}),
    ...(asOptionalString(row, "geography") ? { geography: asOptionalString(row, "geography") } : {}),
    ...(asOptionalString(row, "connection_needs") ? { connectionNeeds: asOptionalString(row, "connection_needs") } : {}),
    ...(asOptionalString(row, "notes") ? { notes: asOptionalString(row, "notes") } : {}),
  }),
};

const agencyMapping: TableMapping<Agency> = {
  table: "agencies",
  toRow: (record) => ({
    id: record.id,
    organization_id: optional(record.organizationId),
    name: record.name,
    recruiters: record.recruiters,
    placement_fee_percent: record.placementFeePercent,
    updated_at: new Date().toISOString(),
  }),
  fromRow: (row) => ({
    id: asString(row, "id"),
    ...(asOptionalString(row, "organization_id") ? { organizationId: asOptionalString(row, "organization_id") } : {}),
    name: asString(row, "name"),
    recruiters: asStringArray(row, "recruiters"),
    placementFeePercent: asNumber(row, "placement_fee_percent"),
  }),
};

const jobOrderMapping: TableMapping<JobOrder> = {
  table: "job_orders",
  toRow: (record) => ({
    id: record.id,
    organization_id: optional(record.organizationId),
    creator_user_id: optional(record.creatorUserId),
    employer_id: record.employerId,
    title: record.title,
    openings: record.openings,
    status: record.status,
    recruiter_id: optional(record.recruiterId),
    job_id: optional(record.jobId),
    fee_terms_id: optional(record.feeTermsId),
    required_skills: record.requiredSkills ?? [],
    salary_min: record.salaryMin ?? null,
    salary_max: record.salaryMax ?? null,
    work_mode: optional(record.workMode),
    created_at: record.createdAt ?? new Date().toISOString(),
    updated_at: record.updatedAt ?? new Date().toISOString(),
  }),
  fromRow: (row) => ({
    id: asString(row, "id"),
    ...(asOptionalString(row, "organization_id") ? { organizationId: asOptionalString(row, "organization_id") } : {}),
    ...(asOptionalString(row, "creator_user_id") ? { creatorUserId: asOptionalString(row, "creator_user_id") } : {}),
    employerId: asString(row, "employer_id"),
    title: asString(row, "title"),
    openings: asNumber(row, "openings"),
    status: asString(row, "status") as JobOrder["status"],
    ...(asOptionalString(row, "recruiter_id") ? { recruiterId: asOptionalString(row, "recruiter_id") } : {}),
    ...(asOptionalString(row, "job_id") ? { jobId: asOptionalString(row, "job_id") } : {}),
    ...(asOptionalString(row, "fee_terms_id") ? { feeTermsId: asOptionalString(row, "fee_terms_id") } : {}),
    requiredSkills: asStringArray(row, "required_skills"),
    ...(row.salary_min != null ? { salaryMin: asNumber(row, "salary_min") } : {}),
    ...(row.salary_max != null ? { salaryMax: asNumber(row, "salary_max") } : {}),
    ...(asOptionalString(row, "work_mode") ? { workMode: asOptionalString(row, "work_mode") as JobOrder["workMode"] } : {}),
    ...(asOptionalString(row, "created_at") ? { createdAt: timestamp(asString(row, "created_at")) } : {}),
    ...(asOptionalString(row, "updated_at") ? { updatedAt: timestamp(asString(row, "updated_at")) } : {}),
  }),
};

const jobPostingMapping: TableMapping<JobPosting> = {
  table: "job_postings",
  toRow: (record) => ({
    id: record.id,
    organization_id: optional(record.organizationId),
    employer_id: optional(record.employerId),
    recruiter_id: optional(record.recruiterId),
    creator_user_id: optional(record.creatorUserId),
    status: record.status ?? "active",
    title: record.title,
    employer: record.employer,
    location: record.location,
    work_mode: record.workMode,
    salary_min: record.salaryMin,
    salary_max: record.salaryMax,
    level: record.level,
    required_skills: record.requiredSkills,
    preferred_skills: record.preferredSkills,
    source: record.source,
    created_at: record.createdAt ?? new Date().toISOString(),
    updated_at: record.updatedAt ?? new Date().toISOString(),
  }),
  fromRow: (row) => ({
    id: asString(row, "id"),
    ...(asOptionalString(row, "organization_id") ? { organizationId: asOptionalString(row, "organization_id") } : {}),
    ...(asOptionalString(row, "employer_id") ? { employerId: asOptionalString(row, "employer_id") } : {}),
    ...(asOptionalString(row, "recruiter_id") ? { recruiterId: asOptionalString(row, "recruiter_id") } : {}),
    ...(asOptionalString(row, "creator_user_id") ? { creatorUserId: asOptionalString(row, "creator_user_id") } : {}),
    ...(asOptionalString(row, "status") ? { status: asOptionalString(row, "status") as JobPosting["status"] } : {}),
    title: asString(row, "title"),
    employer: asString(row, "employer"),
    location: asString(row, "location"),
    workMode: asString(row, "work_mode") as JobPosting["workMode"],
    salaryMin: asNumber(row, "salary_min"),
    salaryMax: asNumber(row, "salary_max"),
    level: asString(row, "level"),
    requiredSkills: asStringArray(row, "required_skills"),
    preferredSkills: asStringArray(row, "preferred_skills"),
    source: asString(row, "source"),
    ...(asOptionalString(row, "created_at") ? { createdAt: timestamp(asString(row, "created_at")) } : {}),
    ...(asOptionalString(row, "updated_at") ? { updatedAt: timestamp(asString(row, "updated_at")) } : {}),
  }),
};

const applicationMapping: TableMapping<Application> = {
  table: "applications",
  orderBy: "applied_at",
  toRow: (record) => ({
    id: record.id,
    organization_id: optional(record.organizationId),
    candidate_id: record.candidateId,
    job_id: record.jobId,
    stage: record.stage,
    applied_at: record.appliedAt,
    owner_id: record.ownerId,
    notes: record.notes,
    consent_status: optional(record.consentStatus),
    consent_source: optional(record.consentSource),
    consent_actor: optional(record.consentActor),
    consent_at: optional(record.consentAt),
    consent_reason: optional(record.consentReason),
    authorized_submission: record.authorizedSubmission ? { ...record.authorizedSubmission } : null,
    updated_at: new Date().toISOString(),
  }),
  fromRow: (row) => ({
    id: asString(row, "id"),
    ...(asOptionalString(row, "organization_id") ? { organizationId: asOptionalString(row, "organization_id") } : {}),
    candidateId: asString(row, "candidate_id"),
    jobId: asString(row, "job_id"),
    stage: asString(row, "stage") as Application["stage"],
    appliedAt: timestamp(asString(row, "applied_at")),
    ownerId: asString(row, "owner_id"),
    notes: asStringArray(row, "notes"),
    ...(asOptionalString(row, "consent_status") ? { consentStatus: asOptionalString(row, "consent_status") as Application["consentStatus"] } : {}),
    ...(asOptionalString(row, "consent_source") ? { consentSource: asOptionalString(row, "consent_source") } : {}),
    ...(asOptionalString(row, "consent_actor") ? { consentActor: asOptionalString(row, "consent_actor") } : {}),
    ...(asOptionalString(row, "consent_at") ? { consentAt: timestamp(asString(row, "consent_at")) } : {}),
    ...(asOptionalString(row, "consent_reason") ? { consentReason: asOptionalString(row, "consent_reason") } : {}),
    ...(asAuthorizedSubmission(row, "authorized_submission") ? { authorizedSubmission: asAuthorizedSubmission(row, "authorized_submission") } : {}),
  }),
};

const submissionMapping: TableMapping<Submission> = {
  table: "submissions",
  orderBy: "submitted_at",
  toRow: (record) => ({
    id: record.id,
    application_id: record.applicationId,
    employer_id: record.employerId,
    consent_at: optional(record.consentAt),
    submitted_at: optional(record.submittedAt),
    status: record.status,
    reason: optional(record.reason),
    updated_at: new Date().toISOString(),
  }),
  fromRow: (row) => ({
    id: asString(row, "id"),
    applicationId: asString(row, "application_id"),
    employerId: asString(row, "employer_id"),
    ...(asOptionalString(row, "consent_at") ? { consentAt: timestamp(asString(row, "consent_at")) } : {}),
    ...(asOptionalString(row, "submitted_at") ? { submittedAt: timestamp(asString(row, "submitted_at")) } : {}),
    status: asString(row, "status") as Submission["status"],
    ...(asOptionalString(row, "reason") ? { reason: asOptionalString(row, "reason") } : {}),
  }),
};

const interviewMapping: TableMapping<Interview> = {
  table: "interviews",
  orderBy: "scheduled_at",
  toRow: (record) => ({
    id: record.id,
    application_id: record.applicationId,
    event_id: optional(record.eventId),
    scheduled_at: record.scheduledAt,
    format: record.format,
    status: record.status,
    updated_at: new Date().toISOString(),
  }),
  fromRow: (row) => ({
    id: asString(row, "id"),
    applicationId: asString(row, "application_id"),
    ...(asOptionalString(row, "event_id") ? { eventId: asOptionalString(row, "event_id") } : {}),
    scheduledAt: timestamp(asString(row, "scheduled_at")),
    format: asString(row, "format") as Interview["format"],
    status: asString(row, "status") as Interview["status"],
  }),
};

const placementMapping: TableMapping<Placement> = {
  table: "placements",
  toRow: (record) => ({
    id: record.id,
    application_id: record.applicationId,
    event_id: optional(record.eventId),
    start_date: record.startDate,
    salary: record.salary,
    fee_amount: record.feeAmount,
    guarantee_days: record.guaranteeDays,
    status: record.status,
    updated_at: new Date().toISOString(),
  }),
  fromRow: (row) => ({
    id: asString(row, "id"),
    applicationId: asString(row, "application_id"),
    ...(asOptionalString(row, "event_id") ? { eventId: asOptionalString(row, "event_id") } : {}),
    startDate: asString(row, "start_date"),
    salary: asNumber(row, "salary"),
    feeAmount: asNumber(row, "fee_amount"),
    guaranteeDays: asNumber(row, "guarantee_days"),
    status: asString(row, "status") as Placement["status"],
  }),
};

const feeTermsMapping: TableMapping<FeeTerms> = {
  table: "fee_terms",
  toRow: (record) => ({
    id: record.id,
    basis: record.basis,
    percent: record.percent ?? null,
    flat_amount: record.flatAmount ?? null,
    currency: record.currency,
    guarantee_days: record.guaranteeDays,
    payer: record.payer,
    attorney_review_required: record.attorneyReviewRequired,
    updated_at: new Date().toISOString(),
  }),
  fromRow: (row) => ({
    id: asString(row, "id"),
    basis: asString(row, "basis") as FeeTerms["basis"],
    ...(row.percent != null ? { percent: asNumber(row, "percent") } : {}),
    ...(row.flat_amount != null ? { flatAmount: asNumber(row, "flat_amount") } : {}),
    currency: asString(row, "currency") as FeeTerms["currency"],
    guaranteeDays: asNumber(row, "guarantee_days"),
    payer: asString(row, "payer") as FeeTerms["payer"],
    attorneyReviewRequired: asBoolean(row, "attorney_review_required"),
  }),
};

const agreementMapping: TableMapping<Agreement> = {
  table: "agreements",
  toRow: (record) => ({
    id: record.id,
    kind: record.kind,
    party_id: record.partyId,
    status: record.status,
    attorney_review_required: record.attorneyReviewRequired,
    terms_summary: record.termsSummary,
    review_notes: record.reviewNotes ?? [],
    updated_at: new Date().toISOString(),
  }),
  fromRow: (row) => ({
    id: asString(row, "id"),
    kind: asString(row, "kind") as Agreement["kind"],
    partyId: asString(row, "party_id"),
    status: asString(row, "status") as Agreement["status"],
    attorneyReviewRequired: asBoolean(row, "attorney_review_required"),
    termsSummary: asString(row, "terms_summary"),
    reviewNotes: asStringArray(row, "review_notes"),
  }),
};

const invoiceMapping: TableMapping<Invoice> = {
  table: "invoices",
  orderBy: "due_date",
  toRow: (record) => ({
    id: record.id,
    placement_id: record.placementId,
    amount: record.amount,
    currency: record.currency ?? "USD",
    issued_at: optional(record.issuedAt),
    due_date: record.dueDate,
    status: record.status,
    fee_terms_id: optional(record.feeTermsId),
    updated_at: new Date().toISOString(),
  }),
  fromRow: (row) => ({
    id: asString(row, "id"),
    placementId: asString(row, "placement_id"),
    amount: asNumber(row, "amount"),
    currency: (asOptionalString(row, "currency") ?? "USD") as Invoice["currency"],
    ...(asOptionalString(row, "issued_at") ? { issuedAt: timestamp(asString(row, "issued_at")) } : {}),
    dueDate: asString(row, "due_date").slice(0, 10),
    status: asString(row, "status") as Invoice["status"],
    ...(asOptionalString(row, "fee_terms_id") ? { feeTermsId: asOptionalString(row, "fee_terms_id") } : {}),
  }),
};

const paymentRecordMapping: TableMapping<PaymentRecord> = {
  table: "payment_records",
  orderBy: "recorded_at",
  toRow: (record) => ({
    id: record.id,
    invoice_id: record.invoiceId,
    payment_plan_id: optional(record.paymentPlanId),
    installment_id: optional(record.installmentId),
    amount: record.amount,
    currency: record.currency,
    status: record.status,
    recorded_at: record.recordedAt,
    provider_mode: record.providerMode,
    provider_reference: record.providerReference,
    updated_at: new Date().toISOString(),
  }),
  fromRow: (row) => ({
    id: asString(row, "id"),
    invoiceId: asString(row, "invoice_id"),
    ...(asOptionalString(row, "payment_plan_id") ? { paymentPlanId: asOptionalString(row, "payment_plan_id") } : {}),
    ...(asOptionalString(row, "installment_id") ? { installmentId: asOptionalString(row, "installment_id") } : {}),
    amount: asNumber(row, "amount"),
    currency: asString(row, "currency") as PaymentRecord["currency"],
    status: asString(row, "status") as PaymentRecord["status"],
    recordedAt: timestamp(asString(row, "recorded_at")),
    providerMode: asString(row, "provider_mode") as PaymentRecord["providerMode"],
    providerReference: asString(row, "provider_reference"),
  }),
};

const paymentPlanInstallmentMapping: TableMapping<PaymentPlanInstallment> = {
  table: "payment_plan_installments",
  orderBy: "installment_number",
  toRow: (record) => ({
    id: record.id,
    payment_plan_id: record.paymentPlanId,
    installment_number: record.installmentNumber,
    amount: record.amount,
    due_date: record.dueDate,
    status: record.status,
    updated_at: new Date().toISOString(),
  }),
  fromRow: (row) => ({
    id: asString(row, "id"),
    paymentPlanId: asString(row, "payment_plan_id"),
    installmentNumber: asNumber(row, "installment_number"),
    amount: asNumber(row, "amount"),
    dueDate: asString(row, "due_date").slice(0, 10),
    status: asString(row, "status") as PaymentPlanInstallment["status"],
  }),
};

class PostgresPaymentPlanRepository extends PostgresTableRepository<PaymentPlan> {
  constructor(store: PostgresStore, private readonly installments: Repository<PaymentPlanInstallment>) {
    super(store, {
      table: "payment_plans",
      orderBy: "next_due_date",
      toRow: (record) => ({
        id: record.id,
        invoice_id: record.invoiceId,
        installments: record.installments,
        installment_amount: record.installmentAmount ?? record.installmentAmounts?.[0] ?? null,
        next_due_date: record.nextDueDate ?? record.installmentSchedule.find((item) => item.status !== "paid")?.dueDate ?? null,
        status: record.status,
        updated_at: new Date().toISOString(),
      }),
      fromRow: (row) => {
        const id = asString(row, "id");
        const schedule = this.installments.list().filter((item) => item.paymentPlanId === id).sort((left, right) => left.installmentNumber - right.installmentNumber);
        return {
          id,
          invoiceId: asString(row, "invoice_id"),
          installments: asNumber(row, "installments"),
          ...(row.installment_amount != null ? { installmentAmount: asNumber(row, "installment_amount") } : {}),
          installmentAmounts: schedule.map((item) => item.amount),
          installmentSchedule: schedule,
          ...(asOptionalString(row, "next_due_date") ? { nextDueDate: asString(row, "next_due_date").slice(0, 10) } : {}),
          status: asString(row, "status") as PaymentPlan["status"],
        };
      },
    });
  }

  save(record: PaymentPlan): PaymentPlan {
    super.save(record);
    record.installmentSchedule.forEach((installment) => this.installments.save(installment));
    return record;
  }
}

const workflowDocumentMapping: TableMapping<WorkflowDocument> = {
  table: "workflow_documents",
  orderBy: "generated_at",
  toRow: (record) => ({
    id: record.id,
    kind: record.kind,
    status: record.status,
    version_label: record.versionLabel,
    generated_at: record.generatedAt,
    required_signer_role: record.requiredSignerRole,
    template_label: record.templateLabel,
    candidate_id: optional(record.candidateId),
    employer_id: optional(record.employerId),
    job_id: optional(record.jobId),
    application_id: optional(record.applicationId),
    placement_id: optional(record.placementId),
    invoice_id: optional(record.invoiceId),
    attorney_review_required: record.attorneyReviewRequired,
    attorney_reviewed: record.attorneyReviewed,
    attorney_reviewed_at: optional(record.attorneyReviewedAt),
    review_notes: record.reviewNotes,
    updated_at: new Date().toISOString(),
  }),
  fromRow: (row) => ({
    id: asString(row, "id"),
    kind: asString(row, "kind") as WorkflowDocument["kind"],
    status: asString(row, "status") as WorkflowDocument["status"],
    versionLabel: asString(row, "version_label"),
    generatedAt: timestamp(asString(row, "generated_at")),
    requiredSignerRole: asString(row, "required_signer_role") as WorkflowDocument["requiredSignerRole"],
    templateLabel: asString(row, "template_label"),
    ...(asOptionalString(row, "candidate_id") ? { candidateId: asOptionalString(row, "candidate_id") } : {}),
    ...(asOptionalString(row, "employer_id") ? { employerId: asOptionalString(row, "employer_id") } : {}),
    ...(asOptionalString(row, "job_id") ? { jobId: asOptionalString(row, "job_id") } : {}),
    ...(asOptionalString(row, "application_id") ? { applicationId: asOptionalString(row, "application_id") } : {}),
    ...(asOptionalString(row, "placement_id") ? { placementId: asOptionalString(row, "placement_id") } : {}),
    ...(asOptionalString(row, "invoice_id") ? { invoiceId: asOptionalString(row, "invoice_id") } : {}),
    attorneyReviewRequired: asBoolean(row, "attorney_review_required"),
    attorneyReviewed: asBoolean(row, "attorney_reviewed"),
    ...(asOptionalString(row, "attorney_reviewed_at") ? { attorneyReviewedAt: timestamp(asString(row, "attorney_reviewed_at")) } : {}),
    reviewNotes: asStringArray(row, "review_notes"),
  }),
};

const followUpTaskMapping: TableMapping<FollowUpTask> = {
  table: "follow_up_tasks",
  orderBy: "due_at",
  toRow: (record) => ({
    id: record.id,
    application_id: record.applicationId,
    contact_id: record.contactId,
    contact_type: record.contactType,
    due_at: record.dueAt,
    channel: record.channel,
    status: record.status,
    note: record.note,
    created_by: record.createdBy,
    created_at: record.createdAt,
    updated_at: new Date().toISOString(),
  }),
  fromRow: (row) => ({
    id: asString(row, "id"),
    applicationId: asString(row, "application_id"),
    contactId: asString(row, "contact_id"),
    contactType: asString(row, "contact_type") as FollowUpTask["contactType"],
    dueAt: timestamp(asString(row, "due_at")),
    channel: asString(row, "channel") as FollowUpTask["channel"],
    status: asString(row, "status") as FollowUpTask["status"],
    note: asString(row, "note"),
    createdBy: asString(row, "created_by"),
    createdAt: timestamp(asString(row, "created_at")),
  }),
};

const employerReviewMapping: TableMapping<EmployerReview> = {
  table: "employer_reviews",
  orderBy: "created_at",
  toRow: (record) => ({
    id: record.id,
    application_id: record.applicationId,
    employer_id: record.employerId,
    action: record.action,
    reason: optional(record.reason),
    actor: record.actor,
    created_at: record.createdAt,
    updated_at: new Date().toISOString(),
  }),
  fromRow: (row) => ({
    id: asString(row, "id"),
    applicationId: asString(row, "application_id"),
    employerId: asString(row, "employer_id"),
    action: asString(row, "action") as EmployerReview["action"],
    ...(asOptionalString(row, "reason") ? { reason: asOptionalString(row, "reason") } : {}),
    actor: asString(row, "actor"),
    createdAt: timestamp(asString(row, "created_at")),
  }),
};

function asDestination(row: DbRow): ApplicationDestination {
  const destination = asJsonObject(row, "destination") ?? {};
  return {
    id: typeof destination.id === "string" ? destination.id : "",
    label: typeof destination.label === "string" ? destination.label : "",
    kind: typeof destination.kind === "string" ? destination.kind as ApplicationDestination["kind"] : "company_site",
    provider: typeof destination.provider === "string" ? destination.provider : "",
    capability: typeof destination.capability === "string" ? destination.capability as ApplicationDestination["capability"] : "unsupported",
    dataMode: typeof destination.dataMode === "string" ? destination.dataMode as ApplicationDestination["dataMode"] : "demo",
    ready: destination.ready === true,
    requiresUserLogin: destination.requiresUserLogin === true,
    supportsSubmission: destination.supportsSubmission === true,
    message: typeof destination.message === "string" ? destination.message : "",
    nextAction: typeof destination.nextAction === "string" ? destination.nextAction : "",
  };
}

const applicationPacketMapping: TableMapping<ApplicationPacket> = {
  table: "application_packets",
  orderBy: "updated_at",
  toRow: (record) => ({
    id: record.id,
    application_id: record.applicationId,
    candidate_id: record.candidateId,
    job_id: record.jobId,
    employer_id: optional(record.employerId),
    packet_version: record.packetVersion,
    status: record.status,
    destination: record.destination,
    candidate_summary: record.candidateSummary,
    resume_evidence_summary: record.resumeEvidenceSummary,
    reviewed_skills: record.reviewedSkills,
    work_preferences: record.workPreferences,
    availability: optional(record.availability),
    salary_expectation: record.salaryExpectation ?? null,
    match_rationale: record.matchRationale,
    attachments: record.attachments,
    cover_letter_version_id: optional(record.coverLetterVersionId),
    approved_packet_version: record.approvedPacketVersion ?? null,
    approved_cover_letter_version_id: optional(record.approvedCoverLetterVersionId),
    approved_destination_id: optional(record.approvedDestinationId),
    submission_status: record.submissionStatus,
    failure_reason: optional(record.failureReason),
    retryable: record.retryable,
    created_at: record.createdAt,
    updated_at: record.updatedAt,
  }),
  fromRow: (row) => ({
    id: asString(row, "id"),
    applicationId: asString(row, "application_id"),
    candidateId: asString(row, "candidate_id"),
    jobId: asString(row, "job_id"),
    ...(asOptionalString(row, "employer_id") ? { employerId: asOptionalString(row, "employer_id") } : {}),
    packetVersion: asNumber(row, "packet_version"),
    status: asString(row, "status") as ApplicationPacket["status"],
    destination: asDestination(row),
    candidateSummary: asJsonObject(row, "candidate_summary") as ApplicationPacket["candidateSummary"],
    resumeEvidenceSummary: asStringArray(row, "resume_evidence_summary"),
    reviewedSkills: asStringArray(row, "reviewed_skills"),
    workPreferences: asStringArray(row, "work_preferences") as ApplicationPacket["workPreferences"],
    ...(asOptionalString(row, "availability") ? { availability: asOptionalString(row, "availability") } : {}),
    ...(asOptionalNumber(row, "salary_expectation") !== undefined ? { salaryExpectation: asOptionalNumber(row, "salary_expectation") } : {}),
    matchRationale: asStringArray(row, "match_rationale"),
    attachments: asJsonArray(row, "attachments") as ApplicationPacket["attachments"],
    ...(asOptionalString(row, "cover_letter_version_id") ? { coverLetterVersionId: asOptionalString(row, "cover_letter_version_id") } : {}),
    ...(asOptionalNumber(row, "approved_packet_version") !== undefined ? { approvedPacketVersion: asOptionalNumber(row, "approved_packet_version") } : {}),
    ...(asOptionalString(row, "approved_cover_letter_version_id") ? { approvedCoverLetterVersionId: asOptionalString(row, "approved_cover_letter_version_id") } : {}),
    ...(asOptionalString(row, "approved_destination_id") ? { approvedDestinationId: asOptionalString(row, "approved_destination_id") } : {}),
    submissionStatus: asString(row, "submission_status") as ApplicationPacket["submissionStatus"],
    ...(asOptionalString(row, "failure_reason") ? { failureReason: asOptionalString(row, "failure_reason") } : {}),
    retryable: asBoolean(row, "retryable"),
    createdAt: timestamp(asString(row, "created_at")),
    updatedAt: timestamp(asString(row, "updated_at")),
  }),
};

const coverLetterVersionMapping: TableMapping<CoverLetterVersion> = {
  table: "cover_letter_versions",
  orderBy: "updated_at",
  toRow: (record) => ({
    id: record.id,
    application_id: record.applicationId,
    version: record.version,
    label: record.label,
    content: record.content,
    source: record.source,
    evidence: record.evidence,
    created_at: record.createdAt,
    updated_at: record.updatedAt,
  }),
  fromRow: (row) => ({
    id: asString(row, "id"),
    applicationId: asString(row, "application_id"),
    version: asNumber(row, "version"),
    label: asString(row, "label"),
    content: asString(row, "content"),
    source: asString(row, "source") as CoverLetterVersion["source"],
    evidence: asStringArray(row, "evidence"),
    createdAt: timestamp(asString(row, "created_at")),
    updatedAt: timestamp(asString(row, "updated_at")),
  }),
};

const applicationAuditMapping: TableMapping<ApplicationAuditRecord> = {
  table: "application_audit",
  orderBy: "timestamp",
  toRow: (record) => ({
    id: record.id,
    application_id: record.applicationId,
    candidate_id: record.candidateId,
    job_id: record.jobId,
    employer_id: optional(record.employerId),
    destination_id: record.destinationId,
    packet_version: record.packetVersion,
    cover_letter_version: optional(record.coverLetterVersion),
    actor_id: record.actorId,
    actor_role: record.actorRole,
    timestamp: record.timestamp,
    action: record.action,
    approval_source: optional(record.approvalSource),
    submission_status: record.submissionStatus,
    failure_reason: optional(record.failureReason),
    retryable: record.retryable,
  }),
  fromRow: (row) => ({
    id: asString(row, "id"),
    applicationId: asString(row, "application_id"),
    candidateId: asString(row, "candidate_id"),
    jobId: asString(row, "job_id"),
    ...(asOptionalString(row, "employer_id") ? { employerId: asOptionalString(row, "employer_id") } : {}),
    destinationId: asString(row, "destination_id"),
    packetVersion: asNumber(row, "packet_version"),
    ...(asOptionalString(row, "cover_letter_version") ? { coverLetterVersion: asOptionalString(row, "cover_letter_version") } : {}),
    actorId: asString(row, "actor_id"),
    actorRole: asString(row, "actor_role") as ApplicationAuditRecord["actorRole"],
    timestamp: timestamp(asString(row, "timestamp")),
    action: asString(row, "action") as ApplicationAuditRecord["action"],
    ...(asOptionalString(row, "approval_source") ? { approvalSource: asOptionalString(row, "approval_source") as ApplicationAuditRecord["approvalSource"] } : {}),
    submissionStatus: asString(row, "submission_status") as ApplicationAuditRecord["submissionStatus"],
    ...(asOptionalString(row, "failure_reason") ? { failureReason: asOptionalString(row, "failure_reason") } : {}),
    retryable: asBoolean(row, "retryable"),
  }),
};

export function createPostgresRepositoriesFromStore(store: PostgresStore): DemoRepositories {
  const resumeVersions = new PostgresTableRepository(store, resumeVersionMapping);
  const resumeSkillEvidence = new PostgresTableRepository(store, resumeSkillEvidenceMapping);
  const paymentPlanInstallments = new PostgresTableRepository(store, paymentPlanInstallmentMapping);
  const unavailable = <T extends { id: string }>(name: string): Repository<T> => new ReadOnlyUnavailableRepository<T>(name, "this live persistence slice has not implemented that table yet");
  return {
    authMode: "live",
    ...(store.withTransaction ? { withTransaction: store.withTransaction.bind(store) } : {}),
    demoAccounts: new EmptyLiveDemoAccountRepository(),
    authUsers: new PostgresTableRepository(store, authUserMapping),
    authAccounts: new PostgresTableRepository(store, authAccountMapping),
    authSessions: new PostgresTableRepository(store, authSessionMapping),
    organizations: new PostgresTableRepository(store, organizationMapping),
    organizationMemberships: new PostgresTableRepository(store, organizationMembershipMapping),
    organizationInvitations: new PostgresTableRepository(store, organizationInvitationMapping),
    verificationRequests: new PostgresTableRepository(store, verificationRequestMapping),
    authEvents: new PostgresTableRepository(store, authEventMapping),
    accessAudit: new PostgresTableRepository(store, accessAuditMapping),
    candidates: new PostgresTableRepository(store, candidateMapping),
    resumes: new PostgresResumeRepository(store, resumeVersions, resumeSkillEvidence),
    resumeVersions,
    resumeSkillEvidence,
    jobs: new PostgresTableRepository(store, jobPostingMapping),
    employers: new PostgresTableRepository(store, employerMapping),
    recruiters: new PostgresTableRepository(store, recruiterMapping),
    agencies: new PostgresTableRepository(store, agencyMapping),
    jobOrders: new PostgresTableRepository(store, jobOrderMapping),
    applications: new PostgresTableRepository(store, applicationMapping),
    submissions: new PostgresTableRepository(store, submissionMapping),
    interviews: new PostgresTableRepository(store, interviewMapping),
    placements: new PostgresTableRepository(store, placementMapping),
    invoices: new PostgresTableRepository(store, invoiceMapping),
    agreements: new PostgresTableRepository(store, agreementMapping),
    feeTerms: new PostgresTableRepository(store, feeTermsMapping),
    paymentPlans: new PostgresPaymentPlanRepository(store, paymentPlanInstallments),
    paymentRecords: new PostgresTableRepository(store, paymentRecordMapping),
    documents: new PostgresTableRepository(store, workflowDocumentMapping),
    resources: unavailable("workforce resources"),
    events: unavailable("events"),
    trainingPrograms: unavailable("training programs"),
    rsvps: unavailable("rsvps"),
    eventAttendees: unavailable("event attendees"),
    eventFollowUps: unavailable("event follow-ups"),
    followUpTasks: new PostgresTableRepository(store, followUpTaskMapping),
    employerReviews: new PostgresTableRepository(store, employerReviewMapping),
    activityEvents: unavailable("activity events"),
    applicationPackets: new PostgresTableRepository(store, applicationPacketMapping),
    coverLetterVersions: new PostgresTableRepository(store, coverLetterVersionMapping),
    applicationAudit: new PostgresTableRepository(store, applicationAuditMapping),
  };
}

export function createPostgresRepositories(databaseUrl: string, context?: RequestContext): DemoRepositories {
  return createPostgresRepositoriesFromStore(new PsqlPostgresStore(databaseUrl, context));
}

const requiredLiveTables = [
  "candidates", "resumes", "employers", "recruiters", "agencies", "job_orders", "job_postings",
  "applications", "submissions", "interviews", "placements", "follow_up_tasks", "employer_reviews",
  "auth_users", "auth_accounts", "auth_sessions", "organizations", "organization_memberships",
  "organization_invitations", "verification_requests", "auth_events", "access_audit", "resume_versions", "resume_skill_evidence",
  "fee_terms", "agreements", "invoices", "payment_plans", "payment_plan_installments", "payment_records",
  "workflow_documents", "application_packets", "cover_letter_versions", "application_audit",
] as const;
const requiredLiveColumns: Record<string, readonly string[]> = {
  candidates: ["id", "name", "email", "location", "target_title", "target_roles", "career_stage", "work_modes", "skills", "salary_target", "notes", "resume_id", "consent_status", "updated_at"],
  resumes: ["id", "candidate_id", "file_name", "text_content", "skills", "titles", "source", "updated_at"],
  employers: ["id", "organization_id", "name", "industry", "location", "contact_name", "status", "work_email", "hiring_need", "notes", "updated_at"],
  recruiters: ["id", "organization_id", "name", "email", "agency_id", "active", "focus", "geography", "connection_needs", "notes", "updated_at"],
  agencies: ["id", "organization_id", "name", "recruiters", "placement_fee_percent", "updated_at"],
  job_orders: ["id", "organization_id", "creator_user_id", "employer_id", "recruiter_id", "title", "openings", "status", "job_id", "fee_terms_id", "required_skills", "salary_min", "salary_max", "work_mode", "created_at", "updated_at"],
  job_postings: ["id", "organization_id", "employer_id", "recruiter_id", "creator_user_id", "status", "title", "employer", "location", "work_mode", "salary_min", "salary_max", "level", "required_skills", "preferred_skills", "source", "created_at", "updated_at"],
  applications: ["id", "organization_id", "candidate_id", "job_id", "stage", "applied_at", "owner_id", "notes", "consent_status", "consent_source", "consent_actor", "consent_at", "consent_reason", "authorized_submission", "updated_at"],
  submissions: ["id", "application_id", "employer_id", "consent_at", "submitted_at", "status", "reason", "updated_at"],
  interviews: ["id", "application_id", "event_id", "scheduled_at", "format", "status", "updated_at"],
  placements: ["id", "application_id", "event_id", "start_date", "salary", "fee_amount", "guarantee_days", "status", "updated_at"],
  follow_up_tasks: ["id", "application_id", "contact_id", "contact_type", "due_at", "channel", "status", "note", "created_by", "created_at", "updated_at"],
  employer_reviews: ["id", "application_id", "employer_id", "action", "reason", "actor", "created_at", "updated_at"],
  auth_users: ["id", "display_name", "email", "email_verification_status", "credential_mode", "password_hash", "platform_role", "api_key_hash", "failed_sign_ins", "locked_until", "candidate_id", "employer_id", "recruiter_id", "created_at", "updated_at"],
  auth_accounts: ["id", "user_id", "type", "organization_id", "provider", "provider_subject", "created_at"],
  auth_sessions: ["id", "user_id", "organization_id", "role", "organization_role", "mode", "created_at", "expires_at"],
  organizations: ["id", "type", "name", "owner_user_id", "hiring_intent", "recruiting_focus", "geography", "created_at", "updated_at"],
  organization_memberships: ["id", "organization_id", "user_id", "role", "status", "created_at"],
  organization_invitations: ["id", "organization_id", "email", "role", "invited_by_user_id", "status", "delivery", "created_at", "expires_at"],
  verification_requests: ["id", "user_id", "email", "status", "delivery", "requested_at", "expires_at"],
  auth_events: ["id", "type", "user_id", "organization_id", "outcome", "occurred_at", "metadata"],
  access_audit: ["id", "sequence", "occurred_at", "decision", "reason", "permission", "method", "path", "actor_user_id", "actor_role", "organization_id", "organization_role", "auth_method", "resource_type", "resource_id", "previous_hash", "hash"],
  resume_versions: ["id", "resume_id", "candidate_id", "version", "file_name", "text_content", "skills", "titles", "source", "created_at", "updated_at"],
  resume_skill_evidence: ["id", "resume_id", "resume_version_id", "candidate_id", "skill", "evidence_text", "status", "source", "created_at", "updated_at"],
  fee_terms: ["id", "basis", "percent", "flat_amount", "currency", "guarantee_days", "payer", "attorney_review_required", "created_at", "updated_at"],
  agreements: ["id", "kind", "party_id", "status", "attorney_review_required", "terms_summary", "review_notes", "created_at", "updated_at"],
  invoices: ["id", "placement_id", "amount", "currency", "issued_at", "due_date", "status", "fee_terms_id", "created_at", "updated_at"],
  payment_plans: ["id", "invoice_id", "installments", "installment_amount", "next_due_date", "status", "created_at", "updated_at"],
  payment_plan_installments: ["id", "payment_plan_id", "installment_number", "amount", "due_date", "status", "created_at", "updated_at"],
  payment_records: ["id", "invoice_id", "payment_plan_id", "installment_id", "amount", "currency", "status", "recorded_at", "provider_mode", "provider_reference", "created_at", "updated_at"],
  workflow_documents: ["id", "kind", "status", "version_label", "generated_at", "required_signer_role", "template_label", "candidate_id", "employer_id", "job_id", "application_id", "placement_id", "invoice_id", "attorney_review_required", "attorney_reviewed", "attorney_reviewed_at", "review_notes", "created_at", "updated_at"],
  application_packets: ["id", "application_id", "candidate_id", "job_id", "employer_id", "packet_version", "status", "destination", "candidate_summary", "resume_evidence_summary", "reviewed_skills", "work_preferences", "availability", "salary_expectation", "match_rationale", "attachments", "cover_letter_version_id", "approved_packet_version", "approved_cover_letter_version_id", "approved_destination_id", "submission_status", "failure_reason", "retryable", "created_at", "updated_at"],
  cover_letter_versions: ["id", "application_id", "version", "label", "content", "source", "evidence", "created_at", "updated_at"],
  application_audit: ["id", "application_id", "candidate_id", "job_id", "employer_id", "destination_id", "packet_version", "cover_letter_version", "actor_id", "actor_role", "timestamp", "action", "approval_source", "submission_status", "failure_reason", "retryable"],
};

export function getPostgresAdapterReadiness(databaseUrl: string | undefined): { ready: true } | { ready: false; reason: string } {
  if (!databaseUrl?.trim()) return { ready: false, reason: "DATABASE_URL is not configured." };
  try {
    const parsed = new URL(databaseUrl);
    if (!["postgres:", "postgresql:"].includes(parsed.protocol)) return { ready: false, reason: "DATABASE_URL must use the postgres or postgresql scheme." };
  } catch {
    return { ready: false, reason: "DATABASE_URL is not a valid PostgreSQL connection URL." };
  }
  try {
    execFileSync("psql", ["--version"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    const requiredTablesSql = requiredLiveTables.map((table) => `to_regclass('public.${table}') IS NOT NULL`).join(" AND ");
    const requiredColumnsSql = Object.entries(requiredLiveColumns).map(([table, columns]) => `(SELECT COUNT(*) = ${columns.length} FROM information_schema.columns WHERE table_schema = 'public' AND table_name = '${table}' AND column_name IN (${columns.map((column) => `'${column}'`).join(", ")}))`).join(" AND ");
    const readinessOutput = execFileSync("psql", ["--dbname", databaseUrl, "--set", "ON_ERROR_STOP=1", "--quiet", "--tuples-only", "--no-align", "--command", `SELECT (${requiredTablesSql} AND ${requiredColumnsSql})`], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    if (readinessOutput.trim() !== "t") return { ready: false, reason: "The configured PostgreSQL database is reachable but required migrations are not ready." };
    return { ready: true };
  } catch {
    return { ready: false, reason: "The configured PostgreSQL database is unreachable or migrations are not ready." };
  }
}
