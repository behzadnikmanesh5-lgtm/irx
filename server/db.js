/* IRX — the normalized schema and the document <-> tables mapping.
   Every write happens inside one transaction: the tables are rewritten from
   the in-memory document, and the activity log is append-only. */

const { irxSeedState } = require("../irx-data.js");
const registry = require("./registry.js");
const paymentterms = require("./paymentterms.js");

const SCHEMA = [
  "create table if not exists meta (key text primary key, value text not null)",
  "create table if not exists units (id text primary key, fa text not null, en text not null, status text not null, task_fa text, task_en text, outputs integer not null default 0, rate integer not null default 0, month_cost integer not null default 0, last_minutes integer not null default 0)",
  "create table if not exists buyers (id text primary key, company text not null, country_fa text, country_en text, city text, industry_fa text, industry_en text, product text, stage text not null, value integer not null default 0, score integer not null default 0, verified boolean not null default false, last_minutes integer not null default 0, email text, created_at timestamptz not null default now())",
  "create table if not exists suppliers (id text primary key, name text not null, city_fa text, city_en text, product text, level integer not null default 0, capacity text, moq text, score integer not null default 0, created_at timestamptz not null default now())",
  "create table if not exists rfqs (id text primary key, product text not null, qty text, dest_fa text, dest_en text, buyer text, due_in_days integer not null default 0, matched integer not null default 0, quotes integer not null default 0, stage text not null default 'new', source text not null default 'manual', created_at timestamptz not null default now())",
  "create table if not exists deals (id text primary key, product text, buyer_company text, supplier_name text, value integer, commission integer, fee integer, stage text not null)",
  "create table if not exists tasks (id text primary key, title text not null, owner text, due_in_days integer not null default 0, status text not null default 'open', created_at timestamptz not null default now())",
  "create table if not exists alerts (id text primary key, level text not null, fa text, en text, ref text, age_minutes integer not null default 0, done boolean not null default false)",
  "create table if not exists products (id text primary key, fa text, en text, grp text, ord integer not null default 0)",
  "create table if not exists channels (id text primary key, fa text, en text, spend integer not null default 0, leads integer not null default 0, deals integer not null default 0)",
  "create table if not exists messages (id text primary key, dir text not null, at_ms bigint not null, fa text, en text, buyer text, read boolean not null default false)",
  "create table if not exists activity (at_ms bigint not null, fa text, en text, unique (at_ms, fa))",
  "create table if not exists trash (id text primary key, kind text not null, at_ms bigint not null, body text not null)",
  "create table if not exists contacts (id text primary key, name text not null, title text, channel text, at_ms bigint not null default 0)",
  "create table if not exists suppliers_intake (id text primary key, code text, product text not null, country text not null, category text, description text, status text not null default 'submitted', company text, contact text, email text, phone text, at_ms bigint not null default 0, body jsonb)",
  "create table if not exists seq (kind text primary key, value integer not null)"
];

/* The row revision: each row carries the number of the change that last wrote
   it, and the number only moves forward, so a row's own history survives a
   change that rewrote other rows. The column is `rev`, the same name the
   proposed migration adds to every table, so the code and the plan cannot drift
   apart. `add column if not exists` keeps the databases made before it, and
   nothing is emptied to get it. */
const REVISIONS = ["units", "buyers", "suppliers", "rfqs", "deals", "tasks", "alerts",
  "messages", "products", "channels", "trash", "contacts", "suppliers_intake"];

const COLUMNS = REVISIONS.map(function (table) {
  return "alter table " + table + " add column if not exists rev integer not null default 1";
});

const TABLES = ["units", "buyers", "suppliers", "messages", "rfqs", "deals", "tasks", "alerts", "products", "channels", "trash", "contacts", "suppliers_intake", "seq"];

/* The trade core - the case, its offers, the reverse auction and its bids - and
   the audit trail are made by the proposed migration, not by this file: a
   database where the owner has not run it holds none of those tables, and a
   write to a table that is not there would abort every change in the same
   transaction. Their presence is read once, at start-up, and every trade read
   and write follows it. Nothing is created here, so the code and the migration
   cannot drift apart into two definitions of the same table. */
const TRADE_TABLES = ["requests", "offers", "auctions", "auction_participants",
  "auction_bids", "audit_event", "outbox"];

let tradeReady = false;

/* The columns the trade core needs beyond the ones its tables always had: the case
   a deal was made on (migration 001), the state of the deal's road and the cost
   lines beside an offer's price (the proposed 004). Each is written only where it
   is there, and they are read once at start-up: a write to a column that is not
   there would abort every change in the same transaction, so a database where the
   owner has not run the migration keeps its records exactly as it did. A column
   added to a migration is added to this list in the same change. */
const TRADE_COLUMNS = { dealCase: ["deals", "request_id"], dealRoad: ["deals", "road"],
  offerCost: ["offers", "cost"] };

let tradeColumns = { dealCase: false, dealRoad: false, offerCost: false };

/* The person a row belongs to (the proposed 005): `owner_id` on the five lists
   server/scope.js scopes by an account id. It is written in the same transaction as
   the row, only where the column is there, and read once at start-up — a database
   without the migration keeps every row as it was, and the row is then read by the
   roles that read every row and by no other (safe, not what was paid for). */
const OWNER_TABLES = ["messages", "contacts", "tasks", "requests", "deals"];

/* The five indexes 005 creates beside those columns: a database that ran the file
   before the indexes were added has the columns and not the indexes, and a page must
   be able to say which of the two it has. Read once, by name, and counted. */
const OWNER_INDEXES = ["messages_owner", "contacts_owner", "tasks_owner", "requests_owner",
  "deals_owner"];

let ownerIndexes = 0;

let ownerReady = false;

/* The rest of a contact's card (company, country, city, phone, role, language,
   tags, status, note) is kept in `meta` under `irx:contactcard:<id>` in the same
   transaction as the row, so a database made before the columns keeps the whole
   address book, and a contact restored from the trash brings its card back with
   the record it was trashed as. The email column of a contact comes with
   migration 001; where it is not there, the email lives in the card alone. */
const CONTACT_CARD_PREFIX = "irx:contactcard:";

/* The review of a message held for the owner (held, the ways to reach someone
   found in it, its decision, who decided and the recipient it waits for) is kept in
   `meta` under `irx:msgreview:<id>` in the same transaction as the message row:
   the message table has no such columns and a restart must not release a message
   nobody reviewed. */
const MESSAGE_REVIEW_PREFIX = "irx:msgreview:";

/* The catalogue link of an out-of-catalogue RFQ (`catalogRef`, `catalogType`,
   `catalogStatus` and its history) is kept in `meta` under
   `irx:rfqcatalog:<id>` in the same transaction as the row: the rfqs table has
   no such columns and a link to an opportunity or a party must read back after
   a restart. */
const RFQ_CATALOG_PREFIX = "irx:rfqcatalog:";

/* The channel an alert (a notification) names is kept in `meta` under
   `irx:alertmeta:<id>` in the same transaction as the row: the alerts table
   has no channel column and a notification must read back on its channel after
   a restart. */
const ALERT_META_PREFIX = "irx:alertmeta:";

let contactEmailReady = false;

/* Migration 001 predates several fields on the current case model. Keep the full
   case payload in its existing note column under a versioned marker, while the
   typed columns remain queryable and authoritative for their shared fields. Legacy
   plain-text notes still read as notes and are wrapped on the next normal write. */
const REQUEST_NOTE_PREFIX = "IRX_REQUEST_V1:";

function requestNote(request) {
  /* The whole request travels in the note column, including its ownerId: a database
     without the proposed 005 column keeps the owner of the request in this payload,
     so a scoped account still reads its own rows after a restart. When the column
     exists it is written too and stays the authoritative copy. */
  const payload = Object.assign({}, request || {});
  return REQUEST_NOTE_PREFIX + JSON.stringify(payload);
}

function requestFromRow(row) {
  const source = row && typeof row === "object" ? row : {};
  const rawNote = String(source.note || "");
  let payload = {};
  let hasPayload = false;
  if (rawNote.indexOf(REQUEST_NOTE_PREFIX) === 0) {
    try {
      const parsed = JSON.parse(rawNote.slice(REQUEST_NOTE_PREFIX.length));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        payload = parsed;
        hasPayload = true;
      }
    } catch (err) {}
  }
  const date = source.due_date;
  let dueDate = "";
  if (date) {
    const parsedDate = date instanceof Date ? date : new Date(date);
    dueDate = isNaN(parsedDate.getTime()) ? String(date) :
      parsedDate.toISOString().slice(0, 10);
  }
  return Object.assign({}, payload, {
    id: source.id,
    code: source.code || payload.code || source.id,
    buyerId: source.buyer_id || payload.buyerId || "",
    product: source.product || payload.product || "",
    qty: source.qty === null || source.qty === undefined ? (payload.qty || "") : source.qty,
    unit: source.unit || payload.unit || "",
    quality: source.quality || payload.quality || "",
    packing: source.packing || payload.packing || "",
    originCountry: source.origin_country || payload.originCountry || "",
    destCountry: source.dest_country || payload.destCountry || "",
    incoterm: source.incoterm || payload.incoterm || "",
    port: source.port || payload.port || "",
    dueDate: dueDate || payload.dueDate || "",
    paymentTerms: source.payment_terms || payload.paymentTerms || "",
    status: source.status || payload.status || "received",
    ownerRole: source.owner_role || payload.ownerRole || "",
    note: hasPayload ? String(payload.note || "") : rawNote,
    updatedAt: Number(source.updated_ms || payload.updatedAt || 0),
    ownerId: source.owner_id || payload.ownerId || ""
  });
}

/* The structured payment term of an offer travels in its existing free text
   column under a versioned marker: no column is added, and a plain text term
   written by an older row is still read exactly as it was. */
const OFFER_PAY_PREFIX = "IRX_PAY_V1:";

function offerPayText(offer) {
  if (offer && offer.payment && typeof offer.payment === "object") {
    const one = paymentterms.view(offer.payment);
    if (one) return OFFER_PAY_PREFIX + JSON.stringify(one);
  }
  return offer && offer.paymentTerms ? String(offer.paymentTerms) : null;
}

function offerPaid(raw) {
  const value = String(raw || "");
  if (value.indexOf(OFFER_PAY_PREFIX) !== 0) {
    return { payment: null, text: value };
  }
  try {
    const payment = paymentterms.view(JSON.parse(value.slice(OFFER_PAY_PREFIX.length)));
    if (!payment) return { payment: null, text: value };
    return { payment: payment, text: paymentterms.line(payment) };
  } catch (err) {
    return { payment: null, text: value };
  }
}

