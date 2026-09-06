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
});
