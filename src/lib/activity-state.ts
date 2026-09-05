import type { ApplicationEvent } from "@/types/domain";

/** Collapses append-only transitions into the current state of each operation. */
export function latestActivityStates(events: ApplicationEvent[]): ApplicationEvent[] {
  const latest = new Map<string, ApplicationEvent>();
  for (const event of events) {
    const current = latest.get(event.operationId);
    if (!current || event.occurredAt > current.occurredAt) latest.set(event.operationId, event);
  }
  return [...latest.values()].sort((left, right) => right.occurredAt.localeCompare(left.occurredAt));
}
