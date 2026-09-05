import { getDemoRepositories } from "@/lib/demo-store";
import { createDemoGeocodingProvider, createDemoWorkforceResourceProvider, getIntegrationStatuses, integrationCatalog } from "@/lib/integrations";
import { rankJobs } from "@/lib/matching";
import { analyzeResume } from "@/lib/resume-intelligence";
import { discoverEventsNear, searchResourcesNear, distanceMiles } from "@/lib/discovery";
import { legalReviewLabel } from "@/lib/billing";
import { getDatabaseStatus } from "@/lib/database-status";
import { createFollowUps, pipelineStages, rsvpToEvent, summarizeEventOutcome, summarizePipeline } from "@/lib/workflows";
import { CandidateIntake } from "@/components/CandidateIntake";
import { DemoRoleWorkspace } from "@/components/DemoRoleWorkspace";
import { canEmployerAccessApplication, getAuthSession } from "@/lib/auth";
import { EmployerReview } from "@/components/EmployerReview";
import { RecruiterDashboard } from "@/components/RecruiterDashboard";
import { ResourceSearch } from "@/components/ResourceSearch";
import { employerApplicationView, type EmployerReviewItem } from "@/lib/employer-review";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { ActivityHub } from "@/components/ActivityHub";
import { visibleActivityEvents } from "@/lib/observability";

