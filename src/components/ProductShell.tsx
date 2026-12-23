"use client";

import { useEffect, useState, type ReactNode } from "react";
import type { AuthRole, OrganizationRole } from "@/types/domain";

type SectionId = "home" | "profile" | "jobs" | "applications" | "network" | "resources" | "crm" | "review" | "documents" | "admin" | "audit";

export interface ShellAccount {
  displayName: string;
  organizationRole?: OrganizationRole;
}

const roleDetails: Record<AuthRole, { label: string; description: string; canSee: string }> = {
  candidate: { label: "Candidate", description: "Build your profile, discover roles, and keep your next step moving.", canSee: "Your own profile, resume, matches, applications and consent choices. Nothing about other candidates." },
  recruiter: { label: "Recruiter", description: "Run a consent-aware candidate pipeline with clear follow-ups.", canSee: "Your agency's CRM, applications and finance documents. Other agencies and employer-only data stay hidden." },
  employer: { label: "Employer", description: "Review only candidates submitted to your job orders.", canSee: "Only candidates your company was authorized to receive. No resumes, emails or notes." },
  admin: { label: "Platform admin", description: "Monitor aggregate platform readiness and boundaries.", canSee: "Aggregate health and readiness only. No candidate, recruiter or employer records." },
  auditor: { label: "Auditor", description: "Review who reached what, and confirm the log has not been altered.", canSee: "The access audit log, read only. No business records and no way to change anything." },
  service: { label: "Service", description: "Machine access for health and status checks.", canSee: "Health and status through an API key. No browser workspace." },
};

const organizationRoleLabels: Record<OrganizationRole, string> = { owner: "Owner", admin: "Admin", member: "Member" };
const memberNote = "Members can read their organization's work. Owners and admins can also invite teammates and change postings and finance records.";

const roleNav: Record<AuthRole, Array<{ id: SectionId; label: string; icon: string }>> = {
  candidate: [{ id: "home", label: "Home", icon: "⌂" }, { id: "profile", label: "Profile & resume", icon: "◎" }, { id: "jobs", label: "Jobs & matches", icon: "▣" }, { id: "applications", label: "Apply Hub", icon: "↗" }, { id: "network", label: "Network", icon: "◌" }, { id: "resources", label: "Resources & map", icon: "⌖" }, { id: "documents", label: "Documents", icon: "▤" }],
  recruiter: [{ id: "home", label: "Home", icon: "⌂" }, { id: "crm", label: "Recruiter CRM", icon: "▦" }, { id: "applications", label: "Apply Hub", icon: "↗" }, { id: "network", label: "Network & events", icon: "◌" }, { id: "resources", label: "Resources", icon: "⌖" }, { id: "documents", label: "Finance & documents", icon: "▤" }],
  employer: [{ id: "home", label: "Home", icon: "⌂" }, { id: "jobs", label: "Hiring needs", icon: "▣" }, { id: "review", label: "Candidate review", icon: "◉" }, { id: "network", label: "Network & events", icon: "◌" }, { id: "documents", label: "Documents", icon: "▤" }],
  admin: [{ id: "home", label: "Home", icon: "⌂" }, { id: "admin", label: "Readiness & admin", icon: "◈" }, { id: "documents", label: "Finance & documents", icon: "▤" }],
  auditor: [{ id: "home", label: "Home", icon: "⌂" }, { id: "audit", label: "Access audit log", icon: "◈" }],
  service: [{ id: "home", label: "Home", icon: "⌂" }],
};

function initialsOf(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "?";
}

export function ProductShell({ initialRole, account, children }: { initialRole: AuthRole; account?: ShellAccount; children: Partial<Record<SectionId, ReactNode>> }) {
  const role = initialRole;
  const [section, setSection] = useState<SectionId>("home");
  const [menuOpen, setMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState("");
  const details = roleDetails[role];
  const nav = roleNav[role];
  const name = account?.displayName ?? details.label;
  const orgRole = account?.organizationRole ? organizationRoleLabels[account.organizationRole] : undefined;

  useEffect(() => {
    const syncHash = () => {
      const candidate = window.location.hash.slice(1) as SectionId;
      if (roleNav[role].some((item) => item.id === candidate)) setSection(candidate);
    };
    window.addEventListener("hashchange", syncHash);
    syncHash();
    return () => window.removeEventListener("hashchange", syncHash);
  }, [role]);

  const signOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    setSignOutError("");
    try {
      const response = await fetch("/api/session", { method: "DELETE" });
      if (!response.ok) throw new Error("sign-out failed");
      window.location.reload();
    } catch {
      setSignOutError("Sign out did not finish. Try again.");
      setSigningOut(false);
    }
  };

  return (
    <div className="productFrame">
      <header className="topBar">
        <a className="wordmark" href="#home" onClick={(event) => { event.preventDefault(); setSection("home"); }}><span className="brandMark smallMark">T</span><span>telos<span className="wordmarkAccent">careers</span></span></a>
        <div className="topBarRight">
          <div className="accountSwitcher">
            <button className="accountButton" type="button" aria-label={`Account menu - ${name}`} aria-expanded={menuOpen} aria-haspopup="menu" onClick={() => setMenuOpen((open) => !open)}><span className="avatar">{initialsOf(name)}</span><span><strong>{name}</strong><small>{details.label}{orgRole ? ` · ${orgRole}` : ""}</small></span><span aria-hidden="true">⌄</span></button>
            {menuOpen ? <div className="accountMenu" role="menu" aria-label="Account menu">
              <div className="accountMenuSummary"><strong>{name}</strong><small>{details.label}{orgRole ? ` · ${orgRole}` : ""}</small>{account?.organizationRole ? <p>{account.organizationRole === "member" ? memberNote : "You can invite teammates and manage this organization's records."}</p> : null}</div>
              {signOutError ? <p className="formAlert error" role="alert">{signOutError}</p> : null}
              <button type="button" role="menuitem" onClick={signOut} disabled={signingOut}>{signingOut ? "Signing out..." : "Sign out"}</button>
            </div> : null}
          </div>
        </div>
      </header>
      <div className="shellLayout">
        <aside className="sideNav" aria-label="Workspace navigation">
          <div className="sideIntro"><span className="eyebrow">Your workspace</span><h1>{details.label} home</h1><p>{details.description}</p></div>
          <nav><span className="navLabel">Navigate</span>{nav.map((item) => <button key={item.id} className={`navItem ${section === item.id ? "active" : ""}`} type="button" aria-current={section === item.id ? "page" : undefined} onClick={() => setSection(item.id)}><span className="navIcon" aria-hidden="true">{item.icon}</span>{item.label}</button>)}</nav>
          <div className="sideBoundary"><span className="statusDot" /><div><strong>What you can see</strong><small>{details.canSee}</small></div></div>
        </aside>
        <main className="workspaceMain" id="home">
          <div className="workspaceTopline"><div><p className="eyebrow">{details.label} workspace</p><h2>{nav.find((item) => item.id === section)?.label ?? "Home"}</h2></div></div>
          <div className="workspaceContent">{children[section] ?? <section className="card"><h3>This area is ready for your next step</h3><p>Choose another workspace section from the navigation.</p></section>}</div>
        </main>
      </div>
    </div>
  );
}
