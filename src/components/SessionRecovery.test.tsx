import { fireEvent, render, screen } from "@testing-library/react";
import { SessionRecovery } from "@/components/SessionRecovery";

describe("SessionRecovery", () => {
  it("offers safe demo account recovery choices", () => {
    render(<SessionRecovery onRecovered={() => undefined} />);
    expect(screen.getByRole("heading", { name: /get you back into your workspace/i })).toBeTruthy();
    expect(screen.getByText(/not production authentication/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Recruiter demo/i }));
    expect(localStorage.getItem("telos-demo-persona")).toBe("recruiter");
  });
});
