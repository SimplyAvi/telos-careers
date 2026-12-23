"use client";

import { useState, type FormEvent } from "react";
import { isValidEmail } from "@/lib/validation";

type CreateRole = "candidate" | "employer" | "recruiter";
type WorkMode = "remote" | "hybrid" | "onsite";

const roleOptions: Array<{ role: CreateRole; label: string; description: string; detail: string }> = [
  { role: "candidate", label: "Candidate", description: "Find a role that fits", detail: "Create your profile, set your preferences, then review matches and build applications." },
  { role: "employer", label: "Employer", description: "Build a hiring workspace", detail: "Define hiring needs, review consent-backed candidates, and manage follow-up." },
  { role: "recruiter", label: "Recruiter", description: "Connect people and roles", detail: "Shortlist, request consent, prepare packets, schedule interviews, and follow up." },
];

const workModeOptions: Array<{ value: WorkMode; label: string }> = [
  { value: "remote", label: "Remote" },
  { value: "hybrid", label: "Hybrid" },
  { value: "onsite", label: "On-site" },
];

const emptyForm = {
  name: "", email: "", password: "", location: "", targetRoles: "", companyName: "", contactName: "", hiringNeed: "", focus: "", geography: "", connectionNeeds: "", notes: "",
};

function listValue(value: string): string[] {
  return [...new Set(value.split(",").map((item) => item.trim()).filter(Boolean))];
}

function responseMessage(body: { error?: string; details?: { fieldErrors?: Record<string, string[]> } }): string {
  const firstFieldError = body.details?.fieldErrors ? Object.values(body.details.fieldErrors).flat()[0] : undefined;
  return firstFieldError ?? body.error ?? "Account setup could not be completed. Please try again.";
}

