import type { JobPosting, Resume } from "@/types/domain";

const normalize = (value: string) => value.trim().toLowerCase();
const knownSkills = ["customer support", "troubleshooting", "windows", "ticketing", "communication", "active directory", "networking", "powershell", "macos", "security", "documentation"];
const escapeRegex = (value: string) => value.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&");

const getSkillEvidence = (text: string, skill: string) => {
  const normalizedSkill = normalize(skill);
  const normalizedText = normalize(text);
  const skillPattern = /^[a-z0-9 ]+$/i.test(normalizedSkill)
    ? "\\b" + escapeRegex(normalizedSkill) + "\\b"
    : "(?<![a-z0-9])" + escapeRegex(normalizedSkill) + "(?![a-z0-9])";
  const occurrencePattern = new RegExp(skillPattern, "g");
  const negationPattern = new RegExp("(?:\\b(?:no|not(?!\\s+only\\b)|without|never|lack(?:ing)?)\\b(?:\\s+\\w+){0,3}|\\b(?:don't|do not)\\s+(?:have|use)\\b(?:\\s+\\w+){0,3})\\s+" + skillPattern + "$");
  const postNegationPattern = /^\s+(?:is\s+)?not\s+(?:required|used|supported|needed|available)\b/;
  let positive = false;
  let negated = false;
  let occurrence: RegExpExecArray | null;
  while ((occurrence = occurrencePattern.exec(normalizedText))) {
    const precedingText = normalizedText.slice(Math.max(0, occurrence.index - 80), occurrence.index);
    const followingText = normalizedText.slice(occurrence.index + occurrence[0].length, occurrence.index + occurrence[0].length + 60);
    if (negationPattern.test(precedingText + occurrence[0]) || postNegationPattern.test(followingText)) negated = true;
    else positive = true;
  }
  return { positive, negated };
};

const hasSkillEvidence = (text: string, skill: string) => getSkillEvidence(text, skill).positive;

export interface ResumeAnalysisOptions {
  /** Candidate-reviewed skills are authoritative when a profile is being saved. */
  reviewedSkills?: string[];
}

export interface ResumeAnalysis { skills: string[]; targetSkills: string[]; gaps: string[]; strengths: string[]; guidance: string[]; source: "rules-based-demo"; }

export function analyzeResume(resume: Resume, job: JobPosting, options: ResumeAnalysisOptions = {}): ResumeAnalysis {
  const text = normalize(resume.text);
  const targetSkills = [...new Set([...job.requiredSkills, ...job.preferredSkills])];
  const detectableSkills = [...new Set([...knownSkills, ...targetSkills.map(normalize)])];
  const structuredSkills = resume.skills.filter((skill) => {
    const evidence = getSkillEvidence(text, skill);
    return evidence.positive || !evidence.negated;
  });
  const skills = options.reviewedSkills
    ? [...new Set(options.reviewedSkills.map(normalize))]
    : [...new Set([...structuredSkills, ...detectableSkills.filter((skill) => hasSkillEvidence(text, skill))])];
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
