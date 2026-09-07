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
    fireEvent.change(screen.getByLabelText("Hiring location"), { target: { value: "Chicago" } });
    fireEvent.change(screen.getByLabelText("Hiring need or job title"), { target: { value: "Support Specialist" } });
    fireEvent.click(screen.getByRole("button", { name: /Create employer demo account/ }));
    await waitFor(() => expect(onComplete).toHaveBeenCalledWith("employer:employer-created"));
    fireEvent.click(screen.getByRole("button", { name: /Recruiter.*Connect people and roles/ }));
    expect(screen.getByLabelText("Agency or recruiter name")).toBeTruthy();
    expect(screen.getByLabelText("Recruiting focus")).toBeTruthy();
    expect(screen.getByLabelText("Target geography")).toBeTruthy();
    expect(screen.getByLabelText("Connection needs")).toBeTruthy();
  });
});
