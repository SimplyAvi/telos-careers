import { guarded } from "@/lib/route-guard";
import { NextResponse } from "next/server";
import { invitationCreateRequestSchema } from "@/lib/contracts";
import { authErrorResponse, getAuthSession, requireRole } from "@/lib/auth";
import { createOrganizationInvitation, isAccountServiceError, recordAuthEvent } from "@/lib/account-service";
import { getRepositoryBackend, repositoryUnavailableResponse, withRepositoryErrorBoundary } from "@/lib/repository-factory";

async function postInvitation(request: Request) {
  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return unavailable;
  const session = getAuthSession(request, backend.repositories);
  const access = requireRole(session, ["employer", "recruiter"]);
  if (!access.allowed) {
    const denied = authErrorResponse(access);
    return NextResponse.json(denied.body, { status: denied.status });
  }
  const parsed = invitationCreateRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invitation details are invalid", details: parsed.error.flatten() }, { status: 400 });
  if (session!.actor.organizationId !== parsed.data.organizationId) {
    recordAuthEvent(backend.repositories, { type: "access-denied", userId: session!.actor.userId ?? session!.actor.id, organizationId: parsed.data.organizationId, outcome: "failed", metadata: { reason: "membership_required", action: "invitation-created", role: parsed.data.role } });
    return NextResponse.json({ error: "That organization is outside the active session workspace.", code: "organization_access_denied" }, { status: 403 });
  }
  const result = createOrganizationInvitation(backend.repositories, { ...parsed.data, invitedByUserId: session!.actor.userId ?? session!.actor.id, mode: backend.kind === "demo" ? "demo" : "provider" });
  if (isAccountServiceError(result)) return NextResponse.json({ error: result.message, code: result.code }, { status: result.status });
  return NextResponse.json({ invitation: result, readiness: result.delivery === "simulated" ? "simulated" : "provider-required", dataMode: backend.config.mode }, { status: 201 });
}

export const POST = guarded("POST /api/invitations", withRepositoryErrorBoundary(postInvitation));
