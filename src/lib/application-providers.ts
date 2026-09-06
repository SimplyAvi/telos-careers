import type {
  ApplicationDestination,
  ApplicationPacket,
  AssistedFormFillGuide,
  CandidateProfile,
  CoverLetterVersion,
  JobPosting,
  Resume,
} from "@/types/domain";

export interface ApplicationSubmissionResult {
  status: "submitted" | "ready_to_submit" | "failed";
  message: string;
  nextAction: string;
  retryable: boolean;
}

export interface ApplicationDestinationProvider {
  destination: ApplicationDestination;
  buildGuide(packet: ApplicationPacket, candidate: CandidateProfile, job: JobPosting, resume?: Resume, coverLetter?: CoverLetterVersion): AssistedFormFillGuide | undefined;
  submit(packet: ApplicationPacket): ApplicationSubmissionResult;
}

const baseDestination = (destination: Omit<ApplicationDestination, "dataMode">): ApplicationDestination => ({ ...destination, dataMode: "demo" });

export const applicationDestinations: ApplicationDestination[] = [
  baseDestination({
    id: "destination-internal-demo",
    label: "Telos internal job board",
    kind: "internal_job_board",
    provider: "Telos demo board",
    capability: "demo",
    ready: true,
    requiresUserLogin: false,
    supportsSubmission: true,
    message: "Safe demo submission is available after candidate approval.",
    nextAction: "Review the packet, then approve before the demo submission is recorded.",
  }),
  baseDestination({
    id: "destination-supported-api-placeholder",
    label: "Supported external job-board API",
    kind: "external_job_board_api",
    provider: "Official API integration placeholder",
    capability: "supported_api",
    ready: false,
    requiresUserLogin: false,
    supportsSubmission: false,
    message: "An official provider contract and credentials are not configured in this demo.",
    nextAction: "Keep this packet ready to submit. Configure an approved official API before enabling live submission.",
  }),
  baseDestination({
    id: "destination-company-assisted",
    label: "Company website assisted form-fill",
    kind: "company_site",
    provider: "Telos assisted checklist",
    capability: "assisted_form_fill",
    ready: true,
    requiresUserLogin: true,
    supportsSubmission: false,
    message: "Telos can map known fields and prepare a review checklist; you control the browser and final submit.",
    nextAction: "Open the company site yourself, complete any protected steps, review each field, and submit manually.",
  }),
  baseDestination({
    id: "destination-unsupported",
    label: "Unsupported external destination",
    kind: "company_site",
    provider: "Unconfigured destination",
    capability: "unsupported",
    ready: false,
    requiresUserLogin: false,
    supportsSubmission: false,
    message: "This destination has no approved integration path.",
    nextAction: "Use the packet as a reference and apply through the employer's official process yourself.",
  }),
  baseDestination({
    id: "destination-login-required",
    label: "External board requiring your login",
    kind: "external_job_board_api",
    provider: "User-controlled browser session",
    capability: "needs_user_login",
    ready: true,
    requiresUserLogin: true,
    supportsSubmission: false,
    message: "Telos never stores job-board passwords or signs in for you.",
    nextAction: "Sign in in your own browser, review the prepared fields, and submit only when ready.",
  }),
];

export function getApplicationDestination(job: JobPosting): ApplicationDestination {
  if (job.source.includes("employer job order")) return applicationDestinations[0]!;
  if (job.source.includes("job board")) return applicationDestinations[4]!;
  if (job.source.includes("recruiter intake")) return applicationDestinations[2]!;
  return applicationDestinations[3]!;
}

function fieldsFor(packet: ApplicationPacket, candidate: CandidateProfile, job: JobPosting, resume?: Resume): AssistedFormFillGuide {
  const skills = packet.reviewedSkills.join(", ");
  return {
    destination: packet.destination,
    fields: [
      { field: "full_name", value: candidate.name, source: "candidate_profile", required: true },
      { field: "email", value: candidate.email ?? "", source: candidate.email ? "candidate_profile" : "not_available", required: true },
      { field: "location", value: candidate.location, source: "candidate_profile", required: true },
      { field: "target_role", value: job.title, source: "job_context", required: true },
      { field: "skills_summary", value: skills, source: "resume_evidence", required: false },
      { field: "resume_file", value: resume?.fileName ?? "", source: resume ? "resume_evidence" : "not_available", required: true },
      { field: "salary_expectation", value: packet.salaryExpectation ? `$${packet.salaryExpectation.toLocaleString()}` : "", source: packet.salaryExpectation ? "candidate_profile" : "not_available", required: false },
      { field: "availability", value: packet.availability ?? "", source: packet.availability ? "candidate_input" : "not_available", required: false },
    ],
    checklist: [
      "Confirm the destination is the employer's official application page.",
      "Review every mapped field and correct anything that has changed.",
      "Complete login, CAPTCHA, screening questions, and any protected steps yourself.",
      "Submit only after reviewing the final application in the destination site.",
    ],
  };
}

const demoProvider: ApplicationDestinationProvider = {
  destination: applicationDestinations[0]!,
  buildGuide: () => undefined,
  submit: () => ({ status: "submitted", message: "Demo submission recorded after candidate approval.", nextAction: "Review the submission audit and wait for employer activity.", retryable: false }),
};

function guidedProvider(destination: ApplicationDestination): ApplicationDestinationProvider {
  return {
    destination,
    buildGuide: (packet, candidate, job, resume) => fieldsFor(packet, candidate, job, resume),
    submit: () => ({ status: "ready_to_submit", message: destination.message, nextAction: destination.nextAction, retryable: false }),
  };
}

export function getApplicationDestinationProvider(destination: ApplicationDestination): ApplicationDestinationProvider {
  return destination.capability === "demo" ? demoProvider : guidedProvider(destination);
}
