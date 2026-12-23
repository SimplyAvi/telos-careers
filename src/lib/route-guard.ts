import { NextResponse } from "next/server";
import { recordAccessDecision } from "@/lib/access-audit";
import { resolveAuth } from "@/lib/auth";
import { getRepositoryBackend, repositoryUnavailableResponse } from "@/lib/repository-factory";
import { policyFor } from "@/lib/route-policy";
import { sessionTokenFromRequest } from "@/lib/sessions";
import type { AccessAuditRecord } from "@/types/domain";

type Handler<Args extends unknown[]> = (request: Request, ...args: Args) => Response | Promise<Response>;

const unsafeMethods = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function deny(status: 401 | 403, code: string, error: string): NextResponse {
  return NextResponse.json({ error, code }, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * A browser write must come from this site, which blocks cross-site request forgery, including a forged
 * sign-in or sign-up that would log a visitor into an attacker's account. Browsers always send Origin on
 * writes; a missing one is accepted only when the request carries no session cookie to abuse.
 */
function crossSiteWrite(request: Request): boolean {
  if (!unsafeMethods.has(request.method)) return false;
  const origin = request.headers.get("origin");
  if (!origin) return Boolean(sessionTokenFromRequest(request));
  try {
    return new URL(origin).host !== new URL(request.url).host;
  } catch {
    return true;
  }
}

/**
 * Wraps a route handler with authentication, the route's role policy and an access-audit record.
 * `key` is "METHOD /api/path" and must exist in ROUTE_POLICIES.
 */
export function guarded<Args extends unknown[]>(key: string, handler: Handler<Args>): Handler<Args> {
  const policy = policyFor(key);
  const [method, path] = key.split(" ") as [string, string];
  return async (request, ...args) => {
    const backend = getRepositoryBackend();
    const unavailable = repositoryUnavailableResponse(backend);
    if (crossSiteWrite(request)) {
      if (!unavailable) {
        try {
          recordAccessDecision(backend.repositories, { permission: policy.permission, method, path, decision: "deny", reason: "cross_site_request" });
        } catch {
          // The denial stands even when the audit store cannot take the record.
        }
      }
      return deny(403, "cross_site_request", "This request did not come from this site.");
    }
    if (policy.public) return handler(request, ...args);
    // No database means no session store to read, so a protected route fails closed here rather than in each handler;
    // only the status routes listed with answersWhenUnavailable keep the answers they gave before the guard existed.
    if (unavailable) return policy.answersWhenUnavailable ? handler(request, ...args) : unavailable;
    const repositories = backend.repositories;
    const auth = resolveAuth(request, repositories);
    const actor = auth?.session.actor;
    const base = {
      permission: policy.permission,
      method,
      path,
      ...(actor?.userId ? { actorUserId: actor.userId } : {}),
      ...(actor ? { actorRole: actor.role } : {}),
      ...(actor?.organizationId ? { organizationId: actor.organizationId } : {}),
      ...(actor?.organizationRole ? { organizationRole: actor.organizationRole } : {}),
      ...(auth ? { authMethod: auth.method } : {}),
    } satisfies Partial<AccessAuditRecord>;
    const audit = (decision: "allow" | "deny", reason: string) => {
      try {
        recordAccessDecision(repositories, { ...base, decision, reason });
      } catch (error) {
        // An audit failure on a denied request must not turn a 401 into a 500; allowed access fails closed.
        if (decision === "allow") throw error;
      }
    };
    if (!auth) {
      audit("deny", "authentication_required");
      return deny(401, "authentication_required", "Sign in to continue.");
    }
    if (policy.roles && !policy.roles.includes(actor!.role)) {
      audit("deny", "role_required");
      return deny(403, "role_required", `This workspace is not available to the ${actor!.role} role.`);
    }
    // Persona fixtures carry no membership; every real session for an organization role has one.
    if (policy.organizationRoles && auth.method !== "demo-persona" && (!actor!.organizationRole || !policy.organizationRoles.includes(actor!.organizationRole))) {
      audit("deny", "organization_role_required");
      return deny(403, "organization_role_required", "Only organization owners and admins can do this.");
    }
    audit("allow", "policy_satisfied");
    return handler(request, ...args);
  };
}
