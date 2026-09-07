"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { AuthRole, DemoAccount } from "@/types/domain";
import { clearDemoPersona, getDemoAuthHeaders, getDemoPersona, setDemoPersona } from "@/lib/demo-auth-client";
import { SessionRecovery } from "@/components/SessionRecovery";
import { DemoOnboarding } from "@/components/DemoOnboarding";

type SectionId = "home" | "profile" | "jobs" | "applications" | "network" | "resources" | "crm" | "review" | "documents" | "admin";

const roleDetails: Record<AuthRole, { label: string; name: string; initials: string; description: string }> = {
  candidate: { label: "Candidate", name: "Jordan Candidate", initials: "JC", description: "Build your profile, discover roles, and keep your next step moving." },
  recruiter: { label: "Recruiter", name: "Avery Brooks", initials: "AB", description: "Run a consent-aware candidate pipeline with clear follow-ups." },
  employer: { label: "Employer", name: "Maya Patel", initials: "MP", description: "Review only candidates submitted to your job orders." },
  admin: { label: "Admin", name: "Telos operations", initials: "TO", description: "Monitor aggregate platform readiness and boundaries." },
};

const roleNav: Record<AuthRole, Array<{ id: SectionId; label: string; icon: string }>> = {
  candidate: [{ id: "home", label: "Home", icon: "⌂" }, { id: "profile", label: "Profile & resume", icon: "◎" }, { id: "jobs", label: "Jobs & matches", icon: "▣" }, { id: "applications", label: "Apply Hub", icon: "↗" }, { id: "network", label: "Network", icon: "◌" }, { id: "resources", label: "Resources & map", icon: "⌖" }, { id: "documents", label: "Documents", icon: "▤" }],
  recruiter: [{ id: "home", label: "Home", icon: "⌂" }, { id: "crm", label: "Recruiter CRM", icon: "▦" }, { id: "applications", label: "Apply Hub", icon: "↗" }, { id: "network", label: "Network & events", icon: "◌" }, { id: "resources", label: "Resources", icon: "⌖" }, { id: "documents", label: "Finance & documents", icon: "▤" }],
  employer: [{ id: "home", label: "Home", icon: "⌂" }, { id: "jobs", label: "Hiring needs", icon: "▣" }, { id: "review", label: "Candidate review", icon: "◉" }, { id: "network", label: "Network & events", icon: "◌" }, { id: "documents", label: "Documents", icon: "▤" }],
  admin: [{ id: "home", label: "Home", icon: "⌂" }, { id: "admin", label: "Readiness & admin", icon: "◈" }, { id: "documents", label: "Finance & documents", icon: "▤" }],
};

function roleFromPersona(persona: string): AuthRole | null {
  if (persona === "recruiter" || persona.startsWith("recruiter:")) return "recruiter";
  if (persona === "employer" || persona.startsWith("employer:")) return "employer";
  if (persona === "admin") return "admin";
  if (persona === "candidate" || persona.startsWith("candidate:")) return "candidate";
  return null;
}

type AccountOption = Pick<DemoAccount, "persona" | "role" | "displayName" | "initials" | "source">;

function seededAccounts(): AccountOption[] {
  return (Object.keys(roleDetails) as AuthRole[]).map((role) => ({ persona: role, role, displayName: roleDetails[role].name, initials: roleDetails[role].initials, source: "seeded" }));
}

