# Database Backup & Recovery

Quest Forge uses [Supabase](https://supabase.com/) (PostgreSQL) as its database. This document covers backup strategies, restoration procedures, and migration rollback practices.

---

## 1. Supabase Point-in-Time Recovery (PITR)

PITR allows restoration to any point within the retention window (default: 7 days on Pro plan).

### Enabling PITR

1. Navigate to your project on [supabase.com/dashboard](https://supabase.com/dashboard).
2. Go to **Database → Backups**.
3. Click **Enable Point in Time Recovery**.
4. Select a retention period (recommended: **7 days** minimum for production).

### What PITR Covers

- All table data, indexes, and sequences
- Auth users and sessions
- Storage metadata (not file contents — use Supabase Storage backups separately)

### Restoration Steps

1. In the Supabase Dashboard, go to **Database → Backups**.
2. Click **PITR → Restore**.
3. Select the target timestamp.
4. Supabase creates a **new** project from the backup (the original is not overwritten).
5. Update your environment variables (`NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`) to point to the new project, or replay recent data into the original.

> **Important:** PITR restores to a **separate project**. Plan your DNS / env-var cutover ahead of time.

---

## 2. Backup Schedule

### Daily Automated Backups

Supabase **Pro plan** includes daily automated backups at no additional cost. These are managed by Supabase and stored for 7 days.

- **Frequency:** Once every 24 hours
- **Retention:** 7 days rolling
- **Scope:** Full database snapshot
- **Monitoring:** Check **Database → Backups** in the dashboard to confirm recent backups exist

### Weekly Manual Export (Recommended)

In addition to automated backups, perform a weekly manual export for off-platform storage.

```bash
# Export full schema + data
npx supabase db dump --linked --data-only > backups/quest-forge-$(date +%Y-%m-%d).sql

# Or use pg_dump directly
pg_dump "$DATABASE_URL" \
  --format=custom \
  --file=backups/quest-forge-$(date +%Y-%m-%d).dump
```

Store exports in a secure location outside Supabase (e.g., encrypted S3 bucket, private GitHub repo with git-crypt).

### Verification

- **Monthly:** Restore the latest `.dump` to a local PostgreSQL instance and run the test suite (`npm test`).
- **After schema migrations:** Immediately verify the backup still restores cleanly.

---

## 3. Export Household Endpoint

A future admin endpoint will allow exporting all data for a single household. The planned specification:

### Endpoint

```
GET /api/admin/export-household
```

### Authentication

- Requires `SUPABASE_SERVICE_ROLE_KEY` in `Authorization` header (server-to-server only).
- Or: Admin dashboard behind GM auth with rate limiting.

### Request

```http
GET /api/admin/export-household?household_id=<uuid>&format=json
Authorization: Bearer <service_role_key>
```

| Parameter       | Type   | Required | Default  | Description                     |
|-----------------|--------|----------|----------|---------------------------------|
| `household_id`  | UUID   | Yes      | —        | The household to export         |
| `format`        | string | No       | `json`   | `json` or `sql`                 |

### Response (JSON format)

```json
{
  "household": { "id": "...", "name": "..." },
  "profiles": [ ... ],
  "chores": [ ... ],
  "chore_completions": [ ... ],
  "edu_completions": [ ... ],
  "rewards": [ ... ],
  "redemptions": [ ... ],
  "story_chapters": [ ... ],
  "story_progress": [ ... ],
  "inventory": [ ... ],
  "lore_milestones": [ ... ],
  "exported_at": "2026-05-23T12:00:00Z"
}
```

### SQL Format

Returns a `.sql` file with `INSERT` statements scoped to the household. Suitable for re-import via `psql`.

---

## 4. Migration Rollback Strategy

Quest Forge migrations live in `supabase/migrations/` as ordered `.sql` files.

### Principles

1. **Every migration must be reversible.** Before running a migration, know how to undo it.
2. **Test migrations on a staging branch** before applying to production.
3. **Never edit a migration that has already been applied to production.** Create a new migration to fix issues.

### Rolling Back a Migration

#### Option A: Supabase Dashboard (if within PITR window)

Restore the entire database to a point before the migration was applied (see PITR section above).

#### Option B: Manual Rollback Script

For each migration, keep a companion rollback script. Example for `supabase/migrations/025_example.sql`:

```sql
-- supabase/migrations/025_example.rollback.sql
-- Undo migration 025

DROP POLICY IF EXISTS "example_policy" ON example_table;
ALTER TABLE example_table DROP COLUMN IF EXISTS new_column;
DROP TABLE IF EXISTS example_table;
```

Apply the rollback:

```bash
psql "$DATABASE_URL" -f supabase/migrations/025_example.rollback.sql
```

#### Option C: Supabase CLI

```bash
# Repair migration history (if migration was applied but needs rework)
npx supabase migration repair <migration_timestamp> --status reverted

# Then re-apply corrected migration
npx supabase db push
```

### Emergency Contacts

- **Supabase Status:** [status.supabase.com](https://status.supabase.com)
- **Supabase Support:** Dashboard → Help → Contact Support
- **Project owner:** See GitHub repository admins

---

## 5. Storage Backups

Supabase Storage (for sprites, pixel art assets) is **not** covered by database PITR.

- **Source of truth:** The `scripts/fetch-sprites.mjs` script can regenerate sprites from the Liberated Pixel Cup (LPC) asset sources.
- **User uploads (future):** If user-generated content is stored in Supabase Storage, use `supabase storage cp` or the S3-compatible API to back up to an external bucket weekly.

---

## 6. Quick Reference

| Task                                     | Frequency  | Tool                              |
|------------------------------------------|------------|-----------------------------------|
| Automated backup                         | Daily      | Supabase Pro plan                 |
| Manual export                            | Weekly     | `pg_dump` / Supabase CLI          |
| PITR verification                        | Monthly    | Restore + run tests               |
| Migration planning                       | Per deploy | Write rollback script             |
| Storage backup                           | Weekly     | S3 sync / Supabase CLI            |
| Household export (for GM data requests)  | On demand  | `/api/admin/export-household`     |
