"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { getDemoAuthHeaders, getDemoPersona, setDemoPersona } from "@/lib/demo-auth-client";
import { isValidEmail } from "@/lib/validation";

type WorkMode = "remote" | "hybrid" | "onsite";
type IntakeStep = "profile" | "resume" | "review" | "saved";

interface Candidate {
  id: string;
  name: string;
  email?: string;
  location: string;
  targetRoles?: string[];
  resumeId?: string;
}

interface ResumeAnalysis {
  skills: string[];
  targetSkills: string[];
  strengths: string[];
  gaps: string[];
  guidance: string[];
  source: string;
}

interface ResumeMatch {
  job: { id: string; title: string; employer: string; location: string; workMode: string };
  score: number;
  matchedSkills: string[];
  missingRequiredSkills: string[];
  explanation: string[];
}

interface IntakeProps {
  dataMode: string;
  persistence: string;
  initialCandidate?: Candidate;
}

const workModeOptions: Array<{ value: WorkMode; label: string; detail: string }> = [
  { value: "remote", label: "Remote", detail: "Work from home" },
  { value: "hybrid", label: "Hybrid", detail: "A mix of home and office" },
  { value: "onsite", label: "On-site", detail: "Work at an employer location" },
];

const emptyForm = {
  name: "",
  email: "",
  location: "",
  targetRoles: "",
  skills: "",
  notes: "",
};

function splitList(value: string): string[] {
  return [...new Set(value.split(/[,\n]/).map((item) => item.trim()).filter(Boolean))];
}

function responseMessage(body: { error?: string; details?: { fieldErrors?: Record<string, string[]> } }): string {
  const fieldErrors = body.details?.fieldErrors;
  const firstFieldError = fieldErrors ? Object.values(fieldErrors).flat()[0] : undefined;
  return firstFieldError ?? body.error ?? "Something went wrong. Please try again.";
}

