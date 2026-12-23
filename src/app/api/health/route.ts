import { handleHealthRequest } from "@/lib/health";
import { guarded } from "@/lib/route-guard";

export const dynamic = "force-dynamic";

export const GET = guarded("GET /api/health", (request: Request) => handleHealthRequest(request, new URL(request.url).searchParams.get("detail") === "true"));
