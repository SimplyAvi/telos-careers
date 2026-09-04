import type { JobPosting, Resume } from "@/types/domain";

const normalize = (value: string) => value.trim().toLowerCase();
const knownSkills = ["customer support", "troubleshooting", "windows", "ticketing", "communication", "active directory", "networking", "powershell", "macos", "security", "documentation"];
const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const hasSkillEvidence = (text: string, skill: string) => {
  const skillPattern = `\\b${escapeRegex(skill)}\\b`;
  const occurrencePattern = new RegExp(skillPattern, "g");
  const boundaryPattern = /[.!?;,\n]|\b(?:but|however|although|yet)\b/g;
  let occurrence: RegExpExecArray | null;
  while ((occurrence = occurrencePattern.exec(text))) {
    let clauseStart = 0;
    let boundary: RegExpExecArray | null;
    while ((boundary = boundaryPattern.exec(text)) && boundary.index < occurrence.index) clauseStart = boundary.index + boundary[0].length;
    const clause = text.slice(clauseStart, occurrence.index);
    if (!/\b(?:no|not|without|never|lack(?:ing)?|don't|do not)\b/.test(clause)) return true;
    boundaryPattern.lastIndex = 0;
  }
  return false;
};

export interface ResumeAnalysis { skills: string[]; targetSkills: string[]; gaps: string[]; strengths: string[]; guidance: string[]; source: "rules-based-demo"; }

export function analyzeResume(resume: Resume, job: JobPosting): ResumeAnalysis {
  const text = normalize(resume.text);
  const targetSkills = [...new Set([...job.requiredSkills, ...job.preferredSkills])];
  const detectableSkills = [...new Set([...knownSkills, ...targetSkills.map(normalize)])];
  const skills = [...new Set([...resume.skills, ...detectableSkills.filter((skill) => hasSkillEvidence(text, skill))])];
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