function requestSqlDate(value) {
  const text = String(value || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const parsed = new Date(text + "T00:00:00Z");
  return !isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === text ? text : null;
}

async function writeOwner(client, table, row, at) {
  if (!row || !row.id) return;
  const value = String(row.ownerId || "");
  /* P1 — durable ownership without a schema change: the owner id of the row is kept
     in the `meta` table (made by this file on every database) under
     `irx:own:<table>:<id>` inside the same transaction as the row itself. A row
     written with no owner has its key removed, so the copy never contradicts the
     row; a restart on a database without migration 005 reads the owner back. */
  const payloadKey = "irx:own:" + table + ":" + String(row.id);
  if (value) {
    await client.query(
      "insert into meta (key, value) values ($1,$2) on conflict (key) do update set value = excluded.value",
      [payloadKey, JSON.stringify({ table: table, id: String(row.id), ownerId: value })]
    );
  } else {
    await client.query("delete from meta where key = $1", [payloadKey]);
  }
  /* Only the five tables that carry the column: an offer has no `owner_id` column,
     and its owner lives in the index alone. Asking a table without the column for
     it would stop the whole write; not writing an offer's owner in the index made
     a buyer-side offer unseen by its own account after a restart. */
  if (!ownerReady || OWNER_TABLES.indexOf(table) === -1) return;
  /* A change that has not moved the owner is not a second write. */
  const found = await client.query("select owner_id from " + table + " where id = $1",
    [String(row.id)]);
  const held = found.rows.length ? String(found.rows[0].owner_id || "") : "";
  if (held === value) return;
  await client.query("update " + table + " set owner_id = $2 where id = $1",
    [String(row.id), value]);
}

function pad(index) {
  const n = index + 1;
  return n < 10 ? "0" + n : String(n);
}

/* The app's own tables and the rows it owns: the server's start-up creates these
   only when the owner has turned the maintenance flag on (`IRX_SCHEMA_INIT=1`),
   or on a fresh database that holds no schema at all (a preview's memory
   stand-in). On a database that already has tables, start-up performs no DDL —
   the migrations are the way schema moves, and a table the migration adds is
   never made silently by a boot. With the flag off, a missing expected table
   makes the process fail closed, naming it. */
async function ensure(pool) {
  const schemaFlag = String(process.env.IRX_SCHEMA_INIT || "").trim() === "1";
  if (!schemaFlag) {
    const existing = await pool.query(
      "select table_name from information_schema.tables where table_schema = 'public'");
    const names = (existing.rows || []).map(function (row) { return String(row.table_name); });
    if (names.length === 0) {
      /* A fresh database: nothing to protect, so the base schema is made once. */
      for (const statement of SCHEMA) await pool.query(statement);
      for (const statement of COLUMNS) await pool.query(statement);
    } else {
      if (names.indexOf("meta") === -1) {
        const err = new Error("the database has tables but no meta table: " +
          "run the migration (tools/migrate.js) or set IRX_SCHEMA_INIT=1");
        err.missing = "meta";
        throw err;
      }
      const missingTables = TABLES.filter(function (table) {
        return table !== "meta" && names.indexOf(table) === -1;
      });
      if (missingTables.length) {
        const err = new Error("the database is missing its tables: " + missingTables.join(", ") +
          " (run the migration or set IRX_SCHEMA_INIT=1)");
        err.missing = missingTables.join(", ");
        throw err;
      }
    }
  } else {
    for (const statement of SCHEMA) {
      await pool.query(statement);
    }
    for (const statement of COLUMNS) {
      await pool.query(statement);
    }
  }
  /* Every table the trade core needs, read once: a database with the migration
     has all six, and a database without it has none of them. The list is the
     migration's, so a table added to one has to be added here in the same
     change. */
  const found = await pool.query(
    "select to_regclass('public.' || name) as present from unnest($1::text[]) as name",
    [TRADE_TABLES]
  );
  tradeReady = (found.rows || []).every(function (row) { return Boolean(row.present); });

  /* The trade core's own columns, read once with the tables: a table made by the
     migration without the column beside it is a table to write without it. */
  const held = await Promise.all(Object.keys(TRADE_COLUMNS).map(function (key) {
    const pair = TRADE_COLUMNS[key];
    return pool.query(
      "select 1 from information_schema.columns where table_schema = 'public'" +
        " and table_name = $1 and column_name = $2",
      [pair[0], pair[1]]
    ).then(function (out) { return { key: key, present: Boolean(out.rows.length) }; });
  }));
  tradeColumns = { dealCase: false, dealRoad: false, offerCost: false };
  held.forEach(function (one) { tradeColumns[one.key] = one.present; });

  /* The person a row belongs to, read once with the same kind of question: a table
     without the column is one to write without it. */
  const owners = await pool.query(
    "select table_name from information_schema.columns where table_schema = 'public'" +
      " and column_name = 'owner_id' and table_name = any($1::text[])",
    [OWNER_TABLES]
  );
  ownerReady = OWNER_TABLES.every(function (table) {
    return owners.rows.some(function (row) { return row.table_name === table; });
  });

  /* The five indexes, counted once with the columns: the number tells a page which of
     the two the database really has, without a name. */
  const indexes = await pool.query(
    "select indexname from pg_indexes where schemaname = 'public'" +
      " and indexname = any($1::text[])",
    [OWNER_INDEXES]
  );
  ownerIndexes = (indexes.rows || []).length;

  /* The email column of a contact, read once with the same question: a database
     without migration 001 keeps the email in the contact's card and never
     writes a column that is not there. */
  const emails = await pool.query(
    "select 1 from information_schema.columns where table_schema = 'public'" +
      " and table_name = 'contacts' and column_name = 'email'"
  );
  contactEmailReady = emails.rows.length > 0;
}

async function isEmpty(pool) {
  const result = await pool.query("select count(*)::int as n from units");
  return Number(result.rows[0].n) === 0;
}

async function readVersion(pool) {
  const result = await pool.query("select value from meta where key = 'version'");
  return result.rows.length ? Number(result.rows[0].value) || 1 : 1;
}

async function writeVersion(client, version) {
  await client.query(
    "insert into meta (key, value) values ('version', $1) on conflict (key) do update set value = excluded.value",
    [String(version)]
  );
}

/* The id a product or a channel is stored under: the id the record already
   carries, so one removed from the middle of the list never hands its id to the
   next record; a record saved before ids existed still gets the id of its place,
   so it is found again rather than written over the record beside it. */
function productId(product, at) {
  return String((product && product.id) || "p" + pad(at));
}

function channelId(channel, at) {
  return String((channel && channel.id) || "c" + pad(at));
}

/* The window a capped list is pruned inside, or null when the page carries the
   whole list: one list, so the read and the delete cannot disagree. */
function windowOf(table) {
  return WINDOW[table] || null;
}

/* The key that identifies a row, and which rows a change says the table holds:
   the id of each record, and for the two lists that have no id of their own the
   id the write gives them. One list, so a delete cannot look at a column that
   no table has. */
const KEY = { units: "id", buyers: "id", suppliers: "id", rfqs: "id", deals: "id", tasks: "id",
  alerts: "id", messages: "id", products: "id", channels: "id", trash: "id", contacts: "id",
  suppliers_intake: "id", seq: "kind", requests: "id", offers: "id", auctions: "id",
  participants: "id", bids: "id" };

const HOLD = {
  units: function (doc) { return (doc.units || []).map(function (row) { return row.id; }); },
  buyers: function (doc) { return (doc.buyers || []).map(function (row) { return row.id; }); },
  suppliers: function (doc) { return (doc.suppliers || []).map(function (row) { return row.id; }); },
  rfqs: function (doc) { return (doc.rfqs || []).map(function (row) { return row.id; }); },
  deals: function (doc) { return (doc.deals || []).map(function (row) { return row.id; }); },
  tasks: function (doc) { return (doc.tasks || []).map(function (row) { return row.id; }); },
  alerts: function (doc) { return (doc.alerts || []).map(function (row) { return row.id; }); },
  messages: function (doc) { return (doc.messages || []).map(function (row) { return row.id; }); },
  products: function (doc) { return (doc.products || []).map(productId); },
  channels: function (doc) { return (doc.channels || []).map(channelId); },
  trash: function (doc) { return (doc.trash || []).slice(0, 120).map(function (row) { return row.id; }); },
  contacts: function (doc) {
    return (doc.contacts || []).slice(0, 500).map(function (row) {
      return row.id || "C-" + String(row.name || "").slice(0, 20);
    });
  },
  suppliers_intake: function (doc) {
    return (doc.intake || []).slice(0, 500).map(function (row) {
      return row.id || "SUP-INT-" + (Number(row.at) || 0);
    });
  },
  seq: function (doc) { return Object.keys(doc.seq || {}); },
  requests: function (doc) { return (doc.requests || []).map(function (row) { return row.id; }); },
  offers: function (doc) { return (doc.offers || []).map(function (row) { return row.id; }); },
  auctions: function (doc) { return (doc.auctions || []).map(function (row) { return row.id; }); },
  participants: function (doc) { return (doc.participants || []).map(function (row) { return row.id; }); },
  bids: function (doc) { return (doc.bids || []).map(function (row) { return row.id; }); }
};

/* The trade core tables, written and pruned only where the migration has made
   them. A list is capped like the others: the page is shown the newest rows, and
   the delete looks at the same window, so a row outside the window is kept. */
const TRADE = { requests: { on: "updated_ms", cap: 500 },
  offers: { on: "updated_ms", cap: 500 },
  auctions: { on: "updated_ms", cap: 200 },
  participants: { on: "updated_ms", cap: 2000 },
  bids: { on: "at_ms", cap: 1000 } };

/* The lists the document only carries the newest of, and the column that says
   which is newer: the same numbers read() gives the page, so the delete and the
   read look at one window and cannot disagree. */
const WINDOW = { messages: { on: "at_ms", cap: 80 }, contacts: { on: "at_ms", cap: 500 },
  trash: { on: "at_ms", cap: 120 }, suppliers_intake: { on: "at_ms", cap: 500 },
  requests: TRADE.requests, offers: TRADE.offers, auctions: TRADE.auctions,
  participants: TRADE.participants, bids: TRADE.bids };

/* The rows this change no longer holds: removed after the writes, inside the
   same transaction. A row that is still in the document keeps its id, its
   created_at and its revision, and a row that is gone is the only one deleted.
   On a list the document only carries the newest cap rows; the database picks
   that window with the same order as the read, and only a row missing from the
   document inside the window is deleted. A row older than the window was never
   shown in the document, so it is kept rather than deleted. */
/* The two document names that are not physical PostgreSQL table names. Keep
   the document keys for HOLD and WINDOW, and use the physical names in SQL. */
const TRADE_SQL_TABLE = { participants: "auction_participants", bids: "auction_bids" };

async function dropMissing(client, table, keys) {
  const sqlTable = TRADE_SQL_TABLE[table] || table;
  const held = [keys.map(String)];
  const window = WINDOW[table];
  if (!window) {
    await client.query("delete from " + sqlTable + " where " + KEY[table] + " <> all($1::text[])", held);
    return;
  }
  /* A capped list is pruned only inside its current read window: the newest
     `cap` rows are chosen by the database with the same order the read uses,
     and only a row missing from the document and still inside that window can
     be removed. Rows older than the window are never touched. */
  const key = KEY[table];
  const on = window.on;
  const cap = Number(window.cap) || 0;
  await client.query(
    "delete from " + sqlTable + " where " + key + " <> all($1::text[]) and " + key +
    " in (select " + key + " from " + sqlTable + " order by " + on + " desc, " + key +
    " desc limit " + cap + ")",
    held);
}

/* The cost lines beside a price, as one plain object: a line that is a number is
   kept, and a line that is missing or is not a number is left out — a cost nobody
   gave is not a zero, and a zero would be a price nobody quoted. */
function costOf(cost) {
  const body = cost && typeof cost === "object" ? cost : {};
  const out = {};
  ["freight", "insurance", "packingCost", "handling", "documentsCost"]
    .forEach(function (line) {
    const value = body[line];
    if (value === null || value === undefined || value === "") return;
    const n = Number(value);
    if (isFinite(n)) out[line] = n;
  });
  return out;
}

/* A deal is written with the columns this database has: its own eight, and — only
   where the migration made them — the case it was made on and the state of its
   road as one value. The statement is built from the list, so a column that is
   not there is never named in it, and the deal's stage is written either way. */
async function writeDeal(client, deal) {
  const columns = ["id", "product", "buyer_company", "supplier_name", "value",
    "commission", "fee", "stage"];
  const values = [deal.id, deal.product, deal.buyerCompany, deal.supplierName,
    deal.value || 0, deal.commission || 0, deal.fee || 0, deal.stage];
  if (tradeColumns.dealCase) {
    columns.push("request_id");
    values.push(deal.requestId || null);
  }
  if (tradeColumns.dealRoad) {
    columns.push("road");
    values.push(JSON.stringify({
      status: deal.status || "",
      lostReason: deal.lostReason || "",
      qualified: Boolean(deal.qualified),
      history: Array.isArray(deal.history) ? deal.history : [],
      /* The offer the deal was made on and the supplier behind it: two relations
         the eight columns do not hold, kept in the road's own JSON beside its
         state, so a deal read back after a restart is still the deal of its offer
         and its supplier (and a supplier's own account still reads its shipments).
         A row saved before these keys existed reads as "" — no relation guessed. */
      offerId: deal.offerId || "",
      supplierId: deal.supplierId || "",
      /* The delivery commitment the buyer reads after the offer is chosen: kept
         in the road's own JSON beside the state, so it comes back after a
         restart with no new column. A deal with none reads null, not a guess. */
      delivery: deal.delivery && typeof deal.delivery === "object" ? {
        incoterm: deal.delivery.incoterm || "",
        deliveryPlace: deal.delivery.deliveryPlace || "",
        port: deal.delivery.port || "",
        destCountry: deal.delivery.destCountry || "",
        readyDays: Number(deal.delivery.readyDays) || 0,
        transitDays: Number(deal.delivery.transitDays) || 0
      } : null
    }));
  }
  const marks = values.map(function (_, at) { return "$" + (at + 1); });
  const updates = columns.slice(1).map(function (name) {
    return name + " = excluded." + name;
  });
  await client.query(
    "insert into deals (" + columns.join(", ") + ") values (" + marks.join(",") + ")" +
      " on conflict (id) do update set " + updates.join(", ") + ", rev = deals.rev + 1",
    values
  );
}

async function write(client, doc, full, audit) {
  if (full) {
    await client.query("delete from activity");
  }

  /* No table is emptied here: every row below is written as an upsert on its
     own key, and the rows this change no longer holds are removed at the end of
     this function, in the same transaction. */

  for (const unit of doc.units || []) {
    await client.query(
      "insert into units (id, fa, en, status, task_fa, task_en, outputs, rate, month_cost, last_minutes) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)" +
        " on conflict (id) do update set fa = excluded.fa, en = excluded.en, status = excluded.status," +
        " task_fa = excluded.task_fa, task_en = excluded.task_en, outputs = excluded.outputs," +
        " rate = excluded.rate, month_cost = excluded.month_cost, last_minutes = excluded.last_minutes," +
        " rev = units.rev + 1",
      [
        unit.id,
        unit.name.fa,
        unit.name.en,
        unit.status,
        unit.task ? unit.task.fa : null,
        unit.task ? unit.task.en : null,
        unit.outputs || 0,
        unit.rate || 0,
        unit.monthCost || 0,
        unit.last || 0
      ]
    );
    await writeOwner(client, "units", unit);
  }

  for (const buyer of doc.buyers || []) {
    await client.query(
      "insert into buyers (id, company, country_fa, country_en, city, industry_fa, industry_en, product, stage, value, score, verified, last_minutes, email) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)" +
        " on conflict (id) do update set company = excluded.company, country_fa = excluded.country_fa," +
        " country_en = excluded.country_en, city = excluded.city, industry_fa = excluded.industry_fa," +
        " industry_en = excluded.industry_en, product = excluded.product, stage = excluded.stage," +
        " value = excluded.value, score = excluded.score, verified = excluded.verified," +
        " last_minutes = excluded.last_minutes, email = excluded.email," +
        " rev = buyers.rev + 1",
      [
        buyer.id,
        buyer.company,
        buyer.country ? buyer.country.fa : null,
        buyer.country ? buyer.country.en : null,
        buyer.city || null,
        buyer.industry ? buyer.industry.fa : null,
        buyer.industry ? buyer.industry.en : null,
        buyer.product || null,
        buyer.stage || "lead",
        buyer.value || 0,
        buyer.score || 0,
        Boolean(buyer.verified),
        buyer.last || 0,
        buyer.email || null
      ]
    );
    await writeOwner(client, "buyers", buyer);
  }

  for (const supplier of doc.suppliers || []) {
    await client.query(
      "insert into suppliers (id, name, city_fa, city_en, product, level, capacity, moq, score) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)" +
        " on conflict (id) do update set name = excluded.name, city_fa = excluded.city_fa," +
        " city_en = excluded.city_en, product = excluded.product, level = excluded.level," +
        " capacity = excluded.capacity, moq = excluded.moq, score = excluded.score," +
        " rev = suppliers.rev + 1",
      [
        supplier.id,
        supplier.name,
        supplier.city ? supplier.city.fa : null,
        supplier.city ? supplier.city.en : null,
        supplier.product || null,
        supplier.level || 0,
        supplier.capacity || null,
        supplier.moq || null,
        supplier.score || 0
      ]
    );
    await writeOwner(client, "suppliers", supplier);
  }

  const heldCatalogs = [];
  for (const rfq of doc.rfqs || []) {
    await client.query(
      "insert into rfqs (id, product, qty, dest_fa, dest_en, buyer, due_in_days, matched, quotes, stage, source) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)" +
        " on conflict (id) do update set product = excluded.product, qty = excluded.qty," +
        " dest_fa = excluded.dest_fa, dest_en = excluded.dest_en, buyer = excluded.buyer," +
        " due_in_days = excluded.due_in_days, matched = excluded.matched, quotes = excluded.quotes," +
        " stage = excluded.stage, source = excluded.source, rev = rfqs.rev + 1",
      [
        rfq.id,
        rfq.product,
        rfq.qty || null,
        rfq.dest ? rfq.dest.fa : null,
        rfq.dest ? rfq.dest.en : null,
        rfq.buyer || null,
        rfq.dueInDays || 0,
        rfq.matched || 0,
        rfq.quotes || 0,
        rfq.stage || "new",
        rfq.source || "manual"
      ]
    );
    await writeOwner(client, "rfqs", rfq);
    const catalog = {
      catalogRef: String(rfq.catalogRef || "").slice(0, 80),
      catalogType: String(rfq.catalogType || "").slice(0, 20),
      catalogStatus: String(rfq.catalogStatus || "").slice(0, 20),
      catalogLinkedAt: Number(rfq.catalogLinkedAt) || 0,
      catalogLinkedBy: String(rfq.catalogLinkedBy || "").slice(0, 80),
      history: Array.isArray(rfq.history) ? rfq.history.slice(0, 30) : []
    };
    if (catalog.catalogRef || catalog.catalogStatus) {
      heldCatalogs.push(RFQ_CATALOG_PREFIX + String(rfq.id));
      await client.query(
        "insert into meta (key, value) values ($1,$2) on conflict (key) do update set value = excluded.value",
        [RFQ_CATALOG_PREFIX + String(rfq.id), JSON.stringify(catalog)]
      );
    }
  }
  /* A catalogue link whose RFQ is no longer in the document goes with it, so no
     stale link is left in `meta` after the row is pruned. */
  const staleCatalogs = await client.query(
    "select key, value from meta where key like $1", [RFQ_CATALOG_PREFIX + "%"]);
  for (const row of (staleCatalogs.rows || [])) {
    const key = String(row.key || "");
    if (key && heldCatalogs.indexOf(key) === -1) {
      await client.query("delete from meta where key = $1", [key]);
    }
  }

  /* ---- the trade core, when the migration has made its tables ----
     A case, its offers, an auction and the bids on it. The order below follows
     the references: a case before the offers that point at it, the request and
     the RFQ before the auction, the auction before its bids. Nothing here is
     deleted and re-inserted: each row is an upsert on its own id, and the rows
     this change no longer holds are pruned at the end of the transaction. */
  if (tradeReady) {
    for (const request of doc.requests || []) {
      await client.query(
        "insert into requests (id, code, buyer_id, product, qty, unit, quality, packing, origin_country, dest_country, incoterm, port, due_date, payment_terms, status, owner_role, note, updated_ms)" +
          " values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)" +
          " on conflict (id) do update set code = excluded.code, buyer_id = excluded.buyer_id," +
          " product = excluded.product, qty = excluded.qty, unit = excluded.unit," +
          " quality = excluded.quality, packing = excluded.packing," +
          " origin_country = excluded.origin_country, dest_country = excluded.dest_country," +
          " incoterm = excluded.incoterm, port = excluded.port, due_date = excluded.due_date," +
          " payment_terms = excluded.payment_terms, status = excluded.status," +
          " owner_role = excluded.owner_role, note = excluded.note," +
          " updated_ms = excluded.updated_ms, rev = requests.rev + 1",
        [
          String(request.id),
          String(request.code || request.id),
          request.buyerId || null,
          String(request.product || ""),
          request.qty === null || request.qty === undefined ? null : String(request.qty),
          request.unit || null,
          request.quality || null,
          request.packing || null,
          request.originCountry || null,
          request.destCountry || null,
          request.incoterm || null,
          request.port || null,
          requestSqlDate(request.dueDate),
          request.paymentTerms || null,
          String(request.status || "received"),
          request.ownerRole || null,
          requestNote(request),
          Number(request.updatedAt || request.at || 0)
        ]
      );
      await writeOwner(client, "requests", request);
    }

    for (const offer of doc.offers || []) {
      await client.query(
        "insert into offers (id, offer_no, request_id, supplier_id, side, price, currency, unit, qty, specs, quality, packing, incoterm, ready_days, transit_days, valid_until, payment_terms, documents, extra_cost, status, version, updated_ms)" +
          " values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)" +
          " on conflict (id) do update set offer_no = excluded.offer_no," +
          " request_id = excluded.request_id, supplier_id = excluded.supplier_id," +
          " side = excluded.side, price = excluded.price, currency = excluded.currency," +
          " unit = excluded.unit, qty = excluded.qty, specs = excluded.specs," +
          " quality = excluded.quality, packing = excluded.packing, incoterm = excluded.incoterm," +
          " ready_days = excluded.ready_days, transit_days = excluded.transit_days," +
          " valid_until = excluded.valid_until, payment_terms = excluded.payment_terms," +
          " documents = excluded.documents, extra_cost = excluded.extra_cost," +
          " status = excluded.status, version = excluded.version," +
          " updated_ms = excluded.updated_ms, rev = offers.rev + 1",
        [
          String(offer.id),
          String(offer.no || offer.id),
          String(offer.requestId),
          offer.supplierId || null,
          String(offer.side || "supplier"),
          offer.price === null || offer.price === undefined ? null : Number(offer.price),
          offer.currency || null,
          offer.unit || null,
          offer.qty === null || offer.qty === undefined ? null : String(offer.qty),
          offer.specs || null,
          offer.quality || null,
          offer.packing || null,
          offer.incoterm || null,
          Number.isFinite(Number(offer.readyDays)) ? Number(offer.readyDays) : null,
          Number.isFinite(Number(offer.transitDays)) ? Number(offer.transitDays) : null,
          offer.validUntil || null,
          offerPayText(offer),
          offer.documents || null,
          Number(offer.extraCost || 0),
          String(offer.status || "received"),
          Number(offer.version || 1),
          Number(offer.updatedAt || offer.at || 0)
        ]
      );
      /* What the offer really costs beside its price: written only where the
         proposed 004 has made the column, in the same transaction. An offer on a
         database without it keeps its price, and its missing lines are named
         missing rather than added as zero. */
      if (tradeColumns.offerCost) {
        await client.query("update offers set cost = $2 where id = $1",
          [String(offer.id), JSON.stringify(costOf(offer.cost))]);
      }
      /* The offer table has no `owner_id` column: the account that made a
         buyer-side offer is kept in the same payload the five lists use, in this
         transaction, so the account reads its own offer after a restart. */
      await writeOwner(client, "offers", offer);
    }

    for (const auction of doc.auctions || []) {
      await client.query(
        "insert into auctions (id, code, rfq_id, request_id, buyer_id, product, qty, unit, currency, incoterm, origin_country, dest_country, delivery_place, payment_terms, type, status, show_rank, rounds, opens_at_ms, closes_at_ms, mandatory, weights, chosen_bid_id, chosen_reason, owner_role, updated_ms)" +
          " values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26)" +
          " on conflict (id) do update set code = excluded.code, rfq_id = excluded.rfq_id," +
          " request_id = excluded.request_id, buyer_id = excluded.buyer_id," +
          " product = excluded.product, qty = excluded.qty, unit = excluded.unit," +
          " currency = excluded.currency, incoterm = excluded.incoterm," +
          " origin_country = excluded.origin_country, dest_country = excluded.dest_country," +
          " delivery_place = excluded.delivery_place, payment_terms = excluded.payment_terms," +
          " type = excluded.type, status = excluded.status, show_rank = excluded.show_rank," +
          " rounds = excluded.rounds, opens_at_ms = excluded.opens_at_ms," +
          " closes_at_ms = excluded.closes_at_ms, chosen_bid_id = excluded.chosen_bid_id," +
          " chosen_reason = excluded.chosen_reason, owner_role = excluded.owner_role," +
          " updated_ms = excluded.updated_ms, rev = auctions.rev + 1",
        [
          String(auction.id),
          String(auction.code || auction.id),
          String(auction.rfqId),
          auction.requestId || null,
          auction.buyerId || null,
          String(auction.product || ""),
          Number(auction.qty || 0),
          auction.unit || null,
          String(auction.currency || ""),
          auction.incoterm || null,
          auction.originCountry || null,
          auction.destCountry || null,
          auction.deliveryPlace || null,
          auction.paymentTerms || null,
          String(auction.type || "sealed"),
          String(auction.status || "draft"),
          Boolean(auction.showRank),
          Number(auction.rounds || 0),
          Number(auction.opensAt || 0),
          Number(auction.closesAt || 0),
          JSON.stringify(auction.mandatory || []),
          JSON.stringify(auction.weights || {}),
          auction.chosenBidId || null,
          auction.chosenReason || null,
          auction.ownerRole || null,
          Number(auction.updatedAt || auction.at || 0)
        ]
      );
    }

    for (const participant of doc.participants || []) {
      await client.query(
        "insert into auction_participants (id, auction_id, supplier_id, status, invited_at_ms, accepted_at_ms, removed_reason, updated_ms)" +
          " values ($1,$2,$3,$4,$5,$6,$7,$8)" +
          " on conflict (id) do update set auction_id = excluded.auction_id," +
          " supplier_id = excluded.supplier_id, status = excluded.status," +
          " invited_at_ms = excluded.invited_at_ms, accepted_at_ms = excluded.accepted_at_ms," +
          " removed_reason = excluded.removed_reason, updated_ms = excluded.updated_ms," +
          " rev = auction_participants.rev + 1",
        [
          String(participant.id),
          String(participant.auctionId),
          String(participant.supplierId),
          String(participant.status || "invited"),
          Number(participant.invitedAt || 0),
          participant.acceptedAt ? Number(participant.acceptedAt) : null,
          participant.removedReason || null,
          Number(participant.updatedAt || participant.invitedAt || 0)
        ]
      );
    }

    /* A bid is a row per version, never an overwrite: the version a supplier
       gave earlier stays as it was, so nobody can quietly change a price that a
       decision was made on. */
    for (const bid of doc.bids || []) {
      await client.query(
        "insert into auction_bids (id, auction_id, supplier_id, participant_id, version, at_ms, price, currency, qty, unit, incoterm, ready_days, transit_days, freight, insurance, payment_terms, quality, valid_until_ms, documents, notes, request_key, status, updated_ms)" +
          " values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)" +
          " on conflict (id) do update set auction_id = excluded.auction_id," +
          " supplier_id = excluded.supplier_id, participant_id = excluded.participant_id," +
          " version = excluded.version, at_ms = excluded.at_ms, price = excluded.price," +
          " currency = excluded.currency, qty = excluded.qty, unit = excluded.unit," +
          " incoterm = excluded.incoterm, ready_days = excluded.ready_days," +
          " transit_days = excluded.transit_days, freight = excluded.freight," +
          " insurance = excluded.insurance, payment_terms = excluded.payment_terms," +
          " quality = excluded.quality, valid_until_ms = excluded.valid_until_ms," +
          " documents = excluded.documents, notes = excluded.notes," +
          " request_key = excluded.request_key, status = excluded.status," +
          " updated_ms = excluded.updated_ms, rev = auction_bids.rev + 1",
        [
          String(bid.id),
          String(bid.auctionId),
          String(bid.supplierId),
          String(bid.participantId || "PART-" + bid.auctionId + "-" + bid.supplierId),
          Number(bid.version || 1),
          Number(bid.at || 0),
          Number(bid.price || 0),
          String(bid.currency || ""),
          Number(bid.qty || 0),
          bid.unit || null,
          bid.incoterm || null,
          Number.isFinite(Number(bid.readyDays)) ? Number(bid.readyDays) : null,
          Number.isFinite(Number(bid.transitDays)) ? Number(bid.transitDays) : null,
          Number.isFinite(Number(bid.freight)) ? Number(bid.freight) : null,
          Number.isFinite(Number(bid.insurance)) ? Number(bid.insurance) : null,
          bid.paymentTerms || null,
          bid.quality || null,
          Number(bid.validUntil || 0),
          bid.documents || null,
          bid.notes || null,
          bid.requestKey || null,
          String(bid.status || "received"),
          Number(bid.updatedAt || bid.at || 0)
        ]
      );
    }
  }

  for (const deal of doc.deals || []) {
    await writeDeal(client, deal);
    await writeOwner(client, "deals", deal);
  }

  for (const task of doc.tasks || []) {
    await client.query(
      "insert into tasks (id, title, owner, due_in_days, status) values ($1,$2,$3,$4,$5)" +
        " on conflict (id) do update set title = excluded.title, owner = excluded.owner," +
        " due_in_days = excluded.due_in_days, status = excluded.status," +
        " rev = tasks.rev + 1",
      [task.id, task.title, task.owner, task.dueInDays || 0, task.status || "open"]
    );
    await writeOwner(client, "tasks", task);
  }

  const heldAlertMeta = [];
  for (const alert of doc.alerts || []) {
    await client.query(
      "insert into alerts (id, level, fa, en, ref, age_minutes, done) values ($1,$2,$3,$4,$5,$6,$7)" +
        " on conflict (id) do update set level = excluded.level, fa = excluded.fa, en = excluded.en," +
        " ref = excluded.ref, age_minutes = excluded.age_minutes, done = excluded.done," +
        " rev = alerts.rev + 1",
      [alert.id, alert.level, alert.fa, alert.en, alert.ref, alert.age || 0, Boolean(alert.done)]
    );
    await writeOwner(client, "alerts", alert);
    const channel = String(alert.channel || "").slice(0, 20);
    if (channel) {
      heldAlertMeta.push(ALERT_META_PREFIX + String(alert.id));
      await client.query(
        "insert into meta (key, value) values ($1,$2) on conflict (key) do update set value = excluded.value",
        [ALERT_META_PREFIX + String(alert.id), JSON.stringify({ channel: channel })]
      );
    }
  }
  /* A channel whose alert is no longer in the document goes with it, so no
     stale channel is left in `meta` after the row is pruned. */
  const staleAlertMeta = await client.query(
    "select key, value from meta where key like $1", [ALERT_META_PREFIX + "%"]);
  for (const row of (staleAlertMeta.rows || [])) {
    const key = String(row.key || "");
    if (key && heldAlertMeta.indexOf(key) === -1) {
      await client.query("delete from meta where key = $1", [key]);
    }
  }

  for (const message of doc.messages || []) {
    await client.query(
      "insert into messages (id, dir, at_ms, fa, en, buyer, read) values ($1,$2,$3,$4,$5,$6,$7)" +
        " on conflict (id) do update set dir = excluded.dir, at_ms = excluded.at_ms," +
        " fa = excluded.fa, en = excluded.en, buyer = excluded.buyer, read = excluded.read," +
        " rev = messages.rev + 1",
      [
        message.id,
        message.dir || "out",
        message.at || Date.now(),
        message.fa || "",
        message.en || "",
        message.buyer || "",
        Boolean(message.read)
      ]
    );
    const review = {
      held: Boolean(message.held),
      flags: message.flags && typeof message.flags === "object" ? message.flags : null,
      to: String(message.to || "").slice(0, 120),
      channel: String(message.channel || "").slice(0, 20),
      reviewedBy: String(message.reviewedBy || "").slice(0, 80),
      reviewedAt: Number(message.reviewedAt) || 0,
      reviewDecision: String(message.reviewDecision || "").slice(0, 20),
      rejected: Boolean(message.rejected)
    };
    const hasReview = review.held || review.flags || review.to || review.channel ||
      review.reviewedBy || review.reviewedAt || review.reviewDecision || review.rejected;
    if (hasReview) {
      await client.query(
        "insert into meta (key, value) values ($1,$2) on conflict (key) do update set value = excluded.value",
        [MESSAGE_REVIEW_PREFIX + String(message.id), JSON.stringify(review)]
      );
    }
    await writeOwner(client, "messages", message);
  }
  /* A review row goes only when its message row is really gone (or was already
     removed by the capped prune): a message older than the read window still
     keeps its held flags and review, instead of losing them on the next write. */
  await client.query(
    "delete from meta where key like ($1 || '%') and substring(key from char_length($1) + 1) " +
    "not in (select id from messages)", [MESSAGE_REVIEW_PREFIX]);

  /* The address book: each name with its short title and the way to reach it.
     The whole card is kept in `meta` under `irx:contactcard:<id>` in the same
     transaction as the row, and the normalised email is written in its own
     column where migration 001 made it, so the unique index there is the one
     that refuses a second contact with the same address. */
  for (const contact of (doc.contacts || []).slice(0, 500)) {
    const contactId = String(contact.id || "C-" + String(contact.name || "").slice(0, 20));
    const email = contact.email
      ? String(registry.emailOf(contact.email) || contact.email).trim().slice(0, 160) : "";
    const card = {
      company: String(contact.company || "").slice(0, 120),
      country: String(contact.country || "").slice(0, 60),
      city: String(contact.city || "").slice(0, 80),
      phone: String(contact.phone || "").slice(0, 40),
      email: email,
      role: String(contact.role || "").slice(0, 80),
      language: String(contact.language || "").slice(0, 20),
      tags: Array.isArray(contact.tags)
        ? contact.tags.slice(0, 12).map(function (tag) { return String(tag).slice(0, 30); }) : [],
      status: String(contact.status || "").slice(0, 20),
      note: String(contact.note || "").slice(0,400),
      accounts: Array.isArray(contact.accounts) ? contact.accounts.slice(0, 10).map(function (one) {
        const account = one && typeof one === "object" ? one : {};
        return { channel: String(account.channel || "").slice(0, 20),
          handle: String(account.handle || "").slice(0, 120),
          label: String(account.label || "").slice(0, 80), at: Number(account.at) || 0 };
      }) : []
    };
    if (contactEmailReady) {
      await client.query(
        "insert into contacts (id, name, title, channel, at_ms, email) values ($1,$2,$3,$4,$5,$6)" +
          " on conflict (id) do update set name = excluded.name, title = excluded.title," +
          " channel = excluded.channel, at_ms = excluded.at_ms, email = excluded.email," +
          " rev = contacts.rev + 1",
        [
          contactId,
          String(contact.name || "").slice(0, 120),
          String(contact.title || "").slice(0, 160),
          String(contact.channel || "").slice(0, 40),
          Number(contact.at) || 0,
          email || null
        ]
      );
    } else {
      await client.query(
        "insert into contacts (id, name, title, channel, at_ms) values ($1,$2,$3,$4,$5)" +
          " on conflict (id) do update set name = excluded.name, title = excluded.title," +
          " channel = excluded.channel, at_ms = excluded.at_ms, rev = contacts.rev + 1",
        [
          contactId,
          String(contact.name || "").slice(0, 120),
          String(contact.title || "").slice(0, 160),
          String(contact.channel || "").slice(0, 40),
          Number(contact.at) || 0
        ]
      );
    }
    await client.query(
      "insert into meta (key, value) values ($1,$2) on conflict (key) do update set value = excluded.value",
      [CONTACT_CARD_PREFIX + contactId, JSON.stringify(card)]
    );
    await writeOwner(client, "contacts", contact);
  }
  /* Cards for contacts that no longer have a row are removed in this
     transaction; a contact restored from trash writes its card with its row. */
  await client.query(
    "delete from meta where key like ($1 || '%') and substring(key from char_length($1) + 1) " +
    "not in (select id from contacts)", [CONTACT_CARD_PREFIX]);

  /* The supplier intake: the two answers a supplier gives, its own private
     details beside them, and the status that decides whether the product may
     appear in the showcase. The whole record is kept in body as well, so a field
     added later is never lost by a column that does not exist yet. */
  for (const item of (doc.intake || []).slice(0, 500)) {
    await client.query(
      "insert into suppliers_intake (id, code, product, country, category, description, status, company, contact, email, phone, at_ms, body) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)" +
        " on conflict (id) do update set code = excluded.code, product = excluded.product," +
        " country = excluded.country, category = excluded.category, description = excluded.description," +
        " status = excluded.status, company = excluded.company, contact = excluded.contact," +
        " email = excluded.email, phone = excluded.phone, at_ms = excluded.at_ms," +
        " body = excluded.body, rev = suppliers_intake.rev + 1",
      [
        /* A record that arrives without its own id gets one from its time, not
           from the moment it is written: the id is then the same on the next
           change, so the row is found again instead of being replaced. */
        String(item.id || "SUP-INT-" + (Number(item.at) || 0)),
        String(item.code || ""),
        String(item.product || ""),
        String(item.country || ""),
        String(item.category || ""),
        String(item.description || ""),
        String(item.status || "submitted"),
        String((item.private && item.private.company) || ""),
        String((item.private && item.private.contact) || ""),
        String((item.private && item.private.email) || ""),
        String((item.private && item.private.phone) || ""),
        Number(item.at) || Date.now(),
        JSON.stringify(item)
      ]
    );
    await writeOwner(client, "intake", {
      id: String(item.id || "SUP-INT-" + (Number(item.at) || 0)),
      ownerId: String(item.ownerId || "")
    });
  }

  /* A product keeps the id it carries: the id is not the place in the list, so
     removing a product from the middle hands no product another one's id. A
     record saved before ids existed still gets the id of its place. */
  const productList = doc.products || [];
  for (let p = 0; p < productList.length; p += 1) {
    const product = productList[p];
    await client.query("insert into products (id, fa, en, grp, ord) values ($1,$2,$3,$4,$5)" +
      " on conflict (id) do update set fa = excluded.fa, en = excluded.en, grp = excluded.grp," +
      " ord = excluded.ord, rev = products.rev + 1", [
      productId(product, p),
      product.fa,
      product.en,
      product.group || null,
      p
    ]);
    await writeOwner(client, "products", {
      id: productId(product, p), ownerId: String(product.ownerId || "")
    });
  }

  const channelList = doc.channels || [];
  for (let c = 0; c < channelList.length; c += 1) {
    const channel = channelList[c];
    await client.query("insert into channels (id, fa, en, spend, leads, deals) values ($1,$2,$3,$4,$5,$6)" +
      " on conflict (id) do update set fa = excluded.fa, en = excluded.en, spend = excluded.spend," +
      " leads = excluded.leads, deals = excluded.deals, rev = channels.rev + 1", [
      channelId(channel, c),
      channel.fa,
      channel.en,
      channel.spend || 0,
      channel.leads || 0,
      channel.deals || 0
    ]);
    await writeOwner(client, "channels", {
      id: channelId(channel, c), ownerId: String(channel.ownerId || "")
    });
  }

  for (const kind of Object.keys(doc.seq || {})) {
    await client.query(
      "insert into seq (kind, value) values ($1,$2) on conflict (kind) do update set value = excluded.value",
      [kind, doc.seq[kind]]
    );
  }

  /* The basket: each deleted record is kept whole, so it can always be put back
     exactly as it was. */
  for (const item of (doc.trash || []).slice(0, 120)) {
    await client.query("insert into trash (id, kind, at_ms, body) values ($1,$2,$3,$4)" +
      " on conflict (id) do update set kind = excluded.kind, at_ms = excluded.at_ms," +
      " body = excluded.body, rev = trash.rev + 1", [
      item.id,
      item.kind || "buyer",
      item.at || Date.now(),
      JSON.stringify(item.record || {})
    ]);
  }

  const latest = full
    ? 0
    : Number((await client.query("select coalesce(max(at_ms),0) as m from activity")).rows[0].m);

  const entries = (doc.log || []).slice().reverse();
  for (const entry of entries) {
    if (entry.at > latest) {
      await client.query(
        "insert into activity (at_ms, fa, en) values ($1,$2,$3) on conflict (at_ms, fa) do nothing",
        [entry.at, entry.fa, entry.en]
      );
    }
  }

  /* The audit trail: written in the same transaction as the change it records,
     so a record and the note of who changed it are kept or lost together. The
     rows are appended, never edited, and no API route writes this table. */
  for (const entry of (Array.isArray(audit) ? audit : [])) {
    if (!tradeReady) break;
    await client.query(
      "insert into audit_event (actor, role, action, source, record_table, record_id, request_id, request_key, result, before, after, ip_hash, note)" +
        " values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)",
      [
        String(entry.actor || "owner").slice(0, 80),
        String(entry.role || "owner").slice(0, 40),
        String(entry.action || "change").slice(0, 60),
        String(entry.source || "api").slice(0, 40),
        entry.recordTable ? String(entry.recordTable).slice(0, 60) : null,
        entry.recordId ? String(entry.recordId).slice(0, 120) : null,
        entry.requestId ? String(entry.requestId).slice(0, 120) : null,
        entry.requestKey ? String(entry.requestKey).slice(0, 120) : null,
        String(entry.result || "ok").slice(0, 20),
        entry.before === undefined ? null : JSON.stringify(entry.before),
        entry.after === undefined ? null : JSON.stringify(entry.after),
        entry.ipHash ? String(entry.ipHash).slice(0, 80) : null,
        entry.note ? String(entry.note).slice(0, 300) : null
      ]
    );
  }

  /* The outbox: every message the server means to deliver, written in the same
     transaction as the change that made it, so a crash after the commit loses
     neither the message nor its record. The rows are appended and their status is
     updated in place — never pruned, because an outbox that deletes its own
     history is an outbox nobody can audit. The unique idempotency key is the
     database's own guard against the same message being written twice. */
  if (tradeReady) {
    for (const row of (doc.outbox || []).slice(0, 500)) {
      await client.query(
        "insert into outbox (id, at_ms, channel, to_ref, request_id, message_id, body," +
          " idempotency_key, status, attempts, last_error, next_try_ms, sent_at, updated_ms)" +
          " values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)" +
          " on conflict (id) do update set at_ms = excluded.at_ms, channel = excluded.channel," +
          " to_ref = excluded.to_ref, request_id = excluded.request_id," +
          " message_id = excluded.message_id, body = excluded.body," +
          " idempotency_key = excluded.idempotency_key, status = excluded.status," +
          " attempts = excluded.attempts, last_error = excluded.last_error," +
          " next_try_ms = excluded.next_try_ms, sent_at = excluded.sent_at," +
          " updated_ms = excluded.updated_ms, rev = outbox.rev + 1",
        [
          String(row.id),
          Number(row.at || 0),
          String(row.channel || "internal"),
          row.to ? String(row.to).slice(0, 120) : null,
          row.requestId || null,
          row.messageId || null,
          String(row.body || ""),
          String(row.idempotencyKey || ""),
          String(row.status || "queued"),
          Number(row.attempts || 0),
          row.lastError ? String(row.lastError).slice(0, 300) : null,
          row.nextTryAt ? Number(row.nextTryAt) : null,
          row.sentAt ? new Date(Number(row.sentAt)) : null,
          Number(row.sentAt || row.at || 0)
        ]
      );
    }
  }

  /* The rows this change no longer holds are removed last, in the same
     transaction: a row that is still in the document was updated in place and
     keeps its id, its created_at and its revision, so a change no longer
     deletes and re-inserts a table. A trade table that this database does not
     have is not looked at: it holds nothing to prune. The outbox is not in this
     list: its rows are a delivery record, not a list the document owns. */
  const prune = tradeReady ? TABLES.concat(Object.keys(TRADE)) : TABLES;
  for (const table of prune) {
    await dropMissing(client, table, HOLD[table](doc));
  }
}

async function seed(pool) {
  const doc = irxSeedState();
  const client = await pool.connect();
  try {
    await client.query("begin");
    await write(client, doc, true);
    await writeVersion(client, 1);
    await client.query("commit");
  } catch (err) {
    await client.query("rollback");
    throw err;
  } finally {
    client.release();
  }
}

function readResultSets(results) {
  return {
    units: results[0], buyers: results[1], suppliers: results[2],
    rfqs: results[3], messages: results[4], deals: results[5], tasks: results[6],
    alerts: results[7], products: results[8], channels: results[9], activity: results[10],
    trash: results[11], seq: results[12], contacts: results[13], intake: results[14]
  };
}

async function read(pool, options) {
  /* In production the document is the database's own records only: the seed's
     fixed cost, regions, sequences, product catalogue and `sample` marks are not
     filled in when a table is empty. A fresh production database therefore shows
     no demo record and the first real rows are never labelled as samples. */
  const production = Boolean(options && options.production);
  const seedDoc = irxSeedState();
  /* The sample rows of the seed are marked in Postgres too: a row whose id is
     one of the seed's own is sample data and the command page labels it; a row
     the owner adds later has a new id and carries no mark. */
  const seedIds = {};
  ["units", "buyers", "suppliers", "rfqs", "deals", "tasks", "alerts",
    "products", "channels"].forEach(function (list) {
    const set = {};
    (Array.isArray(seedDoc[list]) ? seedDoc[list] : []).forEach(function (one) {
      if (one && one.id) set[String(one.id)] = true;
    });
    seedIds[list] = set;
  });
  function sampleOf(list, record) {
    if (!production && record && seedIds[list][String(record.id)] === true) {
      record.sample = true;
    }
    return record;
  }
  /* A capped list is read one row past its cap and the extra row is dropped:
     the page is told the list is a window, not the whole table (D3-10). No
     row is deleted for being outside the window (D3-02). */
  const over = function (list) { return WINDOW[list].cap + 1; };
  const results = await Promise.all([
    pool.query("select * from units order by id"),
    pool.query("select * from buyers order by id"),
    pool.query("select * from suppliers order by id"),
    pool.query("select * from rfqs order by id"),
    pool.query("select * from messages order by at_ms desc, id desc limit " + over("messages")),
    pool.query("select * from deals order by id"),
    pool.query("select * from tasks order by id"),
    pool.query("select * from alerts order by id"),
    pool.query("select * from products order by ord"),
    pool.query("select * from channels order by id"),
    pool.query("select * from activity order by at_ms desc limit 201"),
    pool.query("select * from trash order by at_ms desc, id desc limit " + over("trash")),
    pool.query("select * from seq"),
    pool.query("select * from contacts order by at_ms desc, id desc limit " + over("contacts")),
    pool.query("select * from suppliers_intake order by at_ms desc, id desc limit " + over("suppliers_intake"))
  ]);

  const mapped = readResultSets(results);
  const truncated = [];
  const capAt = function (list, result) {
    if (!result || !Array.isArray(result.rows)) return result;
    if (result.rows.length <= WINDOW[list].cap) return result;
    if (truncated.indexOf(list) === -1) truncated.push(list);
    result.rows = result.rows.slice(0, WINDOW[list].cap);
    return result;
  };
  mapped.messages = capAt("messages", mapped.messages);
  mapped.trash = capAt("trash", mapped.trash);
  mapped.contacts = capAt("contacts", mapped.contacts);
  mapped.intake = capAt("suppliers_intake", mapped.intake);
  if (mapped.activity && Array.isArray(mapped.activity.rows) &&
      mapped.activity.rows.length > 200) {
    mapped.activity.rows = mapped.activity.rows.slice(0, 200);
    truncated.push("activity");
  }
  /* P1: the owner payload of the four lists, read with the document. */
  const owners = await readOwnerIndex(pool);
  /* P1: the rest of every contact's card, read with the same document. */
  const contactCards = await readContactCards(pool);
  /* P1: the review of every held message, read with the same document. */
  const messageReviews = await readMessageReviews(pool);
  /* The catalogue link of every out-of-catalogue request, read with the same
     document, so the link reads back after a restart. */
  const rfqCatalogs = await readRfqCatalogs(pool);
  /* The channel of every notification, read with the same document, so the
     alert keeps the channel it was sent on after a restart. */
  const alertChannels = await readAlertMeta(pool);
  const units = mapped.units;
  const buyers = mapped.buyers;
  const suppliers = mapped.suppliers;
  const rfqs = mapped.rfqs;
  const messages = mapped.messages;
  const deals = mapped.deals;
  const tasks = mapped.tasks;
  const alerts = mapped.alerts;
  const products = mapped.products;
  const channels = mapped.channels;
  const activity = mapped.activity;
  const trash = mapped.trash;
  const seq = mapped.seq;
  const contacts = mapped.contacts;
  const intake = mapped.intake;

  /* The trade core, when its tables are there: the case, its offers, the auction
     and the bids. A database that has not had the migration answers with empty
     lists rather than a guess, and the health page says the trade core is not
     available there. */
  let trade = null;
  if (tradeReady) {
    trade = await Promise.all([
      pool.query("select * from requests order by updated_ms desc, id desc limit " + (TRADE.requests.cap + 1)),
      pool.query("select * from offers order by updated_ms desc, id desc limit " + (TRADE.offers.cap + 1)),
      pool.query("select * from auctions order by updated_ms desc, id desc limit " + (TRADE.auctions.cap + 1)),
      pool.query("select * from auction_participants order by updated_ms desc, id desc limit " + (TRADE.participants.cap + 1)),
      pool.query("select * from auction_bids order by at_ms desc, id desc limit " + (TRADE.bids.cap + 1)),
      /* The newest of the outbox, with the status of each: the queue the owner
         reads and the relay works from. An older row is still in the table. */
      pool.query("select * from outbox order by at_ms desc limit 201")
    ]);
    const tradeCap = { requests: TRADE.requests.cap, offers: TRADE.offers.cap,
      auctions: TRADE.auctions.cap, participants: TRADE.participants.cap,
      bids: TRADE.bids.cap, outbox: 200 };
    Object.keys(tradeCap).forEach(function (list, at) {
      if (trade[at].rows.length > tradeCap[list]) {
        trade[at].rows = trade[at].rows.slice(0, tradeCap[list]);
        if (truncated.indexOf(list) === -1) truncated.push(list);
      }
    });
  }

  const doc = {
    version: 2,
    fixedCost: production ? 0 : seedDoc.fixedCost,
    regions: production ? [] : seedDoc.regions,
    seq: {},
    units: units.rows.map(function (row) {
      return sampleOf("units", {
        id: row.id,
        name: { fa: row.fa, en: row.en },
        status: row.status,
        task: { fa: row.task_fa || "", en: row.task_en || "" },
        outputs: row.outputs,
        rate: row.rate,
        monthCost: row.month_cost,
        last: row.last_minutes,
        ownerId: owners["units:" + String(row.id)] || ""
      });
    }),
    messages: messages.rows.map(function (row) {
      const review = messageReviews[String(row.id)] || {};
      return Object.assign({}, review, {
        id: row.id,
        dir: row.dir,
        at: Number(row.at_ms),
        fa: row.fa || "",
        en: row.en || "",
        buyer: row.buyer || "",
        read: row.read,
        /* The person who sent it (the proposed 005): a row saved before the column
           existed carries none, and is read by the roles that read every row. */
        ownerId: row.owner_id || owners["messages:" + String(row.id)] || ""
      });
    }),
    buyers: buyers.rows.map(function (row) {
      return sampleOf("buyers", {
        id: row.id,
        company: row.company,
        country: { fa: row.country_fa || "", en: row.country_en || "" },
        city: row.city || "",
        industry: { fa: row.industry_fa || "", en: row.industry_en || "" },
        product: row.product || "",
        stage: row.stage,
        value: row.value,
        score: row.score,
        verified: row.verified,
        last: row.last_minutes,
        email: row.email || "",
        ownerId: owners["buyers:" + String(row.id)] || ""
      });
    }),
    suppliers: suppliers.rows.map(function (row) {
      return sampleOf("suppliers", {
        id: row.id,
        name: row.name,
        city: { fa: row.city_fa || "", en: row.city_en || "" },
        product: row.product || "",
        level: row.level,
        capacity: row.capacity || "",
        moq: row.moq || "",
        score: row.score,
        ownerId: owners["suppliers:" + String(row.id)] || ""
      });
    }),
    rfqs: rfqs.rows.map(function (row) {
      const catalog = rfqCatalogs[String(row.id)] || {};
      return sampleOf("rfqs", {
        id: row.id,
        product: row.product,
        qty: row.qty || "",
        dest: { fa: row.dest_fa || "", en: row.dest_en || "" },
        buyer: row.buyer || "",
        dueInDays: row.due_in_days,
        matched: row.matched,
        quotes: row.quotes,
        stage: row.stage,
        source: row.source,
        ownerId: owners["rfqs:" + String(row.id)] || "",
        /* The catalogue link the request wrote: a row made before the link
           existed reads it empty, never a guessed one. */
        catalogRef: catalog.catalogRef || "",
        catalogType: catalog.catalogType || "",
        catalogStatus: catalog.catalogStatus || "",
        catalogLinkedAt: Number(catalog.catalogLinkedAt) || 0,
        catalogLinkedBy: catalog.catalogLinkedBy || "",
        history: Array.isArray(catalog.history) ? catalog.history : []
      });
    }),
    deals: deals.rows.map(function (row) {
      const road = row.road && typeof row.road === "object" ? row.road : {};
      return sampleOf("deals", {
        id: row.id,
        requestId: row.request_id || "",
        product: row.product || "",
        buyerCompany: row.buyer_company || "",
        supplierName: row.supplier_name || "",
        /* The offer and the supplier the deal was made on come back from the
           road's payload; an older row without them reads as "" (no guess). */
        offerId: road.offerId || "",
        supplierId: road.supplierId || "",
        delivery: road.delivery && typeof road.delivery === "object" ? {
          incoterm: road.delivery.incoterm || "",
          deliveryPlace: road.delivery.deliveryPlace || "",
          port: road.delivery.port || "",
          destCountry: road.delivery.destCountry || "",
          readyDays: Number(road.delivery.readyDays) || 0,
          transitDays: Number(road.delivery.transitDays) || 0
        } : null,
        value: row.value,
        commission: row.commission,
        fee: row.fee,
        stage: row.stage,
        /* The road's own state: a record saved before the column existed has
           none of it, and that is an empty road, not a guessed one. */
        status: road.status || "",
        lostReason: road.lostReason || "",
        qualified: Boolean(road.qualified),
        history: Array.isArray(road.history) ? road.history : [],
        ownerId: row.owner_id || owners["deals:" + String(row.id)] || ""
      });
    }),
    tasks: tasks.rows.map(function (row) {
      return sampleOf("tasks", {
        id: row.id,
        title: row.title,
        owner: row.owner || "",
        dueInDays: row.due_in_days,
        status: row.status,
        ownerId: row.owner_id || owners["tasks:" + String(row.id)] || ""
      });
    }),
    alerts: alerts.rows.map(function (row) {
      const extra = alertChannels[String(row.id)] || {};
      return sampleOf("alerts", {
        id: row.id,
        level: row.level,
        fa: row.fa || "",
        en: row.en || "",
        ref: row.ref || "",
        /* The channel the notification named: a row made before the channel
           existed reads it empty, never a guessed one. */
        channel: extra.channel || "",
        age: row.age_minutes,
        done: row.done,
        ownerId: owners["alerts:" + String(row.id)] || ""
      });
    }),
    products: products.rows.map(function (row) {
      return sampleOf("products", { id: row.id, fa: row.fa || "", en: row.en || "",
        group: row.grp || "", ownerId: owners["products:" + String(row.id)] || "" });
    }),
    channels: channels.rows.map(function (row) {
      return sampleOf("channels", {
        id: row.id, fa: row.fa || "", en: row.en || "", spend: row.spend,
        leads: row.leads, deals: row.deals,
        ownerId: owners["channels:" + String(row.id)] || ""
      });
    }),
    log: activity.rows.map(function (row) {
      return { at: Number(row.at_ms), fa: row.fa || "", en: row.en || "" };
    }),
    trash: trash.rows.map(function (row) {
      let record = {};
      try { record = JSON.parse(row.body || "{}"); } catch (err) { record = {}; }
      return { id: row.id, kind: row.kind, at: Number(row.at_ms), record: record };
    }),
    contacts: contacts.rows.map(function (row) {
      const card = contactCards[String(row.id)] || {};
      return Object.assign({}, card, {
        id: row.id, name: row.name, title: row.title || "",
        channel: row.channel || "",
        email: row.email || card.email || "",
        at: Number(row.at_ms),
        ownerId: row.owner_id || owners["contacts:" + String(row.id)] || ""
      });
    }),
    intake: intake.rows.map(function (row) {
      /* `body` is a jsonb column: the driver hands it back as the object it was
         given, while an older row or another client's copy may arrive as text.
         Both are read the same way, or a restart loses the levels, the answers
         and the history a supplier file carries. */
      let whole = null;
      try {
        whole = typeof row.body === "string" ? JSON.parse(row.body || "null") : row.body;
      } catch (err) { whole = null; }
      const ownerId = owners["intake:" + String(row.id)] || "";
      if (whole && typeof whole === "object" && !Array.isArray(whole) && whole.product) {
        return Object.assign({}, whole, { ownerId: whole.ownerId || ownerId });
      }
      return {
        id: row.id, code: row.code || "", product: row.product, country: row.country,
        category: row.category || "", description: row.description || "",
        status: row.status, at: Number(row.at_ms), ownerId: ownerId,
        private: { company: row.company || "", contact: row.contact || "",
          email: row.email || "", phone: row.phone || "" }
      };
    })
  };

  /* A money column is numeric, and the driver hands it back as text; a date is
     handed back as a date. Both are turned into the plain numbers and the plain
     day this document keeps, so a page compares numbers with numbers. */
  function money(value) {
    if (value === null || value === undefined) return null;
    const n = Number(value);
    return isFinite(n) ? n : null;
  }

  function day(value) {
    if (!value) return "";
    const at = new Date(value);
    return isNaN(at.getTime()) ? String(value) : at.toISOString().slice(0, 10);
  }

  doc.requests = trade ? trade[0].rows.map(requestFromRow) : [];

  doc.offers = trade ? trade[1].rows.map(function (row) {
    const paid = offerPaid(row.payment_terms);
    return {
      id: row.id, no: row.offer_no, requestId: row.request_id,
      supplierId: row.supplier_id || "", side: row.side, price: money(row.price),
      currency: row.currency || "", unit: row.unit || "", qty: row.qty || "",
      specs: row.specs || "", quality: row.quality || "", packing: row.packing || "",
      incoterm: row.incoterm || "", readyDays: row.ready_days,
      transitDays: row.transit_days, validUntil: day(row.valid_until),
      paymentTerms: paid.text, payment: paid.payment, documents: row.documents || "",
      extraCost: money(row.extra_cost) || 0, status: row.status,
      /* The cost lines beside the price: a line the supplier did not give is not
         in this object, so the comparison names it missing. */
      cost: costOf(row.cost),
      version: row.version, updatedAt: Number(row.updated_ms || 0),
      /* The account that made a buyer-side offer: the table has no column, so it
         comes from the one payload (D2-18), and a legacy offer has none. */
      ownerId: owners["offers:" + String(row.id)] || ""
    };
  }) : [];

  doc.auctions = trade ? trade[2].rows.map(function (row) {
    return {
      id: row.id, code: row.code, rfqId: row.rfq_id, requestId: row.request_id || "",
      buyerId: row.buyer_id || "", product: row.product, qty: money(row.qty) || 0,
      unit: row.unit || "", currency: row.currency, incoterm: row.incoterm || "",
      originCountry: row.origin_country || "", destCountry: row.dest_country || "",
      deliveryPlace: row.delivery_place || "", paymentTerms: row.payment_terms || "",
      type: row.type, status: row.status, showRank: row.show_rank,
      rounds: row.rounds, opensAt: Number(row.opens_at_ms || 0),
      closesAt: Number(row.closes_at_ms || 0),
      mandatory: row.mandatory || [], weights: row.weights || {},
      chosenBidId: row.chosen_bid_id || "",
      chosenReason: row.chosen_reason || "", ownerRole: row.owner_role || "",
      updatedAt: Number(row.updated_ms || 0)
    };
  }) : [];

  doc.participants = trade ? trade[3].rows.map(function (row) {
    return {
      id: row.id, auctionId: row.auction_id, supplierId: row.supplier_id,
      status: row.status, invitedAt: Number(row.invited_at_ms || 0),
      acceptedAt: Number(row.accepted_at_ms || 0), removedReason: row.removed_reason || "",
      updatedAt: Number(row.updated_ms || 0)
    };
  }) : [];

  doc.bids = trade ? trade[4].rows.map(function (row) {
    return {
      id: row.id, auctionId: row.auction_id, supplierId: row.supplier_id,
      participantId: row.participant_id, version: row.version,
      at: Number(row.at_ms || 0), price: money(row.price) || 0,
      currency: row.currency, qty: money(row.qty) || 0, unit: row.unit || "",
      incoterm: row.incoterm || "", readyDays: row.ready_days,
      transitDays: row.transit_days, freight: money(row.freight),
      insurance: money(row.insurance), paymentTerms: row.payment_terms || "",
      quality: row.quality || "", validUntil: Number(row.valid_until_ms || 0),
      documents: row.documents || "", notes: row.notes || "",
      requestKey: row.request_key || "", status: row.status,
      updatedAt: Number(row.updated_ms || 0)
    };
  }) : [];

  /* The outbox, when the database has the table: a row per message, with what
     became of it. A database without the table has none, and the health line says
     the queue is in this process only. */
  doc.outbox = trade ? trade[5].rows.map(function (row) {
    return {
      id: row.id, at: Number(row.at_ms || 0), channel: row.channel,
      to: row.to_ref || "", requestId: row.request_id || "",
      messageId: row.message_id || "", body: row.body || "",
      idempotencyKey: row.idempotency_key, status: row.status,
      attempts: Number(row.attempts || 0), lastError: row.last_error || "",
      nextTryAt: Number(row.next_try_ms || 0),
      sentAt: row.sent_at ? new Date(row.sent_at).getTime() : 0
    };
  }) : [];

  seq.rows.forEach(function (row) {
    doc.seq[row.kind] = row.value;
  });

  if (!production) {
    if (!Object.keys(doc.seq).length) doc.seq = Object.assign({}, seedDoc.seq);
    if (!doc.products.length) doc.products = seedDoc.products;
  } else if (!doc.seq) {
    doc.seq = {};
  }

  /* A list read inside a window says so: the page knows it is looking at the
     newest rows and not the whole table (D3-10). */
  if (truncated.length) doc.truncated = truncated.slice();

  return doc;
}

/* ---- the identity records ----
   One JSON value per record under a namespaced key in `meta`: `irx:account:<id>` and
   `irx:session:<id>`, written by server/accounts.js and read by nobody else. The meta
   table is made by this file on every database, so an account does not wait for a
   migration to be durable; the keys of the migration's own bookkeeping
   (`irx:migration:*`, `irx:dev:fingerprint`) share the table and not the prefix. */
async function readMeta(pool, prefix) {
  const found = await pool.query(
    "select key, value from meta where key like $1 order by key",
    [String(prefix) + "%"]
  );
  return found.rows;
}

/* P1 — the owner payload of the four lists, read once per document read: row id to
   account id, from `irx:own:<table>:<id>`. A row not in the index carries no owner
   there (legacy rows stay unowned and are read by `records:all` only). */
async function readOwnerIndex(pool) {
  const out = {};
  try {
    const rows = await readMeta(pool, "irx:own:");
    rows.forEach(function (row) {
      try {
        const one = JSON.parse(row.value);
        if (one && one.table && one.id && one.ownerId) {
          out[one.table + ":" + String(one.id)] = String(one.ownerId);
        }
      } catch (err) { /* a value this file did not write is left alone */ }
    });
  } catch (err) { /* no meta table yet: legacy rows stay unowned */ }
  return out;
}

/* P1 — the rest of a contact's card (company, country, city, phone, role,
   language, tags, status, note): kept in `meta` under `irx:contactcard:<id>`, in
   the same transaction as the row. A value this file did not write is ignored,
   and a database without the table leaves every contact to its own columns. */
async function readContactCards(pool) {
  const out = {};
  try {
    const rows = await readMeta(pool, CONTACT_CARD_PREFIX);
    rows.forEach(function (row) {
      try {
        const id = String(row.key || "").slice(CONTACT_CARD_PREFIX.length);
        const one = JSON.parse(row.value);
        if (id && one && typeof one === "object" && !Array.isArray(one)) out[id] = one;
      } catch (err) { /* a value this file did not write is left alone */ }
    });
  } catch (err) { /* no meta table yet: a contact keeps its own columns */ }
  return out;
}

/* P1 — the review of a message held for the owner: kept in `meta` under
   `irx:msgreview:<id>`, in the same transaction as the row. A value this file
   did not write is ignored. */
async function readMessageReviews(pool) {
  const out = {};
  try {
    const rows = await readMeta(pool, MESSAGE_REVIEW_PREFIX);
    rows.forEach(function (row) {
      try {
        const id = String(row.key || "").slice(MESSAGE_REVIEW_PREFIX.length);
        const one = JSON.parse(row.value);
        if (id && one && typeof one === "object" && !Array.isArray(one)) out[id] = one;
      } catch (err) { /* a value this file did not write is left alone */ }
    });
  } catch (err) { /* no meta table yet: no message is held after a restart */ }
  return out;
}

/* P1 — the catalogue link of an out-of-catalogue request: kept in `meta`
   under `irx:rfqcatalog:<id>`, in the same transaction as the row. A value
   this file did not write is ignored. */
async function readRfqCatalogs(pool) {
  const out = {};
  try {
    const rows = await readMeta(pool, RFQ_CATALOG_PREFIX);
    rows.forEach(function (row) {
      try {
        const id = String(row.key || "").slice(RFQ_CATALOG_PREFIX.length);
        const one = JSON.parse(row.value);
        if (id && one && typeof one === "object" && !Array.isArray(one)) out[id] = one;
      } catch (err) { /* a value this file did not write is left alone */ }
    });
  } catch (err) { /* no meta table yet: a request keeps its own columns */ }
  return out;
}

/* P1 — the channel of a notification: kept in `meta` under
   `irx:alertmeta:<id>`, in the same transaction as the alert. A value this
   file did not write is ignored. */
async function readAlertMeta(pool) {
  const out = {};
  try {
    const rows = await readMeta(pool, ALERT_META_PREFIX);
    rows.forEach(function (row) {
      try {
        const id = String(row.key || "").slice(ALERT_META_PREFIX.length);
        const one = JSON.parse(row.value);
        if (id && one && typeof one === "object" && !Array.isArray(one)) out[id] = one;
      } catch (err) { /* a value this file did not write is left alone */ }
    });
  } catch (err) { /* no meta table yet: an alert keeps its own columns */ }
  return out;
}

async function writeMeta(pool, key, value) {
  await pool.query(
    "insert into meta (key, value) values ($1,$2) on conflict (key) do update set value = excluded.value",
    [String(key), String(value)]
  );
}

async function deleteMeta(pool, key) {
  await pool.query("delete from meta where key = $1", [String(key)]);
}

/* One key claimed once, in the `meta` table every database has: the primary
   key is the lock two processes share without a migration. The first writer
   inserts it and gets true; the second conflicts (`do nothing`) and gets false,
   so two registrations of one company at the same moment cannot both make a
   record. */
async function claimMeta(pool, key, value) {
  const result = await pool.query(
    "insert into meta (key, value) values ($1, $2) on conflict (key) do nothing",
    [String(key), String(value === undefined ? "" : value)]);
  if (!result) return false;
  if (typeof result.rowCount === "number") return result.rowCount === 1;
  return Array.isArray(result.rows) && result.rows.length === 1;
}

/* One line of the audit trail, on a client or a pool: the one statement every
   writer of the trail uses, so no writer can write a column another one does not. */
async function auditRow(client, entry) {
  await client.query(
    "insert into audit_event (actor, role, action, source, record_table, record_id, request_id, request_key, result, before, after, ip_hash, note)" +
      " values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)",
    [
      String(entry.actor || "owner").slice(0, 80),
      String(entry.role || "owner").slice(0, 40),
      String(entry.action || "change").slice(0, 60),
      String(entry.source || "account").slice(0, 40),
      entry.recordTable ? String(entry.recordTable).slice(0, 60) : null,
      entry.recordId ? String(entry.recordId).slice(0, 120) : null,
      entry.requestId ? String(entry.requestId).slice(0, 120) : null,
      entry.requestKey ? String(entry.requestKey).slice(0, 120) : null,
      String(entry.result || "ok").slice(0, 20),
      entry.before === undefined ? null : JSON.stringify(entry.before),
      entry.after === undefined ? null : JSON.stringify(entry.after),
      entry.ipHash ? String(entry.ipHash).slice(0, 80) : null,
      entry.note ? String(entry.note).slice(0, 300) : null
    ]
  );
}

/* Write audit lines directly, without the tradeReady gate: a maintenance command
   that needs the audit row to be present must hear an error from the database
   itself when audit_event is missing, not a silent false. */
async function writeAudit(pool, entries) {
  if (!pool) return false;
  for (const entry of (Array.isArray(entries) ? entries : [])) {
    await auditRow(pool, entry);
  }
  return true;
}

/* An audit line for a change that is not a change to the document — an account, a
   role, a session. It goes into the same table as the rest of the trail, in its own
   transaction, so one screen shows everything that happened. A database without the
   table keeps the line in the process and says so. */
async function appendAudit(pool, entries) {
  if (!pool || !tradeReady) return false;
  for (const entry of (Array.isArray(entries) ? entries : [])) {
    await auditRow(pool, entry);
  }
  return true;
}

/* A whole record and the line that says who changed it, in one transaction: the
   cost file of a deal, and the note of the change, are kept or lost together. */
async function writeMetaAudited(pool, key, value, entries) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query(
      "insert into meta (key, value) values ($1,$2) on conflict (key) do update set value = excluded.value",
      [String(key), String(value)]
    );
    for (const entry of (Array.isArray(entries) ? entries : [])) {
      await auditRow(client, entry);
    }
    await client.query("commit");
    return true;
  } catch (err) {
    await client.query("rollback");
    throw err;
  } finally {
    client.release();
  }
}

