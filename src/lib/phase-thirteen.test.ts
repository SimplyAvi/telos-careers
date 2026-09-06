import { describe, expect, it } from "vitest";
import { candidateIntakeSchema } from "@/lib/contracts";
import { isValidEmail } from "@/lib/validation";
import { getAuthSession } from "@/lib/auth";
import { getDemoRepositories } from "@/lib/demo-store";

describe("Phase 13 account and session boundaries", () => {
  it("uses the same email rule for UI and API validation", () => {
    expect(isValidEmail("casey@example.com")).toBe(true);
    expect(isValidEmail("casey@example")).toBe(false);
    expect(isValidEmail("not-an-email")).toBe(false);
    const parsed = candidateIntakeSchema.safeParse({ name: "Casey Candidate", email: "not-an-email", location: "Chicago", targetRoles: ["Support"], skills: ["ticketing"], workModes: ["hybrid"] });
    expect(parsed.success).toBe(false);
    expect(parsed.success ? [] : parsed.error.flatten().fieldErrors.email).toContain("Enter a valid email address");
  });

  it("does not turn a missing custom persona into private data", () => {
    const session = getAuthSession(new Request("http://localhost", { headers: { "x-telos-demo-persona": "candidate:missing-candidate" } }), getDemoRepositories());
    expect(session).toBeNull();
  });
});