export function DemoOnboarding({ open, onClose, onComplete }: { open: boolean; onClose: () => void; onComplete: () => void }) {
  const [role, setRole] = useState<CreateRole>("candidate");
  const [form, setForm] = useState(emptyForm);
  const [workModes, setWorkModes] = useState<WorkMode[]>([]);
  const [emailError, setEmailError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const toggleWorkMode = (mode: WorkMode) => setWorkModes((current) => current.includes(mode) ? current.filter((item) => item !== mode) : [...current, mode]);
  const update = (key: keyof typeof emptyForm, value: string) => setForm((current) => ({ ...current, [key]: value }));
  const selectRole = (nextRole: CreateRole) => {
    if (nextRole === role) return;
    setRole(nextRole);
    setForm(emptyForm);
    setWorkModes([]);
    setEmailError("");
    setError("");
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    if (busy) return;
    if (!isValidEmail(form.email)) {
      setEmailError("Enter a valid work email address, such as you@example.com.");
      setError("Check the highlighted email field before continuing.");
      return;
    }
    setEmailError("");
    if (form.password.length < 12) {
      setError("Choose a password with at least 12 characters.");
      return;
    }
    const payload = role === "candidate"
      ? { role, name: form.name, email: form.email, password: form.password, location: form.location, targetRoles: listValue(form.targetRoles), workModes }
      : role === "employer"
        ? { role, companyName: form.companyName, contactName: form.contactName, email: form.email, password: form.password, location: form.location, hiringNeed: form.hiringNeed, notes: form.notes }
        : { role, name: form.name, email: form.email, password: form.password, focus: form.focus, geography: form.geography, connectionNeeds: form.connectionNeeds, notes: form.notes };
    setBusy(true);
    try {
      const response = await fetch("/api/onboarding", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(responseMessage(body));
        return;
      }
      onComplete();
    } catch {
      setError("Account setup could not reach the demo server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="onboardingOverlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="onboardingDialog" role="dialog" aria-modal="true" aria-labelledby="onboarding-title">
        <div className="onboardingDialogHeader">
          <div><p className="eyebrow">Telos Careers / Demo account</p><h2 id="onboarding-title">Start with the workspace you need</h2><p>Create a role-scoped demo account with your own password. This is separate from résumé setup, and nothing leaves this computer.</p></div>
          <button className="dialogClose" type="button" aria-label="Close account creation" onClick={onClose}>×</button>
        </div>
        <div className="onboardingRoleGrid" role="list" aria-label="Choose an account type">
          {roleOptions.map((option) => <button key={option.role} className={`onboardingRole ${role === option.role ? "selected" : ""}`} type="button" aria-pressed={role === option.role} onClick={() => selectRole(option.role)} disabled={busy}><span className={`onboardingRoleIcon onboardingRoleIcon-${option.role}`}>{option.label.slice(0, 1)}</span><span><strong>{option.label}</strong><small>{option.description}</small></span></button>)}
        </div>
        <section className="accountFoundation" aria-label="Account foundation">
          <div><span className="panelKicker">Account foundation</span><strong>{role === "candidate" ? "Private individual account" : `${role === "employer" ? "Employer" : "Recruiter"} organization account`}</strong><p>{role === "candidate" ? "Your candidate profile stays separate from employer and recruiter workspaces." : "Your user account becomes the organization owner. Teammate invitations are available as a provider-backed next step."}</p></div>
          <div className="accountFoundationStatus"><span className="panelKicker">Verification</span><strong>Simulated in demo</strong><small>Your password is stored only as a salted scrypt hash. No email is sent.</small></div>
        </section>
        <div className="onboardingRoleSummary"><strong>{roleOptions.find((option) => option.role === role)?.label} account</strong><span>{roleOptions.find((option) => option.role === role)?.detail}</span>{role === "candidate" ? <small>Résumé upload or paste comes after your account is created.</small> : null}</div>
        {busy ? <p className="formAlert info" role="status" aria-live="polite"><strong>Creating your {role} workspace</strong><span>We are saving the demo identity, organization context, and verification state before switching workspaces.</span></p> : null}
        {error ? <p className="formAlert error" role="alert">{error}</p> : null}
        <form className="onboardingForm" noValidate onSubmit={submit} aria-busy={busy}>
          {role === "candidate" ? <>
            <div className="formGrid two"><label>Name<input value={form.name} onChange={(event) => update("name", event.target.value)} placeholder="Jordan Candidate" autoComplete="name" required /></label><label>Email<input type="email" value={form.email} onChange={(event) => { update("email", event.target.value); if (emailError) setEmailError(isValidEmail(event.target.value) ? "" : "Enter a valid work email address, such as you@example.com."); }} onBlur={() => { if (form.email && !isValidEmail(form.email)) setEmailError("Enter a valid work email address, such as you@example.com."); }} placeholder="you@example.com" autoComplete="email" aria-invalid={Boolean(emailError)} aria-describedby={emailError ? "onboarding-email-error" : undefined} required />{emailError ? <span id="onboarding-email-error" className="fieldError" role="alert">{emailError}</span> : null}</label><label>Location or ZIP<input value={form.location} onChange={(event) => update("location", event.target.value)} placeholder="Chicago, IL or 60601" required /></label><label>Target roles <span className="fieldHint">comma-separated</span><input value={form.targetRoles} onChange={(event) => update("targetRoles", event.target.value)} placeholder="IT Support, Help Desk" required /></label></div>
            <fieldset><legend>Work preferences</legend><div className="onboardingPreferenceGrid">{workModeOptions.map((option) => <label key={option.value} className={`preference ${workModes.includes(option.value) ? "selected" : ""}`}><input type="checkbox" aria-label={option.label} checked={workModes.includes(option.value)} onChange={() => toggleWorkMode(option.value)} /><span>{option.label}</span></label>)}</div></fieldset>
          </> : null}
          {role === "employer" ? <div className="formGrid two"><label>Company name<input value={form.companyName} onChange={(event) => update("companyName", event.target.value)} placeholder="Northside Health Group" required /></label><label>Contact name<input value={form.contactName} onChange={(event) => update("contactName", event.target.value)} placeholder="Maya Patel" autoComplete="name" required /></label><label>Work email<input type="email" value={form.email} onChange={(event) => { update("email", event.target.value); if (emailError) setEmailError(isValidEmail(event.target.value) ? "" : "Enter a valid work email address, such as you@example.com."); }} onBlur={() => { if (form.email && !isValidEmail(form.email)) setEmailError("Enter a valid work email address, such as you@example.com."); }} placeholder="hiring@example.com" autoComplete="email" aria-invalid={Boolean(emailError)} aria-describedby={emailError ? "onboarding-email-error" : undefined} required />{emailError ? <span id="onboarding-email-error" className="fieldError" role="alert">{emailError}</span> : null}</label><label>Hiring location<input value={form.location} onChange={(event) => update("location", event.target.value)} placeholder="Chicago, IL" required /></label><label>Hiring need or job title<input value={form.hiringNeed} onChange={(event) => update("hiringNeed", event.target.value)} placeholder="IT Support Specialist" required /></label><label className="fullWidth">Company notes <span className="fieldHint">optional</span><textarea value={form.notes} onChange={(event) => update("notes", event.target.value)} rows={3} placeholder="What would help your hiring team?" /></label></div> : null}
          {role === "recruiter" ? <div className="formGrid two"><label>Agency or recruiter name<input value={form.name} onChange={(event) => update("name", event.target.value)} placeholder="Avery Brooks Recruiting" required /></label><label>Work email<input type="email" value={form.email} onChange={(event) => { update("email", event.target.value); if (emailError) setEmailError(isValidEmail(event.target.value) ? "" : "Enter a valid work email address, such as you@example.com."); }} onBlur={() => { if (form.email && !isValidEmail(form.email)) setEmailError("Enter a valid work email address, such as you@example.com."); }} placeholder="recruiter@example.com" autoComplete="email" aria-invalid={Boolean(emailError)} aria-describedby={emailError ? "onboarding-email-error" : undefined} required />{emailError ? <span id="onboarding-email-error" className="fieldError" role="alert">{emailError}</span> : null}</label><label>Recruiting focus<input value={form.focus} onChange={(event) => update("focus", event.target.value)} placeholder="IT and customer support" required /></label><label>Target geography<input value={form.geography} onChange={(event) => update("geography", event.target.value)} placeholder="Chicago metro" required /></label><label className="fullWidth">Connection needs<input value={form.connectionNeeds} onChange={(event) => update("connectionNeeds", event.target.value)} placeholder="Connect support candidates with growing teams" required /></label><label className="fullWidth">Notes <span className="fieldHint">optional</span><textarea value={form.notes} onChange={(event) => update("notes", event.target.value)} rows={3} placeholder="Add context for this demo workspace." /></label></div> : null}
          <label className="passwordField">Password <span className="fieldHint">at least 12 characters</span><input type="password" value={form.password} onChange={(event) => update("password", event.target.value)} autoComplete="new-password" required minLength={12} /></label>
          <div className="onboardingActions"><button className="secondaryButton" type="button" onClick={onClose} disabled={busy}>Cancel</button><button className="primaryButton" type="submit" disabled={busy}>{busy ? `Creating ${role} workspace...` : `Create ${role} demo account`}<span aria-hidden="true">→</span></button></div>
        </form>
        <p className="onboardingFootnote">Demo accounts are process-scoped and disappear when the demo server resets. They exercise production-shaped identity and organization records, but they are not durable storage.</p>
      </section>
    </div>
  );
}
