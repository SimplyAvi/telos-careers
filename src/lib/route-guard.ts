import { NextResponse } from "next/server";
import { recordAccessDecision } from "@/lib/access-audit";
import { resolveAuth } from "@/lib/auth";
import { getRepositoryBackend } from "@/lib/repository-factory";
import { policyFor } from "@/lib/route-policy";
import { sessionTokenFromRequest } from "@/lib/sessions";
import type { AccessAuditRecord } from "@/types/domain";

type Handler<Args extends unknown[]> = (request: Request, ...args: Args) => Response | Promise<Response>;

const unsafeMethods = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function deny(status: 401 | 403, code: string, error: string): NextResponse {
  return NextResponse.json({ error, code }, { status, headers: { "Cache-Control": "no-store" } });
}

/** A cookie-authenticated write must come from this site, which blocks cross-site request forgery. */
function crossSiteWrite(request: Request): boolean {
  if (!unsafeMethods.has(request.method) || !sessionTokenFromRequest(request)) return false;
  const origin = request.headers.get("origin");
  if (!origin) return true;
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
    if (policy.public) return handler(request, ...args);
    const backend = getRepositoryBackend();
    // An unconfigured database has no session store to read; the handler answers with its own 503.
    if (backend.kind !== "demo" && backend.persistence === "adapter-unavailable") return handler(request, ...args);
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
    if (auth.method === "session" && crossSiteWrite(request)) {
      audit("deny", "cross_site_request");
      return deny(403, "cross_site_request", "This request did not come from this site.");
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
