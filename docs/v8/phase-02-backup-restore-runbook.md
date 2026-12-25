# V8 Phase 2 — Backup and Restore Runbook

Status: **NOT VERIFIED — do not start schema migration**

This runbook defines the evidence required before any production schema move, data rewrite, or destructive operation. It is documentation only; it does not create, download, restore, or modify a backup.

## Safety invariants

- Never run a restore against the source/production project as a test.
- Never move, drop, truncate, or rewrite production tables until a recoverable database backup **and** a separate Storage-object backup have both been restored and verified in an isolated target.
- Do not commit database dumps, Storage objects, credentials, access tokens, connection strings, service-role keys, or personal/student data to this repository.
- Supabase database backups contain Storage metadata, not the bytes of Storage objects. Back up and verify the object bytes separately.
- A Supabase development branch is not a substitute for a production-data restore test; production data is not copied into a development branch.
- Keep the source project and every unrelated application/schema unchanged during this phase.

## Required evidence

Record evidence in an access-controlled operational system, not in this public repository:

1. Source project reference and PostgreSQL version.
2. Backup type, creation timestamp, retention/expiry, and the exact restore point selected.
3. Successful logical or platform backup of the database, including schema, data, and required role/grant information.
4. Separate export of every in-scope Storage bucket, including object paths, byte sizes, content types, and SHA-256 checksums.
5. Inventory of extensions, publications, Auth settings, Edge Functions, bucket settings, and other project configuration that must be recreated or checked after restore.
6. Isolated restore target reference and restore logs. The target must not be the source project.
7. Comparison results: schema objects, table row counts, selected known records, sequence values, Storage object counts, object checksums, and application smoke tests.
8. Operator, timestamp, and reviewer for each evidence item.

## Logical database backup (operator procedure)

Use a protected shell and a connection string supplied through an ephemeral environment variable. Never paste the connection string into a command history, issue, pull request, or log.

Example with the Supabase CLI (confirm the installed CLI version and current flags first):

```sh
umask 077
supabase db dump --remote="$DATABASE_URL" -f roles.sql --role-only
supabase db dump --remote="$DATABASE_URL" -f schema.sql
supabase db dump --remote="$DATABASE_URL" -f data.sql --use-copy --data-only \
  -x "storage.buckets_vectors" -x "storage.vector_indexes"
chmod 600 roles.sql schema.sql data.sql
```

Store the resulting files in encrypted, access-controlled backup storage outside Git. Generate and retain checksums in the operational evidence store.

## Storage backup (separate from database backup)

- Inventory all buckets and their privacy, size limits, MIME restrictions, and object counts.
- Export object bytes and metadata separately using the supported Supabase Storage export workflow for the installed CLI version or the Dashboard.
- Preserve object paths, content types, cache metadata, and relevant custom metadata.
- Generate SHA-256 checksums for exported objects and verify them after restore.
- Do not change bucket privacy, MIME restrictions, or RLS policies as part of the backup exercise.

## Isolated restore and verification

Restore only into a dedicated isolated project/database with compatible PostgreSQL and required extensions. Follow the current Supabase restore guide for the selected backup format. Recreate or verify Auth settings, Edge Functions, Storage buckets and objects, Realtime publications, secrets, and project-level settings separately where the restore mechanism does not include them.

The restore is accepted only when all of the following are true:

- Restore command completed and database is reachable.
- Expected schemas, tables, functions, triggers, policies, grants, indexes, and constraints exist.
- Recorded table counts and selected known records match the backup manifest.
- Storage object counts, paths, sizes, content types, and SHA-256 checksums match.
- Required extensions and Realtime publications are present.
- Auth login and role-isolation smoke tests pass using test identities only.
- Edge Function smoke tests pass without production credentials or production data.
- No unexpected writes or requests reach the source project.

## Release gate

The phase remains blocked until the evidence above is complete and independently reviewed. A successful `npm audit`, CI run, or Supabase project health status is **not** proof of a recoverable backup.

After the gate passes, schema isolation must be proposed in a separate migration PR and tested against the isolated restored target before any production rollout. Production restore, migration, deletion, or publication still requires explicit authorization.

## Current execution record

- Repository branch: `v8/02-backup-restore-runbook`
- Scope: documentation only
- Database backup: **not verified in this run**
- Storage-object backup: **not verified in this run**
- Isolated restore: **not performed**
- Production data or configuration changed: **no**

 
## Latest CI evidence (2026-12-25)

