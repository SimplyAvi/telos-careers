import type { Application, CandidateProfile, EmployerReview, JobPosting, Submission } from "@/types/domain";

export interface EmployerReviewItem {
  application: Pick<Application, "id" | "stage" | "appliedAt" | "consentStatus"> & { submittedAt: string | undefined };
  candidate: Pick<CandidateProfile, "id" | "name" | "location" | "targetTitle" | "targetRoles" | "skills">;
  job: Pick<JobPosting, "id" | "title" | "workMode" | "salaryMin" | "salaryMax">;
  review?: Pick<EmployerReview, "action" | "reason" | "createdAt">;
}

export function employerApplicationView(applicationId: string, repositories: { applications: { get(id: string): Application | undefined }; candidates: { get(id: string): CandidateProfile | undefined }; jobs: { get(id: string): JobPosting | undefined }; submissions: { list(): Submission[] }; employerReviews?: { list(): EmployerReview[] } }): EmployerReviewItem | undefined {
  const application = repositories.applications.get(applicationId);
  if (!application) return undefined;
  const candidate = repositories.candidates.get(application.candidateId);
  const job = repositories.jobs.get(application.jobId);
  const submission = job?.employerId ? repositories.submissions.list().find((item) => item.applicationId === application.id && item.employerId === job.employerId) : undefined;
  if (!candidate || !job || !submission) return undefined;
  return {
    application: { id: application.id, stage: application.stage, appliedAt: application.appliedAt, consentStatus: application.consentStatus, submittedAt: submission.submittedAt },
    candidate: { id: candidate.id, name: candidate.name, location: candidate.location, targetTitle: candidate.targetTitle, targetRoles: candidate.targetRoles, skills: candidate.skills },
    job: { id: job.id, title: job.title, workMode: job.workMode, salaryMin: job.salaryMin, salaryMax: job.salaryMax },
    review: (() => {
      const item = repositories.employerReviews?.list().find((candidateReview) => candidateReview.applicationId === application.id && candidateReview.employerId === job.employerId);
      return item ? { action: item.action, reason: item.reason, createdAt: item.createdAt } : undefined;
    })(),
  };
}
