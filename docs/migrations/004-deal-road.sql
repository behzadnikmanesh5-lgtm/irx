-- IRX — proposed migration 004: the state of a deal's road, and what an offer
-- really costs beside its price.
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
-- Additive only: `add column if not exists` twice. No drop, no delete, no
-- truncate, no rewrite of an existing row, and a second run changes nothing.
--
-- Why it is wanted: 001 already keeps the case a deal was made on, and the
-- twenty stages are the deal's `stage`. The road's own state is not a stage and
-- has nowhere to live yet — the side status a deal waits in, the reason a lost
-- deal keeps, and the sealed history that says which steps were walked. It is one
-- json value, so a step added to shared/p1.js needs no second migration.
--
-- Until it runs: the same fields are kept in the document (the process's own
-- copy), the deal's stage is still written, and `/api/health` answers
-- `"road":false` so no page claims the state survives a restart. server/db.js
-- reads the columns once at start-up and writes them only where they are there.
--
-- The rollback: `alter table deals drop column if exists road;` and
-- `alter table offers drop column if exists cost;` — dropping a column is
-- deliberately not part of this file, so the rollback is a separate, approved
-- step, and the records themselves are untouched by it.

begin;

-- The deal's road beside its stage: { status, lostReason, qualified, history }.
alter table deals add column if not exists road jsonb;

-- The cost lines a supplier gives beside its price:
-- { freight, insurance, packingCost, handling, documentsCost }. A line that is
-- not there is missing, never a zero. The packing description is
-- `offers.packing` and the list of documents is `offers.documents`; neither is
-- this column.
alter table offers add column if not exists cost jsonb;

commit;
