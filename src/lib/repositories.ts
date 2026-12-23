import type {
  Agency,
  Agreement,
  Application,
  CandidateProfile,
  CareerEvent,
  Employer,
  EventAttendee,
  EventFollowUp,
  EmployerReview,
  FeeTerms,
  Interview,
  Invoice,
  JobOrder,
  JobPosting,
  PaymentPlan,
  PaymentRecord,
  Placement,
  Recruiter,
  Resume,
  RSVP,
  Submission,
  TrainingProgram,
  WorkforceResource,
  FollowUpTask,
  WorkflowDocument,
  ApplicationEvent,
  ApplicationAuditRecord,
  ApplicationPacket,
  CoverLetterVersion,
  DemoAccount,
  AuthUser,
  AuthAccount,
  AuthSessionRecord,
  Organization,
  OrganizationMembership,
  OrganizationInvitation,
  VerificationRequest,
  AuthEvent,
  AccessAuditRecord,
  ResumeVersion,
  ResumeSkillEvidence,
} from "@/types/domain";
import { assertValidId } from "@/lib/validation";

export interface Repository<T extends { id: string }> {
  list(): T[];
  get(id: string): T | undefined;
  save(record: T): T;
  /** Newest record by the table's order column without reading the rest; optional because only append-only logs need it. */
  last?(): T | undefined;
}

export interface RepositoryFactory<T extends { id: string }> {
  create(seed?: T[]): Repository<T>;
}

export class InMemoryRepository<T extends { id: string }> implements Repository<T> {
  private readonly records = new Map<string, T>();

  constructor(seed: T[] = []) {
    seed.forEach((record) => this.save(record));
  }

  list(): T[] { return [...this.records.values()]; }
  get(id: string): T | undefined { return this.records.get(id); }
  save(record: T): T {
    assertValidId(record.id, "record id");
    this.records.set(record.id, record);
    return record;
  }
}

export interface DemoRepositories {
  authMode?: "demo" | "live";
  withTransaction?<T>(callback: () => T): T;
  demoAccounts: Repository<DemoAccount>;
  authUsers: Repository<AuthUser>;
  authAccounts: Repository<AuthAccount>;
  authSessions: Repository<AuthSessionRecord>;
  organizations: Repository<Organization>;
  organizationMemberships: Repository<OrganizationMembership>;
  organizationInvitations: Repository<OrganizationInvitation>;
  verificationRequests: Repository<VerificationRequest>;
  authEvents: Repository<AuthEvent>;
  accessAudit: Repository<AccessAuditRecord>;
  candidates: Repository<CandidateProfile>;
  resumes: Repository<Resume>;
  resumeVersions: Repository<ResumeVersion>;
  resumeSkillEvidence: Repository<ResumeSkillEvidence>;
  jobs: Repository<JobPosting>;
  employers: Repository<Employer>;
  recruiters: Repository<Recruiter>;
  agencies: Repository<Agency>;
  jobOrders: Repository<JobOrder>;
  applications: Repository<Application>;
  submissions: Repository<Submission>;
  interviews: Repository<Interview>;
  placements: Repository<Placement>;
  invoices: Repository<Invoice>;
  agreements: Repository<Agreement>;
  feeTerms: Repository<FeeTerms>;
  paymentPlans: Repository<PaymentPlan>;
  paymentRecords: Repository<PaymentRecord>;
  documents: Repository<WorkflowDocument>;
  resources: Repository<WorkforceResource>;
  events: Repository<CareerEvent>;
  trainingPrograms: Repository<TrainingProgram>;
  rsvps: Repository<RSVP>;
  eventAttendees: Repository<EventAttendee>;
  eventFollowUps: Repository<EventFollowUp>;
  followUpTasks: Repository<FollowUpTask>;
  employerReviews: Repository<EmployerReview>;
  activityEvents: Repository<ApplicationEvent>;
  applicationPackets: Repository<ApplicationPacket>;
  coverLetterVersions: Repository<CoverLetterVersion>;
  applicationAudit: Repository<ApplicationAuditRecord>;
}

export function createRepositories(): DemoRepositories {
  return {
    authMode: "demo",
    demoAccounts: new InMemoryRepository(),
    authUsers: new InMemoryRepository(),
    authAccounts: new InMemoryRepository(),
    authSessions: new InMemoryRepository(),
    organizations: new InMemoryRepository(),
    organizationMemberships: new InMemoryRepository(),
    organizationInvitations: new InMemoryRepository(),
    verificationRequests: new InMemoryRepository(),
    authEvents: new InMemoryRepository(),
    accessAudit: new InMemoryRepository(),
    candidates: new InMemoryRepository(), resumes: new InMemoryRepository(), resumeVersions: new InMemoryRepository(), resumeSkillEvidence: new InMemoryRepository(), jobs: new InMemoryRepository(),
    employers: new InMemoryRepository(), recruiters: new InMemoryRepository(), agencies: new InMemoryRepository(),
    jobOrders: new InMemoryRepository(), applications: new InMemoryRepository(), submissions: new InMemoryRepository(),
    interviews: new InMemoryRepository(), placements: new InMemoryRepository(), invoices: new InMemoryRepository(),
    agreements: new InMemoryRepository(), feeTerms: new InMemoryRepository(), paymentPlans: new InMemoryRepository(), paymentRecords: new InMemoryRepository(), documents: new InMemoryRepository(),
    resources: new InMemoryRepository(), events: new InMemoryRepository(), trainingPrograms: new InMemoryRepository(),
    rsvps: new InMemoryRepository(), eventAttendees: new InMemoryRepository(), eventFollowUps: new InMemoryRepository(),
    followUpTasks: new InMemoryRepository(), employerReviews: new InMemoryRepository(), activityEvents: new InMemoryRepository(),
    applicationPackets: new InMemoryRepository(), coverLetterVersions: new InMemoryRepository(), applicationAudit: new InMemoryRepository(),
  };
}