export function CandidateIntake({ dataMode, persistence, initialCandidate }: IntakeProps) {
  const router = useRouter();
  const [persona, setPersona] = useState("candidate");
  const [step, setStep] = useState<IntakeStep>(initialCandidate ? "resume" : "profile");
  const [form, setForm] = useState(emptyForm);
  const [workModes, setWorkModes] = useState<WorkMode[]>([]);
  const [candidate, setCandidate] = useState<Candidate | null>(initialCandidate ?? null);
  const [resumeText, setResumeText] = useState("");
  const [analysis, setAnalysis] = useState<ResumeAnalysis | null>(null);
  const [matches, setMatches] = useState<ResumeMatch[]>([]);
  const [reviewedSkills, setReviewedSkills] = useState<string[]>([]);
  const [skillToAdd, setSkillToAdd] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [emailError, setEmailError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const syncPersona = () => setPersona(getDemoPersona());
    syncPersona();
    window.addEventListener("telos-demo-persona-change", syncPersona);
    return () => window.removeEventListener("telos-demo-persona-change", syncPersona);
  }, []);

  const candidatePersonaActive = persona === "candidate" || persona.startsWith("candidate:");

  const toggleWorkMode = (mode: WorkMode) => {
    setWorkModes((current) => current.includes(mode) ? current.filter((item) => item !== mode) : [...current, mode]);
  };

  const submitProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setNotice("");
    const targetRoles = splitList(form.targetRoles);
    const skills = splitList(form.skills);
    if (!isValidEmail(form.email)) {
      setEmailError("Enter a valid email address, such as jordan@example.com.");
      setError("Check the highlighted email field before continuing.");
      return;
    }
    setEmailError("");
    if (!form.name.trim() || !form.email.trim() || !form.location.trim() || targetRoles.length === 0 || skills.length === 0 || workModes.length === 0) {
      setError("Add your name, email, location or ZIP, at least one target role, one skill, and one work preference.");
      return;
    }

    setBusy(true);
    const response = await fetch("/api/candidates", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...getDemoAuthHeaders() },
      body: JSON.stringify({ ...form, targetRoles, skills, workModes }),
    });
    const body = await response.json().catch(() => ({}));
    setBusy(false);
    if (!response.ok) {
      setError(responseMessage(body));
      return;
    }
    setCandidate(body.candidate);
    if (body.demoPersona) {
      setDemoPersona(body.demoPersona);
      router.refresh();
    }
    setStep("resume");
    setNotice("Profile captured in the demo repository. Next, add resume text for a reviewable analysis.");
  };

  const analyzeSubmittedResume = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!candidate) return;
    setError("");
    setNotice("");
    if (!resumeText.trim()) {
      setError("Paste resume text before running the analysis.");
      return;
    }

    setBusy(true);
    const response = await fetch("/api/resume-analysis", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...getDemoAuthHeaders() },
      body: JSON.stringify({ candidateId: candidate.id, text: resumeText }),
    });
    const body = await response.json().catch(() => ({}));
    setBusy(false);
    if (!response.ok) {
      setError(responseMessage(body));
      return;
    }
    setAnalysis(body.analysis);
    setMatches(body.matches ?? []);
    setReviewedSkills(body.analysis.skills);
    setStep("review");
    setNotice("Review the detected skills. Remove false positives or add skills the text extractor missed before saving.");
  };

  const toggleSkill = (skill: string) => {
    setReviewedSkills((current) => current.includes(skill) ? current.filter((item) => item !== skill) : [...current, skill]);
  };

  const addSkill = () => {
    const skill = skillToAdd.trim();
    if (!skill || reviewedSkills.some((item) => item.toLowerCase() === skill.toLowerCase())) return;
    setReviewedSkills((current) => [...current, skill]);
    setSkillToAdd("");
  };

  const saveReviewedResume = async () => {
    if (!candidate || !analysis) return;
    setError("");
    setNotice("");
    setBusy(true);
    const response = await fetch(`/api/candidates/${candidate.id}/resume`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...getDemoAuthHeaders() },
      body: JSON.stringify({ text: resumeText, skills: reviewedSkills, fileName: "resume.txt" }),
    });
    const body = await response.json().catch(() => ({}));
    setBusy(false);
    if (!response.ok) {
      setError(responseMessage(body));
      return;
    }
    setAnalysis(body.analysis);
    setMatches(body.matches ?? []);
    setReviewedSkills(body.analysis.skills);
    setStep("saved");
    setNotice("Your profile and reviewed resume skills are saved in the demo repository.");
  };

  const loadResumeFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 100_000) {
      setError("Choose a text resume smaller than 100 KB for this demo.");
      return;
    }
    setError("");
    setResumeText(await file.text());
    setNotice(`${file.name} is ready for review. Check the text before analyzing it.`);
  };

  const reset = () => {
    setStep("profile");
    setForm(emptyForm);
    setWorkModes([]);
    setCandidate(null);
    setResumeText("");
    setAnalysis(null);
    setMatches([]);
    setReviewedSkills([]);
    setSkillToAdd("");
    setError("");
    setEmailError("");
    setNotice("");
  };

  return (
    <section className="card intakeCard" aria-labelledby="candidate-intake-title">
      <div className="intakeHeader">
        <div>
          <p className="eyebrow">Phase 6 candidate cockpit</p>
          <h2 id="candidate-intake-title">Build a profile that feels like you</h2>
          <p>Share the basics, paste text from your resume, then approve the skills before anything is saved.</p>
        </div>
        <div className="modeBadge"><span>Data mode</span><strong>{dataMode} / {persistence}</strong><small>Demo writes stay in process memory.</small></div>
      </div>

      <ol className="intakeSteps" aria-label="Candidate intake steps">
        {(["profile", "resume", "review"] as const).map((item, index) => (
          <li key={item} className={step === item || (step === "saved" && item === "review") ? "current" : ""}>
            <span>{index + 1}</span>{item === "profile" ? "Profile" : item === "resume" ? "Resume text" : "Review skills"}
          </li>
        ))}
      </ol>

      {!candidatePersonaActive ? <div className="accessDenied" role="status"><span className="accessDeniedIcon" aria-hidden="true">!</span><div><h3>Candidate cockpit is not active</h3><p>You are previewing the <strong>{persona}</strong> persona. Switch back to the candidate demo persona to access profile and resume controls. No candidate data is exposed in this view.</p></div></div> : null}

      {candidatePersonaActive && error ? <p className="formAlert error" role="alert">{error}</p> : null}
      {candidatePersonaActive && notice ? <p className="formAlert success" role="status">{notice}</p> : null}

      {candidatePersonaActive && step === "profile" ? (
        <form className="intakeForm" noValidate onSubmit={submitProfile}>
          <div className="formIntro"><span className="stepLabel">01 / Profile basics</span><strong>Start with the details employers need to understand your direction.</strong></div>
          <div className="formGrid two">
            <label>Name<input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="Jordan Candidate" autoComplete="name" /></label>
            <label htmlFor="candidate-email">Email<input id="candidate-email" aria-label="Email" type="email" value={form.email} onChange={(event) => { setForm({ ...form, email: event.target.value }); if (emailError) setEmailError(isValidEmail(event.target.value) ? "" : "Enter a valid email address, such as jordan@example.com."); }} onBlur={() => { if (form.email && !isValidEmail(form.email)) setEmailError("Enter a valid email address, such as jordan@example.com."); }} placeholder="jordan@example.com" autoComplete="email" aria-invalid={Boolean(emailError)} aria-describedby={emailError ? "candidate-email-error" : undefined} />{emailError ? <span id="candidate-email-error" className="fieldError" role="alert">{emailError}</span> : <span className="fieldHint">We use this to identify your demo account. No email is sent.</span>}</label>
            <label>Location or ZIP<input value={form.location} onChange={(event) => setForm({ ...form, location: event.target.value })} placeholder="Chicago, IL or 60601" /></label>
            <label>Target roles <span className="fieldHint">comma-separated</span><input value={form.targetRoles} onChange={(event) => setForm({ ...form, targetRoles: event.target.value })} placeholder="IT Support Specialist, Help Desk Analyst" /></label>
            <label>Skills <span className="fieldHint">comma-separated</span><input value={form.skills} onChange={(event) => setForm({ ...form, skills: event.target.value })} placeholder="customer support, troubleshooting, Windows" /></label>
            <label className="fullWidth">Notes <span className="fieldHint">optional</span><textarea value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} rows={3} placeholder="Tell us what kind of support would help your search." /></label>
          </div>
          <fieldset>
            <legend>Work preferences</legend>
            <div className="preferenceGrid">
              {workModeOptions.map((option) => <label key={option.value} className={`preference ${workModes.includes(option.value) ? "selected" : ""}`}><input aria-label={option.label} type="checkbox" checked={workModes.includes(option.value)} onChange={() => toggleWorkMode(option.value)} /><span><strong>{option.label}</strong><small>{option.detail}</small></span></label>)}
            </div>
          </fieldset>
          <button className="primaryButton" type="submit" disabled={busy}>{busy ? "Saving profile..." : "Continue to resume text"}<span aria-hidden="true">→</span></button>
        </form>
      ) : null}

      {candidatePersonaActive && step === "resume" ? (
        <form className="intakeForm" onSubmit={analyzeSubmittedResume}>
          <div className="formIntro"><span className="stepLabel">02 / Resume text</span><strong>{initialCandidate ? "Your account is ready. Add résumé evidence when you are ready." : `Hi ${candidate?.name.split(" ")[0]}, give the matching engine evidence to work with.`}</strong></div>
          <label>Upload a text résumé <span className="fieldHint">optional</span><input type="file" accept=".txt,.md,text/plain,text/markdown" onChange={(event) => { void loadResumeFile(event.target.files?.[0]); }} /></label>
          <label>Paste resume text<textarea className="resumeInput" value={resumeText} onChange={(event) => setResumeText(event.target.value)} rows={13} placeholder="Paste the text from your resume here..." /></label>
          <div className="privacyNote"><strong>Review before anything is saved</strong><span>This demo accepts text uploads or pasted text. PDF and DOCX parsing is not enabled yet. The response never echoes your resume text.</span></div>
          <div className="buttonRow">{!initialCandidate ? <button className="secondaryButton" type="button" onClick={() => setStep("profile")}>Back</button> : null}<button className="primaryButton" type="submit" disabled={busy}>{busy ? "Analyzing..." : "Analyze my resume"}<span aria-hidden="true">→</span></button></div>
        </form>
      ) : null}

      {candidatePersonaActive && (step === "review" || step === "saved") ? (
        <div className="intakeForm">
          <div className="formIntro"><span className="stepLabel">03 / Review skills</span><strong>{step === "saved" ? "Your reviewed profile is saved." : "You are in control of the final skill list."}</strong></div>
          {analysis ? <div className="analysisSummary"><div><span>Detected</span><strong>{analysis.skills.length} skills</strong></div><div><span>Role gaps</span><strong>{analysis.gaps.length}</strong></div><div><span>Analysis</span><strong>{analysis.source.replace("rules-based-", "")}</strong></div></div> : null}
          <p className="reviewPrompt">Select the skills supported by your resume. A selected skill can come from the text or from your correction.</p>
          <div className="skillReview" aria-label="Review detected skills">
            {analysis?.skills.map((skill) => <button type="button" key={skill} className={`skillChip ${reviewedSkills.includes(skill) ? "selected" : ""}`} aria-pressed={reviewedSkills.includes(skill)} onClick={() => toggleSkill(skill)}><span>{reviewedSkills.includes(skill) ? "✓" : "+"}</span>{skill}</button>)}
            {reviewedSkills.filter((skill) => !analysis?.skills.some((detectedSkill) => detectedSkill.toLowerCase() === skill.toLowerCase())).map((skill) => <button type="button" key={skill} className="skillChip selected added" aria-pressed="true" onClick={() => toggleSkill(skill)}><span>✓</span>{skill}<small>added</small></button>)}
          </div>
          <div className="addSkill"><label htmlFor="add-skill">Add a missing skill</label><div><input id="add-skill" value={skillToAdd} onChange={(event) => setSkillToAdd(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addSkill(); } }} placeholder="e.g. ServiceNow" /><button className="secondaryButton" type="button" onClick={addSkill}>Add skill</button></div></div>
          <div className="reviewColumns"><div><h3>Strengths</h3><p>{analysis?.strengths.join(", ") || "No target skills confirmed yet."}</p></div><div><h3>Development gaps</h3><p>{analysis?.gaps.join(", ") || "No gaps identified for the demo role."}</p></div></div>
          <ul className="guidanceList">{analysis?.guidance.map((guidance) => <li key={guidance}>{guidance}</li>)}</ul>
          <div className="resumeMatches" aria-live="polite">
            <div className="matchesHeader"><div><span className="stepLabel">Resume matches</span><h3>Roles ranked from your reviewed profile</h3></div><small>{dataMode} / {persistence} - rules-based demo</small></div>
            {matches.length > 0 ? <div className="matchList">{matches.map((match) => <article key={match.job.id} className="match"><div><h4>{match.job.title}</h4><p>{match.job.employer} - {match.job.location} - {match.job.workMode}</p></div><strong>{match.score}%</strong><p>{match.explanation.join(". ")}.</p>{match.matchedSkills.length > 0 ? <small>Matched: {match.matchedSkills.join(", ")}</small> : null}{match.missingRequiredSkills.length > 0 ? <small>Missing: {match.missingRequiredSkills.join(", ")}</small> : <small>All required skills matched.</small>}</article>)}</div> : <p className="emptyMatches">No ranked roles are available in this data mode yet.</p>}
          </div>
          {step === "review" ? <div className="buttonRow"><button className="secondaryButton" type="button" onClick={() => setStep("resume")}>Back to resume</button><button className="primaryButton" type="button" onClick={saveReviewedResume} disabled={busy}>{busy ? "Saving review..." : "Save reviewed profile"}<span aria-hidden="true">→</span></button></div> : <button className="secondaryButton" type="button" onClick={reset}>Start another profile</button>}
        </div>
      ) : null}
    </section>
  );
}
