import type { EmployerReviewItem } from "@/lib/employer-review";
export type { EmployerReviewItem } from "@/lib/employer-review";

export function EmployerReview({ applications }: { applications: EmployerReviewItem[] }) {
  return (
    <section className="card" aria-labelledby="employer-review-title">
      <p className="eyebrow">Employer review</p>
      <h2 id="employer-review-title">Authorized candidates for your job orders</h2>
      <p>Only submissions with explicit candidate consent and matching employer authorization are shown. Private resume text and unrelated applications stay hidden.</p>
      {applications.length === 0 ? <p className="accessDenied" role="status">No consented candidate submissions are available for this employer yet.</p> : (
        <div className="matchList">
          {applications.map(({ application, candidate, job }) => (
            <article key={application.id} className="match">
              <div><h3>{candidate.name}</h3><p>{job.title} - {job.workMode} - {candidate.location}</p></div>
              <strong>{application.stage}</strong>
              <p>Target roles: {(candidate.targetRoles ?? [candidate.targetTitle]).join(", ")}</p>
              <small>Skills: {candidate.skills.join(", ")} - submitted {application.submittedAt ?? "pending"}</small>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
