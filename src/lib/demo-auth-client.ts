import { DEMO_PERSONA_HEADER, DEMO_PERSONA_STORAGE_KEY } from "@/lib/auth-shared";

export function getDemoPersona(): string {
  if (typeof window === "undefined") return "candidate";
  return window.localStorage.getItem(DEMO_PERSONA_STORAGE_KEY) || "candidate";
}

export function setDemoPersona(persona: string): void {
  if (typeof window !== "undefined") {
    window.localStorage.setItem(DEMO_PERSONA_STORAGE_KEY, persona);
    window.dispatchEvent(new Event("telos-demo-persona-change"));
  }
}

export function getDemoAuthHeaders(): Record<string, string> {
  return { [DEMO_PERSONA_HEADER]: getDemoPersona() };
}
