-- IRX — proposed migration 003: market intelligence.
--
-- NOT EXECUTED. Additive only: `create table if not exists`, `create index if
-- not exists`. No drop, no delete, no truncate, no rewrite of an existing row,
-- and no copy of a product, supplier, quote, RFQ or deal that already has an
-- owner. Run after 001 and 002, in one approval, and see
-- docs/IRX-MARKET-PHASE1-READINESS.md for the rules and the rollback.
--
-- A price is a record: who said it, when it was said, what it is a price of,
-- and which of the five kinds it is. A verified quote points at the supplier
-- and the request it belongs to; a market reference points at its source only.

begin;

-- 1. The source registry: who may be read, and who may not.
create table if not exists market_sources (
  id text primary key,
  name text not null,
  type text not null check (type in ('exchange','government','association',
    'supplier','marketplace','irx')),
  url text,
  frequency text,
  history_from date,
  adapter text,
  paid boolean not null default false,
  redistributable boolean not null default true,
  reliability text not null default 'medium'
    check (reliability in ('high','medium','low')),
  active boolean not null default false,
  inactive_why text,
  rev integer not null default 1,
  updated_ms bigint not null default 0,
  deleted_at timestamptz null
);
create index if not exists market_sources_active on market_sources (active);

-- 2. The price record: one number, one class, one provenance.
create table if not exists market_prices (
  id text primary key,
  kind_class text not null check (kind_class in ('GLOBAL_REFERENCE_PRICE',
    'SUPPLIER_INDICATIVE_PRICE','VERIFIED_SUPPLIER_QUOTE',
    'CONFIRMED_TRANSACTION_PRICE','IRX_ESTIMATED_PRICE')),
  product text not null,
  grade text,
  product_key text not null,
  value numeric(16,4) not null check (value > 0),
  currency text not null,
  unit text not null,
  market text,
  geography text,
  source_id text not null references market_sources (id) on delete restrict,
  source_ref text,
  published_at_ms bigint not null,
  fetched_at_ms bigint not null,
  valid_until_ms bigint,
  incoterm text,
  delivery_place text,
  qty_range text,
  packing text,
  /* A private supplier reference: never selected into a public response. */
  supplier_id text references suppliers (id) on delete set null,
  request_id text references requests (id) on delete set null,
  confidence text not null default 'medium'
    check (confidence in ('high','medium','low')),
  status text not null default 'current'
    check (status in ('current','expired','withdrawn')),
  version integer not null default 1,
  record_key text not null,
  rev integer not null default 1,
  updated_ms bigint not null default 0,
  deleted_at timestamptz null
);
/* The same reading twice is one record: the key is the source, the product,
   the grade, the class, the currency, the unit, the value and the day. */
create unique index if not exists market_prices_once on market_prices (record_key);
create index if not exists market_prices_product on market_prices (product_key, published_at_ms desc);
create index if not exists market_prices_class on market_prices (kind_class, status);
create index if not exists market_prices_source on market_prices (source_id);
create index if not exists market_prices_request on market_prices (request_id);

-- 3. Every value a record ever had: a price is added to, never overwritten.
create table if not exists market_price_versions (
  id text primary key,
  price_id text not null references market_prices (id) on delete cascade,
  version integer not null,
  at_ms bigint not null,
  value numeric(16,4) not null,
  currency text not null,
  unit text not null,
  kind_class text not null,
  note text,
  created_at timestamptz not null default now(),
  unique (price_id, version)
);

-- 4. The analysis that used the records, and the ids it used.
create table if not exists market_analysis (
  id text primary key,
  at_ms bigint not null,
  lang text not null default 'fa' check (lang in ('fa','en')),
  text text not null,
  cited jsonb not null default '[]'::jsonb,
  commercial boolean not null default false,
  approved_by text,
  created_at timestamptz not null default now()
);

-- 5. A rule a buyer or the owner set: it fires on stored records only.
create table if not exists market_alerts (
  id text primary key,
  user_id text references users (id) on delete cascade,
  product_key text not null,
  condition text not null check (condition in ('above','below','change','volatility')),
  value numeric(16,4),
  period text,
  channel text,
  active boolean not null default true,
  last_fired_ms bigint,
  last_record_id text,
  rev integer not null default 1,
  updated_ms bigint not null default 0
);
create index if not exists market_alerts_product on market_alerts (product_key, active);
/* One rule per user, product and condition: a second identical rule would send
   the same alert twice, and a duplicate notification is noise. */
create unique index if not exists market_alerts_once
  on market_alerts (user_id, product_key, condition);

-- 6. The reading log: what was fetched, when, and whether it was new.
create table if not exists market_ingest_log (
  id bigserial primary key,
  at_ms bigint not null,
  source_id text references market_sources (id) on delete set null,
  added integer not null default 0,
  repeated integer not null default 0,
  failed integer not null default 0,
  note text
);
create index if not exists market_ingest_at on market_ingest_log (at_ms desc);

commit;
