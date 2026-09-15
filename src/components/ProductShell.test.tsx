import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";
import { ProductShell } from "@/components/ProductShell";
import type { AuthRole } from "@/types/domain";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

beforeEach(() => {
  localStorage.clear();
  refresh.mockClear();
});

afterEach(() => vi.unstubAllGlobals());

function submitOnboardingFor(role: Exclude<AuthRole, "admin">) {
  fireEvent.click(screen.getByRole("button", { name: "Create demo account" }));
  if (role !== "candidate") fireEvent.click(screen.getByRole("button", { name: new RegExp(role === "employer" ? "Employer.*Build a hiring workspace" : "Recruiter.*Connect people and roles") }));

  if (role === "candidate") {
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Taylor Demo" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "taylor-transition@example.test" } });
    fireEvent.change(screen.getByLabelText("Location or ZIP"), { target: { value: "Austin, TX" } });
    fireEvent.change(screen.getByLabelText(/Target roles/), { target: { value: "Support Engineer" } });
    fireEvent.click(screen.getByLabelText("Remote"));
  } else if (role === "employer") {
    fireEvent.change(screen.getByLabelText("Company name"), { target: { value: "Demo Health Group" } });
    fireEvent.change(screen.getByLabelText("Contact name"), { target: { value: "Morgan Hiring" } });
    fireEvent.change(screen.getByLabelText("Work email"), { target: { value: "morgan-transition@example.test" } });
    fireEvent.change(screen.getByLabelText("Hiring location"), { target: { value: "Chicago, IL" } });
    fireEvent.change(screen.getByLabelText("Hiring need or job title"), { target: { value: "Patient Support Specialist" } });
  } else {
    fireEvent.change(screen.getByLabelText("Agency or recruiter name"), { target: { value: "Signal Bridge Recruiting" } });
    fireEvent.change(screen.getByLabelText("Work email"), { target: { value: "signal-transition@example.test" } });
    fireEvent.change(screen.getByLabelText("Recruiting focus"), { target: { value: "Healthcare support" } });
    fireEvent.change(screen.getByLabelText("Target geography"), { target: { value: "Midwest" } });
    fireEvent.change(screen.getByLabelText("Connection needs"), { target: { value: "Consent-backed introductions" } });
  }

  fireEvent.click(screen.getByRole("button", { name: new RegExp(`Create ${role} demo account`) }));
}

describe("ProductShell", () => {
  it("keeps navigation role-scoped and makes persona switching visible", () => {
    localStorage.setItem("telos-demo-persona", "employer");
    render(<ProductShell initialRole="employer" children={{ home: <p>Employer home</p>, review: <p>Review queue</p> }} />);
    expect(screen.getByRole("button", { name: "Candidate review" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Recruiter CRM" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Maya Patel/ }));
    expect(screen.getByRole("listbox", { name: "Switch demo account" })).toBeTruthy();
    fireEvent.click(screen.getByRole("option", { name: /Recruiter demo/ }));
    expect(localStorage.getItem("telos-demo-persona")).toBe("recruiter");
    expect(refresh).toHaveBeenCalled();
  });

  it("does not render private workspace content for an invalid persisted persona", () => {
    localStorage.setItem("telos-demo-persona", "persona-that-does-not-exist");
    render(<ProductShell initialRole="admin" children={{ home: <p>Admin private workspace</p> }} />);

    expect(screen.getByRole("heading", { name: /get you back into your workspace/i })).toBeTruthy();
    expect(screen.queryByText("Admin private workspace")).toBeNull();
    expect(screen.queryByRole("button", { name: "Readiness & admin" })).toBeNull();
  });

  it("keeps the server workspace role when client persona storage is absent", () => {
    localStorage.removeItem("telos-demo-persona");
    render(<ProductShell initialRole="admin" children={{ home: <p>Admin workspace</p> }} />);

    expect(screen.getByRole("heading", { name: "Admin home" })).toBeTruthy();
    expect(screen.getByText("Admin workspace", { selector: ".workspaceContent p" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Candidate home" })).toBeNull();
  });

  it.each([
    { role: "candidate" as const, persona: "candidate:created-transition", displayName: "Taylor Demo", initials: "TD", home: "Candidate home", readyText: "Taylor Demo" },
    { role: "employer" as const, persona: "employer:created-transition", displayName: "Morgan Hiring", initials: "MH", home: "Employer home", readyText: "Candidate review" },
    { role: "recruiter" as const, persona: "recruiter:created-transition", displayName: "Signal Bridge Recruiting", initials: "SR", home: "Recruiter home", readyText: "Recruiter CRM" },
  ])("clears onboarding transition after a same-role $role refresh", async ({ role, persona, displayName, initials, home, readyText }) => {
    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const isCreate = init?.method === "POST";
      const body = isCreate
        ? { account: { persona, role, displayName, initials, source: "created" }, demoPersona: persona }
        : { accounts: [{ persona, role, displayName, initials, source: "created" }], dataMode: "demo", persistence: "in-memory" };
      return Promise.resolve(new Response(JSON.stringify(body), { status: isCreate ? 201 : 200, headers: { "content-type": "application/json" } }));
    }));

    render(<ProductShell initialRole={role} children={{ home: <p>{home}</p> }} />);
    submitOnboardingFor(role);

    await waitFor(() => expect(screen.queryByText(new RegExp(`Switching to your ${role} workspace`))).toBeNull());
    expect(screen.getByText(displayName)).toBeTruthy();
    expect(screen.getByText(readyText)).toBeTruthy();
  });
});
