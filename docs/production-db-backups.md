# Production database backups

The production PostgreSQL database is copied every night by GitHub Actions. The copy goes to two places that do not
depend on each other, and a failure in one does not cost the copy in the other.

| Place | Why | What can stop it |
|---|---|---|
| Railway bucket `backups` in its own project `edu-pos-backups` | The main one: its keys do not expire, its room is not shared | The Railway account itself |
| Folder in Google Drive | Away from Railway | A revoked key, a full Drive |

```text
GitHub Actions schedule
  -> pg_dump, 3 attempts; pg_restore --list proves the file can be read
  -> optional OpenSSL encryption
  -> Railway bucket (read back and compared), Google Drive (size compared)
  -> copies older than 30 days are deleted, the 7 newest always stay
  -> Telegram: saved / saved not everywhere / failed
```

The run is red only when no place has the copy. When one of two failed, Telegram says which one and what to do.

**The repository and the logs of its workflows are public.** The script never prints the address of the database, links
or keys; keep it so.

## What stopped the backups in 2026

- 2026-06-22 to 2026-11-19 and again from 2026-11-28: `invalid_grant` (seen in every log that is still kept, from October
  on). A Google key lives 7 days while the OAuth consent screen is in "Testing".
- 2026-11-21 to 2026-11-26: Google Drive was full.
- 2026-11-27: the database dropped the connection, and there was no second attempt.

## Files

```text
.github/workflows/backup-prod-db.yml
backend/scripts/backup-postgres.ts                    the daily copy
backend/scripts/backup/                               its parts
backend/scripts/backup/connect-railway-storage.ps1    creates the bucket and stores its keys in GitHub
backend/scripts/backup-download.ts                    takes a copy out of the bucket
backend/scripts/google-drive-oauth.ts                 a new key for Google Drive
backend/tests/backup.test.cjs                         node --test tests/backup.test.cjs
```

## Schedule

The workflow runs daily at `21:10 UTC`, which is `03:10 Asia/Bishkek`.

It also supports manual runs from GitHub:

```text
GitHub -> Actions -> Backup production database -> Run workflow
```

It can also be started from Telegram with:

```text
/backup
```

## Required secrets and variables

Configure these in:

```text
GitHub repository -> Settings -> Secrets and variables -> Actions
```

Required repository secrets (the `BACKUP_S3_...` ones are set by the script below):

```text
PROD_DATABASE_URL=postgresql://USER:PASSWORD@HOST:PORT/DBNAME
BACKUP_S3_ENDPOINT=...
BACKUP_S3_BUCKET=...
BACKUP_S3_REGION=...
BACKUP_S3_ACCESS_KEY_ID=...
BACKUP_S3_SECRET_ACCESS_KEY=...
```

Secrets of the second place, a personal Google Drive (delete all four to stop using it):

```text
GOOGLE_DRIVE_FOLDER_ID=...
GOOGLE_DRIVE_CLIENT_ID=...
GOOGLE_DRIVE_CLIENT_SECRET=...
GOOGLE_DRIVE_REFRESH_TOKEN=...
```

Alternative secret for Shared Drive / Google Workspace setups:

```text
GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON=...
```

Recommended repository secret:

```text
BACKUP_ENCRYPTION_PASSWORD=long-random-password
```

Optional notification secrets:

```text
TELEGRAM_BOT_TOKEN=...
TELEGRAM_CHAT_ID=...
BACKUP_FAILURE_WEBHOOK_URL=https://...
```

Required Railway variables for Telegram `/backup` command:

```text
TELEGRAM_BOT_TOKEN=...
TELEGRAM_ALLOWED_CHAT_ID=...
TELEGRAM_WEBHOOK_SECRET=long-random-string
GITHUB_BACKUP_DISPATCH_TOKEN=github-token-with-actions-write
GITHUB_BACKUP_REPO=EldarMister/edu
GITHUB_BACKUP_WORKFLOW_ID=backup-prod-db.yml
GITHUB_BACKUP_REF=main
```

Optional repository variables:

```text
BACKUP_RETENTION_DAYS=30
BACKUP_PREFIX=edu-pos-prod
BACKUP_PGSSLMODE=require
BACKUP_NOTIFY_ON_SUCCESS=1
```

For Google Drive the script prefers personal OAuth when `GOOGLE_DRIVE_CLIENT_ID`, `GOOGLE_DRIVE_CLIENT_SECRET`, and `GOOGLE_DRIVE_REFRESH_TOKEN` are set. If they are absent, it falls back to `GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON`.

## Railway bucket setup

