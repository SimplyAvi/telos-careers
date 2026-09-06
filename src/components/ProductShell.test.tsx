import { fireEvent, render, screen } from "@testing-library/react";
import { vi } from "vitest";
import { ProductShell } from "@/components/ProductShell";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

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
});
