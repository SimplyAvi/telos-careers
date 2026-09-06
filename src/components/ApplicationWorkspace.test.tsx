import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApplicationWorkspace } from "@/components/ApplicationWorkspace";

const packet = {
  id: "packet-app-demo",
  applicationId: "app-demo",
  candidateId: "cand-demo",
  jobId: "job-1",
  packetVersion: 1,
  status: "ready_for_review",
  destination: { id: "destination-internal-demo", label: "Telos internal job board", kind: "internal_job_board", provider: "Telos demo board", capability: "demo", dataMode: "demo", ready: true, requiresUserLogin: false, supportsSubmission: true, message: "Safe demo submission is available after candidate approval.", nextAction: "Review the packet before submitting." },
  candidateSummary: { name: "Jordan Candidate", email: "jordan@example.test", location: "Chicago, IL", targetRoles: ["IT Support Specialist"] },
  resumeEvidenceSummary: ["Resume/profile evidence includes troubleshooting."],
  reviewedSkills: ["troubleshooting"],
  workPreferences: ["hybrid"],
  salaryExpectation: 55000,
  matchRationale: ["The role matches the reviewed profile."],
  attachments: [],
  coverLetterVersionId: "cover-1",
  submissionStatus: "not_started",
  retryable: false,
  createdAt: "2026-09-06T12:00:00.000Z",
  updatedAt: "2026-09-06T12:00:00.000Z",
  coverLetter: { id: "cover-1", applicationId: "app-demo", version: 1, label: "Deterministic demo suggestion", content: "Dear hiring team", source: "deterministic_demo", evidence: ["troubleshooting"], createdAt: "2026-09-06T12:00:00.000Z", updatedAt: "2026-09-06T12:00:00.000Z" },
};

const workspace = { packets: [packet], jobs: [{ id: "job-1", employerId: "emp-1", title: "IT Support Specialist", employer: "Northside Health Group", location: "Chicago, IL", workMode: "hybrid", salaryMin: 52000, salaryMax: 68000, level: "entry-to-mid", requiredSkills: ["troubleshooting"], preferredSkills: [], source: "demo employer job order" }], candidates: [{ id: "cand-demo", name: "Jordan Candidate", location: "Chicago, IL", targetTitle: "IT Support Specialist", targetRoles: ["IT Support Specialist"], careerStage: "career-switcher", workModes: ["hybrid"], skills: ["troubleshooting"], salaryTarget: 55000 }], audit: [], destinations: [packet.destination], dataMode: "demo", persistence: "demo-in-memory" };

describe("ApplicationWorkspace", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => workspace }));
  });

  it("renders the candidate review flow and safety boundary", async () => {
    render(<ApplicationWorkspace role="candidate" />);
    await waitFor(() => expect(screen.getByRole("heading", { name: "Move from match to ready-to-submit" })).toBeTruthy());
    expect(screen.getByText("Candidate control is required")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Approve this packet" })).toBeTruthy();
    expect(screen.getByText("Deterministic demo suggestion")).toBeTruthy();
  });

  it("keeps recruiter approval explicitly delegated to the candidate", async () => {
    render(<ApplicationWorkspace role="recruiter" />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Request candidate approval" })).toBeTruthy());
    expect(screen.queryByRole("button", { name: "Approve this packet" })).toBeNull();
    expect(screen.getByText("Recruiters can prepare packets and request approval, but cannot approve or submit on a candidate's behalf.")).toBeTruthy();
  });
});