Needs the Railway CLI and the GitHub CLI, both signed in. From the root of the repository, in PowerShell:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File backend/scripts/backup/connect-railway-storage.ps1
```

It creates the project `edu-pos-backups` with the private bucket `backups` and passes the keys to the GitHub secrets
without showing them. Running it again creates nothing twice, it only refreshes the secrets: do so after
`railway bucket credentials --reset`. Railway charges $0.015 per GB a month; 30 copies take about 0.25 GB.

Another S3 storage (Cloudflare R2 and the like) works too: set the same five secrets by hand.

## Personal Google Drive setup

1. Open Google Cloud Console.
2. Create or select a project.
3. Enable Google Drive API.
4. Open `APIs & Services -> Credentials`.
5. Create an `OAuth client ID`.
6. Application type: `Desktop app`.
7. Copy the generated client ID and client secret.
8. Create a folder in your personal Google Drive for database backups.
9. Copy the folder ID from the Google Drive URL.
10. Add these GitHub repository secrets:

```text
GOOGLE_DRIVE_FOLDER_ID
GOOGLE_DRIVE_CLIENT_ID
GOOGLE_DRIVE_CLIENT_SECRET
```

11. Generate an authorization URL locally:

```bash
cd backend

$env:GOOGLE_DRIVE_CLIENT_ID="..."
$env:GOOGLE_DRIVE_CLIENT_SECRET="..."
npm run drive:oauth:url
```

12. Open the printed URL in your browser and allow access.
13. After Google redirects you, copy the `code` query parameter from the redirect URL.
14. Exchange the code for a refresh token:

```bash
$env:GOOGLE_DRIVE_CLIENT_ID="..."
$env:GOOGLE_DRIVE_CLIENT_SECRET="..."
$env:GOOGLE_DRIVE_OAUTH_CODE="paste-code-here"
npm run drive:oauth:token
```

15. Save the printed value as repository secret `GOOGLE_DRIVE_REFRESH_TOKEN`.

**Important:** while the OAuth consent screen of the Google Cloud project is in the "Testing" status, Google
revokes the refresh token after 7 days and every upload to Drive then fails with `invalid_grant`. Open `APIs & Services -> OAuth consent screen` and press "Publish app" ("In
production") before generating the token. Then repeat steps 11-15 and run the workflow by hand to check it.

Default redirect URI for the helper is:

```text
http://localhost
```

If you configure a different redirect URI in Google Cloud, set it locally before running the helper:

```bash
$env:GOOGLE_DRIVE_OAUTH_REDIRECT_URI="http://localhost"
```

Folder URL example:

```text
https://drive.google.com/drive/folders/<GOOGLE_DRIVE_FOLDER_ID>
```

## Service account setup (optional)

Use this only if you have a Shared Drive / Google Workspace setup.

1. Create a service account.
2. Create a JSON key for the service account.
3. Create a Drive folder for backups.
4. Share that folder with the service account `client_email`.
5. Add the folder ID to `GOOGLE_DRIVE_FOLDER_ID`.
6. Add the JSON to `GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON`.

`GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON` can be either raw service account JSON or base64-encoded JSON.

## Backup file names

Backup names include date and time:

```text
edu-pos-prod-2026-06-15T21-10-03-123Z.dump
edu-pos-prod-2026-06-15T21-10-03-123Z.dump.enc
```

If `BACKUP_ENCRYPTION_PASSWORD` is configured, the uploaded file has `.enc`.

## Retention policy

In each place the script deletes its own files (the name starts with `BACKUP_PREFIX`) older than
`BACKUP_RETENTION_DAYS`, 30 by default. The 7 newest copies stay whatever their age: after a long outage the old ones
are all there is. Clean-up runs after the new copy is saved; only a full Google Drive is cleaned before a second try.

## Logging

The log is the output of the GitHub Actions job.

## Failure notifications

GitHub Actions marks the run as failed when no place has the copy. The workflow itself reports to Telegram when it
could not even start the script.

For external notifications, configure one of these:

```text
TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID
BACKUP_FAILURE_WEBHOOK_URL
```

Success notifications are disabled by default. To receive Telegram or webhook notifications after successful backups too, add repository variable:

```text
BACKUP_NOTIFY_ON_SUCCESS=1
```

The webhook receives JSON:

```json
{
  "status": "failed",
  "project": "edu-pos",
  "message": "Database backup failed: ...",
  "timestamp": "2026-06-15T21:10:00.000Z"
}
```

## Telegram manual backup command

The backend exposes a public Telegram webhook:

```text
POST /api/telegram/backup/webhook
```

The route is not protected by JWT because Telegram calls it directly. It is protected by:

```text
TELEGRAM_WEBHOOK_SECRET
TELEGRAM_ALLOWED_CHAT_ID
```

Create a GitHub token for `GITHUB_BACKUP_DISPATCH_TOKEN`:

1. Open GitHub -> Settings -> Developer settings -> Personal access tokens.
2. Prefer a fine-grained token.
3. Select repository `EldarMister/edu`.
4. Grant Actions read/write access.
5. Add the token to Railway variable `GITHUB_BACKUP_DISPATCH_TOKEN`.

Set the Telegram webhook after the backend is deployed:

```bash
curl "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/setWebhook" \
  -H "content-type: application/json" \
  -d '{
    "url": "https://YOUR_BACKEND_DOMAIN/api/telegram/backup/webhook",
    "secret_token": "YOUR_TELEGRAM_WEBHOOK_SECRET",
    "allowed_updates": ["message"]
  }'
