import { NextResponse } from "next/server";
import { createDemoCareerOneStopProvider, createDemoLaborMarketProvider, createDemoONETProvider } from "@/lib/integrations";
import { getRepositoryBackend, repositoryUnavailableResponse } from "@/lib/repository-factory";

export async function GET(request: Request) {
  const unavailable = repositoryUnavailableResponse(getRepositoryBackend());
  if (unavailable) return unavailable;
  const query = new URL(request.url).searchParams;
  const occupation = query.get("occupation")?.trim() || "IT Support Specialist";
  const location = query.get("location")?.trim() || "Chicago, IL";
  const labor = await createDemoLaborMarketProvider().getOccupationSnapshot(occupation, location);
  const skills = await createDemoONETProvider().getOccupationSkills(occupation);
  const training = await createDemoCareerOneStopProvider().searchTraining(location);
  return NextResponse.json({ occupation, location, labor, skills, training, dataMode: "demo", message: "Demo source metadata is included; verify live source terms and freshness before decisions." });
}
