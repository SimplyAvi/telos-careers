import { guarded } from "@/lib/route-guard";
import { NextResponse } from "next/server";
import { verificationRequestSchema } from "@/lib/contracts";
import { getAuthSession, requireSession } from "@/lib/auth";
import { authReadiness, isAccountServiceError, requestVerification } from "@/lib/account-service";
import { getRepositoryBackend, repositoryUnavailableResponse, withRepositoryErrorBoundary } from "@/lib/repository-factory";

async function getVerification(request: Request) {
  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return unavailable;
  const session = getAuthSession(request, backend.repositories);
  const access = requireSession(session);
  if (!access.allowed) return NextResponse.json({ error: access.message, code: access.code }, { status: 401 });
  const user = backend.repositories.authUsers.get(session!.actor.userId ?? "");
  return NextResponse.json({ readiness: authReadiness(), verification: user ? { status: user.emailVerificationStatus, delivery: backend.repositories.verificationRequests.list().find((item) => item.userId === user.id)?.delivery ?? "not-configured" } : null, dataMode: backend.config.mode });
}

async function postVerification(request: Request) {
  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return unavailable;
  const session = getAuthSession(request, backend.repositories);
  const access = requireSession(session);
  if (!access.allowed) return NextResponse.json({ error: access.message, code: access.code }, { status: 401 });
  const parsed = verificationRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || parsed.data.action !== "request") return NextResponse.json({ error: "Verification request is invalid", code: "verification_validation" }, { status: 400 });
  const result = requestVerification(backend.repositories, session!.actor.userId ?? session!.actor.id, backend.kind === "demo" ? "demo" : "provider");
  if (isAccountServiceError(result)) return NextResponse.json({ error: result.message, code: result.code }, { status: result.status });
  return NextResponse.json({ verification: { status: result.status, delivery: result.delivery, requestedAt: result.requestedAt }, readiness: authReadiness(), dataMode: backend.config.mode }, { status: result.delivery === "not-configured" ? 503 : 201 });
}

export const GET = guarded("GET /api/verification", withRepositoryErrorBoundary(getVerification));
export const POST = guarded("POST /api/verification", withRepositoryErrorBoundary(postVerification));
