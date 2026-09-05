type Environment = Readonly<Record<string, string | undefined>>;

export type RuntimeMode = "demo" | "production";

export function getRuntimeMode(environment: Environment = process.env): RuntimeMode {
  const explicitRuntime = environment.TELOS_RUNTIME_MODE?.trim().toLowerCase();
  const explicitApp = environment.APP_ENV?.trim().toLowerCase();
  const explicit = explicitRuntime || explicitApp;
  if (explicit === "production" || explicit === "prod") return "production";
  if (explicit === "demo" || explicit === "development" || explicit === "dev" || explicit === "test") return "demo";
  if (explicit && (explicitApp === "production" || explicitApp === "prod" || environment.NODE_ENV?.trim().toLowerCase() === "production")) return "production";
  return environment.NODE_ENV?.trim().toLowerCase() === "production" ? "production" : "demo";
}
