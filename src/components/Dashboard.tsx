import { demoCandidate, demoJobs, demoResources } from "@/data/demo";
import { demoApplications, demoEmployer, demoEvents, demoInvoice } from "@/data/workflows";
import { getIntegrationStatuses, integrationCatalog } from "@/lib/integrations";
import { rankJobs } from "@/lib/matching";
import { analyzeResume } from "@/lib/resume-intelligence";
import { createFollowUps, pipelineStages, rsvpToEvent } from "@/lib/workflows";
import type { Resume } from "@/types/domain";

const demoResume: Resume = { id: "resume-dashboard-demo", candidateId: demoCandidate.id, fileName: "demo-resume.txt", text: demoCandidate.skills.join("; "), skills: [], titles: [demoCandidate.targetTitle], updatedAt: "2026-09-04", source: "demo" };

export function Dashboard() {
  const matches = rankJobs(demoCandidate, demoJobs);
  const bestMatch = matches[0];
  const resumeAnalysis = analyzeResume(demoResume, demoJobs[0]);
  const statuses = getIntegrationStatuses();
  const demoRsvp = rsvpToEvent(demoEvents[0].id, demoCandidate.id);
  const demoFollowUps = createFollowUps(demoEvents[0].id, [
    { contactId: demoCandidate.id, contactType: "candidate" },
    { contactId: demoEmployer.id, contactType: "employer" },
  ], "2026-09-20");
  const collectedRevenue = demoInvoice.status === "paid" ? demoInvoice.amount : 0;
  const pendingRevenue = demoInvoice.status === "pending" ? demoInvoice.amount : 0;

  return (
    <main className="shell">
      <section className="hero">
        <div>
          <p className="eyebrow">Telos Careers MVP</p>
          <h1>Career navigation, resume intelligence, workforce maps, and recruiter CRM.</h1>
          <p>
            This starter build connects the core platform logic: candidate intake, resume-to-job matching,
            local resource discovery, recruiter workflow, event networking, integrations, and placement revenue tracking.
          </p>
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
          <ul>
            {resumeAnalysis.guidance.map((guidance) => <li key={guidance}>{guidance}</li>)}
          </ul>
        </article>
      </section>

      <section className="card">
        <h2>Job matches</h2>
        <div className="matchList">
          {matches.map((match) => (
            <article key={match.job.id} className="match">
              <div>
                <h3>{match.job.title}</h3>
                <p>{match.job.employer} - {match.job.location} - {match.job.workMode}</p>
              </div>
              <strong>{match.score}%</strong>
              <p>{match.explanation.join(". ")}.</p>
              {match.missingRequiredSkills.length > 0 ? (
                <small>Missing: {match.missingRequiredSkills.join(", ")}</small>
              ) : (
                <small>All required skills matched.</small>
              )}
            </article>
          ))}
        </div>
      </section>

      <section className="grid three">
        <article className="card metric"><span>Pipeline</span><strong>{demoApplications.length} active applications</strong><small>{demoApplications.filter((application) => application.stage === "interview").length} interview-ready</small></article>
        <article className="card metric"><span>Collected revenue</span><strong>${collectedRevenue.toLocaleString()}</strong><small>Pending billed fee: ${pendingRevenue.toLocaleString()} - invoice {demoInvoice.status}</small></article>
        <article className="card metric"><span>Next event</span><strong>{demoEvents[0].name}</strong><small>{demoEvents[0].tags.join(" / ")}</small></article>
      </section>

      <section className="grid three">
        <article className="card">
          <h2>Local map resources</h2>
          <ul>
            {demoResources.map((resource) => (
              <li key={resource.id}>
                <strong>{resource.name}</strong>
                <span>{resource.type} - {resource.location}</span>
              </li>
            ))}
          </ul>
        </article>

        <article className="card">
          <h2>Recruiter CRM</h2>
          <div className="pipeline">{pipelineStages.map((stage) => <span key={stage} className={demoApplications.some((application) => application.stage === stage) ? "active" : ""}>{stage}</span>)}</div>
          <small>Submission is guarded by candidate consent. Agreements and fee terms remain attorney-review items.</small>
        </article>

        <article className="card">
          <h2>Networking engine</h2>
          <p>Transparent demo workflow state - no live event integration.</p>
          <dl>
            <div><dt>RSVP</dt><dd>{demoRsvp.status}</dd></div>
            <div><dt>Follow-ups</dt><dd>{demoFollowUps.length} open tasks</dd></div>
            <div><dt>Event tags</dt><dd>{demoEvents[0].tags.join(" / ")}</dd></div>
            <div><dt>Pipeline outcomes</dt><dd>{demoApplications.filter((application) => application.stage === "interview").length} interviews, {demoApplications.filter((application) => application.stage === "placed").length} placements</dd></div>
          </dl>
        </article>
      </section>

      <section className="card">
        <h2>Integration health</h2>
        <div className="statusGrid">{statuses.map((status) => <div key={status.name}><strong>{status.name}</strong><span className={status.dataMode}>{status.configurationStatus} / {status.dataMode}</span><small>{status.message}</small></div>)}</div>
      </section>

      <section className="card">
        <h2>Integration roadmap and license watch</h2>
        <div className="integrations">
          {integrationCatalog.map((integration) => (
            <article key={integration.name}>
              <h3>{integration.name}</h3>
              <p>{integration.purpose}</p>
              <small>{integration.licenseOrTerms}</small>
            </article>
          ))}
        </div>
      </section>
    </main>
  );
}
