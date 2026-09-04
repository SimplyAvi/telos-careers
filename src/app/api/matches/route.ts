import { NextResponse } from "next/server";
import { demoCandidate, demoJobs } from "@/data/demo";
import { rankJobs } from "@/lib/matching";

export function GET() { return NextResponse.json({ candidate: demoCandidate, matches: rankJobs(demoCandidate, demoJobs), source: "rules-based-demo" }); }
