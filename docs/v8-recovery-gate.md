# V8 stabilization recovery gate

Do not migrate or delete production data until a verified database backup, independent Storage backup, and isolated restore test exist. Do not publish backups, credentials, object paths, or student records in GitHub.

## Evidence required (retain privately)

- Database backup timestamp, scope, integrity checksum where downloadable, and PostgreSQL version.
- Storage backup for all affected buckets, with object counts, sizes and checksums verified against the same snapshot window.
- Restore into a fresh isolated environment with outbound integrations, scheduled jobs and webhooks disabled before execution. Never restore over production for testing.
- Compare table counts and constraints, role grants, RLS policies, and Storage object integrity; test authentication and role boundaries using synthetic accounts.
- Record restore duration, discrepancies, and reviewer decision. Missing evidence means the gate remains closed.

## Migration and teacher test gaps

The current migration smoke test starts from schema.sql and selects only a subset of migrations. Establish the baseline and chronological dependencies before expanding it; do not assume every historical migration can be replayed over the latest schema. Reproduce allowed_file_types failures in an isolated fixture and derive its type/default from the actual failing SQL and application contract before changing any schema.

Teacher browser navigation is not evidence of successful writes. Verify persisted writes and rejected unauthorized operations. Score entry and attendance now have synthetic browser coverage; assignment grading and cross-class authorization denial remain open.

## Current evidence (2026-12-25)

### CI and teacher workflow

- Run [50746730863](https://github.com/gptyar-web/system/actions/runs/50746730863), attempt 2, completed successfully on 2026-12-21. It checked the then-current `main` commit `9bc2d632c9a9381831506dbe142c9afbec951152`: browser job passed 56 checks; the test job's `npm run check` and `npm test` steps passed.
- The old run's `npm ci` output reported one high-severity vulnerability. Do not treat that old result as the current dependency state.
- On `v8/00-stabilization`, merge commit `1251aec4f543439096ed9927ae0c9305df897496` passed post-merge validation: [run 51807038706](https://github.com/gptyar-web/system/actions/runs/51807038706). Its logs report 72 browser checks, 63 database-security checks, 77 UI integration checks, and 32 PostgreSQL/PGlite schema-isolation checks.
- The separate [dependency audit run 51807033262](https://github.com/gptyar-web/system/actions/runs/51807033262) passed with `npm audit --audit-level=low` reporting zero vulnerabilities.
- The stabilization lockfile changes transitive versions: `entities` 8.1.0 → 9.0.0, `parse5` 8.0.1 → 8.1.1, and `undici` 8.11.2 → 8.14.1. Public advisory data identifies `parse5` before 8.1.1 as affected by [CVE-2026-133245](https://github.com/advisories/GHSA-wp8c-jm64-5g84); `undici` 8.x before 8.12.2 is affected by multiple advisories, including [GHSA-4w7w-5xrc-9h26](https://github.com/advisories/GHSA-4w7w-5xrc-9h26). The current stabilization audit is clean.

The teacher browser suite exercises 11 teacher routes and performs actual synthetic attendance and score writes, checking the displayed localized digits, the 17.50 summary, save confirmation, and persisted database values. Assignment grading and cross-class denial still require dedicated write/authorization tests.

### Upload field diagnostic

The exact `allowed_file_types` identifier was not found in the repository code search, public database columns/routines/views, or the last 24 hours of project logs. The assignment Storage bucket exposes the Supabase field `allowed_mime_types`, currently unset; this is not evidence that the reported error is caused by that bucket. Do not rename fields or alter MIME policy without a reproducible request, response body, and request/log correlation ID.

### Schema isolation prerequisite

The production database still has no `school` schema; the school tables remain in `public`. The active `school-unified-admin` and `school-unified-security` Edge Functions currently select `public` in their database-schema helper. A future school-schema PR must update and test these clients, grants, RLS, and Data API exposure together. Do not deploy the change to production until the backup/restore gate is complete.

### Backup status

Database backup evidence, independent Storage-object backup evidence, and an isolated restore test remain **NOT VERIFIED**. This runbook and the successful CI runs are not substitutes for those artifacts. No production database, Storage, or Edge Function configuration was changed in this execution.

## References

- https://supabase.com/docs/guides/platform/backups
- https://supabase.com/docs/guides/platform/clone-project
- https://supabase.com/docs/guides/local-development/restoring-downloaded-backup


## Latest validation (2026-12-25, 17:30 UTC)

- The requested CI run [50746730863](https://github.com/gptyar-web/system/actions/runs/50746730863), attempt 2, was rechecked directly: browser and tests jobs both succeeded; browser reported 56 checks. The historical `npm ci` output on the then-current main commit reported one high-severity advisory, so this result is not evidence of a clean dependency audit.
- The locale-stable teacher score assertion was validated by [run 51814845812](https://github.com/gptyar-web/system/actions/runs/51814845812): browser and tests jobs succeeded. The separate [audit run 51814845816](https://github.com/gptyar-web/system/actions/runs/51814845816) also succeeded, including `npm audit --audit-level=low`, check, unit tests, and browser tests.
- PR [#23](https://github.com/gptyar-web/system/pull/23) was merged into `v8/00-stabilization` at commit `342900c1276629f116a516ab6a911da4e225164b`. It changes only the browser-test assertion to normalize Persian and Arabic-Indic digits; no application code or data path changed.
- New post-merge validation [run 51822081659](https://github.com/gptyar-web/system/actions/runs/51822081659) and dependency audit [run 51822081613](https://github.com/gptyar-web/system/actions/runs/51822081613) were still in progress when checked. Do not treat them as successful until completed.
- Database backup, separate Storage-object backup, and isolated restore remain **NOT VERIFIED**. This documentation update does not satisfy the recovery gate.


## Supabase backup capability and Storage inventory (2026-12-25)

- The connected Supabase organization reports the **Free** plan. Supabase's current backup documentation states that automatic daily database backups are provided for Pro, Team, and Enterprise projects; Free projects must create and retain manual exports. See [Supabase Database Backups](https://supabase.com/docs/guides/platform/backups) and [Free plan backup FAQ](https://supabase.com/kb/faqs/platform/free-plan-backups).
- A read-only Storage inventory found 11 buckets, with 13 objects across 4 non-empty buckets. No object paths, object names, file contents, or personal records were retrieved or written to GitHub. Database backup alone is insufficient because Storage object bytes are separate.
- The available Supabase connector in this execution exposes project/database, migration, issue, and Edge Function operations but no Storage-object export or backup-download action. Database backup download/restore is also not available through the connected actions. Therefore neither backup can be claimed complete.
- The organization-level quote for a Supabase development branch is USD 0.01344 per hour. No branch was created because this is a recurring charge and the required explicit cost approval has not been provided.
- The recovery gate remains **CLOSED**. Do not start schema migration or production data movement until protected manual database and Storage exports are restored and verified in an isolated environment.
