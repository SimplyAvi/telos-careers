import { NextResponse } from "next/server";
import { getDatabaseStatus } from "@/lib/database-status";
import { getIntegrationStatuses } from "@/lib/integrations";
import { authErrorResponse, getAuthSession, isRecruiterWorkflow } from "@/lib/auth";
import { getRepositoryBackend } from "@/lib/repository-factory";

export async function GET(request: Request) {
  const backend = getRepositoryBackend();
  const access = isRecruiterWorkflow(getAuthSession(request, backend.repositories));
  if (!access.allowed) {
    const denied = authErrorResponse(access);
    return NextResponse.json(denied.body, { status: denied.status });
  }
  return NextResponse.json({ integrations: getIntegrationStatuses(), database: await getDatabaseStatus() });
}
