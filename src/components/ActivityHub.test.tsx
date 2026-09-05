import { fireEvent, render, screen } from "@testing-library/react";
import { ActivityHub } from "@/components/ActivityHub";

describe("ActivityHub", () => {
  it("shows status, next action, and accessible filters", () => {
    render(<ActivityHub dataMode="demo" persistence="in-memory" initialEvents={[
      { id: "activity-1", operationId: "operation-1", timestamp: "2026-09-05T12:00:00Z", occurredAt: "2026-09-05T12:00:00Z", audience: ["candidate"], visibility: "workspace", operation: "resume-analysis", status: "waiting", severity: "info", title: "Resume review is waiting", message: "The review is waiting for the next step.", technicalCode: "resume_waiting", retryable: true, nextAction: "Keep the tab open.", metadata: {} },
      { id: "activity-2", operationId: "operation-2", timestamp: "2026-09-05T11:00:00Z", occurredAt: "2026-09-05T11:00:00Z", audience: ["candidate"], visibility: "workspace", operation: "provider-call", status: "warning", severity: "warning", title: "Search used demo support", message: "A provider was unavailable.", technicalCode: "provider_fallback", retryable: true, nextAction: "Try again later.", metadata: {} },
    ]} />);

    expect(screen.getByRole("heading", { name: "Know what Telos is doing" })).toBeTruthy();
    expect(screen.getByText("Keep the tab open.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Warnings" }));
    expect(screen.getByText("Search used demo support")).toBeTruthy();
    expect(screen.queryByText("Resume review is waiting")).toBeNull();
    expect(screen.getByRole("button", { name: "Warnings" }).getAttribute("aria-pressed")).toBe("true");
  });
});
