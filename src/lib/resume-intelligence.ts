import type { JobPosting, Resume } from "@/types/domain";

const normalize = (value: string) => value.trim().toLowerCase();
const knownSkills = ["customer support", "troubleshooting", "windows", "ticketing", "communication", "active directory", "networking", "powershell", "macos", "security", "documentation"];
const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const hasSkillEvidence = (text: string, skill: string) => {
  if (!text.includes(skill)) return false;
  const negation = new RegExp(`\\b(?:no|not|without|never|lack(?:ing)?|don't|do not)\\b[^.!?;\\n]{0,50}\\b${escapeRegex(skill)}\\b`);
  return !negation.test(text);
};

export interface ResumeAnalysis { skills: string[]; targetSkills: string[]; gaps: string[]; strengths: string[]; guidance: string[]; source: "rules-based-demo"; }

export function analyzeResume(resume: Resume, job: JobPosting): ResumeAnalysis {
  const text = normalize(resume.text);
  const skills = [...new Set([...resume.skills, ...knownSkills.filter((skill) => hasSkillEvidence(text, skill))])];
  const targetSkills = [...new Set([...job.requiredSkills, ...job.preferredSkills])];
  const present = new Set(skills.map(normalize));
  const gaps = targetSkills.filter((skill) => !present.has(normalize(skill)));
  const strengths = targetSkills.filter((skill) => present.has(normalize(skill)));
  return {
    skills, targetSkills, gaps, strengths,
    guidance: gaps.length === 0
      ? ["Keep the evidence for each matched skill specific and measurable.", "Tailor the opening summary to the target role without adding unsupported claims."]
      : gaps.map((gap) => `If truthful, add a concrete ${gap} example, project, course, or outcome; otherwise leave it as a development gap.`),
    source: "rules-based-demo",
  };
}