export function ProductShell({ initialRole, children }: { initialRole: AuthRole; children: Partial<Record<SectionId, ReactNode>> }) {
  const router = useRouter();
  const [role, setRole] = useState<AuthRole>(initialRole);
  const [activePersona, setActivePersona] = useState<string>(initialRole);
  const [accounts, setAccounts] = useState<AccountOption[]>(seededAccounts);
  const [switchingTo, setSwitchingTo] = useState<AuthRole | null>(null);
  const switchingToRef = useRef<AuthRole | null>(null);
  const [isRefreshing, startRefreshTransition] = useTransition();
  const [section, setSection] = useState<SectionId>("home");
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [accountNotice, setAccountNotice] = useState<string | null>(null);
  const [renderState, setRenderState] = useState<"checking" | "ready" | "recovery">("checking");
  const activeAccount = accounts.find((account) => account.persona === activePersona);
  const details = activeAccount ? { ...roleDetails[activeAccount.role], name: activeAccount.displayName, initials: activeAccount.initials } : roleDetails[role];
  const nav = roleNav[role];

  useEffect(() => {
    const sync = () => {
      const persistedPersona = window.localStorage.getItem("telos-demo-persona");
      const nextRole = persistedPersona ? roleFromPersona(getDemoPersona()) : null;
      if (!switchingToRef.current && persistedPersona && (!nextRole || nextRole !== initialRole)) {
        clearDemoPersona();
        setRenderState("recovery");
        return;
      }
      setRole(nextRole ?? initialRole);
      setActivePersona(persistedPersona && nextRole ? persistedPersona : initialRole);
      setRenderState("ready");
      void fetch("/api/onboarding", { headers: { ...getDemoAuthHeaders(), accept: "application/json" }, cache: "no-store" }).then(async (response) => {
        if (!response.ok) return;
        const body = await response.json() as { accounts?: AccountOption[] };
        if (body.accounts?.length) setAccounts(body.accounts);
      }).catch(() => undefined);
    };
    sync();
    window.addEventListener("telos-demo-persona-change", sync);
    return () => window.removeEventListener("telos-demo-persona-change", sync);
  }, [initialRole]);

  useEffect(() => {
    if (switchingToRef.current && !isRefreshing) {
      switchingToRef.current = null;
      setSwitchingTo(null);
    }
  }, [initialRole, isRefreshing]);

  useEffect(() => {
    setSection("home");
    const syncHash = () => {
      const candidate = window.location.hash.slice(1) as SectionId;
      if (roleNav[role].some((item) => item.id === candidate)) setSection(candidate);
    };
    window.addEventListener("hashchange", syncHash);
    syncHash();
    return () => window.removeEventListener("hashchange", syncHash);
  }, [role]);

  const switchAccount = (persona: string) => {
    const nextRole = roleFromPersona(persona);
    if (!nextRole) return;
    setSwitcherOpen(false);
    if (persona === activePersona) return;
    switchingToRef.current = nextRole;
    setSwitchingTo(nextRole);
    setActivePersona(persona);
    setDemoPersona(persona);
    setSection("home");
    startRefreshTransition(() => router.refresh());
  };

  const completeOnboarding = (persona: string) => {
    setOnboardingOpen(false);
    setAccountNotice("Account ready. Demo verification is simulated; production email delivery and durable storage still require configured providers.");
    switchAccount(persona);
  };

  if (renderState === "recovery") return <SessionRecovery />;
  if (renderState === "checking") return <main role="status" aria-label="Checking demo workspace" />;

  return (
    <div className="productFrame">
      <header className="topBar">
        <a className="wordmark" href="#home" onClick={(event) => { event.preventDefault(); setSection("home"); }}><span className="brandMark smallMark">T</span><span>telos<span className="wordmarkAccent">careers</span></span></a>
        <div className="topBarRight">
          <span className="demoPill"><span className="statusDot" />Demo workspace</span>
          <button className="createAccountButton" type="button" onClick={() => setOnboardingOpen(true)}>Create demo account <span aria-hidden="true">+</span></button>
          <div className="accountSwitcher">
            <button className="accountButton" type="button" aria-label={`Switch demo account - ${details.name}`} aria-expanded={switcherOpen} aria-haspopup="listbox" onClick={() => setSwitcherOpen((open) => !open)}><span className="avatar">{details.initials}</span><span><strong>{details.name}</strong><small>{details.label} demo account</small></span><span aria-hidden="true">⌄</span></button>
            {switcherOpen ? <div className="accountMenu" role="listbox" aria-label="Switch demo account">{accounts.map((account) => <button key={account.persona} type="button" role="option" aria-selected={account.persona === activePersona} onClick={() => switchAccount(account.persona)}><span className="avatar mini">{account.initials}</span><span><strong>{account.source === "seeded" ? `${roleDetails[account.role].label} demo` : account.displayName}</strong><small>{account.source === "created" ? "New demo account" : roleDetails[account.role].description}</small></span></button>)}<button className="accountMenuCreate" type="button" onClick={() => { setSwitcherOpen(false); setOnboardingOpen(true); }}><span className="avatar mini">+</span><span><strong>Create another demo account</strong><small>Choose a role and start a fresh workspace</small></span></button></div> : null}
          </div>
        </div>
      </header>
      {accountNotice ? <div className="accountNotice" role="status"><span><strong>Account foundation ready</strong>{accountNotice}</span><button type="button" aria-label="Dismiss account status" onClick={() => setAccountNotice(null)}>×</button></div> : null}
      <div className="shellLayout">
        <aside className="sideNav" aria-label="Workspace navigation">
          <div className="sideIntro"><span className="eyebrow">Your workspace</span><h1>{details.label} home</h1><p>{details.description}</p></div>
          <nav><span className="navLabel">Navigate</span>{nav.map((item) => <button key={item.id} className={`navItem ${section === item.id ? "active" : ""}`} type="button" aria-current={section === item.id ? "page" : undefined} onClick={() => setSection(item.id)}><span className="navIcon" aria-hidden="true">{item.icon}</span>{item.label}</button>)}</nav>
          <div className="sideBoundary"><span className="statusDot" /><div><strong>Demo only</strong><small>Persona switching is visible and safe. No production credentials are used.</small></div></div>
        </aside>
        <main className="workspaceMain" id="home">
          <div className="workspaceTopline"><div><p className="eyebrow">{details.label} workspace</p><h2>{nav.find((item) => item.id === section)?.label ?? "Home"}</h2></div><button className="switchRoleButton" type="button" onClick={() => setSwitcherOpen(true)}>Switch demo account <span aria-hidden="true">↗</span></button></div>
          <div className="workspaceContent">{switchingTo ? <section className="card" role="status"><h3>Switching to your {roleDetails[switchingTo].label.toLowerCase()} workspace</h3><p>Refreshing the demo account so this workspace stays scoped to the selected role.</p></section> : children[section] ?? <section className="card"><h3>This area is ready for your next step</h3><p>Choose another workspace section from the navigation.</p></section>}</div>
        </main>
      </div>
      <DemoOnboarding open={onboardingOpen} onClose={() => setOnboardingOpen(false)} onComplete={completeOnboarding} />
    </div>
  );
}
