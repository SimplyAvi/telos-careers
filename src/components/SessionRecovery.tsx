"use client";

import { setDemoPersona } from "@/lib/demo-auth-client";

const recoveryRoles = [
  { role: "candidate", label: "Candidate", detail: "Profile, resume, matches" },
  { role: "recruiter", label: "Recruiter", detail: "CRM and consent workflow" },
  { role: "employer", label: "Employer", detail: "Submitted candidate review" },
  { role: "admin", label: "Admin", detail: "Aggregate readiness" },
] as const;

export function SessionRecovery({ onRecovered }: { onRecovered?: () => void } = {}) {
  const recover = (persona: string) => {
    setDemoPersona(persona);
    if (onRecovered) onRecovered();
    else window.location.reload();
  };

  return (
    <main className="recoveryPage">
      <section className="recoveryCard" aria-labelledby="recovery-title">
        <div className="brandMark" aria-hidden="true">T</div>
        <p className="eyebrow">Telos Careers / Demo access</p>
        <h1 id="recovery-title">Let’s get you back into your workspace</h1>
        <p className="recoveryLead">This demo account is missing or has expired. Demo data lives only while this server session is running, so no private workspace data was loaded.</p>
        <div className="formAlert info" role="status"><strong>Nothing was lost from a production account.</strong><span>Select a demo account below to continue. Demo personas are not production authentication.</span></div>
        <div className="recoveryChoices" aria-label="Choose a demo account">
          {recoveryRoles.map((item) => <button key={item.role} className="accountChoice" type="button" onClick={() => recover(item.role)}><span className="accountChoiceIcon">{item.label.slice(0, 1)}</span><span><strong>{item.label} demo</strong><small>{item.detail}</small></span><span aria-hidden="true">→</span></button>)}
        </div>
      </section>
    </main>
  );
}
