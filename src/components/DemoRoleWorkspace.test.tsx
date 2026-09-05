import { fireEvent, render, screen } from "@testing-library/react";
import { DemoRoleWorkspace } from "@/components/DemoRoleWorkspace";

describe("DemoRoleWorkspace", () => {
  it("makes the demo boundary and each role surface visible", () => {
    render(<DemoRoleWorkspace authorizedSubmissionCount={1} activeApplications={1} />);
    expect(screen.getByText("Demo only")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: /Employer review/ }));
    expect(screen.getByText("Only consented submissions for this employer appear in the employer API.")).toBeTruthy();
    expect(screen.getByText("No private resume text or unrelated candidates")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: /Recruiter operations/ }));
    expect(screen.getByText("1 active applications")).toBeTruthy();
  });
});
