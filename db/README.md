# Persistence setup

The checked-in migrations at `db/migrations/001_initial.sql` and
`db/migrations/002_phase10_finance_documents.sql` are the persistence
contract for a future PostgreSQL 15+ deployment with PostGIS 3+. They use text
IDs to preserve the stable demo IDs and `geography(Point, 4326)` for radius
queries on resources and events. JSONB is used for small bounded arrays and
provider payloads that will eventually be normalized or versioned as usage
grows.

Phase 4 adds typed environment configuration, migration discovery/checksum validation, and a no-network dry-run adapter, but deliberately does not include a database driver or connection string. Phase 10 adds persistence contracts for demo payment records and workflow documents; the application still fails closed when `DATABASE_URL` is configured because no PostgreSQL repository adapter exists.
`src/lib/repositories.ts` defines the storage seam and
`src/lib/demo-store.ts` provides a process-scoped in-memory implementation for
local API behavior. A PostgreSQL adapter should implement the same repository
interfaces, map `createdAt` and `updatedAt` to the migration timestamps, and
keep consent and provenance fields intact.

For local development, leave both variables unset and use the default demo mode. For a database-backed environment, configure `DATABASE_URL` through runtime environment or deployment secret storage only. Configure `TELOS_TEST_DATABASE_URL` the same way for an isolated optional migration-validation database. Never put either variable, API keys, passwords, or connection strings in committed `.env` files or diagnostics.

`GET /api/database/status` reports the selected mode, whether live validation is configured, migration count, checksums, and dry-run readiness. It never returns a full connection string. A configured URL currently selects an explicit Postgres placeholder whose reads and writes fail closed; it does not claim that persistence is live.

The live follow-up is to extend the migration for the remaining Phase 7 records and consent reason, add a PostgreSQL adapter implementing the `MigrationAdapter` and repository interfaces, apply migrations transactionally, and run the optional test against PostgreSQL 15+ with PostGIS 3+ before switching application writes away from the demo repositories. Payment records must be reconciled from a real provider, and documents must use counsel-approved templates and signing flows before production use.

The migration has no npm runtime dependency. PostGIS deployment terms and any
future database client license must be reviewed before production adoption.
