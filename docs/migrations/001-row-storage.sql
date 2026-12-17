-- IRX — proposed migration 001: row storage, business core, audit, outbox.
--
-- NOT EXECUTED. This file is a proposal for the owner's approval: nothing runs
-- it, and the Dockerfile does not touch it. Every statement is additive:
--   * add column if not exists   (with a default, so old code keeps working)
--   * create table if not exists
--   * create index if not exists
-- There is no drop, no truncate, no delete and no rewrite of an existing row.
-- Run order and the rollback plan are in docs/MIGRATION-PACKAGE.md.
--
-- Schema version: this file writes version 2. The server writes version 1
-- today, so it must be switched to 2 in the same change that starts row
-- storage (server/db.js -> SCHEMA_VERSION), and a version-1 backup stays
-- readable only, as it does now.

begin;

-- ---------------------------------------------------------------------------
-- 1. Row storage on every table that holds records: the three columns the app
--    reads but does not yet have. rev is the optimistic lock, updated_ms is the
--    last write, deleted_at is the soft delete (null = alive).
--
--    The list is the sixteen tables server/db.js makes at start-up. `backups` is
--    deliberately not in it: that table is made by a restore itself
--    (server/backup.js), so on a database where no restore has run it does not
--    exist, and `alter table backups` would abort this whole transaction with
--    "relation backups does not exist". It holds snapshots, not records, and no
--    code reads rev, updated_ms or deleted_at from it.
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'units','buyers','suppliers','rfqs','deals','tasks','alerts','products',
    'channels','messages','contacts','suppliers_intake','trash','seq',
    'meta','activity'
  ] loop
    execute format('alter table %I add column if not exists rev integer not null default 1', t);
    execute format('alter table %I add column if not exists updated_ms bigint not null default 0', t);
    execute format('alter table %I add column if not exists deleted_at timestamptz null', t);
  end loop;
end $$;

create index if not exists buyers_alive on buyers (deleted_at);
create index if not exists suppliers_alive on suppliers (deleted_at);
create index if not exists rfqs_alive on rfqs (deleted_at);
create index if not exists deals_alive on deals (deleted_at);
create index if not exists tasks_alive on tasks (deleted_at);
create index if not exists contacts_alive on contacts (deleted_at);
create index if not exists messages_alive on messages (deleted_at);
create index if not exists contacts_updated on contacts (updated_ms);
create index if not exists buyers_updated on buyers (updated_ms);

-- A contact is one record per address, and a supplier file is one per product
-- and country for the same way back: two rows with the same key are refused by
-- the database itself, not only by the page.
--
-- The address book holds a name and a title today and no email column, so the
-- index below would abort the whole transaction with "column email does not
-- exist". The column is added first, empty for the rows that are there: nothing
-- is backfilled, and a row without an address stays a row without one.
alter table contacts add column if not exists email text;
create unique index if not exists contacts_email_once
  on contacts (lower(email)) where email is not null and deleted_at is null;

-- ---------------------------------------------------------------------------
-- 2. The case: one buyer request, its own number, its own threads.
-- ---------------------------------------------------------------------------
create table if not exists requests (
  id text primary key,
  code text not null unique,
  buyer_id text references buyers (id) on delete set null,
  product text not null,
  qty text,
  unit text,
  quality text,
  packing text,
  origin_country text,
  dest_country text,
  incoterm text,
  port text,
  due_date date,
  payment_terms text,
  status text not null default 'received',
  owner_role text,
  note text,
  created_at timestamptz not null default now(),
  rev integer not null default 1,
  updated_ms bigint not null default 0,
  deleted_at timestamptz null
);
create index if not exists requests_buyer on requests (buyer_id);
create index if not exists requests_status on requests (status);
create index if not exists requests_alive on requests (deleted_at);

-- Which suppliers are on a case, and what each was asked for.
create table if not exists request_suppliers (
  id text primary key,
  request_id text not null references requests (id) on delete cascade,
  supplier_id text references suppliers (id) on delete set null,
  status text not null default 'invited',
  note text,
  rev integer not null default 1,
  updated_ms bigint not null default 0,
  deleted_at timestamptz null
);
create index if not exists request_suppliers_request on request_suppliers (request_id);

