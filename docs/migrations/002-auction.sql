-- IRX — proposed migration 002: the reverse buying auction.
--
-- NOT EXECUTED. Additive only: `create table if not exists`, `create index if
-- not exists`, `add column if not exists`. No drop, no delete, no truncate and
-- no rewrite of an existing row. Run it after 001, in the same approval, and
-- see docs/AUCTION.md for the rules and the rollback.
--
-- A bid is a version, never an overwrite: auction_bids holds the current price
-- of a supplier, auction_bid_versions holds every price it ever gave. A supplier
-- never sees another supplier; the owner sees all.

begin;

create table if not exists auctions (
  id text primary key,
  code text not null unique,
  rfq_id text not null references rfqs (id) on delete cascade,
  request_id text references requests (id) on delete set null,
  buyer_id text references buyers (id) on delete set null,
  product text not null,
  qty numeric(16,3) not null,
  unit text,
  currency text not null,
  incoterm text,
  origin_country text,
  dest_country text,
  delivery_place text,
  payment_terms text,
  type text not null default 'sealed'
    check (type in ('sealed', 'live', 'multi_round')),
  status text not null default 'draft'
    check (status in ('draft','scheduled','running','closed','cancelled','awarded','failed')),
  show_rank boolean not null default false,
  rounds integer not null default 0,
  opens_at_ms bigint not null,
  closes_at_ms bigint not null,
  mandatory jsonb not null default '[]'::jsonb,
  weights jsonb not null default '{}'::jsonb,
  terms jsonb,
  chosen_bid_id text,
  chosen_reason text,
  owner_role text,
  created_at timestamptz not null default now(),
  rev integer not null default 1,
  updated_ms bigint not null default 0,
  deleted_at timestamptz null
);
create index if not exists auctions_rfq on auctions (rfq_id);
create index if not exists auctions_status on auctions (status);
create index if not exists auctions_alive on auctions (deleted_at);

create table if not exists auction_participants (
  id text primary key,
  auction_id text not null references auctions (id) on delete cascade,
  supplier_id text not null references suppliers (id) on delete cascade,
  status text not null default 'invited'
    check (status in ('invited','accepted','declined','withdrawn','removed')),
  invited_at_ms bigint not null default 0,
  accepted_at_ms bigint,
  removed_reason text,
  rev integer not null default 1,
  updated_ms bigint not null default 0,
  unique (auction_id, supplier_id)
);
create index if not exists auction_participants_supplier on auction_participants (supplier_id);

create table if not exists auction_rounds (
  id text primary key,
  auction_id text not null references auctions (id) on delete cascade,
  round_no integer not null,
  opens_at_ms bigint not null,
  closes_at_ms bigint not null,
  status text not null default 'planned'
    check (status in ('planned','running','closed')),
  carreid text,
  unique (auction_id, round_no)
);

create table if not exists auction_bids (
  id text primary key,
  auction_id text not null references auctions (id) on delete cascade,
  round_id text references auction_rounds (id) on delete set null,
  supplier_id text not null references suppliers (id) on delete cascade,
  participant_id text not null,
  version integer not null default 1,
  at_ms bigint not null,
  price numeric(16,2) not null,
  currency text not null,
  qty numeric(16,3) not null,
  unit text,
  incoterm text,
  ready_days integer,
  transit_days integer,
  freight numeric(16,2),
  insurance numeric(16,2),
  payment_terms text,
  quality text,
  valid_until_ms bigint,
  documents text,
  notes text,
  request_key text,
  status text not null default 'received'
    check (status in ('received','evaluated','disqualified','withdrawn','chosen')),
  rev integer not null default 1,
  updated_ms bigint not null default 0,
  unique (auction_id, supplier_id, version)
);
create index if not exists auction_bids_auction on auction_bids (auction_id);
create index if not exists auction_bids_supplier on auction_bids (supplier_id);
/* The same request twice is one bid, even from two instances of the app. */
create unique index if not exists auction_bids_request_once
  on auction_bids (auction_id, request_key) where request_key is not null;

/* Every price a supplier ever gave: a bid is added to, never overwritten. */
create table if not exists auction_bid_versions (
  id text primary key,
  bid_id text not null references auction_bids (id) on delete cascade,
  version integer not null,
  at_ms bigint not null,
  price numeric(16,2) not null,
  currency text not null,
  qty numeric(16,3) not null,
  incoterm text,
  transit_days integer,
  payment_terms text,
  quality text,
  note text,
  created_at timestamptz not null default now(),
  unique (bid_id, version)
);

create table if not exists auction_events (
  id bigserial primary key,
  auction_id text not null references auctions (id) on delete cascade,
  at_ms bigint not null,
  kind text not null,
  actor text not null default 'system',
  role text,
  bid_id text,
  supplier_id text,
  note text,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);
create index if not exists auction_events_auction on auction_events (auction_id, at_ms);

/* The comparison is kept as it was made: a later change of a bid does not
   rewrite an earlier evaluation, and the owner can read why a rank was given. */
create table if not exists auction_evaluations (
  id text primary key,
  auction_id text not null references auctions (id) on delete cascade,
  at_ms bigint not null,
  bid_id text not null references auction_bids (id) on delete cascade,
  rank integer,
  score integer,
  total numeric(16,2),
  complete boolean not null default false,
  unknown jsonb not null default '[]'::jsonb,
  strengths text,
  weaknesses text,
  why text,
  agent text,
  created_at timestamptz not null default now()
);
create index if not exists auction_evaluations_auction on auction_evaluations (auction_id, rank);

/* The chosen offer is handed to the negotiation that already exists, and the
   deal follows from that: the auction itself creates neither. */
alter table negotiations add column if not exists auction_id text references auctions (id) on delete set null;
alter table auctions add column if not exists negotiation_id text references negotiations (id) on delete set null;
alter table auctions add column if not exists deal_id text references deals (id) on delete set null;

commit;
