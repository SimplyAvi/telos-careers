"use client";

import { useEffect, useState, type ReactNode } from "react";
import type { AuthRole } from "@/types/domain";
import { getDemoPersona } from "@/lib/demo-auth-client";

function roleForPersona(persona: string): AuthRole {
  if (persona === "recruiter" || persona === "employer" || persona === "admin") return persona;
  return "candidate";
}

export function RoleGate({ allowedRoles, children, message }: { allowedRoles: AuthRole[]; children: ReactNode; message: string }) {
  const [role, setRole] = useState<AuthRole>("candidate");

  useEffect(() => {
    const sync = () => setRole(roleForPersona(getDemoPersona()));
    sync();
    window.addEventListener("telos-demo-persona-change", sync);
    return () => window.removeEventListener("telos-demo-persona-change", sync);
  }, []);

  if (allowedRoles.includes(role)) return children;
  return <section className="accessDenied accessDeniedSection" role="status"><span className="accessDeniedIcon" aria-hidden="true">!</span><div><h2>Access limited in this demo view</h2><p>{message}</p></div></section>;
}
