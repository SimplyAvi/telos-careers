import { createDemoRepositories } from "@/data/seed";
import type { DemoRepositories } from "@/lib/repositories";

let demoRepositories: DemoRepositories | undefined;

/**
 * Process-scoped storage for local API demos. It is intentionally replaceable
 * by a PostgreSQL-backed repository without changing route contracts.
 */
export function getDemoRepositories(): DemoRepositories {
  demoRepositories ??= createDemoRepositories();
  return demoRepositories;
}

export function resetDemoRepositories(): DemoRepositories {
  demoRepositories = createDemoRepositories();
  return demoRepositories;
}
