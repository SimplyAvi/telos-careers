# Persistence setup

The checked-in migration at `db/migrations/001_initial.sql` is the persistence
contract for a future PostgreSQL 15+ deployment with PostGIS 3+. It uses text
IDs to preserve the stable demo IDs and `geography(Point, 4326)` for radius
queries on resources and events. JSONB is used for small bounded arrays and
provider payloads that will eventually be normalized or versioned as usage
grows.

The MVP deliberately does not include a database driver or connection string.
`src/lib/repositories.ts` defines the storage seam and
`src/lib/demo-store.ts` provides a process-scoped in-memory implementation for
local API behavior. A PostgreSQL adapter should implement the same repository
interfaces, map `createdAt` and `updatedAt` to the migration timestamps, and
keep consent and provenance fields intact.

For a local database, install PostgreSQL and PostGIS through the operating
system or a separately approved deployment image, then apply the migration
with the organization's migration tooling. Configure credentials through the
runtime secret store only. Never put `DATABASE_URL`, API keys, or passwords in
`.env` files committed to the repository.

The migration has no npm runtime dependency. PostGIS deployment terms and any
future database client license must be reviewed before production adoption.
