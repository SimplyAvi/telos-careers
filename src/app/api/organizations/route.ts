import { guarded } from "@/lib/route-guard";
import { NextResponse } from "next/server";
import { organizationCreateRequestSchema } from "@/lib/contracts";
import { authErrorResponse, getAuthSession, requireRole } from "@/lib/auth";
import { createOrganizationForUser, isAccountServiceError } from "@/lib/account-service";
import { getRepositoryBackend, repositoryUnavailableResponse, withRepositoryErrorBoundary } from "@/lib/repository-factory";

async function postOrganization(request: Request) {
  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return unavailable;
  const session = getAuthSession(request, backend.repositories);
  const access = requireRole(session, ["employer", "recruiter"]);
  if (!access.allowed) {
    const denied = authErrorResponse(access);
    return NextResponse.json(denied.body, { status: denied.status });
  }
  const parsed = organizationCreateRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Organization details are invalid", details: parsed.error.flatten() }, { status: 400 });
  if (parsed.data.type !== session!.actor.role) return NextResponse.json({ error: "Organization type must match the signed-in workspace role.", code: "role_required" }, { status: 403 });
  const result = createOrganizationForUser(backend.repositories, { ...parsed.data, userId: session!.actor.userId ?? session!.actor.id, mode: backend.kind === "demo" ? "demo" : "provider" });
  if (isAccountServiceError(result)) return NextResponse.json({ error: result.message, code: result.code }, { status: result.status });
  return NextResponse.json({ organization: result.organization, membership: result.membership, readiness: backend.kind === "demo" ? "simulated" : "provider-required", dataMode: backend.config.mode, persistence: backend.persistence }, { status: 201 });
}

export const POST = guarded("POST /api/organizations", withRepositoryErrorBoundary(postOrganization));
