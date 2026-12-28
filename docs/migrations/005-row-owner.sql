-- IRX — proposed migration 005: the person a row belongs to.
--
-- QUEUED, NOT EXECUTED: this file is in the list tools/migrate.js runs, and it
-- applies only when the owner turns the column pass on with its own key —
-- IRX_MIGRATE_COLUMNS=1, beside IRX_MIGRATE=1, the approved fingerprint in
-- IRX_DEV_DB_FINGERPRINT, BACKUP_SIGNING_KEY, and the target of the chosen
-- environment (IRX_ENV=preview with DATABASE_URL_DEV, or IRX_ENV=production
-- with DATABASE_URL and DATABASE_URL_DEV empty). Without that key it is held;
-- no build, no publish
-- and no hand run applies it.
--
-- Additive only: five `add column if not exists`. No drop, no delete, no
-- truncate, no rewrite of an existing row, and a second run changes nothing.
--
-- Why it is wanted: server/scope.js is the one rule of record-level access, and it
-- names the field each list is scoped by. `offers`, `auction_bids` and
-- `auction_participants` already carry their supplier; `messages`, `contacts`,
-- `tasks`, `requests` and `deals` are stamped with the account id of the person who
-- made them (`scope.stamp`, called in one place in server/store.js), and that
-- stamp has nowhere to live yet. Without it the stamp is in the document only and
-- a restart loses it — the row is then read by the roles that read every row and
-- by no other, which is safe (fail-closed) but not what was paid for.
--
-- The rollback: `alter table <t> drop column if exists owner_id` for each of the
-- five — dropping a column is deliberately not part of this file, so the rollback
-- is a separate, approved step, and no record is touched by it.

begin;

alter table messages add column if not exists owner_id text;
alter table contacts add column if not exists owner_id text;
alter table tasks    add column if not exists owner_id text;
alter table requests add column if not exists owner_id text;
alter table deals    add column if not exists owner_id text;

-- The read of one person's rows uses an index; without it the dashboard scans the
-- table for every list, which is a slow page and not a wrong answer.
create index if not exists messages_owner on messages (owner_id);
create index if not exists contacts_owner on contacts (owner_id);
create index if not exists tasks_owner on tasks (owner_id);
create index if not exists requests_owner on requests (owner_id);
create index if not exists deals_owner on deals (owner_id);

commit;
