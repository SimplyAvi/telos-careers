import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, vi } from "vitest";
import { ProductShell } from "@/components/ProductShell";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

beforeEach(() => {
  localStorage.clear();
  refresh.mockClear();
});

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

  it("clears onboarding transition after a same-role refresh", async () => {
    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const isCreate = init?.method === "POST";
      const body = isCreate
        ? { account: { persona: "candidate:created-transition", role: "candidate", displayName: "Taylor Demo", initials: "TD", source: "created" }, demoPersona: "candidate:created-transition" }
        : { accounts: [{ persona: "candidate:created-transition", role: "candidate", displayName: "Taylor Demo", initials: "TD", source: "created" }], dataMode: "demo", persistence: "in-memory" };
      return Promise.resolve(new Response(JSON.stringify(body), { status: isCreate ? 201 : 200, headers: { "content-type": "application/json" } }));
    }));

    render(<ProductShell initialRole="candidate" children={{ home: <p>Candidate home</p> }} />);
    fireEvent.click(screen.getByRole("button", { name: "Create demo account" }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Taylor Demo" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "taylor-transition@example.test" } });
    fireEvent.change(screen.getByLabelText("Location or ZIP"), { target: { value: "Austin, TX" } });
    fireEvent.change(screen.getByLabelText(/Target roles/), { target: { value: "Support Engineer" } });
    fireEvent.click(screen.getByLabelText("Remote"));
    fireEvent.click(screen.getByRole("button", { name: "Create candidate demo account" }));

    await waitFor(() => expect(screen.queryByText("Switching to your candidate workspace")).toBeNull());
    expect(screen.getByText("Taylor Demo")).toBeTruthy();
    vi.unstubAllGlobals();
  });
});
