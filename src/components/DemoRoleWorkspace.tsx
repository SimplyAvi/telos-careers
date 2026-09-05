"use client";

import { useEffect, useState } from "react";
import type { AuthRole } from "@/types/domain";
import { getDemoPersona, setDemoPersona } from "@/lib/demo-auth-client";

type DemoRole = Exclude<AuthRole, "admin"> | "admin";

const roles: Array<{ role: DemoRole; label: string; initials: string; description: string; access: string[] }> = [
  {
    role: "candidate",
    label: "Candidate cockpit",
    initials: "CA",
    description: "Own your profile, review resume-derived skills, and control when a submission is authorized.",
    access: ["Your profile and resume", "Your explainable job matches", "Consent decisions before submission"],
  },
  {
    role: "recruiter",
    label: "Recruiter operations",
    initials: "RO",
    description: "Move candidates through a consent-aware pipeline and keep next actions visible to the team.",
    access: ["Recruiting CRM and pipeline status", "Candidate records for workflow", "Submission evidence and audit trail"],
  },
  {
    role: "employer",
    label: "Employer review",
    initials: "ER",
    description: "Review only candidates explicitly submitted to your job after consent evidence is recorded.",
    access: ["Authorized applications for your job orders", "Candidate skills and target roles", "No private resume text or unrelated candidates"],
  },
  {
    role: "admin",
    label: "Admin oversight",
    initials: "AD",
    description: "Inspect operational status and platform boundaries while live persistence remains intentionally disabled.",
    access: ["System and integration status", "Recruiter workflow oversight", "No production sign-in or password management"],
  },
];

function roleFromPersona(persona: string): DemoRole {
  if (persona === "recruiter" || persona === "employer" || persona === "admin") return persona;
  return "candidate";
}

export function DemoRoleWorkspace({ authorizedSubmissionCount, activeApplications }: { authorizedSubmissionCount: number; activeApplications: number }) {
  const [role, setRole] = useState<DemoRole>("candidate");
  const selected = roles.find((item) => item.role === role)!;

  useEffect(() => setRole(roleFromPersona(getDemoPersona())), []);

  const selectRole = (nextRole: DemoRole) => {
    setRole(nextRole);
    setDemoPersona(nextRole);
  };

  return (
    <section className="roleWorkspace card" aria-labelledby="role-workspace-title">
      <div className="workspaceHeader">
        <div>
          <p className="eyebrow">Demo access cockpit</p>
          <h2 id="role-workspace-title">Switch the view, keep the boundary</h2>
          <p>These personas are selectable previews, not production authentication. Every protected API still checks the active persona and its role.</p>
        </div>
        <div className="demoSignInBadge"><span>Session mode</span><strong>Demo only</strong><small>No passwords or credentials are stored.</small></div>
      </div>
      <div className="roleTabs" role="tablist" aria-label="Demo role views">
        {roles.map((item) => <button key={item.role} type="button" role="tab" aria-selected={role === item.role} className={`roleTab ${role === item.role ? "selected" : ""}`} onClick={() => selectRole(item.role)}><span className="roleInitials">{item.initials}</span><span><strong>{item.label}</strong><small>{item.role}</small></span></button>)}
      </div>
      <div className={`rolePanel role-${role}`} role="tabpanel">
        <div className="rolePanelHeading"><div className="roleInitials large">{selected.initials}</div><div><span className="stepLabel">Active demo persona</span><h3>{selected.label}</h3><p>{selected.description}</p></div></div>
        <div className="rolePanelGrid">
          <div><span className="panelKicker">Allowed in this view</span><ul>{selected.access.map((item) => <li key={item}>{item}</li>)}</ul></div>
          <div className="roleSnapshot"><span className="panelKicker">Live demo snapshot</span>{role === "candidate" ? <><strong>2 target roles</strong><small>Profile ownership stays with the candidate persona.</small></> : null}{role === "recruiter" || role === "admin" ? <><strong>{activeApplications} active applications</strong><small>CRM actions still require consent-aware transitions.</small></> : null}{role === "employer" ? <><strong>{authorizedSubmissionCount} authorized profile</strong><small>Only consented submissions for this employer appear in the employer API.</small></> : null}</div>
        </div>
      </div>
    </section>
  );
}
