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

Teacher browser navigation is not evidence of successful writes. Add synthetic tests for score entry, attendance, assignment grading, and cross-class authorization denial; verify persisted results and rejected unauthorized operations.

## References

- https://supabase.com/docs/guides/platform/backups
- https://supabase.com/docs/guides/platform/clone-project
- https://supabase.com/docs/guides/local-development/restoring-downloaded-backup
