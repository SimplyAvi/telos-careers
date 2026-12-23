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

  it("shows its own wrong-password message and does not reload the page", async () => {
    const reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload });
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response("{}", { status: 401 }))));
    render(<SignIn />);
    fill("jordan@example.test", "not-the-right-passphrase");
    expect((await screen.findByRole("alert")).textContent).toBe("That email and password do not match. Check both and try again.");
    expect(reload).not.toHaveBeenCalled();
  });

  // Source: approved plan, admins sign in with a one-time code.
  it("asks for the one-time code when the server requires it and sends it with the password", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: "one_time_code_required", demoCode: "123456" }), { status: 401 }))
      .mockResolvedValueOnce(new Response("{}", { status: 401 }));
    vi.stubGlobal("fetch", fetchMock);
    render(<SignIn />);
    fill("operations@example.test", "telos-demo-passphrase");
    expect(await screen.findByText("123456")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("One-time code"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: /^Sign in/ }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(JSON.parse(String((fetchMock.mock.calls[1] as unknown as [string, RequestInit])[1].body))).toEqual({ email: "operations@example.test", password: "telos-demo-passphrase", code: "123456" });
  });

  // Source: review finding F14, a rejected one-time code is not reported as a wrong password and the shown code refreshes.
  it("explains a rejected one-time code and shows the code the server will accept next", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: "one_time_code_required", demoCode: "123456" }), { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: "one_time_code_invalid", error: "That one-time code is not valid or was already used. Enter a current code.", demoCode: "654321" }), { status: 401 }));
    vi.stubGlobal("fetch", fetchMock);
    render(<SignIn />);
    fill("operations@example.test", "telos-demo-passphrase");
    await screen.findByText("123456");
    fireEvent.change(screen.getByLabelText("One-time code"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: /^Sign in/ }));
    expect((await screen.findByRole("alert")).textContent).toContain("one-time code");
    expect(screen.queryByText(/email and password do not match/i)).toBeNull();
    expect(screen.getByText("654321")).toBeTruthy();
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
