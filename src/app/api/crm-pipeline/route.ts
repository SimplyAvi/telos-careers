import { NextResponse } from "next/server";
import { demoApplications, demoEmployer, demoInvoice, demoPlacement, demoRecruiter } from "@/data/workflows";
import { pipelineStages } from "@/lib/workflows";

export function GET() { return NextResponse.json({ stages: pipelineStages, applications: demoApplications, employer: demoEmployer, recruiter: demoRecruiter, placement: demoPlacement, invoice: demoInvoice, legalReview: "Templates are non-legal-advice schemas and require attorney review." }); }
