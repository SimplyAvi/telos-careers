import { NextResponse } from "next/server";
import { demoCandidate, demoJobs } from "@/data/demo";
import { analyzeResume } from "@/lib/resume-intelligence";
import type { Resume } from "@/types/domain";

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({})) as { text?: string };
  const resume: Resume = { id: "resume-demo", candidateId: demoCandidate.id, fileName: "demo-resume.txt", text: body.text || demoCandidate.skills.join("; "), skills: demoCandidate.skills, titles: [demoCandidate.targetTitle], updatedAt: "2026-09-04", source: "demo" };
  return NextResponse.json({ analysis: analyzeResume(resume, demoJobs[0]), source: "rules-based-demo", disclaimer: "Guidance is a transparent heuristic, not a guarantee of job fit or AI accuracy." });
}