```

Check the webhook:

```bash
curl "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/getWebhookInfo"
```

Then send this command to the bot from the allowed chat:

```text
/backup
```

The bot should reply that the GitHub backup workflow was started. The workflow result is visible in:

```text
GitHub -> Actions -> Backup production database
```

## Manual local run

Install `pg_dump` first. On Ubuntu:

```bash
sudo apt-get update
sudo apt-get install -y postgresql-client openssl
```

Run with personal Google Drive (for the bucket set the `BACKUP_S3_...` variables instead):

```bash
cd backend
BACKUP_DATABASE_URL="postgresql://USER:PASSWORD@HOST:PORT/DBNAME" \
GOOGLE_DRIVE_FOLDER_ID="..." \
GOOGLE_DRIVE_CLIENT_ID="..." \
GOOGLE_DRIVE_CLIENT_SECRET="..." \
GOOGLE_DRIVE_REFRESH_TOKEN="..." \
BACKUP_RETENTION_DAYS="30" \
BACKUP_PREFIX="edu-pos-prod" \
BACKUP_PGSSLMODE="require" \
npm run backup:prod
```

Service account local run remains supported:

```bash
cd backend
BACKUP_DATABASE_URL="postgresql://USER:PASSWORD@HOST:PORT/DBNAME" \
GOOGLE_DRIVE_FOLDER_ID="..." \
GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON='{"type":"service_account",...}' \
BACKUP_RETENTION_DAYS="30" \
BACKUP_PREFIX="edu-pos-prod" \
BACKUP_PGSSLMODE="require" \
npm run backup:prod
```

## Restore from backup

Always restore into a temporary database first. Do not restore directly into production until the backup has been validated.

Download the backup from Google Drive, or from the Railway bucket:

```powershell
cd backend
railway link --project edu-pos-backups --environment production
npm run backup:download
npm run backup:download -- latest
```

The first `backup:download` lists the copies, the second downloads the newest one (or the one named) into the folder.

If the file is encrypted:

```bash
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 \
  -in edu-pos-prod-YYYY-MM-DDTHH-mm-ssZ.dump.enc \
  -out edu-pos-prod-YYYY-MM-DDTHH-mm-ssZ.dump \
  -pass env:BACKUP_ENCRYPTION_PASSWORD
```

Check that the dump is readable:

```bash
pg_restore --list edu-pos-prod-YYYY-MM-DDTHH-mm-ssZ.dump | head
```

Restore to a temporary database:

```bash
export PGPASSWORD="TARGET_PASSWORD"
export PGSSLMODE="require"

createdb \
  --host TARGET_HOST \
  --port TARGET_PORT \
  --username TARGET_USER \
  edu_pos_restore_check

pg_restore \
  --host TARGET_HOST \
  --port TARGET_PORT \
  --username TARGET_USER \
  --dbname edu_pos_restore_check \
  --clean \
  --if-exists \
  --no-owner \
  --no-acl \
  edu-pos-prod-YYYY-MM-DDTHH-mm-ssZ.dump
```

After validation, restore to production only during a maintenance window:

```bash
export PGPASSWORD="PROD_PASSWORD"
export PGSSLMODE="require"

pg_restore \
  --host PROD_HOST \
  --port PROD_PORT \
  --username PROD_USER \
  --dbname PROD_DB \
  --clean \
  --if-exists \
  --no-owner \
  --no-acl \
  edu-pos-prod-YYYY-MM-DDTHH-mm-ssZ.dump
```

## Verification checklist

1. Run the workflow manually.
2. Confirm the GitHub Actions job is green.
3. Confirm Telegram says the copy is saved in both places.
4. Download it and run `pg_restore --list` on it.
5. Restore the file into a temporary database.
6. Run basic checks on the temporary database:

```sql
select count(*) from users;
select count(*) from orders;
select count(*) from order_items;
select count(*) from payments;
```

## Risks and mitigations

`pg_dump` is a logical backup, not point-in-time recovery. Enable Railway native backups/PITR for faster recovery from accidental writes between daily backups.

Both places belong to one owner. The Railway bucket shares the account with the database, so Google Drive is what is left if that account is lost. Restrict access to one dedicated backup folder and use a dedicated OAuth app for backups.

Backups contain production data. Use `BACKUP_ENCRYPTION_PASSWORD`, restrict Drive folder permissions, and keep GitHub Secrets limited to admins.

GitHub scheduled workflows can be delayed. The workflow avoids the top of the hour and can be run manually. Keep Railway native backups enabled as a second layer.

A backup that was never restored is not proven. Schedule a monthly restore drill into a temporary database.

Database growth will increase dump time and file size. Monitor workflow runtime and Drive storage usage.

## Scaling

For moderate growth, keep this workflow and increase retention or move older backups to cheaper storage.

For larger databases, add weekly/monthly archival tiers and keep daily backups short-retention.

For high recovery requirements, use Railway PITR or another managed PostgreSQL provider with continuous WAL archiving.

For very large databases, prefer provider-level physical backups plus WAL archiving. Keep logical `pg_dump` for selected tables or periodic compliance snapshots.

