import { createHash } from "node:crypto";
import type { AccessAuditRecord } from "@/types/domain";
import type { DemoRepositories } from "@/lib/repositories";

export const GENESIS_HASH = "0".repeat(64);

type AuditInput = Omit<AccessAuditRecord, "id" | "sequence" | "occurredAt" | "previousHash" | "hash">;

function digest(record: Omit<AccessAuditRecord, "hash">): string {
  const ordered = Object.keys(record).sort().map((key) => [key, (record as unknown as Record<string, unknown>)[key]]);
  return createHash("sha256").update(JSON.stringify(ordered)).digest("hex");
}

function chain(repositories: DemoRepositories): AccessAuditRecord[] {
  return repositories.accessAudit.list().sort((a, b) => a.sequence - b.sequence);
}

/** Appends one decision. Each record commits to its predecessor, so an edit or deletion breaks verification. */
export function recordAccessDecision(repositories: DemoRepositories, input: AuditInput): AccessAuditRecord {
  const append = () => {
    const last = repositories.accessAudit.last?.() ?? chain(repositories).at(-1);
    const sequence = (last?.sequence ?? 0) + 1;
    const unsigned: Omit<AccessAuditRecord, "hash"> = {
      ...input,
      id: `audit-${String(sequence).padStart(8, "0")}`,
      sequence,
      occurredAt: new Date().toISOString(),
      previousHash: last?.hash ?? GENESIS_HASH,
    };
    return repositories.accessAudit.save({ ...unsigned, hash: digest(unsigned) });
  };
  return repositories.withTransaction ? repositories.withTransaction(append) : append();
}

export function listAccessAudit(repositories: DemoRepositories): AccessAuditRecord[] {
  return chain(repositories);
}

export function verifyAccessAudit(repositories: DemoRepositories): { valid: boolean; checked: number; firstInvalidSequence?: number } {
  const records = chain(repositories);
  let previous = GENESIS_HASH;
  for (const [index, record] of records.entries()) {
    const { hash, ...rest } = record;
    if (record.sequence !== index + 1 || record.previousHash !== previous || hash !== digest(rest)) return { valid: false, checked: records.length, firstInvalidSequence: record.sequence };
    previous = hash;
  }
  return { valid: true, checked: records.length };
}
