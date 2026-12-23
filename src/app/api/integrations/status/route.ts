import { guarded } from "@/lib/route-guard";
import { NextResponse } from "next/server";
import { getDatabaseStatus } from "@/lib/database-status";
import { createProviderRegistry } from "@/lib/integrations";
import { authErrorResponse, getAuthSession, canReadOperationalStatus } from "@/lib/auth";
import { getRepositoryBackend, withRepositoryErrorBoundary } from "@/lib/repository-factory";

async function getIntegrationStatus(request: Request) {
  const backend = getRepositoryBackend();
  const access = canReadOperationalStatus(getAuthSession(request, backend.repositories));
  if (!access.allowed) {
    const denied = authErrorResponse(access);
    return NextResponse.json(denied.body, { status: denied.status });
  }
  const registry = createProviderRegistry();
  return NextResponse.json({ integrations: registry.statuses, database: await getDatabaseStatus(), retrievedAt: new Date().toISOString() });
}

export const GET = guarded("GET /api/integrations/status", withRepositoryErrorBoundary(getIntegrationStatus));
