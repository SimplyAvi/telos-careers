import { describe, expect, it, vi } from "vitest";
import { getRuntimeConfigStatus, getRuntimeMode } from "@/lib/runtime-config";
import { logOperationalEvent, redactSecrets, safeErrorMessage } from "@/lib/observability";

describe("Phase 11 production configuration", () => {
  it("keeps the default runtime honest about demo capabilities", () => {
    const status = getRuntimeConfigStatus({ NODE_ENV: "test" });
    expect(status).toMatchObject({ mode: "demo", valid: true, appBaseUrl: { state: "demo" }, database: { state: "demo" }, auth: { state: "demo", demoOnly: true }, payments: { state: "demo", demoOnly: true }, scheduling: { state: "demo", demoOnly: true }, documents: { state: "demo", productionTemplatesImplemented: false } });
    expect(status.providers.every((provider) => provider.state === "demo")).toBe(true);
    expect(status.featureFlags.demoMode.enabled).toBe(true);
  });

  it("classifies configured production dependencies without claiming they are live", () => {
    const status = getRuntimeConfigStatus({
      NODE_ENV: "production",
      TELOS_RUNTIME_MODE: "production",
      APP_BASE_URL: "https://careers.example.invalid",
      DATABASE_URL: "postgresql://runtime-user:placeholder@db.example.invalid/telos",
      AUTH_PROVIDER: "oidc",
      SESSION_SECRET: "configured-in-secret-store-placeholder",
      PAYMENTS_PROVIDER: "stripe",
      STRIPE_SECRET_KEY: "configured-in-secret-store-placeholder",
      SCHEDULING_PROVIDER: "calendar",
      SCHEDULING_API_URL: "https://calendar.example.invalid",
      SCHEDULING_API_KEY: "configured-in-secret-store-placeholder",
      TELOS_ENABLE_PAYMENTS: "true",
      TELOS_ENABLE_SCHEDULING: "true",
    });
    expect(status.auth.state).toBe("unimplemented");
    expect(status.database.state).toBe("unimplemented");
    expect(status.payments).toMatchObject({ state: "unimplemented", liveClientEnabled: false, demoOnly: true });
    expect(status.scheduling).toMatchObject({ state: "unimplemented", liveClientEnabled: false, demoOnly: true });
    expect(status.documents.state).toBe("unimplemented");
    expect(status.errors.map((issue) => issue.variable)).toContain("DATABASE_URL");
    expect(status.errors.map((issue) => issue.message).join(" ")).not.toContain("configured-in-secret-store-placeholder");
  });

  it("reports missing production configuration without exposing values", () => {
    const status = getRuntimeConfigStatus({ NODE_ENV: "production", TELOS_RUNTIME_MODE: "production", APP_BASE_URL: "http://insecure.example.invalid", AUTH_PROVIDER: "demo" });
    expect(status.valid).toBe(false);
    expect(status.errors.map((issue) => issue.variable)).toEqual(expect.arrayContaining(["APP_BASE_URL", "AUTH_PROVIDER", "DATABASE_URL"]));
    expect(JSON.stringify(status)).not.toContain("insecure.example.invalid");
  });

  it("fails closed for invalid modes in production-marked environments", () => {
    expect(getRuntimeMode({ TELOS_RUNTIME_MODE: "staging", APP_ENV: "production", NODE_ENV: "development" })).toBe("production");
    expect(getRuntimeMode({ TELOS_RUNTIME_MODE: "staging", NODE_ENV: "production" })).toBe("production");
    expect(getRuntimeMode({ TELOS_RUNTIME_MODE: "demo", NODE_ENV: "production" })).toBe("demo");
  });

  it("reports configured providers as feature-disabled when live providers are off", () => {
    const status = getRuntimeConfigStatus({
      TELOS_ENABLE_LIVE_PROVIDERS: "false",
      ONET_API_KEY: "configured-value",
      ONET_API_URL: "https://onet.example.invalid/skills",
    });

    expect(status.providers.find((provider) => provider.name === "O*NET")).toMatchObject({ state: "disabled", dataMode: "demo" });
  });
});

describe("safe operational diagnostics", () => {
  it("redacts nested secret-like values and secret-bearing text", () => {
    const output = redactSecrets({ STRIPE_SECRET_KEY: "stripe-secret", nested: { SCHEDULING_API_KEY: "schedule-secret", authorization: "Bearer placeholder-token" }, DATABASE_URL: "postgresql://db-secret@db.example.invalid/telos", message: "request failed token=placeholder-token" });
    expect(output).toEqual({ STRIPE_SECRET_KEY: "[redacted]", nested: { SCHEDULING_API_KEY: "[redacted]", authorization: "[redacted]" }, DATABASE_URL: "[redacted]", message: "request failed token=[redacted]" });
    expect(JSON.stringify(output)).not.toContain("placeholder");
    expect(safeErrorMessage(new Error("password=placeholder-password"))).toBe("password=[redacted]");
  });

  it("redacts prefixed secret assignments in operational logs", () => {
    const output = vi.spyOn(console, "info").mockImplementation(() => undefined);

    logOperationalEvent("info", "provider configuration", { detail: "STRIPE_SECRET_KEY=\"stripe secret & value; suffix\" SCHEDULING_API_KEY=schedule-secret&suffix;more PRIVATE_KEY=private-secret&suffix CONNECTION_STRING=connection-secret;tail" });

    expect(output.mock.calls[0]?.[0]).not.toContain("stripe-secret");
    expect(output.mock.calls[0]?.[0]).not.toContain("schedule-secret");
    expect(output.mock.calls[0]?.[0]).not.toContain("private-secret");
    expect(output.mock.calls[0]?.[0]).not.toContain("connection-secret");
    expect(output.mock.calls[0]?.[0]).not.toContain("suffix");
    output.mockRestore();
  });
});
