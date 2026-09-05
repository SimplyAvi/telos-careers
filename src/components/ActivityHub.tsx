"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { getDemoAuthHeaders } from "@/lib/demo-auth-client";
import { latestActivityStates } from "@/lib/activity-state";
import type { ApplicationEvent } from "@/types/domain";

type ActivityFilter = "all" | "recent" | "warnings" | "failures" | "in-progress";

const filterOptions: Array<{ value: ActivityFilter; label: string }> = [
  { value: "all", label: "All" },
  { value: "recent", label: "Recent" },
  { value: "warnings", label: "Warnings" },
  { value: "failures", label: "Failures" },
  { value: "in-progress", label: "In progress" },
];

function formatWhen(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return "Time unavailable";
  return new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function statusLabel(status: ApplicationEvent["status"]): string {
  return status === "started" ? "Started" : status === "waiting" ? "Waiting" : status.charAt(0).toUpperCase() + status.slice(1);
}

function mergeEvents(events: ApplicationEvent[]): ApplicationEvent[] {
  return [...new Map(events.map((event) => [event.id, event])).values()].sort((left, right) => right.occurredAt.localeCompare(left.occurredAt));
}

export function ActivityHub({ initialEvents, dataMode, persistence }: { initialEvents: ApplicationEvent[]; dataMode: string; persistence: string }) {
  const [events, setEvents] = useState(initialEvents);
  const [filter, setFilter] = useState<ActivityFilter>("all");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setEvents(initialEvents), [initialEvents]);

  const refresh = useCallback(async (nextFilter: ActivityFilter = filter) => {
    setLoading(true);
    try {
      const response = await fetch(`/api/activity?filter=${nextFilter}`, { headers: { ...getDemoAuthHeaders(), accept: "application/json" }, cache: "no-store" });
      const body = await response.json() as { events?: ApplicationEvent[]; error?: string };
      if (!response.ok) throw new Error(body.error ?? "Activity could not be loaded.");
      setEvents(mergeEvents(body.events ?? []));
      setError(null);
    } catch (refreshError) {
      setError(refreshError instanceof Error ? refreshError.message : "Activity could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    const timer = window.setInterval(() => { void refresh(filter); }, 12000);
    return () => window.clearInterval(timer);
  }, [filter, refresh]);

  const visibleEvents = useMemo(() => {
    if (filter === "warnings") return events.filter((event) => event.status === "warning" || event.status === "blocked");
    if (filter === "failures") return events.filter((event) => event.status === "failed" || event.status === "blocked");
    if (filter === "in-progress") return latestActivityStates(events).filter((event) => event.status === "started" || event.status === "waiting");
    if (filter === "recent") return events.filter((event) => Date.parse(event.occurredAt) >= Date.now() - 24 * 60 * 60 * 1000);
    return events;
  }, [events, filter]);

  const currentStates = useMemo(() => latestActivityStates(events), [events]);

  function chooseFilter(nextFilter: ActivityFilter) {
    setFilter(nextFilter);
    void refresh(nextFilter);
  }

  return (
    <section className="activityHub card" aria-labelledby="activity-hub-title">
      <div className="dashboardHeading">
        <div>
          <p className="eyebrow">Activity and notifications</p>
          <h2 id="activity-hub-title">Know what Telos is doing</h2>
          <p>Recent workflow updates stay here while resume analysis, provider searches, consent, payments, and documents move forward.</p>
        </div>
        <span className={`dataBadge ${dataMode === "live" ? "" : "dataBadgeWarm"}`}>{dataMode === "live" ? "Live activity" : "Demo activity"}</span>
      </div>
      <div className="activitySummary" aria-label="Activity summary">
        <div><strong>{currentStates.filter((event) => event.status === "started" || event.status === "waiting").length}</strong><span>in progress</span></div>
        <div><strong>{currentStates.filter((event) => event.status === "warning" || event.status === "blocked" || event.status === "failed").length}</strong><span>need attention</span></div>
        <div><strong>{currentStates.filter((event) => event.status === "success").length}</strong><span>completed</span></div>
      </div>
      <div className="activityFilters" role="toolbar" aria-label="Filter activity">
        {filterOptions.map((option) => <button key={option.value} type="button" className={`activityFilter ${filter === option.value ? "selected" : ""}`} aria-pressed={filter === option.value} onClick={() => chooseFilter(option.value)}>{option.label}</button>)}
      </div>
      {loading && events.length === 0 ? <p className="dashboardLoading" role="status">Loading recent activity...</p> : null}
      {error ? <div className="formAlert error" role="alert">{error} <button className="inlineButton" type="button" onClick={() => void refresh()}>Try again</button></div> : null}
      {!loading && !error && visibleEvents.length === 0 ? <div className="activityEmpty" role="status"><strong>{filter === "all" ? "No activity yet" : `No ${filter.replace("-", " ")} updates`}</strong><span>When an operation starts, waits, succeeds, or needs attention, its next step will appear here.</span></div> : null}
      {visibleEvents.length > 0 ? <ol className="activityList" aria-live="polite">
        {visibleEvents.map((event) => <li key={event.id} className={`activityItem activity-${event.status}`}>
          <span className="activityMarker" aria-hidden="true" />
          <div className="activityItemBody">
            <div className="activityItemHeader"><div><span className={`activityStatus activityStatus-${event.status}`}>{statusLabel(event.status)}</span><h3>{event.title}</h3></div><time dateTime={event.occurredAt}>{formatWhen(event.occurredAt)}</time></div>
            <p>{event.message}</p>
            <div className="activityNext"><span>Next step</span><strong>{event.nextAction}</strong>{event.retryable ? <small>Retry is available.</small> : null}</div>
          </div>
        </li>)}
      </ol> : null}
      <p className="activityFootnote">{persistence.includes("in-memory") ? "Demo activity is stored in memory for this session only." : "Activity is unavailable until durable persistence is configured."}</p>
    </section>
  );
}
