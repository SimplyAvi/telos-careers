import type { AccessAuditRecord } from "@/types/domain";

const time = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });

export function AuditLogView({ records, integrity, limit }: { records: AccessAuditRecord[]; integrity: { valid: boolean; checked: number }; limit: number }) {
  const recent = [...records].sort((a, b) => b.sequence - a.sequence).slice(0, limit);
  const denied = records.filter((record) => record.decision === "deny").length;
  return (
    <>
      <section className="card introCard">
        <p className="eyebrow">Access audit log</p>
        <h3>Who reached what</h3>
        <p>Every allow and deny is recorded with who, which role, what and when. Each entry is chained to the one before it, so any edit or deletion breaks the chain. This view is read only.</p>
        <div className="metricStrip">
          <div><strong>{integrity.valid ? "Verified" : "Broken"}</strong><span>chain integrity, {integrity.checked} records</span></div>
          <div><strong>{denied}</strong><span>denied requests</span></div>
        </div>
      </section>
      <section className="card">
        {recent.length === 0 ? <div className="emptyState"><strong>No access recorded yet</strong><span>Entries appear here as people sign in and use the app.</span></div> : (
          <table className="auditTable">
            <thead><tr><th>Time (UTC)</th><th>Result</th><th>Role</th><th>Permission</th><th>Route</th><th>Why</th></tr></thead>
            <tbody>{recent.map((record) => <tr key={record.id}><td>{time.format(new Date(record.occurredAt))}</td><td><span className={`statusBadge ${record.decision === "allow" ? "success" : "warning"}`}>{record.decision === "allow" ? "Allowed" : "Denied"}</span></td><td>{record.actorRole ?? "Signed out"}{record.organizationRole ? ` ${record.organizationRole}` : ""}</td><td><code>{record.permission}</code></td><td><code>{record.method} {record.path}</code></td><td>{record.reason}</td></tr>)}</tbody>
          </table>
        )}
      </section>
    </>
  );
}
