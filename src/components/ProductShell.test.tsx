import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, vi } from "vitest";
import { ProductShell } from "@/components/ProductShell";


afterEach(() => vi.unstubAllGlobals());

// Source: captain asked for administrators and users to have separate roles with limits on what each sees.
describe("ProductShell", () => {
  it("keeps navigation role-scoped and shows who is signed in", () => {
    render(<ProductShell initialRole="employer" account={{ displayName: "Noah Kim", organizationRole: "member" }} children={{ home: <p>Employer home</p>, review: <p>Review queue</p> }} />);
    expect(screen.getByRole("button", { name: "Candidate review" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Recruiter CRM" })).toBeNull();
    expect(screen.getByText(/Only candidates your company was authorized to receive/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Account menu - Noah Kim/ }));
    expect(screen.getByText(/Members can read their organization's work/)).toBeTruthy();
  });

  it("gives the auditor an audit section and no business navigation", () => {
    render(<ProductShell initialRole="auditor" account={{ displayName: "Audit Reviewer" }} children={{ home: <p>Auditor home</p> }} />);
    expect(screen.getByRole("button", { name: "Access audit log" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Recruiter CRM" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Candidate review" })).toBeNull();
  });

  it("signs out through the session route", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })));
    vi.stubGlobal("fetch", fetchMock);
    render(<ProductShell initialRole="admin" account={{ displayName: "Telos operations" }} children={{ home: <p>Admin workspace</p> }} />);
    fireEvent.click(screen.getByRole("button", { name: /Account menu/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Sign out" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/session", { method: "DELETE" }));
  });

  it("reports a failed sign-out instead of pretending it worked", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(null, { status: 500 }))));
    render(<ProductShell initialRole="admin" account={{ displayName: "Telos operations" }} children={{ home: <p>Admin workspace</p> }} />);
    fireEvent.click(screen.getByRole("button", { name: /Account menu/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Sign out" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Sign out did not finish");
  });
});
