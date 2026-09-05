type Environment = Readonly<Record<string, string | undefined>>;

export type RuntimeMode = "demo" | "production";

export function getRuntimeMode(environment: Environment = process.env): RuntimeMode {
  const explicit = (environment.TELOS_RUNTIME_MODE?.trim() || environment.APP_ENV?.trim())?.toLowerCase();
  if (explicit === "production" || explicit === "prod") return "production";
  if (explicit === "demo" || explicit === "development" || explicit === "dev" || explicit === "test") return "demo";
  return environment.NODE_ENV?.trim().toLowerCase() === "production" ? "production" : "demo";
}
