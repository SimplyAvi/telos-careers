export interface TextResumeInput {
  text: string;
  fileName?: string;
}

export interface ResumeExtractionResult {
  text: string;
  source: "text";
  fileName: string;
}

/** Stable boundary for replacing text intake with PDF/DOCX extraction later. */
export interface ResumeExtractor {
  extract(input: TextResumeInput): ResumeExtractionResult;
}

export class TextResumeExtractor implements ResumeExtractor {
  extract(input: TextResumeInput): ResumeExtractionResult {
    return {
      text: input.text.trim(),
      source: "text",
      fileName: input.fileName?.trim() || "resume.txt",
    };
  }
}

export function createTextResumeExtractor(): ResumeExtractor {
  return new TextResumeExtractor();
}