export async function Dashboard() {
  const databaseStatus = await getDatabaseStatus();
  if (databaseStatus.mode !== "demo") {
    return (
      <main className="shell">
        <section className="hero">
          <div>
            <p className="eyebrow">Telos Careers persistence boundary</p>
            <h1>Database configured, live persistence is not enabled yet.</h1>
            <p>The configured environment is intentionally stopped at the Phase 4 adapter boundary. Demo records are not shown or written in this mode.</p>
          </div>
          <div className="heroCard"><span>Database mode</span><strong>{databaseStatus.mode}</strong><small>Live writes: blocked until the PostgreSQL repositories are implemented.</small></div>
        </section>
        <section className="card"><h2>Migration readiness</h2><dl><div><dt>Contract</dt><dd>{databaseStatus.migrations.ready ? "ready" : "not ready"}</dd></div><div><dt>Migrations</dt><dd>{databaseStatus.migrations.count}</dd></div><div><dt>Live validation</dt><dd>{databaseStatus.liveValidation.status}</dd></div><div><dt>Persistence</dt><dd>{databaseStatus.persistence}</dd></div></dl><p><small>{databaseStatus.liveValidation.message} The dry-run contract is safe to inspect at <code>/api/database/status</code>.</small></p></section>
      </main>
    );
  }
  const repositories = getDemoRepositories();
  const requestHeaders = await headers();
  const session = getAuthSession(new Request("http://localhost", { headers: requestHeaders }), repositories);
  if (!session) {
    return <main className="shell"><section className="card accessDenied" role="alert"><h1>Choose a valid demo persona</h1><p>This demo session is not recognized. No private workspace data is available.</p></section></main>;
  }
  const activityEvents = visibleActivityEvents(session, repositories);
  if (session.actor.role === "admin") {
    const statuses = getIntegrationStatuses();
    return (
      <main className="shell">
        <section className="hero">
          <div>
            <p className="eyebrow">Telos Careers MVP</p>
            <h1>Platform oversight without workspace access.</h1>
            <p>Review aggregate platform readiness and authorization boundaries without exposing candidate, employer, or recruiter workflow records.</p>
          </div>
          <div className="heroCard"><span>Session mode</span><strong>Admin demo</strong><small>Operational status only - no private workspace data.</small></div>
        </section>
        <DemoRoleWorkspace initialRole="admin" />
        <ActivityHub initialEvents={activityEvents} dataMode={databaseStatus.mode} persistence={databaseStatus.persistence} />
        <ResourceSearch audience="admin" initialLocation="Chicago, IL" />
        <section className="card" aria-labelledby="admin-oversight-title"><p className="eyebrow">Admin oversight</p><h2 id="admin-oversight-title">Platform boundary and readiness</h2><p>Admin review keeps demo operations observable while production authentication and live persistence remain disabled.</p><div className="statusGrid"><div><strong>Authentication</strong><span className="demo">Demo only</span><small>Provider seam is ready; no passwords or production sign-in are enabled.</small></div><div><strong>Persistence</strong><span className="demo">Fail closed</span><small>Configured database mode never serves demo records as live data.</small></div><div><strong>Authorization</strong><span className="live">Enforced</span><small>Candidate ownership, recruiter workflow, and employer consent checks are active.</small></div></div></section>
        <section className="card"><h2>Integration health</h2><div className="statusGrid">{statuses.map((status) => <div key={status.name}><strong>{status.name}</strong><span className={status.dataMode}>{status.configurationStatus} / {status.dataMode}</span><small>{status.message}</small></div>)}</div></section>
        <section className="card"><h2>Persistence status</h2><p>{databaseStatus.persistence === "demo-in-memory" ? "Demo persistence is active for this environment." : "A database URL is configured, but the PostgreSQL repository adapter is not implemented yet."}</p><div className="statusGrid databaseStatus"><div><strong>Database mode</strong><span className={databaseStatus.mode === "demo" ? "demo" : "live"}>{databaseStatus.mode}</span><small>{databaseStatus.databaseUrlConfigured ? "DATABASE_URL is configured." : "No application database URL is configured."}</small></div><div><strong>Migration contract</strong><span className={databaseStatus.migrations.ready ? "live" : "demo"}>{databaseStatus.migrations.ready ? "ready" : "not ready"}</span><small>{databaseStatus.migrations.count} migration(s), dry-run validated.</small></div><div><strong>Live validation</strong><span className={databaseStatus.liveValidation.configured ? "live" : "demo"}>{databaseStatus.liveValidation.status}</span><small>{databaseStatus.liveValidation.message}</small></div><div><strong>Writes</strong><span className={databaseStatus.livePersistenceReady ? "live" : "demo"}>{databaseStatus.livePersistenceReady ? "live" : "demo only"}</span><small>Configured live writes remain blocked until the adapter is implemented.</small></div></div></section>
      </main>
    );
  }
  if (session.actor.role === "employer") {
    const employerApplications = repositories.applications.list()
      .filter((application) => canEmployerAccessApplication(session, application, repositories).allowed)
      .map((application) => employerApplicationView(application.id, repositories))
      .filter((view): view is EmployerReviewItem => Boolean(view));
    return <main className="shell"><section className="hero"><div><p className="eyebrow">Telos Careers MVP</p><h1>Employer review, with consent at the center.</h1><p>Review only candidates explicitly submitted to your job after their authorization was recorded.</p></div><div className="heroCard"><span>Session mode</span><strong>Employer demo</strong><small>Private resume text and unrelated candidates stay hidden.</small></div></section><DemoRoleWorkspace initialRole="employer" /><ActivityHub initialEvents={activityEvents} dataMode={databaseStatus.mode} persistence={databaseStatus.persistence} /><EmployerReview applications={employerApplications} /></main>;
  }
  if (session.actor.role === "recruiter") {
    return <main className="shell"><section className="hero"><div><p className="eyebrow">Telos Careers CRM</p><h1>Move good candidates forward, with trust built in.</h1><p>Review, authorize, submit, and follow up from a recruiter workspace designed around clear handoffs and auditable consent.</p></div><div className="heroCard"><span>Session mode</span><strong>Recruiter demo</strong><small>Candidate workflow records are visible to the assigned recruiter only.</small></div></section><DemoRoleWorkspace initialRole="recruiter" /><ActivityHub initialEvents={activityEvents} dataMode={databaseStatus.mode} persistence={databaseStatus.persistence} /><ResourceSearch audience="recruiter" initialLocation="Chicago, IL" /><RecruiterDashboard /></main>;
  }
  const internalRole = false;
  const candidateVisible = true;
  const candidateId = session.actor.candidateId;
  const demoCandidate = candidateId ? repositories.candidates.get(candidateId) : undefined;
  if (!demoCandidate) notFound();
  const demoEmployer = repositories.employers.get("emp-1")!;
  const demoJobs = repositories.jobs.list();
  const candidateResume = demoCandidate.resumeId ? repositories.resumes.get(demoCandidate.resumeId) : undefined;
  const demoApplications = repositories.applications.list();
  const demoInvoice = repositories.invoices.get("inv-1")!;
  const demoEvents = repositories.events.list();
  const resourcesSearch = await searchResourcesNear({ location: demoCandidate.location, radiusMiles: 25 }, { geocoder: createDemoGeocodingProvider(), resources: createDemoWorkforceResourceProvider() });
  const eventsSearch = await discoverEventsNear(demoEvents, demoCandidate.location, 25, createDemoGeocodingProvider());
  const matches = rankJobs(demoCandidate, demoJobs);
  const bestMatch = matches[0];
  const resumeAnalysis = candidateResume ? analyzeResume(candidateResume, demoJobs[0]) : undefined;
  const statuses = getIntegrationStatuses();
  const pipelineSummary = summarizePipeline(demoApplications);
  const demoRsvp = rsvpToEvent(demoEvents[0]!.id, demoCandidate.id, repositories.rsvps.list());
  const demoFollowUps = createFollowUps(demoEvents[0]!.id, [
    { contactId: demoCandidate.id, contactType: "candidate" },
    { contactId: demoEmployer.id, contactType: "employer" },
  ], "2026-09-20T15:00:00Z");
  const eventOutcome = summarizeEventOutcome(demoEvents[0]!.id, repositories.eventAttendees.list(), repositories.interviews.list(), repositories.placements.list());
  const collectedRevenue = demoInvoice.status === "paid" ? demoInvoice.amount : 0;
  const pendingRevenue = demoInvoice.status === "pending" ? demoInvoice.amount : 0;

  return (
    <main className="shell">
      <section className="hero">
        <div>
          <p className="eyebrow">Telos Careers MVP</p>
          <h1>Career navigation, resume intelligence, workforce maps, and recruiter CRM.</h1>
          <p>This starter build connects candidate intake, resume-to-job matching, local resource discovery, recruiter workflow, event networking, integrations, and placement revenue tracking.</p>
        </div>
        <div className="heroCard">
          <span>Best demo match</span>
          <strong>{bestMatch.job.title}</strong>
          <p>{bestMatch.score}% fit at {bestMatch.job.employer}</p>
          <small>Explainable rules score - {bestMatch.matchedSkills.length} matched skills</small>
        </div>
      </section>
      <DemoRoleWorkspace initialRole={session.actor.role} />
      <ActivityHub initialEvents={activityEvents} dataMode={databaseStatus.mode} persistence={databaseStatus.persistence} />
      <CandidateIntake dataMode={databaseStatus.mode} persistence={databaseStatus.persistence} />
      <ResourceSearch audience="candidate" initialLocation={demoCandidate.location} targetRoles={demoCandidate.targetRoles ?? [demoCandidate.targetTitle]} />

      {candidateVisible ? <>
      <section className="grid two">
        <article className="card">
          <h2>Candidate profile</h2>
          <dl>
            <div><dt>Name</dt><dd>{demoCandidate.name}</dd></div>
            <div><dt>Target</dt><dd>{demoCandidate.targetTitle}</dd></div>
            <div><dt>Location</dt><dd>{demoCandidate.location}</dd></div>
            <div><dt>Stage</dt><dd>{demoCandidate.careerStage}</dd></div>
          </dl>
        </article>

        <article className="card">
          <h2>Resume intelligence</h2>
          {resumeAnalysis ? <><p>Transparent rules-based demo analysis for {demoJobs[0].title}; it is guidance, not a guarantee of fit or AI accuracy.</p><dl><div><dt>Strengths</dt><dd>{resumeAnalysis.strengths.join(", ") || "None identified"}</dd></div><div><dt>Gaps</dt><dd>{resumeAnalysis.gaps.join(", ") || "None identified"}</dd></div></dl><ul>{resumeAnalysis.guidance.map((guidance) => <li key={guidance}>{guidance}</li>)}</ul></> : <p>No resume has been added yet.</p>}
        </article>
      </section>

      <section className="card">
        <h2>Job matches</h2>
        <div className="matchList">
          {matches.map((match) => (
            <article key={match.job.id} className="match">
              <div><h3>{match.job.title}</h3><p>{match.job.employer} - {match.job.location} - {match.job.workMode}</p></div>
              <strong>{match.score}%</strong>
              <p>{match.explanation.join(". ")}.</p>
              {match.missingRequiredSkills.length > 0 ? <small>Missing: {match.missingRequiredSkills.join(", ")}</small> : <small>All required skills matched.</small>}
            </article>
          ))}
        </div>
      </section>
      </> : null}

      {internalRole ? <>
      <section className="grid three">
        <article className="card metric"><span>Pipeline</span><strong>{pipelineSummary.active} active applications</strong><small>{pipelineSummary.counts.interview} interview-ready - {pipelineSummary.counts.placed} placed</small></article>
        <article className="card metric"><span>Collected revenue</span><strong>${collectedRevenue.toLocaleString()}</strong><small>Pending billed fee: ${pendingRevenue.toLocaleString()} - invoice {demoInvoice.status}</small></article>
        <article className="card metric"><span>Next event</span><strong>{demoEvents[0]!.name}</strong><small>{eventsSearch.events.length} within 25 miles - {demoEvents[0]!.tags.join(" / ")}</small></article>
      </section>

      <section className="grid three">
        <article className="card">
          <h2>Local map resources</h2>
          <ul>{resourcesSearch.resources.map((resource) => <li key={resource.id}><strong>{resource.name}</strong><span>{resource.type} - {resource.location} - {resourcesSearch.center ? Math.round(distanceMiles(resourcesSearch.center, resource)) : "?"} mi</span></li>)}</ul>
          <small>{resourcesSearch.message} Source: {resourcesSearch.source}.</small>
        </article>

        <article className="card">
          <h2>Recruiter CRM</h2>
          <div className="pipeline">{pipelineStages.map((stage) => <span key={stage} className={pipelineSummary.counts[stage] > 0 ? "active" : ""}>{stage} {pipelineSummary.counts[stage]}</span>)}</div>
          <ul className="compactList">{pipelineSummary.nextActions.slice(0, 3).map((item) => <li key={item.applicationId}><strong>{item.applicationId}</strong><span>{item.action}</span></li>)}</ul>
          <small>Submission is guarded by explicit candidate consent. {legalReviewLabel(true)}.</small>
        </article>

        <article className="card">
          <h2>Networking engine</h2>
          <p>Transparent demo workflow state - no live event integration.</p>
          <dl>
            <div><dt>RSVP</dt><dd>{demoRsvp.status}</dd></div>
            <div><dt>Follow-ups</dt><dd>{demoFollowUps.length} open tasks</dd></div>
            <div><dt>Event outcomes</dt><dd>{eventOutcome.employerLeads} leads, {eventOutcome.candidateReferrals} referrals</dd></div>
            <div><dt>Event-attributed pipeline outcomes</dt><dd>{eventOutcome.interviewsScheduled} interviews, {eventOutcome.placementsAttributed} placements</dd></div>
          </dl>
        </article>
      </section>
      </> : null}

      {internalRole ? <>
      <section className="grid two">
        <article className="card"><h2>Next actions</h2><ul className="actionList">{pipelineSummary.nextActions.map((item) => <li key={item.applicationId}><span>{item.stage}</span><strong>{item.action}</strong><small>{item.applicationId}</small></li>)}</ul></article>
        <article className="card">
          <h2>Legal and payment guardrails</h2>
          <dl>
            <div><dt>Representation</dt><dd>{repositories.agreements.get("agreement-representation-1")?.status}</dd></div>
            <div><dt>Employer terms</dt><dd>{repositories.agreements.get("agreement-employer-1")?.status}</dd></div>
            <div><dt>Guarantee</dt><dd>{repositories.feeTerms.get("fee-1")?.guaranteeDays} days</dd></div>
            <div><dt>Payment plan</dt><dd>{repositories.paymentPlans.get("plan-1")?.installments} installments</dd></div>
          </dl>
          <small>{legalReviewLabel(true)}. Payment data is a demo status, not a processor connection.</small>
        </article>
      </section>
      </> : null}

      {internalRole ? <>
      <section className="card"><h2>Integration health</h2><div className="statusGrid">{statuses.map((status) => <div key={status.name}><strong>{status.name}</strong><span className={status.dataMode}>{status.configurationStatus} / {status.dataMode}</span><small>{status.message}</small></div>)}</div></section>

      <section className="card"><h2>Persistence status</h2><p>{databaseStatus.persistence === "demo-in-memory" ? "Demo persistence is active for this environment." : "A database URL is configured, but the PostgreSQL repository adapter is not implemented yet."}</p><div className="statusGrid databaseStatus"><div><strong>Database mode</strong><span className={databaseStatus.mode === "demo" ? "demo" : "live"}>{databaseStatus.mode}</span><small>{databaseStatus.databaseUrlConfigured ? "DATABASE_URL is configured." : "No application database URL is configured."}</small></div><div><strong>Migration contract</strong><span className={databaseStatus.migrations.ready ? "live" : "demo"}>{databaseStatus.migrations.ready ? "ready" : "not ready"}</span><small>{databaseStatus.migrations.count} migration(s), dry-run validated.</small></div><div><strong>Live validation</strong><span className={databaseStatus.liveValidation.configured ? "live" : "demo"}>{databaseStatus.liveValidation.status}</span><small>{databaseStatus.liveValidation.message}</small></div><div><strong>Writes</strong><span className={databaseStatus.livePersistenceReady ? "live" : "demo"}>{databaseStatus.livePersistenceReady ? "live" : "demo only"}</span><small>Configured live writes remain blocked until the adapter is implemented.</small></div></div></section>
      </> : null}

      <section className="card"><h2>Integration roadmap and license watch</h2><div className="integrations">{integrationCatalog.map((integration) => <article key={integration.name}><h3>{integration.name}</h3><p>{integration.purpose}</p><small>{integration.licenseOrTerms}</small></article>)}</div></section>
    </main>
  );
}
