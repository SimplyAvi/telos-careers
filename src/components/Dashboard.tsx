import { headers } from "next/headers";
import { getDemoRepositories } from "@/lib/demo-store";
import { getDatabaseStatus } from "@/lib/database-status";
import { getAuthSession, canEmployerAccessApplication } from "@/lib/auth";
import { getIntegrationStatuses } from "@/lib/integrations";
import { visibleActivityEvents } from "@/lib/observability";
import { rankJobs } from "@/lib/matching";
import { legalReviewLabel } from "@/lib/billing";
import { ActivityHub } from "@/components/ActivityHub";
import { CandidateIntake } from "@/components/CandidateIntake";
import { EmployerReview } from "@/components/EmployerReview";
import { ProductShell } from "@/components/ProductShell";
import { RecruiterDashboard } from "@/components/RecruiterDashboard";
import { ResourceSearch } from "@/components/ResourceSearch";
import { SignIn } from "@/components/SignIn";
import { AuditLogView } from "@/components/AuditLogView";
import { getRuntimeMode } from "@/lib/runtime-mode";
import { listAccessAudit, verifyAccessAudit } from "@/lib/access-audit";
import { DEMO_PASSWORD } from "@/data/seed";
import { ApplicationWorkspace } from "@/components/ApplicationWorkspace";
import { employerApplicationView, type EmployerReviewItem } from "@/lib/employer-review";

