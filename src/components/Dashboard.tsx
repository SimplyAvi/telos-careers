import { createDemoRepositories, demoResume } from "@/data/seed";
import { createDemoGeocodingProvider, createDemoWorkforceResourceProvider, getIntegrationStatuses, integrationCatalog } from "@/lib/integrations";
import { rankJobs } from "@/lib/matching";
import { analyzeResume } from "@/lib/resume-intelligence";
import { discoverEventsNear, searchResourcesNear, distanceMiles } from "@/lib/discovery";
import { legalReviewLabel } from "@/lib/billing";
import { createFollowUps, pipelineStages, rsvpToEvent, summarizeEventOutcome, summarizePipeline } from "@/lib/workflows";

export async function Dashboard() {
  const repositories = createDemoRepositories();
  const demoCandidate = repositories.candidates.get("cand-demo")!;
  const demoEmployer = repositories.employers.get("emp-1")!;
  const demoJobs = repositories.jobs.list();
  const demoApplications = repositories.applications.list();
  const demoPlacement = repositories.placements.get("placement-1")!;
  const demoInvoice = repositories.invoices.get("inv-1")!;
  const demoEvents = repositories.events.list();
  const resourcesSearch = await searchResourcesNear({ location: demoCandidate.location, radiusMiles: 25 }, { geocoder: createDemoGeocodingProvider(), resources: createDemoWorkforceResourceProvider() });
  const eventsSearch = await discoverEventsNear(demoEvents, demoCandidate.location, 25, createDemoGeocodingProvider());
  const matches = rankJobs(demoCandidate, demoJobs);
  const bestMatch = matches[0];
  const resumeAnalysis = analyzeResume(demoResume, demoJobs[0]);
  const statuses = getIntegrationStatuses();
  const pipelineSummary = summarizePipeline(demoApplications);
  const demoRsvp = rsvpToEvent(demoEvents[0]!.id, demoCandidate.id, repositories.rsvps.list());
  const demoFollowUps = createFollowUps(demoEvents[0]!.id, [
    { contactId: demoCandidate.id, contactType: "candidate" },
    { contactId: demoEmployer.id, contactType: "employer" },
  ], "2026-09-20T15:00:00Z");
  const eventOutcome = summarizeEventOutcome(demoEvents[0]!.id, repositories.eventAttendees.list(), repositories.interviews.list().length, repositories.placements.list().length);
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
          <p>Transparent rules-based demo analysis for {demoJobs[0].title}; it is guidance, not a guarantee of fit or AI accuracy.</p>
          <dl>
            <div><dt>Strengths</dt><dd>{resumeAnalysis.strengths.join(", ") || "None identified"}</dd></div>
            <div><dt>Gaps</dt><dd>{resumeAnalysis.gaps.join(", ") || "None identified"}</dd></div>
          </dl>
          <ul>{resumeAnalysis.guidance.map((guidance) => <li key={guidance}>{guidance}</li>)}</ul>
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
            <div><dt>Pipeline outcomes</dt><dd>{eventOutcome.interviewsScheduled} interviews, {eventOutcome.placementsAttributed} placements</dd></div>
          </dl>
        </article>
      </section>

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

      <section className="card"><h2>Integration health</h2><div className="statusGrid">{statuses.map((status) => <div key={status.name}><strong>{status.name}</strong><span className={status.dataMode}>{status.configurationStatus} / {status.dataMode}</span><small>{status.message}</small></div>)}</div></section>

      <section className="card"><h2>Integration roadmap and license watch</h2><div className="integrations">{integrationCatalog.map((integration) => <article key={integration.name}><h3>{integration.name}</h3><p>{integration.purpose}</p><small>{integration.licenseOrTerms}</small></article>)}</div></section>
    </main>
  );
}
