import { NextResponse } from "next/server";
import { getDatabaseStatus } from "@/lib/database-status";
import { getIntegrationStatuses } from "@/lib/integrations";

export async function GET() { return NextResponse.json({ integrations: getIntegrationStatuses(), database: await getDatabaseStatus() }); }
