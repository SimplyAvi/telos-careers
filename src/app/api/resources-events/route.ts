import { NextResponse } from "next/server";
import { demoResources } from "@/data/demo";
import { demoEvents } from "@/data/workflows";

export function GET() { return NextResponse.json({ resources: demoResources, events: demoEvents, source: "demo data; verify public provider terms before importing live records" }); }