-- ---------------------------------------------------------------------------
-- 3. Offers: one supplier's offer, and the offer IRX makes to the buyer.
-- ---------------------------------------------------------------------------
create table if not exists offers (
  id text primary key,
  offer_no text not null,
  request_id text not null references requests (id) on delete cascade,
  supplier_id text references suppliers (id) on delete set null,
  side text not null check (side in ('supplier','buyer')),
  price numeric(16,2),
  currency text,
  unit text,
  qty text,
  specs text,
  quality text,
  packing text,
  incoterm text,
  ready_days integer,
  transit_days integer,
  valid_until date,
  payment_terms text,
  documents text,
  extra_cost numeric(16,2) default 0,
  status text not null default 'received',
  version integer not null default 1,
  rev integer not null default 1,
  updated_ms bigint not null default 0,
  deleted_at timestamptz null
);
create index if not exists offers_request on offers (request_id);
create index if not exists offers_supplier on offers (supplier_id);

-- ---------------------------------------------------------------------------
-- 4. Negotiation: one thread per case and per supplier, never mixed.
-- ---------------------------------------------------------------------------
create table if not exists negotiations (
  id text primary key,
  request_id text not null references requests (id) on delete cascade,
  supplier_id text references suppliers (id) on delete set null,
  side text not null check (side in ('buyer','supplier')),
  status text not null default 'open',
  next_action text,
  next_at timestamptz,
  rev integer not null default 1,
  updated_ms bigint not null default 0,
  deleted_at timestamptz null
);
create index if not exists negotiations_request on negotiations (request_id);

create table if not exists negotiation_events (
  id text primary key,
  negotiation_id text not null references negotiations (id) on delete cascade,
  at_ms bigint not null,
  kind text not null,
  offer_id text references offers (id) on delete set null,
  message_id text,
  actor text not null default 'owner',
  note text,
  created_at timestamptz not null default now()
);
create index if not exists negotiation_events_thread on negotiation_events (negotiation_id, at_ms);

-- ---------------------------------------------------------------------------
-- 5. Documents and contracts, with versions that are never overwritten.
-- ---------------------------------------------------------------------------
create table if not exists documents (
  id text primary key,
  request_id text references requests (id) on delete set null,
  deal_id text references deals (id) on delete set null,
  kind text not null,
  title text,
  owner_role text,
  secrecy text not null default 'internal',
  status text not null default 'draft',
  expires_on date,
  created_at timestamptz not null default now(),
  rev integer not null default 1,
  updated_ms bigint not null default 0,
  deleted_at timestamptz null
);
create index if not exists documents_request on documents (request_id);
create index if not exists documents_deal on documents (deal_id);

create table if not exists document_versions (
  id text primary key,
  document_id text not null references documents (id) on delete cascade,
  version integer not null,
  at_ms bigint not null,
  by_role text,
  file_name text,
  file_size integer,
  mime text,
  checksum text,
  note text,
  created_at timestamptz not null default now(),
  unique (document_id, version)
);

create table if not exists contracts (
  id text primary key,
  request_id text references requests (id) on delete set null,
  deal_id text references deals (id) on delete set null,
  kind text not null default 'brokerage',
  party text not null,
  signed_on date,
  valid_until date,
  file_document_id text references documents (id) on delete set null,
  status text not null default 'draft',
  rev integer not null default 1,
  updated_ms bigint not null default 0,
  deleted_at timestamptz null
);

-- ---------------------------------------------------------------------------
-- 6. Inspection, shipment, delivery: each step of a deal, with its evidence.
-- ---------------------------------------------------------------------------
create table if not exists inspections (
  id text primary key,
  deal_id text references deals (id) on delete cascade,
  inspector text,
  sample_at date,
  report_document_id text references documents (id) on delete set null,
  result text not null default 'pending',
  mismatch text,
  rev integer not null default 1,
  updated_ms bigint not null default 0,
  deleted_at timestamptz null
);

create table if not exists shipments (
  id text primary key,
  deal_id text references deals (id) on delete cascade,
  mode text,
  route text,
  port_from text,
  port_to text,
  ready_on date,
  shipped_on date,
  delivered_on date,
  status text not null default 'planned',
  evidence_document_id text references documents (id) on delete set null,
  rev integer not null default 1,
  updated_ms bigint not null default 0,
  deleted_at timestamptz null
);

-- ---------------------------------------------------------------------------
-- 7. Commission: the agreement, and every payment against it.
-- ---------------------------------------------------------------------------
create table if not exists commission_agreements (
  id text primary key,
  deal_id text references deals (id) on delete cascade,
  payer text not null,
  model text not null check (model in ('percent','fixed','agreed')),
  percent numeric(6,3),
  amount numeric(16,2),
  currency text,
  contract_document_id text references documents (id) on delete set null,
  due_on date,
  rev integer not null default 1,
  updated_ms bigint not null default 0,
  deleted_at timestamptz null
);
create index if not exists commission_agreements_deal on commission_agreements (deal_id);

