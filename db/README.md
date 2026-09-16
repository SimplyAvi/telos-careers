# Persistence setup

The checked-in migrations in `db/migrations/` are the persistence contract for
a PostgreSQL 15+ deployment with PostGIS 3+. They use text
IDs to preserve the stable demo IDs and `geography(Point, 4326)` for radius
queries on resources and events. JSONB is used for small bounded arrays and
provider payloads that will eventually be normalized or versioned as usage
grows.

Phase 4 adds typed environment configuration, migration discovery/checksum validation, and a no-network dry-run adapter. Phase 10 adds persistence contracts for demo payment records and workflow documents.
`src/lib/repositories.ts` defines the storage seam and
`src/lib/demo-store.ts` provides a process-scoped in-memory implementation for
local API behavior. The partial PostgreSQL adapter implements the supported
repository interfaces, maps `createdAt` and `updatedAt` to the migration
timestamps, and keeps consent and provenance fields intact.

Phase 17 adds a partial live PostgreSQL repository slice for provider-neutral
accounts, auth accounts, durable session records, organizations, memberships,
invitations, verification requests, auth events, candidate profiles, résumé
records, résumé versions, résumé skill evidence, and the narrow employer,
recruiter, agency, job-order, and job-posting records needed by onboarding and
candidate résumé workflows. It preserves the existing synchronous repository
contract through a direct SQL adapter. Live mode activates only for a valid
`DATABASE_URL` and an available `psql` client in the runtime. If either is
missing or invalid, configured database mode returns an explicit unavailable
state and never reads or writes demo records.

The résumé slice persists reviewed résumé text, structured skills, version
history, and candidate-reviewed skill evidence. It does not store original
binary uploads, PDF/DOCX files, object-storage references, or raw provider
artifacts. Those remain future work behind an approved extraction and storage
design.

For local development, leave both variables unset and use the default demo mode. For a database-backed environment, configure `DATABASE_URL` through runtime environment or deployment secret storage only. Configure `TELOS_TEST_DATABASE_URL` the same way for an isolated optional migration-validation database. Never put either variable, API keys, passwords, or connection strings in committed `.env` files or diagnostics.

`GET /api/database/status` reports the selected mode, whether live validation is configured, migration count, checksums, dry-run readiness, and the partial live adapter state. It never returns a full connection string. `TELOS_TEST_DATABASE_URL` is reserved for optional migration validation and is not used for application persistence.

The live follow-up is to add a transactional PostgreSQL `MigrationAdapter`, secure auth-provider session transport, email delivery for verification and invitations, and repository coverage for the remaining workflow tables before switching every application surface to live data. Payment records must be reconciled from a real provider, and documents must use counsel-approved templates and signing flows before production use.

The partial live adapter has no npm database-driver dependency, but the runtime
must provide the `psql` PostgreSQL client. PostGIS deployment terms and any
future database client license must be reviewed before production adoption.
