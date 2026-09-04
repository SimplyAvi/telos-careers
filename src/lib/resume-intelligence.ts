import type { JobPosting, Resume } from "@/types/domain";

const normalize = (value: string) => value.trim().toLowerCase();
const knownSkills = ["customer support", "troubleshooting", "windows", "ticketing", "communication", "active directory", "networking", "powershell", "macos", "security", "documentation"];
const escapeRegex = (value: string) => value.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&");

const hasSkillEvidence = (text: string, skill: string) => {
  const skillPattern = /^[a-z0-9 ]+$/i.test(skill)
    ? "\\b" + escapeRegex(skill) + "\\b"
    : "(?<![a-z0-9])" + escapeRegex(skill) + "(?![a-z0-9])";
  const occurrencePattern = new RegExp(skillPattern, "g");
  const negationPattern = new RegExp("(?:\\b(?:no|not|without|never|lack(?:ing)?)\\b(?:\\s+\\w+){0,3}|\\b(?:don't|do not)\\s+(?:have|use)\\b(?:\\s+\\w+){0,3})\\s+" + skillPattern + "$");
  const postNegationPattern = /^\s+(?:is\s+)?not\s+(?:required|used|supported|needed|available)\b/;
  let occurrence: RegExpExecArray | null;
  while ((occurrence = occurrencePattern.exec(text))) {
    const precedingText = text.slice(Math.max(0, occurrence.index - 80), occurrence.index);
    const followingText = text.slice(occurrence.index + occurrence[0].length, occurrence.index + occurrence[0].length + 60);
    if (!negationPattern.test(precedingText + skill) && !postNegationPattern.test(followingText)) return true;
  }
  return false;
};

const isSkillExplicitlyNegated = (text: string, skill: string) => {
  const skillPattern = /^[a-z0-9 ]+$/i.test(skill)
    ? "\\b" + escapeRegex(skill) + "\\b"
    : "(?<![a-z0-9])" + escapeRegex(skill) + "(?![a-z0-9])";
  const occurrencePattern = new RegExp(skillPattern, "g");
  const negationPattern = new RegExp("(?:\\b(?:no|not|without|never|lack(?:ing)?)\\b(?:\\s+\\w+){0,3}|\\b(?:don't|do not)\\s+(?:have|use)\\b(?:\\s+\\w+){0,3})\\s+" + skillPattern + "$");
  const postNegationPattern = /^\\s+(?:is\\s+)?not\\s+(?:required|used|supported|needed|available)\\b/;
  let occurrence: RegExpExecArray | null;
  while ((occurrence = occurrencePattern.exec(text))) {
    const precedingText = text.slice(Math.max(0, occurrence.index - 80), occurrence.index);
    const followingText = text.slice(occurrence.index + occurrence[0].length, occurrence.index + occurrence[0].length + 60);
    if (negationPattern.test(precedingText + occurrence[0]) || postNegationPattern.test(followingText)) return true;
  }
  return false;
};

export interface ResumeAnalysis { skills: string[]; targetSkills: string[]; gaps: string[]; strengths: string[]; guidance: string[]; source: "rules-based-demo"; }

export function analyzeResume(resume: Resume, job: JobPosting): ResumeAnalysis {
  const text = normalize(resume.text);
  const targetSkills = [...new Set([...job.requiredSkills, ...job.preferredSkills])];
  const detectableSkills = [...new Set([...knownSkills, ...targetSkills.map(normalize)])];
  const structuredSkills = resume.skills.filter((skill) => !isSkillExplicitlyNegated(text, skill));
  const skills = [...new Set([...structuredSkills, ...detectableSkills.filter((skill) => hasSkillEvidence(text, skill))])];
  const present = new Set(skills.map(normalize));
  const gaps = targetSkills.filter((skill) => !present.has(normalize(skill)));
  const strengths = targetSkills.filter((skill) => present.has(normalize(skill)));
  return {
    skills, targetSkills, gaps, strengths,
    guidance: gaps.length === 0
      ? ["Keep the evidence for each matched skill specific and measurable.", "Tailor the opening summary to the target role without adding unsupported claims."]
      : gaps.map((gap) => "If truthful, add a concrete " + gap + " example, project, course, or outcome; otherwise leave it as a development gap."),
    source: "rules-based-demo",
  };
}
