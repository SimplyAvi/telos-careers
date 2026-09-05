import { handleHealthRequest } from "@/lib/health";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handleHealthRequest(request, true);
}
