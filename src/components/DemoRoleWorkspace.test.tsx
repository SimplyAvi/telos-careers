import { fireEvent, render, screen } from "@testing-library/react";
import { vi } from "vitest";
import { DemoRoleWorkspace } from "@/components/DemoRoleWorkspace";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

describe("DemoRoleWorkspace", () => {
  it("makes the demo boundary and each role surface visible", () => {
    render(<DemoRoleWorkspace initialRole="candidate" />);
    expect(screen.getByText("Demo only")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: /Employer review/ }));
    expect(screen.getByText("Consent-filtered submissions are available.")).toBeTruthy();
    expect(screen.getByText("No private resume text or unrelated candidates")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: /Recruiter operations/ }));
    expect(screen.getByText("Internal workflow controls are available.")).toBeTruthy();
  });
});
