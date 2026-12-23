import { NextResponse } from "next/server";
import { signInRequestSchema } from "@/lib/contracts";
import { recordAccessDecision } from "@/lib/access-audit";
import { authReadiness } from "@/lib/account-service";
import { resolveAuth } from "@/lib/auth";
import { getRepositoryBackend, repositoryUnavailableResponse, withRepositoryErrorBoundary } from "@/lib/repository-factory";
import { getRuntimeMode } from "@/lib/runtime-mode";
import { guarded } from "@/lib/route-guard";
import { clearedSessionCookie, isSecureContext, sessionCookie, sessionTokenFromRequest, signIn, signOut } from "@/lib/sessions";
import type { AuthSession } from "@/types/domain";

const noStore = { "Cache-Control": "no-store" };

/** The browser needs the role and workspace labels, never identifiers that grant reach beyond the session. */
function safeSession(session: AuthSession) {
  const { actor } = session;
  return { mode: session.mode, actor: { displayName: actor.displayName, role: actor.role, organizationRole: actor.organizationRole } };
}

async function getSession(request: Request) {
  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return unavailable;
  const auth = resolveAuth(request, backend.repositories);
  const body = { session: auth ? safeSession(auth.session) : null, readiness: authReadiness(), dataMode: backend.config.mode, persistence: backend.persistence };
  return NextResponse.json(body, { status: auth ? 200 : 401, headers: noStore });
}

async function postSession(request: Request) {
  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return unavailable;
  const audit = (decision: "allow" | "deny", reason: string, actor?: AuthSession["actor"]) => recordAccessDecision(backend.repositories, {
    permission: "session.sign-in", method: "POST", path: "/api/session", decision, reason,
    ...(actor?.userId ? { actorUserId: actor.userId } : {}), actorRole: actor?.role, ...(actor?.organizationId ? { organizationId: actor.organizationId } : {}),
  });
  const parsed = signInRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter your email and password.", code: "invalid_request" }, { status: 400, headers: noStore });
  const result = await signIn(backend.repositories, parsed.data, { exposeDemoCode: backend.kind === "demo" && getRuntimeMode() !== "production" });
  if (!result.ok) {
    audit("deny", result.code);
    if (result.code === "one_time_code_required") return NextResponse.json({ error: "Enter the one-time code to finish signing in.", code: result.code, ...(result.demoCode ? { demoCode: result.demoCode } : {}) }, { status: 401, headers: noStore });
    if (result.code === "one_time_code_invalid") return NextResponse.json({ error: "That one-time code is not valid or was already used. Enter a current code.", code: result.code, ...(result.demoCode ? { demoCode: result.demoCode } : {}) }, { status: 401, headers: noStore });
    // One message for unknown email and wrong password, so the form cannot be used to discover accounts.
    return NextResponse.json(result.code === "account_locked"
      ? { error: "Too many failed attempts. Try again later.", code: result.code, retryAfterSeconds: result.retryAfterSeconds }
      : { error: "That email and password do not match.", code: result.code }, { status: result.status, headers: { ...noStore, ...(result.retryAfterSeconds ? { "Retry-After": String(result.retryAfterSeconds) } : {}) } });
  }
  audit("allow", "credentials_verified", result.session.actor);
  const response = NextResponse.json({ session: safeSession(result.session), readiness: authReadiness(), dataMode: backend.config.mode, persistence: backend.persistence }, { headers: noStore });
  response.headers.append("Set-Cookie", sessionCookie(result.token, result.expiresAt, isSecureContext(request)));
  return response;
}

async function deleteSession(request: Request) {
  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return unavailable;
  signOut(backend.repositories, sessionTokenFromRequest(request));
  const response = NextResponse.json({ session: null }, { headers: noStore });
  response.headers.append("Set-Cookie", clearedSessionCookie(isSecureContext(request)));
  return response;
}

export const GET = guarded("GET /api/session", withRepositoryErrorBoundary(getSession));
export const POST = guarded("POST /api/session", withRepositoryErrorBoundary(postSession));
export const DELETE = guarded("DELETE /api/session", withRepositoryErrorBoundary(deleteSession));
