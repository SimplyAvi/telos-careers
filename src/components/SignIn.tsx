"use client";

import { useState, type FormEvent } from "react";
import { DemoOnboarding } from "@/components/DemoOnboarding";

export interface DemoAccountHint {
  email: string;
  label: string;
}

const steps = [
  { title: "Sign in", detail: "Use the email and password you created. Sessions end after 8 hours or when you sign out." },
  { title: "Land in your workspace", detail: "Candidate, recruiter, employer, admin or auditor. Each role sees only what it needs." },
  { title: "New here? Create an account", detail: "Email verification is simulated, so no email is sent." },
];

export function SignIn({ demoPassword, demoAccounts }: { demoPassword?: string; demoAccounts?: DemoAccountHint[] } = {}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [code, setCode] = useState("");
  const [codeStep, setCodeStep] = useState<{ demoCode?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      const response = await fetch("/api/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password, ...(codeStep ? { code } : {}) }) });
      if (response.ok) {
        window.location.reload();
        return;
      }
      const body = await response.json().catch(() => ({})) as { error?: string; code?: string; demoCode?: string };
      if (body.code === "one_time_code_required") {
        setCodeStep({ ...(body.demoCode ? { demoCode: body.demoCode } : {}) });
        return;
      }
      if (body.code === "one_time_code_invalid") {
        setCodeStep({ ...(body.demoCode ? { demoCode: body.demoCode } : {}) });
        setCode("");
        setError(body.error ?? "That one-time code is not valid or was already used.");
        return;
      }
      setError(response.status === 423 ? (body.error ?? "This account is paused after too many wrong tries. Try again in 15 minutes.") : (body.error ?? "That email and password do not match. Check both and try again."));
    } catch {
      setError("The sign-in service could not be reached. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="recoveryPage signInPage">
      <section className="recoveryCard signInCard" aria-labelledby="signin-title">
        <div className="signInIntro">
          <div className="brandMark" aria-hidden="true">T</div>
          <p className="eyebrow">Telos Careers</p>
          <h1 id="signin-title">Sign in to your workspace</h1>
          <p className="recoveryLead">Telos connects candidates, recruiters and employers. What you see depends on your role, and every access is recorded.</p>
          <ol className="signInSteps">{steps.map((step, index) => <li key={step.title}><span className="stepNumber">{index + 1}</span><span><strong>{step.title}</strong><small>{step.detail}</small></span></li>)}</ol>
        </div>
        <form className="signInForm" onSubmit={submit} aria-busy={busy}>
          <h2>Sign in</h2>
          {error ? <p className="formAlert error" role="alert">{error}</p> : null}
          {codeStep ? <div className="formAlert info" role="status"><strong>One more step for administrators</strong><span>Enter the 6-digit one-time code from your authenticator.{codeStep.demoCode ? <> Nothing is emailed in this local demo, so the code is shown here: <code>{codeStep.demoCode}</code></> : null}</span></div> : null}
          <label>Email<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="username" placeholder="you@example.com" required /></label>
          <label>Password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" required /></label>
          <small className="fieldHint">At least 12 characters. After 5 wrong tries the account pauses for 15 minutes.</small>
          {codeStep ? <label>One-time code<input value={code} onChange={(event) => setCode(event.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="\d{6}" required /></label> : null}
          <button className="primaryButton" type="submit" disabled={busy}>{busy ? "Signing in..." : "Sign in"}<span aria-hidden="true">→</span></button>
          <p className="signInAlt">No account yet? <button className="linkButton" type="button" onClick={() => setCreateOpen(true)}>Create one</button></p>
          {demoPassword && demoAccounts?.length ? <div className="formAlert info" role="note"><strong>Local demo accounts</strong><span>Shared passphrase <code>{demoPassword}</code>. Try {demoAccounts.map((account) => `${account.email} (${account.label})`).join(", ")}.</span></div> : null}
        </form>
      </section>
      <DemoOnboarding open={createOpen} onClose={() => setCreateOpen(false)} onComplete={() => window.location.reload()} />
    </main>
  );
}
