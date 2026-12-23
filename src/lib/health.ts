import { NextResponse } from "next/server";
import { authErrorResponse, getAuthSession, canReadOperationalStatus } from "@/lib/auth";
import { getRepositoryBackend } from "@/lib/repository-factory";
import { getBuildVersion, getRuntimeMode } from "@/lib/runtime-config";
import { getReadinessStatus } from "@/lib/readiness";
import { newActivityOperationId, recordActivityEvent } from "@/lib/observability";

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
    const access = canReadOperationalStatus(getAuthSession(request, backend.repositories));
    if (!access.allowed) {
      const denied = authErrorResponse(access);
      return NextResponse.json(denied.body, { status: denied.status, headers: noStoreHeaders });
    }
    const readiness = await getReadinessStatus();
    recordActivityEvent(backend.repositories, {
      operationId: newActivityOperationId("readiness"),
      actor: { id: getAuthSession(request, backend.repositories)!.actor.id, role: getAuthSession(request, backend.repositories)!.actor.role },
      audience: ["recruiter", "admin"],
      visibility: "aggregate",
      operation: "readiness-check",
      status: readiness.status === "ready" || readiness.status === "demo" ? "success" : "warning",
      title: readiness.status === "ready" ? "Readiness check passed" : "Readiness check needs follow-up",
      message: readiness.status === "demo" ? "The demo environment is healthy, but it is not evidence of production readiness." : readiness.status === "ready" ? "Configured readiness checks completed." : "The environment returned one or more readiness gaps.",
      technicalCode: readiness.status === "ready" ? "readiness_check_passed" : "readiness_check_review",
      nextAction: readiness.status === "ready" ? "Continue monitoring the protected readiness surface." : "Review the protected readiness details before enabling live workflows.",
      metadata: { readinessStatus: readiness.status },
    });
    return NextResponse.json(readiness, { headers: noStoreHeaders });
  }
  return NextResponse.json({
    status: "ok",
    service: "telos-careers",
    build: { version: getBuildVersion() },
    runtimeMode: getRuntimeMode(),
    timestamp: new Date().toISOString(),
  }, { headers: noStoreHeaders });
}
