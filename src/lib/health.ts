import { NextResponse } from "next/server";
import { authErrorResponse, getAuthSession, isRecruiterWorkflow } from "@/lib/auth";
import { getRepositoryBackend } from "@/lib/repository-factory";
import { getBuildVersion, getRuntimeMode } from "@/lib/runtime-config";
import { getReadinessStatus } from "@/lib/readiness";

const noStoreHeaders = { "Cache-Control": "no-store, max-age=0" };

export async function handleHealthRequest(request: Request, detailed = false): Promise<NextResponse> {
  if (detailed) {
    if (getRuntimeMode() === "production") {
      return NextResponse.json({
        error: "Detailed readiness is unavailable until a production authentication provider is configured.",
        code: "readiness_unavailable",
      }, { status: 503, headers: noStoreHeaders });
    }
    const backend = getRepositoryBackend();
    const access = isRecruiterWorkflow(getAuthSession(request, backend.repositories));
    if (!access.allowed) {
      const denied = authErrorResponse(access);
      return NextResponse.json(denied.body, { status: denied.status, headers: noStoreHeaders });
    }
    return NextResponse.json(await getReadinessStatus(), { headers: noStoreHeaders });
  }
  return NextResponse.json({
    status: "ok",
    service: "telos-careers",
    build: { version: getBuildVersion() },
    runtimeMode: getRuntimeMode(),
    timestamp: new Date().toISOString(),
  }, { headers: noStoreHeaders });
}
