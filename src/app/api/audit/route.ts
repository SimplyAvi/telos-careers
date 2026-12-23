import { NextResponse } from "next/server";
import { listAccessAudit, verifyAccessAudit } from "@/lib/access-audit";
import { getRepositoryBackend, repositoryUnavailableResponse, withRepositoryErrorBoundary } from "@/lib/repository-factory";
import { guarded } from "@/lib/route-guard";

export const dynamic = "force-dynamic";

const MAX_LIMIT = 500;

/** Auditors read decisions and verify the hash chain; nobody can write, edit or delete through the API. */
function getAudit(request: Request) {
  const backend = getRepositoryBackend();
  const unavailable = repositoryUnavailableResponse(backend);
  if (unavailable) return unavailable;
  const params = new URL(request.url).searchParams;
  const requested = Number(params.get("limit") ?? 100);
  const limit = Number.isInteger(requested) && requested > 0 ? Math.min(requested, MAX_LIMIT) : 100;
  const decision = params.get("decision");
  const records = listAccessAudit(backend.repositories).filter((record) => !decision || record.decision === decision);
  return NextResponse.json({ records: records.slice(-limit).reverse(), total: records.length, integrity: verifyAccessAudit(backend.repositories) }, { headers: { "Cache-Control": "no-store" } });
}

export const GET = guarded("GET /api/audit", withRepositoryErrorBoundary(getAudit));
