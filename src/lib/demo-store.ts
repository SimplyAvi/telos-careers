import { createDemoRepositories } from "@/data/seed";
import type { DemoRepositories } from "@/lib/repositories";

const demoRepositoriesKey = Symbol.for("telos-careers.demo-repositories");
const globalStore = globalThis as typeof globalThis & { [demoRepositoriesKey]?: DemoRepositories };

/**
 * Process-scoped storage for local API demos. It is intentionally replaceable
 * by a PostgreSQL-backed repository without changing route contracts.
 */
export function getDemoRepositories(): DemoRepositories {
  const existing = globalStore[demoRepositoriesKey] as Partial<DemoRepositories> | undefined;
  if (!existing?.authUsers || !existing.organizations || !existing.organizationInvitations || !existing.verificationRequests) globalStore[demoRepositoriesKey] = createDemoRepositories();
  return globalStore[demoRepositoriesKey]!;
}

export function resetDemoRepositories(): DemoRepositories {
  globalStore[demoRepositoriesKey] = createDemoRepositories();
  return globalStore[demoRepositoriesKey];
}
