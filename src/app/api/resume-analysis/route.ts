import { NextResponse } from "next/server";
import { demoCandidate, demoJobs } from "@/data/demo";
import { analyzeResume } from "@/lib/resume-intelligence";
import type { Resume } from "@/types/domain";

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as unknown;
  const text = body && typeof body === "object" && "text" in body && typeof body.text === "string" ? body.text.trim() : "";
  if (!text) return NextResponse.json({ error: "text must be a non-empty string" }, { status: 400 });
  const resume: Resume = { id: "resume-demo", candidateId: demoCandidate.id, fileName: "demo-resume.txt", text, skills: [], titles: [demoCandidate.targetTitle], updatedAt: "2026-09-04", source: "demo" };
  return NextResponse.json({ analysis: analyzeResume(resume, demoJobs[0]), source: "rules-based-demo", disclaimer: "Guidance is a transparent heuristic, not a guarantee of job fit or AI accuracy." });
}
