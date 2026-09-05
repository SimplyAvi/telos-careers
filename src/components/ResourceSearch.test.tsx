import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ResourceSearch } from "@/components/ResourceSearch";

const searchResponse = {
  request: { location: "Chicago, IL", radiusMiles: 25, category: "all" },
  center: { latitude: 41.8781, longitude: -87.6298 },
  resources: [{ id: "resource-1", name: "American Job Center", type: "american-job-center", location: "Chicago, IL", latitude: 41.8781, longitude: -87.6298, tags: ["job search"], url: "https://example.test/resource", provenance: { provider: "CareerOneStop demo", dataMode: "demo", retrievedAt: "2026-09-04T00:00:00Z", sourceContext: "test" } }],
  trainingPrograms: [{ id: "training-1", name: "IT Support Certificate", provider: "Chicago Skills Collaborative", credential: "IT Support Certificate", duration: "16 weeks", mode: "hybrid", location: "Illinois", latitude: 41.8781, longitude: -87.6298, eligibilityTags: ["career-switcher"], occupations: ["IT Support Specialist"], funding: ["WIOA review recommended"], url: "https://example.test/training", provenance: { provider: "CareerOneStop demo", dataMode: "demo", retrievedAt: "2026-09-04T00:00:00Z", sourceContext: "test" }, dataMode: "demo" }],
  events: [],
  dataMode: "demo",
  source: "Maps demo + resource providers",
  message: "Results are ordered by distance from the requested location.",
};

describe("ResourceSearch", () => {
  it("loads a real result set and submits updated location filters", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(searchResponse), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    render(<ResourceSearch audience="candidate" initialLocation="Chicago, IL" targetRoles={["IT Support Specialist"]} />);

    await waitFor(() => expect(screen.getByRole("heading", { name: "2 options near Chicago, IL" })).toBeTruthy());
    expect(fetchMock.mock.calls[0]?.[0]).not.toContain("keyword=");
    expect(screen.getAllByText("American Job Center").length).toBeGreaterThan(0);
    expect(screen.getAllByText("IT Support Certificate").length).toBeGreaterThan(0);
    expect(screen.getByText("Demo data")).toBeTruthy();
    expect(screen.getByRole("img", { name: /Map-like preview/ })).toBeTruthy();

    fireEvent.change(screen.getByLabelText("ZIP or location"), { target: { value: "60601" } });
    fireEvent.change(screen.getByLabelText(/Keyword/), { target: { value: "resume help" } });
    fireEvent.click(screen.getByRole("button", { name: "Search nearby" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls[1]?.[0]).toContain("location=60601");
    expect(fetchMock.mock.calls[1]?.[0]).toContain("keyword=resume+help");
  });
});
