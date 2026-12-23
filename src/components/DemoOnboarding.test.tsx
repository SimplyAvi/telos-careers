import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DemoOnboarding } from "@/components/DemoOnboarding";

describe("DemoOnboarding", () => {
  it("keeps candidate account creation distinct from resume setup and validates email", async () => {
    const onComplete = vi.fn();
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ demoPersona: "candidate:candidate-created" }), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    render(<DemoOnboarding open onClose={vi.fn()} onComplete={onComplete} />);
    expect(screen.getByText("Résumé upload or paste comes after your account is created.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "not-valid" } });
    fireEvent.change(screen.getByLabelText(/^Password/), { target: { value: "a-long-test-passphrase" } });
    fireEvent.click(screen.getByRole("button", { name: /Create candidate demo account/ }));
    expect((await screen.findAllByRole("alert")).some((alert) => alert.textContent?.includes("valid work email"))).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("collects employer and recruiter role-specific fields", async () => {
    const onComplete = vi.fn();
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ demoPersona: "employer:employer-created" }), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    render(<DemoOnboarding open onClose={vi.fn()} onComplete={onComplete} />);
    fireEvent.click(screen.getByRole("button", { name: /Employer.*Build a hiring workspace/ }));
    fireEvent.change(screen.getByLabelText("Company name"), { target: { value: "Demo Health" } });
    fireEvent.change(screen.getByLabelText("Contact name"), { target: { value: "Taylor Hiring" } });
    fireEvent.change(screen.getByLabelText("Work email"), { target: { value: "taylor@demo.example" } });
    fireEvent.change(screen.getByLabelText(/^Password/), { target: { value: "a-long-test-passphrase" } });
    fireEvent.change(screen.getByLabelText("Hiring location"), { target: { value: "Chicago" } });
    fireEvent.change(screen.getByLabelText("Hiring need or job title"), { target: { value: "Support Specialist" } });
    fireEvent.click(screen.getByRole("button", { name: /Create employer demo account/ }));
    await waitFor(() => expect(onComplete).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: /Recruiter.*Connect people and roles/ }));
    expect(screen.getByLabelText("Agency or recruiter name")).toBeTruthy();
    expect(screen.getByLabelText("Recruiting focus")).toBeTruthy();
    expect(screen.getByLabelText("Target geography")).toBeTruthy();
    expect(screen.getByLabelText("Connection needs")).toBeTruthy();
  });

  it("resets role-specific fields when changing account type", () => {
    render(<DemoOnboarding open onClose={vi.fn()} onComplete={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Taylor Candidate" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "taylor@example.test" } });
    fireEvent.change(screen.getByLabelText(/^Password/), { target: { value: "a-long-test-passphrase" } });
    fireEvent.change(screen.getByLabelText("Location or ZIP"), { target: { value: "Austin, TX" } });

    fireEvent.click(screen.getByRole("button", { name: /Candidate.*Find a role that fits/ }));
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Taylor Candidate");
    expect((screen.getByLabelText("Email") as HTMLInputElement).value).toBe("taylor@example.test");
    expect((screen.getByLabelText("Location or ZIP") as HTMLInputElement).value).toBe("Austin, TX");

    fireEvent.click(screen.getByRole("button", { name: /Employer.*Build a hiring workspace/ }));

    expect((screen.getByLabelText("Company name") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Work email") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Hiring location") as HTMLInputElement).value).toBe("");

    fireEvent.change(screen.getByLabelText("Company name"), { target: { value: "Demo Health" } });
    fireEvent.change(screen.getByLabelText("Work email"), { target: { value: "hiring@example.test" } });
    fireEvent.change(screen.getByLabelText(/^Password/), { target: { value: "a-long-test-passphrase" } });
    fireEvent.click(screen.getByRole("button", { name: /Recruiter.*Connect people and roles/ }));

    expect((screen.getByLabelText("Agency or recruiter name") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Work email") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Recruiting focus") as HTMLInputElement).value).toBe("");
  });

  it("shows an accessible recovery message when account creation cannot reach the server", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network down")));
    render(<DemoOnboarding open onClose={vi.fn()} onComplete={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Taylor Demo" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "taylor-network@example.test" } });
    fireEvent.change(screen.getByLabelText(/^Password/), { target: { value: "a-long-test-passphrase" } });
    fireEvent.change(screen.getByLabelText("Location or ZIP"), { target: { value: "Austin, TX" } });
    fireEvent.change(screen.getByLabelText(/Target roles/), { target: { value: "Support Engineer" } });
    fireEvent.click(screen.getByLabelText("Remote"));
    fireEvent.click(screen.getByRole("button", { name: /Create candidate demo account/ }));

    expect((await screen.findByRole("status")).textContent).toContain("Creating your candidate workspace");
    expect((await screen.findByRole("alert")).textContent).toContain("Account setup could not reach the demo server");
    expect((screen.getByRole("button", { name: /Create candidate demo account/ }) as HTMLButtonElement).disabled).toBe(false);
    vi.unstubAllGlobals();
  });

  it("locks role selection while account creation is in flight", async () => {
    let resolveRequest!: (response: Response) => void;
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(new Promise<Response>((resolve) => { resolveRequest = resolve; })));
    render(<DemoOnboarding open onClose={vi.fn()} onComplete={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Taylor Demo" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "taylor-lock@example.test" } });
    fireEvent.change(screen.getByLabelText(/^Password/), { target: { value: "a-long-test-passphrase" } });
    fireEvent.change(screen.getByLabelText("Location or ZIP"), { target: { value: "Austin, TX" } });
    fireEvent.change(screen.getByLabelText(/Target roles/), { target: { value: "Support Engineer" } });
    fireEvent.click(screen.getByLabelText("Remote"));
    fireEvent.click(screen.getByRole("button", { name: /Create candidate demo account/ }));

    await waitFor(() => expect((screen.getByRole("button", { name: /Employer.*Build a hiring workspace/ }) as HTMLButtonElement).disabled).toBe(true));
    resolveRequest(new Response(JSON.stringify({ demoPersona: "candidate:candidate-created" }), { status: 201 }));
    await waitFor(() => expect((screen.getByRole("button", { name: /Employer.*Build a hiring workspace/ }) as HTMLButtonElement).disabled).toBe(false));
  });
});

// Source: captain asked for real sign-in; sign-up must enforce the 12 character password policy before calling the server.
describe("DemoOnboarding password", () => {
  it("blocks a short password without calling the server", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<DemoOnboarding open onClose={vi.fn()} onComplete={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Taylor Demo" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "taylor-short@example.test" } });
    fireEvent.change(screen.getByLabelText(/^Password/), { target: { value: "short" } });
    fireEvent.click(screen.getByRole("button", { name: /Create candidate demo account/ }));
    expect(screen.getByRole("alert").textContent).toContain("at least 12 characters");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
