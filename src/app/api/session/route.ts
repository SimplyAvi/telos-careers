import { NextResponse } from "next/server";
import { sessionSelectionRequestSchema } from "@/lib/contracts";
import { getAuthSession, requireSession } from "@/lib/auth";
import { authReadiness } from "@/lib/account-service";
import { getRepositoryBackend, repositoryUnavailableResponse, withRepositoryErrorBoundary } from "@/lib/repository-factory";

function safeSession(session: ReturnType<typeof getAuthSession>) {
  if (!session) return null;
  return { mode: session.mode, persona: session.persona, actor: { id: session.actor.id, displayName: session.actor.displayName, role: session.actor.role, organizationId: session.actor.organizationId, organizationRole: session.actor.organizationRole } };
}

async function getSession(request: Request) {
  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return unavailable;
  const readiness = authReadiness();
  if (backend.kind !== "demo") {
    const session = safeSession(getAuthSession(request, backend.repositories));
    return NextResponse.json({ session, readiness, dataMode: backend.config.mode, persistence: backend.persistence }, { status: session ? 200 : 503 });
  }
  return NextResponse.json({ session: safeSession(getAuthSession(request, backend.repositories)), readiness, dataMode: backend.config.mode, persistence: backend.persistence });
}

async function postSession(request: Request) {
  const backend = getRepositoryBackend();
  if (backend.kind !== "demo") return NextResponse.json({ error: "Production session recovery requires a configured auth provider and database adapter.", code: "provider_not_configured", readiness: authReadiness() }, { status: 503 });
  const parsed = sessionSelectionRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Session selection is invalid", details: parsed.error.flatten() }, { status: 400 });
  const headers = new Headers(request.headers);
  headers.set("x-telos-demo-persona", parsed.data.persona);
  const session = getAuthSession(new Request(request.url, { headers }), backend.repositories);
  const access = requireSession(session);
  if (!access.allowed) return NextResponse.json({ error: "That session could not be recovered.", code: "authentication_required" }, { status: 401 });
  return NextResponse.json({ session: safeSession(session), readiness: authReadiness(), dataMode: backend.config.mode, persistence: backend.persistence });
}

export const GET = withRepositoryErrorBoundary(getSession);
export const POST = withRepositoryErrorBoundary(postSession);
