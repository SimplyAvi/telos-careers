import { NextResponse } from "next/server";
import { getDatabaseStatus } from "@/lib/database-status";
import { authErrorResponse, getAuthSession, isRecruiterWorkflow } from "@/lib/auth";
import { getRepositoryBackend, withRepositoryErrorBoundary } from "@/lib/repository-factory";

export const dynamic = "force-dynamic";

async function getDatabaseStatusRoute(request: Request) {
  const backend = getRepositoryBackend();
  const access = isRecruiterWorkflow(getAuthSession(request, backend.repositories));
  if (!access.allowed) {
    const denied = authErrorResponse(access);
    return NextResponse.json(denied.body, { status: denied.status });
  }
  return NextResponse.json(await getDatabaseStatus());
}

export const GET = withRepositoryErrorBoundary(getDatabaseStatusRoute);