export async function Dashboard() {
  const databaseStatus = await getDatabaseStatus();
  if (databaseStatus.mode !== "demo") {
    return <main className="shell"><section className="card boundaryPage"><p className="eyebrow">Telos Careers persistence boundary</p><h1>Database configured, live persistence is not enabled yet.</h1><p>The configured environment is intentionally stopped at the adapter boundary. Demo records are not shown or written in this mode.</p><div className="statusGrid"><div><strong>Database mode</strong><span className="live">{databaseStatus.mode}</span></div><div><strong>Persistence</strong><span className="demo">{databaseStatus.persistence}</span></div><div><strong>Migrations</strong><span>{databaseStatus.migrations.count} dry-run checked</span></div></div></section></main>;
  }

  const repositories = getDemoRepositories();
  const requestHeaders = await headers();
  const session = getAuthSession(new Request("http://localhost", { headers: requestHeaders }), repositories);
  if (!session) {
    const showHints = getRuntimeMode() !== "production";
    return <SignIn demoPassword={showHints ? DEMO_PASSWORD : undefined} demoAccounts={showHints ? [{ email: "jordan@example.test", label: "candidate" }, { email: "avery@example.test", label: "recruiter owner" }, { email: "riley@example.test", label: "recruiter member" }, { email: "maya@example.test", label: "employer owner" }, { email: "noah@example.test", label: "employer member" }, { email: "operations@example.test", label: "admin" }, { email: "audit@example.test", label: "auditor" }] : undefined} />;
  }
  const account = { displayName: session.actor.displayName, organizationRole: session.actor.organizationRole };

  const activityEvents = visibleActivityEvents(session, repositories);
  const commonActivity = <ActivityHub initialEvents={activityEvents} dataMode={databaseStatus.mode} persistence={databaseStatus.persistence} />;
  const modeNote = <p className="mutedNote"><strong>Demo workspace.</strong> This preview uses process-scoped records and is not production authentication or durable storage.</p>;

  if (session.actor.role === "candidate") {
    const candidate = repositories.candidates.get(session.actor.candidateId ?? "");
    if (!candidate) return <SignIn />;
    const jobs = repositories.jobs.list();
    const matches = rankJobs(candidate, jobs);
    const resume = candidate.resumeId ? repositories.resumes.get(candidate.resumeId) : undefined;
    const profile = <><CandidateIntake dataMode={databaseStatus.mode} persistence={databaseStatus.persistence} initialCandidate={candidate} /><section className="card compactCard"><div className="sectionHeading"><div><p className="eyebrow">Account profile</p><h3>{candidate.name}</h3></div><span className="dataBadge">Private to you</span></div><dl><div><dt>Email</dt><dd>{candidate.email ?? "Not added"}</dd></div><div><dt>Target roles</dt><dd>{candidate.targetRoles?.join(", ") ?? candidate.targetTitle}</dd></div><div><dt>Location</dt><dd>{candidate.location}</dd></div><div><dt>Career stage</dt><dd>{candidate.careerStage}</dd></div></dl></section></>;
    const jobsView = <><section className="card introCard"><p className="eyebrow">Jobs & matches</p><h3>Roles ranked for your profile</h3><p>Every score is explainable demo guidance. Review the evidence before you decide whether a role is worth pursuing.</p><div className="metricStrip"><div><strong>{matches.length}</strong><span>roles found</span></div><div><strong>{matches[0]?.score ?? 0}%</strong><span>top match</span></div><div><strong>{matches[0]?.matchedSkills.length ?? 0}</strong><span>skills matched</span></div></div></section><section className="matchBoard" aria-label="Job matches">{matches.map((match) => <article key={match.job.id} className="jobCard"><div className="jobCardTop"><div><span className="companyMark">{match.job.employer.slice(0, 1)}</span><div><h3>{match.job.title}</h3><p>{match.job.employer} · {match.job.location}</p></div></div><strong className="matchScore">{match.score}%</strong></div><div className="jobTags"><span>{match.job.workMode}</span>{match.matchedSkills.slice(0, 3).map((skill) => <span key={skill}>{skill}</span>)}</div><p>{match.explanation.join(" ")}.</p><button type="button" className="secondaryButton">Review role <span aria-hidden="true">→</span></button></article>)}</section></>;
    const network = <ResourceSearch audience="candidate" initialLocation={candidate.location} targetRoles={candidate.targetRoles ?? [candidate.targetTitle]} />;
    const resources = <><section className="card introCard"><p className="eyebrow">Resources & map</p><h3>Support for your next move</h3><p>Search local workforce support, training, and events. Results are labeled when they use demo data.</p></section>{network}</>;
    const documents = <section className="card introCard"><p className="eyebrow">Finance & documents</p><h3>Your records stay scoped to your account</h3><p>Candidate documents and consent records appear here when a recruiter workflow creates them. Billing is not exposed in the candidate view.</p><div className="emptyState"><strong>No new documents to review</strong><span>When a consent document needs your attention, it will appear in Activity.</span></div></section>;
    return <ProductShell account={account} initialRole="candidate" children={{ home: <><section className="welcomePanel"><div><p className="eyebrow">Good morning, {candidate.name.split(" ")[0]}</p><h3>Make your next career move feel clear.</h3><p>Start with one focused step. Your profile is private, your choices are yours, and any submission requires your explicit consent.</p></div><div className="welcomeAction"><span>Profile strength</span><strong>{resume ? "Resume added" : "Profile in progress"}</strong><a className="primaryButton" href={resume ? "#jobs" : "#profile"}>{resume ? "View matches" : "Build your profile"}<span aria-hidden="true">→</span></a></div></section>{modeNote}{commonActivity}</>, profile, jobs: jobsView, applications: <ApplicationWorkspace role="candidate" />, network, resources, documents }} />;
  }

  if (session.actor.role === "employer") {
    const applications = repositories.applications.list().filter((application) => canEmployerAccessApplication(session, application, repositories).allowed).map((application) => employerApplicationView(application.id, repositories)).filter((view): view is EmployerReviewItem => Boolean(view));
    const review = <><section className="card introCard"><p className="eyebrow">Employer review</p><h3>Consent-backed candidates for your job orders</h3><p>Only explicitly authorized submissions are visible. Resume text, email, recruiter notes, and unrelated candidates remain private.</p><div className="metricStrip"><div><strong>{applications.length}</strong><span>authorized submissions</span></div><div><strong>100%</strong><span>consent filtered</span></div></div></section><EmployerReview applications={applications} /></>;
    const employer = repositories.employers.get(session.actor.employerId ?? "");
    const jobNeeds = repositories.jobOrders.list().filter((job) => job.employerId === session.actor.employerId);
    const jobIntake = <section className="card introCard"><p className="eyebrow">Hiring needs</p><h3>Define the role you want to fill</h3><p>Keep your hiring brief focused. Recruiter and candidate access stays limited to authorized job contexts.</p><div className="hiringNeedCard"><div><span className="panelKicker">Current demo intake</span><strong>{jobNeeds[0]?.title ?? employer?.hiringNeed ?? "Add a hiring need"}</strong><small>{employer?.location ?? "Hiring location not added"} · {jobNeeds[0]?.status === "draft" ? "Draft job need" : "Ready for review"}</small></div><span className="dataBadge">Employer-owned</span></div></section>;
    return <ProductShell account={account} initialRole="employer" children={{ home: <><section className="welcomePanel"><div><p className="eyebrow">Employer workspace</p><h3>Review the right candidates, with trust built in.</h3><p>Start with a clear hiring need, then review only consent-backed candidates for your job orders.</p></div><div className="welcomeAction"><span>Review queue</span><strong>{applications.length} candidates</strong><a className="primaryButton" href="#jobs">Open hiring needs <span aria-hidden="true">→</span></a></div></section>{modeNote}{commonActivity}</>, jobs: jobIntake, review, network: <section className="card introCard"><p className="eyebrow">Network & events</p><h3>Keep hiring conversations focused</h3><p>Employer networking is intentionally limited to approved event and outreach surfaces. Candidate discovery remains consent-backed through Candidate review.</p></section>, documents: <section className="card introCard"><p className="eyebrow">Documents</p><h3>Employer records</h3><p>Workflow documents tied to authorized submissions are available to your employer account. Legal placeholders remain marked for attorney review.</p></section> }} />;
  }

  if (session.actor.role === "recruiter") {
    const crm = <><section className="card introCard"><p className="eyebrow">Recruiter CRM</p><h3>Keep every candidate handoff visible</h3><p>Review, request consent, submit, schedule, and follow up from a focused operations queue.</p></section><RecruiterDashboard /></>;
    return <ProductShell account={account} initialRole="recruiter" children={{ home: <><section className="welcomePanel"><div><p className="eyebrow">Recruiter workspace</p><h3>Move good candidates forward.</h3><p>Your pipeline is organized around explicit consent, clear ownership, and an obvious next action.</p></div><div className="welcomeAction"><span>Today&apos;s focus</span><strong>Consent and follow-ups</strong><a className="primaryButton" href="#crm">Open CRM <span aria-hidden="true">→</span></a></div></section>{modeNote}{commonActivity}</>, crm, applications: <ApplicationWorkspace role="recruiter" />, network: <ResourceSearch audience="recruiter" initialLocation="Chicago, IL" />, resources: <ResourceSearch audience="recruiter" initialLocation="Chicago, IL" />, documents: <><section className="card introCard"><p className="eyebrow">Finance & documents</p><h3>Workflow records with guardrails</h3><p>Payment status and document placeholders remain demo-only and clearly marked for attorney review.</p><p className="mutedNote">{legalReviewLabel(true)}</p></section><RecruiterDashboard /></> }} />;
  }

  if (session.actor.role === "auditor") {
    const records = listAccessAudit(repositories);
    return <ProductShell account={account} initialRole="auditor" children={{ home: <AuditLogView records={records} integrity={verifyAccessAudit(repositories)} limit={5} />, audit: <AuditLogView records={records} integrity={verifyAccessAudit(repositories)} limit={100} /> }} />;
  }

  if (session.actor.role === "service") {
    return <ProductShell account={account} initialRole="service" children={{ home: <section className="card introCard"><p className="eyebrow">Service account</p><h3>This account is for machines</h3><p>Call the health and status endpoints with your API key as a bearer token. A service account has no browser workspace and cannot read business records.</p></section> }} />;
  }

  const statuses = getIntegrationStatuses();
  const adminOverview = <><section className="welcomePanel"><div><p className="eyebrow">Admin workspace</p><h3>See platform health without private workspace data.</h3><p>Aggregate oversight is available here. Candidate, employer, and recruiter records stay outside the admin projection.</p></div><div className="welcomeAction"><span>Authorization</span><strong>Enforced</strong><span className="statusBadge success">Boundary active</span></div></section>{modeNote}{commonActivity}</>;
  const admin = <><section className="card introCard"><p className="eyebrow">Readiness & admin</p><h3>Platform boundaries</h3><p>Sessions are real and every route is checked, configured database mode fails closed, and provider status is shown without secrets or URLs.</p><div className="statusGrid"><div><strong>Authentication</strong><span className="live">Enforced</span><small>Password sign-in, server-side sessions, lockout.</small></div><div><strong>Persistence</strong><span className="demo">Fail closed</span><small>Demo records never appear as live data.</small></div><div><strong>Authorization</strong><span className="live">Enforced</span><small>Role and consent boundaries are active.</small></div></div></section><section className="card"><div className="sectionHeading"><div><p className="eyebrow">Provider health</p><h3>Integration readiness</h3></div><span className="dataBadge">Aggregate only</span></div><div className="statusGrid">{statuses.map((status) => <div key={status.name}><strong>{status.name}</strong><span className={status.dataMode}>{status.configurationStatus} / {status.dataMode}</span><small>{status.message}</small></div>)}</div></section></>;
  return <ProductShell account={account} initialRole="admin" children={{ home: adminOverview, admin, documents: <section className="card introCard"><p className="eyebrow">Finance & documents</p><h3>Aggregate workflow readiness</h3><p>Admin views show readiness counts and status boundaries only. Private payment and document records remain scoped to their responsible workspace.</p></section> }} />;
}
