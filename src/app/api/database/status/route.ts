import { NextResponse } from "next/server";
import { getDatabaseStatus } from "@/lib/database-status";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(await getDatabaseStatus());
}
