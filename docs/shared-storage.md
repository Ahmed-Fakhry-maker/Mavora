# Shared storage

PostgreSQL holds sessions, profiles, carts, saved items, demo orders, reviews, votes, reports, moderation decisions, limit counters and the last good catalog. Firebase holds credentials; [identity and protection](identity-protection.md) describes sign-in, limits and recovery. `scripts/postgres-store.mjs` and `scripts/memory-store.mjs` offer the same operations; `tests/storage-contract.test.mjs` defines them.

## How changes stay safe

- Every change is one transaction. It locks the session, then the identity, then the review, re-reads them, and commits everything or nothing.
- Firebase is always called before a transaction starts.
- Updates never recreate a session, so a signed-out cookie stays signed out. The database stores only a hash of each session ID; form tokens are derived from the ID and not stored.
- Locks wait at most three seconds, then the shopper is asked to try again. A deadlock is retried once. If the connection is lost during a commit, the shopper is told that the change was not confirmed, and nothing is resent.
- Edits passed to `change()` must be synchronous and may run twice, so they must only change the session they are given.

## Settings

| Variable | Use |
| --- | --- |
| `DATABASE_URL` | The shop's connection; use the pooled address on Vercel. TLS is always verified for remote hosts. |
| `DATABASE_URL_UNPOOLED` | Direct connection for migrations, import and backups. Falls back to `DATABASE_URL`. |
| `CRON_SECRET` | At least 16 characters. Vercel sends it with the daily cleanup request. |
| `BACKUP_SECRET` | At least 32 characters. Without it a backup cannot be read, so keep a copy somewhere else. |

Choose a database region next to the functions: AWS `us-east-1` for Vercel `iad1`.

## First rollout

1. Create the database with separate branches for production and previews.
2. Set the Preview `DATABASE_URL`, migrate that branch, deploy a preview and test it.
3. Migrate production from your computer: set `DATABASE_URL_UNPOOLED` and run `npm run db:migrate`. Builds never migrate.
4. Set the production `DATABASE_URL` and `CRON_SECRET`. The running site ignores them until the next deployment.
5. Merge to `main`. The build stops if the database is missing or not migrated, and the old site stays live.
6. Send 100 parallel requests with one cookie and check that all keep their session.

If Neon is connected through Vercel's Storage page, it sets `DATABASE_URL` and `DATABASE_URL_UNPOOLED` itself, for Production as well as Preview, so steps 2 and 4 only need `CRON_SECRET`. In that connection's settings, under "Create Database Branch For Deployment", tick Preview and leave Production unticked: otherwise previews write to the production database, and each production deployment is given a separate copy of it. Before testing a preview, check that production's row counts do not change when it is opened. A deployment built before the connection must be rebuilt to use it.

To undo, roll back to the previous deployment in Vercel; the database is not affected. Later schema changes must be additive, so the previous release keeps working while the new one starts.

## Migrations

Add numbered files to `migrations/` and raise `schemaVersion` in `scripts/postgres-store.mjs`. Never edit a file that has been applied: the command checks and refuses. All pending files are applied together or not at all.

## Cleanup

Expired records are ignored at once and deleted daily at about 03:17 UTC by `/api/maintenance/cleanup`. On other hosts schedule `npm run db:cleanup`. Guest and signed-in sessions last eight hours; profiles and reviews last one year after their last change, and moderation decisions one year.

## Import from the encrypted file store

Stop the old server, set `COMMERCE_SESSION_FILE`, `COMMERCE_SESSION_SECRET` and the database address, then run `npm run db:import` for a trial and `npm run db:import -- --apply` to save. Profiles already in the database are left alone, so it is safe to repeat. Reports, decisions and hidden reviews are copied too, so a hidden review stays hidden. Sessions are not copied: shoppers sign in once more, and guest carts end. Old username profiles cannot sign in through Firebase; they are counted and skipped.

## Backup

Run `npm run db:backup` weekly and before every migration. It writes an encrypted file to `.commerce/backups/`, which Git ignores. Copy it off the computer and delete old copies, at least yearly, because they still contain deleted accounts. Backups leave out sessions and guest carts, so a restore never signs anyone back in. Your provider's own restore window is a useful second option, but may cover only a few hours.

## Restore

1. Create a new, empty database and set `RESTORE_DATABASE_URL` to its direct address.
2. Run the migrations of the release that made the backup: set `DATABASE_URL_UNPOOLED` to the same new address, then `npm run db:migrate`.
3. Run `npm run db:restore -- <file>`. It refuses a database that already holds shoppers, and restores everything or nothing.
4. Compare the printed counts with those from the backup, sign in on a preview that uses the new database, then point `DATABASE_URL` at it and redeploy.
5. Delete again any account that was deleted after the backup was made.

`tests/postgres/data-tools.test.mjs` performs a full backup and restore on every CI run, on PostgreSQL 17. The storage suite was also run once on 18.7, the major version of the hosted database. Repeat the drill by hand with the hosted database after the first rollout.
