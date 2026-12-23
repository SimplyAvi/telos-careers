import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, vi } from "vitest";
import { SignIn } from "@/components/SignIn";

afterEach(() => vi.unstubAllGlobals());

function fill(email: string, password: string) {
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: email } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: password } });
  fireEvent.click(screen.getByRole("button", { name: /^Sign in/ }));
}

// Source: captain asked for real sign-in with usable, explained design replacing the persona picker.
describe("SignIn", () => {
  it("explains the tool and offers no persona picker", () => {
    render(<SignIn />);
    expect(screen.getByRole("heading", { name: "Sign in to your workspace" })).toBeTruthy();
    expect(screen.getByText(/What you see depends on your role/)).toBeTruthy();
    expect(screen.queryByText(/demo persona/i)).toBeNull();
    expect(screen.queryByText(/telos-demo-passphrase/)).toBeNull();
  });

  it("shows the same message for a wrong password and keeps the user on the page", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(JSON.stringify({ error: "That email and password do not match." }), { status: 401 }))));
    render(<SignIn />);
    fill("jordan@example.test", "not-the-right-passphrase");
    expect((await screen.findByRole("alert")).textContent).toContain("do not match");
  });

  it("posts only email and password to the session route", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ error: "nope" }), { status: 401 })));
    vi.stubGlobal("fetch", fetchMock);
    render(<SignIn />);
    fill("jordan@example.test", "telos-demo-passphrase");
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/session");
    expect(JSON.parse(String(init.body))).toEqual({ email: "jordan@example.test", password: "telos-demo-passphrase" });
  });

  it("lists local demo accounts only when the page is given them", () => {
    render(<SignIn demoPassword="telos-demo-passphrase" demoAccounts={[{ email: "audit@example.test", label: "auditor" }]} />);
    expect(screen.getByText(/audit@example.test \(auditor\)/)).toBeTruthy();
  });
});
