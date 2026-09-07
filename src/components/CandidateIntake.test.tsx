import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { CandidateIntake } from "@/components/CandidateIntake";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

describe("CandidateIntake", () => {
  it("does not offer a profile-create Back path for an existing candidate", () => {
    render(<CandidateIntake dataMode="demo" persistence="in-memory" initialCandidate={{ id: "candidate-1", name: "Casey Candidate", email: "casey@example.com", location: "Chicago", targetRoles: ["Support"] }} />);
    expect(screen.getByLabelText("Paste resume text")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
  });

  it("renders ranked resume matches returned after submission", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ candidate: { id: "candidate-1", name: "Casey Candidate", location: "Chicago", targetRoles: ["Support"] } }), { status: 201 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        analysis: { skills: ["ticketing"], targetSkills: [], strengths: [], gaps: [], guidance: [], source: "rules-based-demo" },
        matches: [{ job: { id: "job-1", title: "Support Specialist", employer: "Demo Employer", location: "Chicago", workMode: "hybrid" }, score: 82, matchedSkills: ["ticketing"], missingRequiredSkills: [], explanation: ["1 of 1 required skills matched"] }],
      }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    render(<CandidateIntake dataMode="demo" persistence="in-memory" />);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Casey Candidate" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "casey@example.com" } });
    fireEvent.change(screen.getByLabelText("Location or ZIP"), { target: { value: "Chicago" } });
    fireEvent.change(screen.getByLabelText(/Target roles/), { target: { value: "Support" } });
    fireEvent.change(screen.getByLabelText(/Skills/), { target: { value: "ticketing" } });
    fireEvent.click(screen.getByLabelText("Hybrid"));
    fireEvent.click(screen.getByRole("button", { name: /Continue to resume text/ }));
    await waitFor(() => expect(screen.getByLabelText("Paste resume text")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Paste resume text"), { target: { value: "Supported ticketing workflows." } });
    fireEvent.click(screen.getByRole("button", { name: /Analyze my resume/ }));

    await waitFor(() => expect(screen.getByRole("heading", { name: "Roles ranked from your reviewed profile" })).toBeTruthy());
    expect(screen.getByText("Support Specialist")).toBeTruthy();
    expect(screen.getByText("82%")).toBeTruthy();
    expect(screen.getByText("demo / in-memory - rules-based demo")).toBeTruthy();
  });
});
