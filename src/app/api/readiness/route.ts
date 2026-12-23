import { handleHealthRequest } from "@/lib/health";
import { guarded } from "@/lib/route-guard";

export const dynamic = "force-dynamic";

export const GET = guarded("GET /api/readiness", (request: Request) => handleHealthRequest(request, true));
