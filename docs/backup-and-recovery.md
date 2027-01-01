# Database and private-file backups

Makazi Go connects to a MySQL-compatible database using the `MYSQL_*` settings in `server/db.js`. The application repository does not create database snapshots or restore them automatically. Configure backups with the database and storage providers used by the deployment.

## Recommended baseline

- Enable managed daily database snapshots and point-in-time recovery when the provider supports it. A starting retention policy is 30 days of snapshots and at least 7 days of point-in-time recovery; choose final retention based on cost, legal requirements, and the business recovery target.
- Keep an encrypted backup copy in a separate account or region. Use a dedicated backup identity with only the permissions required to create and copy backups. Do not reuse the app's database credentials.
- Back up private uploaded files separately from MySQL. Check the provider's bucket/object versioning and recovery features; identity documents must remain private in both live and backup storage.
- Alert an operator when a scheduled backup fails, expires, or stops arriving. Avoid putting backup contents, database credentials, encryption keys, or document URLs in logs.

## Restore drill

1. Restore the database snapshot to an isolated staging database, not over production.
2. Restore the corresponding private-file backup to an isolated private bucket or path.
3. Use staging-only environment settings and verify database connectivity, schema migrations, representative user/listing/booking records, and access to a private-file test object.
4. Run the app's tests and a staging smoke test for sign-in, listing reads, booking status, and payment history. Never use live payment credentials for a restore drill.
5. Record the restore duration, data timestamp, and any missing files; fix the process and repeat until the agreed recovery targets are met.

Perform a restore drill at least quarterly and after changing database or storage providers. Document who is authorized to restore and who approves a production cutover. A successful snapshot alone is not proof that the service can be recovered.

## Before a production cutover

- Confirm the restored database and files belong to the same recovery point.
- Check that migrations are in a known state before starting the API.
- Keep the previous database and backup immutable until the restored service is verified.
- Change production `MYSQL_*` or storage settings only through the deployment secret manager; do not commit credentials or paste them into support tickets.