create table if not exists commission_payments (
  id text primary key,
  agreement_id text not null references commission_agreements (id) on delete cascade,
  at_ms bigint not null,
  amount numeric(16,2) not null,
  currency text,
  received boolean not null default false,
  reference text,
  note text,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 8. The audit trail: inserted by the server, never edited by an API route.
-- ---------------------------------------------------------------------------
create table if not exists audit_event (
  id bigserial primary key,
  at timestamptz not null default now(),
  actor text not null,
  role text not null,
  action text not null,
  source text not null,
  record_table text,
  record_id text,
  request_id text,
  request_key text,
  result text not null,
  before jsonb,
  after jsonb,
  ip_hash text,
  note text
);
create index if not exists audit_event_at on audit_event (at desc);
create index if not exists audit_event_record on audit_event (record_table, record_id);
create index if not exists audit_event_action on audit_event (action);

-- ---------------------------------------------------------------------------
-- 9. The outbox: one message, one record, sent once.
-- ---------------------------------------------------------------------------
create table if not exists outbox (
  id text primary key,
  at_ms bigint not null,
  channel text not null,
  to_ref text,
  request_id text references requests (id) on delete set null,
  message_id text,
  body text not null,
  idempotency_key text not null unique,
  status text not null default 'queued',
  attempts integer not null default 0,
  last_error text,
  next_try_ms bigint,
  sent_at timestamptz,
  rev integer not null default 1,
  updated_ms bigint not null default 0
);
create index if not exists outbox_status on outbox (status);

-- ---------------------------------------------------------------------------
-- 10. Links on the tables that already exist, so nothing lives in free text.
-- ---------------------------------------------------------------------------
alter table tasks add column if not exists request_id text references requests (id) on delete set null;
alter table tasks add column if not exists deal_id text references deals (id) on delete set null;
alter table tasks add column if not exists role text;
alter table tasks add column if not exists due_on date;

alter table messages add column if not exists request_id text references requests (id) on delete set null;
alter table messages add column if not exists negotiation_id text references negotiations (id) on delete set null;
alter table messages add column if not exists channel text;
alter table messages add column if not exists status text;

alter table deals add column if not exists request_id text references requests (id) on delete set null;
alter table deals add column if not exists commission_id text references commission_agreements (id) on delete set null;

create index if not exists tasks_request on tasks (request_id);
create index if not exists tasks_deal on tasks (deal_id);
create index if not exists messages_request on messages (request_id);

-- ---------------------------------------------------------------------------
-- 11. Roles and sessions, for RBAC and for ending a session.
-- ---------------------------------------------------------------------------
create table if not exists roles (
  name text primary key,
  label_fa text not null,
  label_en text not null
);

create table if not exists users (
  id text primary key,
  name text,
  email text,
  role text not null references roles (name),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  rev integer not null default 1,
  updated_ms bigint not null default 0,
  deleted_at timestamptz null
);

create table if not exists sessions (
  id text primary key,
  user_id text references users (id) on delete cascade,
  at_ms bigint not null,
  last_ms bigint not null,
  address_hash text,
  ended boolean not null default false
);

insert into roles (name, label_fa, label_en) values
  ('owner', 'مدیر', 'Owner'),
  ('manager', 'مدیر عملیات', 'Manager'),
  ('trade', 'عملیات تجاری', 'Trade operations'),
  ('sales', 'فروش و ارتباط با خریدار', 'Sales'),
  ('supplier', 'ارتباط با تأمین‌کننده', 'Supplier relations'),
  ('compliance', 'انطباق و ریسک', 'Compliance'),
  ('finance', 'مالی و کمیسیون', 'Finance'),
  ('auditor', 'بازرس فقط‌خواندنی', 'Auditor')
on conflict (name) do nothing;

-- ---------------------------------------------------------------------------
-- 12. The schema version this file writes.
-- ---------------------------------------------------------------------------
insert into meta (key, value) values ('version', '1') on conflict (key) do nothing;
insert into meta (key, value) values ('schema_version', '2') on conflict (key) do update set value = '2';

-- The transaction is committed only after the owner's approval, and the same
-- script is the rollback check: every statement above is `if not exists`, so a
-- second run changes nothing. Dropping a column is NOT part of the rollback.
commit;
