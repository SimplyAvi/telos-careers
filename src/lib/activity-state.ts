import type { ApplicationEvent } from "@/types/domain";

/** Collapses append-only transitions into the current state of each operation. */
export function latestActivityStates(events: ApplicationEvent[]): ApplicationEvent[] {
  return [...new Map(events.map((event) => [event.operationId, event])).values()];
}
