import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RecruiterDashboard } from "@/components/RecruiterDashboard";

const dashboardResponse = {
  dataMode: "demo",
  candidates: [{ id: "cand-demo", name: "Jordan Candidate", targetTitle: "IT Support Specialist", location: "Chicago, IL" }],
  jobs: [{ id: "job-1", title: "IT Support Specialist", employer: "Northside Health Group", workMode: "hybrid" }],
  applications: [{ id: "app-2", candidateId: "cand-demo", jobId: "job-1", stage: "consent", candidate: { name: "Jordan Candidate", location: "Chicago, IL", targetTitle: "IT Support Specialist" }, job: { title: "IT Support Specialist", employer: "Northside Health Group", workMode: "hybrid" } }],
  summary: { counts: { new: 0, review: 0, consent: 1, submitted: 0, interview: 0, offer: 0, placed: 0, closed: 0 }, active: 1, total: 1, nextActions: [] },
  jobOrders: [{ id: "order-1", title: "IT Support Specialist", employerId: "emp-1", openings: 1, status: "active" }],
  interviews: [], invoices: [], paymentPlans: [], followUps: [],
};

describe("RecruiterDashboard", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("loads the operations queue and wires a consent action to the API", async () => {
    const fetchMock = vi.fn((_: string, init?: RequestInit) => init?.method === "POST"
      ? Promise.resolve(new Response(JSON.stringify({ message: "Candidate consent saved." }), { status: 200 }))
      : Promise.resolve(new Response(JSON.stringify(dashboardResponse), { status: 200 })));
    vi.stubGlobal("fetch", fetchMock);
    render(<RecruiterDashboard />);
    expect(await screen.findByRole("heading", { name: "Recruiter command center" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Record consent" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("Candidate consent saved."));
    expect(fetchMock).toHaveBeenCalledWith("/api/crm-pipeline", expect.objectContaining({ method: "POST" }));
  });

  it("offers interview scheduling with application context", async () => {
    const fetchMock = vi.fn((_: string, init?: RequestInit) => init?.method === "POST"
      ? Promise.resolve(new Response(JSON.stringify({ message: "Interview scheduling recorded." }), { status: 201 }))
      : Promise.resolve(new Response(JSON.stringify({ ...dashboardResponse, applications: [{ ...dashboardResponse.applications[0], stage: "submitted" }] }), { status: 200 })));
    vi.stubGlobal("fetch", fetchMock);
    render(<RecruiterDashboard />);
    expect(await screen.findByRole("heading", { name: "Schedule an interview" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Schedule interview" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("Interview scheduling recorded."));
    expect(fetchMock).toHaveBeenCalledWith("/api/crm-pipeline", expect.objectContaining({ method: "POST" }));
  });

  it("submits a candidate and job shortlist from the dashboard", async () => {
    const fetchMock = vi.fn((_: string, init?: RequestInit) => init?.method === "POST"
      ? Promise.resolve(new Response(JSON.stringify({ message: "Candidate shortlisted for recruiter review." }), { status: 201 }))
      : Promise.resolve(new Response(JSON.stringify(dashboardResponse), { status: 200 })));
    vi.stubGlobal("fetch", fetchMock);
    render(<RecruiterDashboard />);
    expect(await screen.findByRole("heading", { name: "Shortlist for a job" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Shortlist candidate" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("Candidate shortlisted"));
    expect(fetchMock).toHaveBeenCalledWith("/api/crm-pipeline", expect.objectContaining({ method: "POST" }));
  });
});
