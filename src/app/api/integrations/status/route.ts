import { NextResponse } from "next/server";
import { getIntegrationStatuses } from "@/lib/integrations";

export function GET() { return NextResponse.json({ integrations: getIntegrationStatuses() }); }