- Requested CI run [50746730863](https://github.com/gptyar-web/system/actions/runs/50746730863), attempt 2: browser and tests jobs succeeded; browser reported 56 checks. The historical `npm ci` output reported one high-severity vulnerability on the old main commit.
- The locale-stable browser-test fix in [PR #23](https://github.com/gptyar-web/system/pull/23) passed [validation run 51814845812](https://github.com/gptyar-web/system/actions/runs/51814845812) and [dependency audit 51814845816](https://github.com/gptyar-web/system/actions/runs/51814845816); both completed successfully. PR #23 was merged at `342900c1276629f116a516ab6a911da4e225164b`.
- Post-merge validation [51822081659](https://github.com/gptyar-web/system/actions/runs/51822081659) and audit [51822081613](https://github.com/gptyar-web/system/actions/runs/51822081613) were in progress at the time of this update.
- Backup export, Storage object export, and isolated restore have not been performed or verified.


## Supabase backup capability and Storage inventory (2026-12-25)

- The connected Supabase organization reports the **Free** plan. Supabase's current backup documentation states that automatic daily database backups are provided for Pro, Team, and Enterprise projects; Free projects must create and retain manual exports. See [Supabase Database Backups](https://supabase.com/docs/guides/platform/backups) and [Free plan backup FAQ](https://supabase.com/kb/faqs/platform/free-plan-backups).
- A read-only Storage inventory found 11 buckets, with 13 objects across 4 non-empty buckets. No object paths, object names, file contents, or personal records were retrieved or written to GitHub. Database backup alone is insufficient because Storage object bytes are separate.
- The available Supabase connector in this execution exposes project/database, migration, issue, and Edge Function operations but no Storage-object export or backup-download action. Database backup download/restore is also not available through the connected actions. Therefore neither backup can be claimed complete.
- The organization-level quote for a Supabase development branch is USD 0.01344 per hour. No branch was created because this is a recurring charge and the required explicit cost approval has not been provided.
- The recovery gate remains **CLOSED**. Do not start schema migration or production data movement until protected manual database and Storage exports are restored and verified in an isolated environment.

## Latest stabilization evidence (2026-12-25, 19:26 UTC)

- Stabilization branch: `v8/00-stabilization`, verified head `76f693a108d43b67a77c8737fb727bd5ba87b432`.
- [PR #24](https://github.com/gptyar-web/system/pull/24) added synthetic browser coverage for teacher assignment grading and cross-class denial; it was merged into the stabilization branch.
- [PR #25](https://github.com/gptyar-web/system/pull/25) fixed the asynchronous teacher grading refresh race and was merged into the stabilization branch at `76f693a108d43b67a77c8737fb727bd5ba87b432`.
- Post-merge [validation run 51830725476](https://github.com/gptyar-web/system/actions/runs/51830725476) completed successfully. The browser job reported **75 checks passed and no JavaScript errors**.
- Post-merge [validation run 51830719535](https://github.com/gptyar-web/system/actions/runs/51830719535) and [dependency audit run 51830719551](https://github.com/gptyar-web/system/actions/runs/51830719551) both completed successfully. The audit job ran `npm audit --audit-level=low` and reported zero vulnerabilities.
- The teacher browser suite uses synthetic fixtures and a local PostgreSQL/PGlite adapter. It verifies persisted attendance and score writes, assignment status/score/feedback/reviewer identity, and rejection of a second teacher attempting to grade another class's submission. It does **not** write to production.
- The requested historical [CI run 50746730863](https://github.com/gptyar-web/system/actions/runs/50746730863), attempt 2, remains successful with 56 browser checks. Its old `npm ci` vulnerability finding applies to the old `main` commit, not the audited stabilization lockfile.
- The stabilization PR [#19](https://github.com/gptyar-web/system/pull/19) remains Draft and targets `main`; `main` has not received the stabilization changes.
- Database export, independent Storage-object export, and isolated restore remain **NOT VERIFIED**. The recovery gate remains closed; no schema migration or production data movement is authorized by this evidence.

## Supabase CLI v3 backup-scope caveat (verified 2026-12-25)

The standard `supabase db dump` command is **not a complete project backup** by itself:

- The CLI excludes Supabase-managed schemas, including `auth`, `storage`, and extension-managed schemas. Its default dump is schema-only and does not include data or custom roles; the runbook's separate role/schema/data commands cover only the schemas included by that CLI command.
- Preserve Auth separately. The official Auth migration guidance describes exporting/restoring the `auth` schema (including users and identities) through a full backup or a tested SQL export/import workflow. Keep the export encrypted and outside Git. If the destination uses a different signing key, existing access/refresh tokens become invalid and users must sign in again.
- Preserve Storage separately in three parts: bucket configuration, `storage.objects` metadata, and the actual object bytes. A byte-only archive or a database dump that excludes `storage` is incomplete.
- Restore and compare application schemas/data, Auth users/identities, Storage metadata/object bytes, customizations on managed schemas (including Auth/Storage triggers and RLS policies), extensions, roles/grants, and project configuration as distinct acceptance items.

Official references:
- [Supabase CLI v3 `db dump` reference](https://supabase.com/docs/reference/cli/supabase-config)
- [Backup and Restore using the CLI](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)
- [Migrating Auth Users Between Supabase Projects](https://supabase.com/kb/troubleshooting/migrating-auth-users-between-projects)
- [Downloading Storage Objects](https://supabase.com/docs/guides/storage/management/download-objects)

Do not mark the recovery gate complete until Auth and Storage are independently restored and verified alongside the application database.