/* One meta row replaced by another and the lines that say who did it, in one
   transaction: the old row leaves, the new one is written and every audit
   line is appended together — the removal and the add stand or fall as one. */
async function swapMetaAudited(pool, oldKey, key, value, entries) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("delete from meta where key = $1", [String(oldKey)]);
    await client.query(
      "insert into meta (key, value) values ($1,$2) on conflict (key) do update set value = excluded.value",
      [String(key), String(value)]
    );
    for (const entry of (Array.isArray(entries) ? entries : [])) {
      await auditRow(client, entry);
    }
    await client.query("commit");
    return true;
  } catch (err) {
    await client.query("rollback");
    throw err;
  } finally {
    client.release();
  }
}

/* The last notes of the audit trail, newest first, for the owner's own screen.
   It only reads: nothing here can change a row. */
async function readAudit(pool, limit) {
  if (!pool || !tradeReady) return [];
  const n = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const found = await pool.query(
    "select id, at, actor, role, action, source, record_table, record_id, request_id, result, note" +
      " from audit_event order by id desc limit " + n
  );
  return found.rows.map(function (row) {
    return {
      id: Number(row.id), at: row.at, actor: row.actor, role: row.role,
      action: row.action, source: row.source,
      table: row.record_table || "", recordId: row.record_id || "",
      requestId: row.request_id || "", result: row.result, note: row.note || ""
    };
  });
}

module.exports = {
  ensure: ensure,
  isEmpty: isEmpty,
  seed: seed,
  read: read,
  write: write,
  readVersion: readVersion,
  writeVersion: writeVersion,
  readAudit: readAudit,
  readMeta: readMeta,
  writeMeta: writeMeta,
  deleteMeta: deleteMeta,
  claimMeta: claimMeta,
  appendAudit: appendAudit,
  writeAudit: writeAudit,
  writeMetaAudited: writeMetaAudited,
  swapMetaAudited: swapMetaAudited,
  tradeReady: function () { return tradeReady; },
  tradeColumns: function () { return tradeColumns; },
  ownerReady: function () { return ownerReady; },
  ownerIndexes: function () { return ownerIndexes; },
  productId: productId,
  channelId: channelId,
  windowOf: windowOf,
  requestNote: requestNote,
  writeOwner: writeOwner,
  readOwnerIndex: readOwnerIndex,
  requestFromRow: requestFromRow,
  requestSqlDate: requestSqlDate,
  readResultSets: readResultSets,
  dropMissing: dropMissing
};
