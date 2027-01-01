/* IRX — the central store. Postgres when the environment's connection string is
   set; an in-memory copy otherwise in a preview or a blocked environment. A live
   production process with no database (missing or malformed DATABASE_URL, or a
   contradictory development string) fails closed at start-up and serves nothing.
   The API always edits one document, and every change bumps the version so a
   client can tell whether it is looking at fresh data. */

const { irxSeedState } = require("../irx-data.js");
const { applyAction, submitRFQ } = require("./actions.js");
const scope = require("./scope.js");
const showcase = require("./showcase.js");
const telegram = require("./telegram.js");
const translate = require("./translate.js");
const outbox = require("./outbox.js");
const accounts = require("./accounts.js");
const costs = require("./costs.js");
const reps = require("./reps.js");
const services = require("./services.js");
const collections = require("./collections.js");
const parties = require("./parties.js");
const providers = require("./providers.js");
const dedupe = require("./dedupe.js");
const documents = require("./documents.js");
const rewards = require("./rewards.js");
const requestEngine = require("./request.js");
const matching = require("./matching.js");
const acquisition = require("./acquisition.js");
const logistics = require("./logistics.js");
const tickets = require("./tickets.js");
const inbox = require("./inbox.js");
const members = require("./members.js");
const commcenter = require("./commcenter.js");
const invoices = require("./invoices.js");
const policy = require("./policy.js");
const odr = require("./odr.js");
const assistant = require("./assistant.js");
const barter = require("./barter.js");
const payments = require("./payments.js");
const meetings = require("./meetings.js");
const negotiations = require("./negotiations.js");
const sanctions = require("./sanctions.js");
const contracts = require("./contracts.js");
const marketstore = require("./marketstore.js");
const disclosure = require("./disclosure.js");
const reveal = require("./reveal.js");
const products = require("./products.js");
const demandintel = require("./demandintel.js");
const outreach = require("./outreach.js");
const referrals = require("./referrals.js");
const opportunity = require("./opportunity.js");
const discovery = require("./discovery.js");
const discoverysaves = require("./discoverysaves.js");
const discoveryreport = require("./discoveryreport.js");
const repgapalerts = require("./repgapalerts.js");
const watchlist = require("./watchlist.js");
const watchsummary = require("./watchsummary.js");
const watchdigest = require("./watchdigest.js");
const watchdaily = require("./watchdaily.js");
const listings = require("./listings.js");
const finance = require("./finance.js");
const expenses = require("./expenses.js");
const pnl = require("./pnl.js");
const broker = require("./broker.js");
const markets = require("./markets.js");
const restrictions = require("./restrictions.js");
const demand = require("./demand.js");
const casetools = require("./casetools.js");
const catalogue = require("./catalogue.js");
const analytics = require("./analytics.js");
const repstatus = require("./repstatus.js");
const repmarketing = require("./repmarketing.js");
const banners = require("./banners.js");
const readiness = require("./readiness.js");
const usage = require("./aiusage.js");
const rbac = require("./rbac.js");
const stage = require("./stage.js");
const evidence = require("./evidence.js");
const db = require("./db.js");
const auth = require("./auth.js");
const mfa = require("./mfa.js");

let mode = "memory";
let doc = null;
let version = 1;
let pool = null;
let reason = "";
/* Two counters for the health page: how many changes were kept (in the memory
   copy or in the database) and how many really reached the database. */
let writes = 0;
let saves = 0;
/* A connection string entered in the app itself, once, for this process. */
let override = "";
/* The version this process last saw in the database, and whether the copy in
   memory is still the database's own. */
let stored = 1;
let fresh = true;
/* Writes go one after another. `generation` moves on every failed write, so a
   change asked for before that failure is refused, never saved from a stale copy. */
let queue = Promise.resolve();
let generation = 0;
/* State mutation and persistence form one in-process operation. Without this
   queue, simultaneous requests can stage changes on top of each other's copies. */
let mutationQueue = Promise.resolve();

function serializeWrite(work) {
  const run = mutationQueue.then(work);
  mutationQueue = run.catch(function () {});
  return run;
}

/* Why the connection failed, in one word, so it can be shown safely without
   exposing a host, a user or a driver's message. */
function why(err) {
  const text = String((err && err.message) || "");
  if (/ETIMEDOUT|timed out|timeout/i.test(text)) return "timeout";
  if (/ENOTFOUND|EAI_AGAIN|getaddrinfo|dns/i.test(text)) return "dns";
  if (/certificate|TLS|SSL|self.signed/i.test(text)) return "tls";
  if (/SASL|password|authentication|role .* does not exist/i.test(text)) return "credentials";
  if (/ECONNREFUSED|refused/i.test(text)) return "refused";
  return "unknown";
}

/* A pasted connection string often arrives with quotes, a stray space or the
   variable's own name in front, and a copy from Neon's psql tab as
   `psql 'postgresql://…'`; those are taken off here, and the string is taken
   from where the scheme begins, so a paste is not refused for its wrapper. */
function normalise(raw) {
  let value = String(raw || "").trim()
    .replace(/^["'`\u2018\u2019\u201c\u201d]+|["'`\u2018\u2019\u201c\u201d]+$/g, "")
    .replace(/^[A-Za-z_][A-Za-z0-9_]*\s*=\s*/, "")
    .trim();
  if (!value) return "";
  const at = value.search(/postgres(ql)?:\/\//i);
  if (at > 0) value = value.slice(at);
  value = value.replace(/["'`\u2018\u2019\u201c\u201d;\\s]+$/g, "").trim();
  /* `channel_binding=require` is for clients that implement it; the driver here
     does not, and Neon puts it in the copy, so it is taken off rather than
     letting the sign-in fail on it. */
  value = value.replace(/([?&])channel_binding=[^&]*/i, "$1").replace(/[?&]$/, "");
  if (/^postgres(ql)?:\/\//i.test(value)) return value;
  /* The scheme is often left off when a host is pasted; it is put back rather
     than refusing the connection for it. */
  if (/^[a-z0-9.-]+\.[a-z]{2,}(:\d+)?(\/|\?|$)/i.test(value)) {
    return "postgresql://" + value;
  }
  return value;
}

/* Which environment this process is, and only two words are accepted: exactly
   `production` and exactly `preview`. A different spelling, a capital letter, a
   space, a word such as `dev` or no word at all is INVALID — and an invalid
   environment is blocked: no pool, no backup, no migration, no seed and no write,
   so a wrong value can never fall back to the live database. */
const ENVIRONMENTS = ["production", "preview"];

function environment() {
  const raw = process.env.IRX_ENV;
  const exact = typeof raw === "string" && ENVIRONMENTS.indexOf(raw) !== -1;
  /* A host that carries a development string as well as the word `production` is
     contradictory: the word says this is the live process, the second string says
     it belongs to a development database. Neither can be trusted to win, so it is
     blocked, and the live database is not chosen by a wrong word. A preview host
     that carries the live string is not contradicted here: a preview reads only
     its development string, and never the live one. */
  const contradicted = exact && raw === "production" &&
    String(process.env.DATABASE_URL_DEV || "").trim() !== "";
  const valid = exact && !contradicted;
  return {
    mode: exact ? raw : "invalid",
    valid: valid,
    production: valid && raw === "production",
    sandboxed: exact && raw === "preview",
    blocked: !valid,
    contradicted: contradicted
  };
}

function databaseUrl() {
  const env = environment();
  if (env.blocked) return "";
  if (env.sandboxed) return normalise(process.env.DATABASE_URL_DEV || "");
  return normalise(override || process.env.DATABASE_URL || "");
}

async function init() {
  const env = environment();

  /* An invalid environment is blocked: nothing is opened, and the reason says so.
     A preview without its own database stays in memory: the live database is not a
     fallback for a test. */
  if (env.blocked) {
    mode = "blocked";
    reason = env.contradicted
      ? "IRX_ENV is production but DATABASE_URL_DEV is also set: the host is contradictory, so nothing is opened"
      : "IRX_ENV is " + (process.env.IRX_ENV === undefined ? "not set" :
        JSON.stringify(String(process.env.IRX_ENV)).slice(0, 40)) +
        ": only production and preview are accepted, so nothing is opened";
  } else if (env.sandboxed && !databaseUrl()) {
    mode = "memory";
    reason = "IRX_ENV is preview and DATABASE_URL_DEV is not set: the live database is never used here";
  }

  const url = databaseUrl();

  /* A live process fails closed when its database is missing or malformed: it is
     never started on the sample records, so an absent or wrong value can no
     longer be mistaken for the company's own data. A production word beside a
     development string is contradictory and also stops the process: nothing is
     served from memory under a production label. The process stops with its
     reason and serves nothing; a preview without its own database keeps its
     documented memory copy, and a blocked environment (invalid or missing
     IRX_ENV) keeps its refusal. */
  if (env.contradicted) {
    throw new Error("IRX_ENV is production but DATABASE_URL_DEV is also set: " +
      "no record is served from memory");
  }
  if (env.production) {
    if (!url) {
      throw new Error("IRX_ENV is production and DATABASE_URL is not set: " +
        "no record is served from memory");
    }
    if (!/^postgres(ql)?:\/\//i.test(url)) {
      throw new Error("IRX_ENV is production and DATABASE_URL is not a postgres " +
        "connection string: no record is served from memory");
    }
  }

  if (url) {
    try {
      const { Pool } = require("pg");
      pool = new Pool({
        connectionString: url,
        max: 4,
        ssl: /localhost|127\.0\.0\.1/.test(url) ? false
          : { rejectUnauthorized: String(process.env.IRX_DB_TLS_INSECURE || "").trim() !== "1" }
      });

      try {
        await db.ensure(pool);
      } catch (err) {
        reason = "the database schema is not ready: " + String(err.message || err);
        try { await pool.end(); } catch (closeErr) {}
        pool = null;
        throw err;
      }

      /* The identity records are read from the same database before the process
         serves: a restart keeps every account and every open session, so a deploy
         does not sign the whole company out. */
      await accounts.attach(pool);
      await auth.attach(pool);
      await mfa.attach(pool);

      /* The cost files and the rates are read on demand from the same database, so
         a number that was verified is still there after a restart. */
      await costs.attach(pool);

      /* The representatives are read on demand from the same database too: the
         registry of people a restart must not forget. */
      await reps.attach(pool);
      /* Their marketing (campaigns, their own costs and the local market
         invitations) lives in the same database, under its own prefixes. */
      await repmarketing.attach(pool);

      /* The service requests are read on demand as well: a request whose message
         was approved is still there after a restart. */
      await services.attach(pool);

      /* The collection ledger and the reward engine read through the same
         database: the one record of money IRX actually keeps. */
      await collections.attach(pool);
      await parties.attach(pool);
      await providers.attach(pool);
      await documents.attach(pool);
      await acquisition.attach(pool);
      await logistics.attach(pool);
      await tickets.attach(pool);
      await commcenter.attach(pool);
      await invoices.attach(pool);
      await payments.attach(pool);
      await meetings.attach(pool);
      await negotiations.attach(pool);
      await sanctions.attach(pool);
      await contracts.attach(pool);
      await marketstore.attach(pool);
      await disclosure.attach(pool);
      await products.attach(pool);
      await demandintel.attach(pool);
      await outreach.attach(pool);
      await referrals.attach(pool);
      await listings.attach(pool);
      await policy.attach(pool);
      await odr.attach(pool);
      await barter.attach(pool);
      /* The company's own operating costs and the profit statement over them. */
      await expenses.attach(pool);
      /* The owner's market registry and the settings of each market. */
      await markets.attach(pool);
      /* The owner's country restrictions and the refusal they carry. */
      await restrictions.attach(pool);
      /* The banner ads of the site: a placement, its own days and its owner. */
      await banners.attach(pool);
      /* The saved discovery follow-ups: a suggestion saved with its note and day. */
      await discoverysaves.attach(pool);
      /* The local market watch list: a market watched with its previous reading. */
      await watchlist.attach(pool);

      /* Only a preview seeds the sample records: a production database starts
         from its own empty tables and holds no synthetic buyer, supplier, RFQ,
         deal, product or activity row. */
      if (!env.production && await db.isEmpty(pool)) {
        await db.seed(pool);
      }

      doc = await db.read(pool, { production: env.production });
      version = await db.readVersion(pool);
      stored = version;
      fresh = true;
      mode = "postgres";
    } catch (err) {
      /* A live process never puts its records in a memory copy in place of the
         database it was given: a change accepted there is lost on the next
         restart, and the page that made it was told it succeeded. A cut live
         database stops this process with its reason, and nothing is served or
         written after it. A preview keeps its documented fallback and never
         touches the live database. */
      if (env.production || err.missing) {
        if (pool) {
          try {
            await pool.end();
          } catch (closeErr) {
            /* nothing else to do */
          }
        }
        pool = null;
        if (err.missing) {
          throw new Error("the database schema is not ready and no change is " +
            "served from memory (" + String((err && err.message) || err).slice(0, 200) + ")");
        }
        throw new Error("IRX_ENV is production and the database is not reachable: " +
          "no record is served or written from memory (" +
          String((err && err.message) || err).slice(0, 160) + ")");
      }
      console.error("[irx] database unavailable, falling back to memory:", err.message);
      if (pool) {
        try {
          await pool.end();
        } catch (closeErr) {
          /* nothing else to do */
        }
      }
      pool = null;
      mode = "memory";
      reason = why(err);
    }
  }

  if (!doc) {
    doc = irxSeedState();
    version = 1;
  }

  /* No database: the identity records live in this process, and the health line and
     the accounts page say so instead of letting a restart be the surprise. */
  if (!pool) await accounts.attach(null);
  if (!pool) await auth.attach(null);
  if (!pool) await mfa.attach(null);
  if (!pool) await costs.attach(null);
  if (!pool) await reps.attach(null);
  if (!pool) await repmarketing.attach(null);
  if (!pool) await services.attach(null);
  if (!pool) await collections.attach(null);
  if (!pool) await parties.attach(null);
  if (!pool) await providers.attach(null);
  if (!pool) await documents.attach(null);
  if (!pool) await acquisition.attach(null);
  if (!pool) await logistics.attach(null);
  if (!pool) await tickets.attach(null);
  if (!pool) await commcenter.attach(null);
  if (!pool) await invoices.attach(null);
  if (!pool) await payments.attach(null);
  if (!pool) await meetings.attach(null);
  if (!pool) await negotiations.attach(null);
  if (!pool) await sanctions.attach(null);
  if (!pool) await contracts.attach(null);
  if (!pool) await marketstore.attach(null);
  if (!pool) await disclosure.attach(null);
  if (!pool) await products.attach(null);
  if (!pool) await demandintel.attach(null);
  if (!pool) await outreach.attach(null);
  if (!pool) await referrals.attach(null);
  if (!pool) await listings.attach(null);
  if (!pool) await policy.attach(null);
  if (!pool) await odr.attach(null);
  if (!pool) await barter.attach(null);
  if (!pool) await expenses.attach(null);
  if (!pool) await markets.attach(null);
  if (!pool) await restrictions.attach(null);
  if (!pool) await banners.attach(null);
  if (!pool) await discoverysaves.attach(null);
  if (!pool) await watchlist.attach(null);

  if (!Array.isArray(doc.messages)) doc.messages = [];

  return { mode: mode, version: version, reason: reason };
}

async function reload() {
  if (!pool) return;
  try {
    const next = await db.read(pool, { production: environment().production });
    const nextVersion = await db.readVersion(pool);
    /* The copy and the generation change in one step, with no await between them:
       any change made on the old copy carries the old generation and is refused
       when its turn comes, so it cannot be saved on top of the database's data. */
    doc = next;
    version = nextVersion;
    stored = nextVersion;
    fresh = true;
    generation += 1;
  } catch (err) {
    /* The copy in this process is no longer known to match the database, so
       writes are refused until a reload works, rather than saving a change made
       on a stale copy. */
    fresh = false;
    generation += 1;
    console.error("[irx] reload failed:", err.message);
  }
}

async function persist(full, target, audit) {
  if (!pool) return;

  const from = stored;
  const client = await pool.connect();
  try {
    await client.query("begin");
    /* The version row moves from the number this process last saw to the new one,
       and only if it still holds that number. The row lock lasts until this
       transaction ends, so two writers cannot both pass the check: a second
       writer on a stale copy is refused and reloads, instead of overwriting. */
    const moved = await client.query(
      "update meta set value = $2 where key = 'version' and value = $1",
      [String(from), String(target)]
    );
    if (moved.rowCount === 0) {
      const known = await client.query("select 1 from meta where key = 'version'");
      if (known.rowCount) {
        const clash = new Error("version conflict");
        clash.conflict = true;
        throw clash;
      }
      await db.writeVersion(client, target);
    }
    /* The change, the records it wrote and the audit notes that say who wrote
       them are one transaction: a note without its record, or a record without
       its note, is not possible. */
    await db.write(client, doc, Boolean(full), audit);
    await client.query("commit");
    stored = target;
    /* A number the owner can read, so "no write reached the database" is a
       fact on the page instead of an inference from the code. */
    writes += 1;
  } catch (err) {
    await client.query("rollback");
    throw err;
  } finally {
    client.release();
  }
}

function stale() {
  const err = new Error("the data changed in another session");
  err.conflict = true;
  return err;
}

/* Every write goes through one queue, in the order it was asked for. A failed
   write reloads the document from the database; every write asked for before
   that reload is refused, because its change sat on the copy that was replaced. */
function persistQueued(full, target, audit) {
  const asked = generation;
  const run = queue.then(async function () {
    /* A refused write must not leave its change in the copy: the copy is put back
       to the database's own state, so the next write cannot save what was refused. */
    if (pool && !fresh) {
      await reload();
      throw new Error("the database copy could not be reloaded");
    }
    if (asked !== generation) {
      await reload();
      throw stale();
    }
    try {
      await persist(full, target, audit);
    } catch (err) {
      await reload();
      throw err;
    }
  });
  queue = run.catch(function () {});
  return run;
}

/* Why a write was refused, in one word: the database's own error code says which
   kind of fault it is, and the page shows the word so a failure can be named
   without a record, a statement or a value reaching the screen. */
function whyWrite(err) {
  const code = String((err && err.code) || "");
  if (code === "42703") return "a missing column";
  if (code === "42P01") return "a missing table";
  if (code === "23503") return "a link to a record that is not there";
  if (code === "23505" || code === "23514") return "a value the table refuses";
  if (code === "22P02" || code === "22003") return "a value of the wrong kind";
  if (code === "40001" || code === "40P01") return "another writer holds the row";
  if (!code) return "the connection";
  return "code " + code;
}

async function commit(full, audit) {
  /* A blocked process keeps nothing, not even in memory: its answer must not look
     like a saved change, so the write is refused before the document is touched. */
  if (environment().blocked) {
    return { ok: false, storage: true, error: "IRX_ENV is not production or preview: nothing is saved" };
  }
  version += 1;
  try {
    await persistQueued(full, version, audit);
    saves += 1;
    return { ok: true };
  } catch (err) {
    console.error("[irx] write failed:", (err && err.code) || "", err.message);
    /* A conflict is a change made on a stale copy: the client retries it on the
       reloaded data. A value the table keeps unique (a contact's email, a
       case's code) is a conflict too, not a storage fault: the record the
       page tried to add is already there. A storage failure is the server's;
       the change is not kept. */
    if (err.conflict) {
      return { ok: false, conflict: true, error: "the data changed in another session; the copy was reloaded, try the change again" };
    }
    if (err && err.code === "23505") {
      return { ok: false, conflict: true, error: "a record with the same value is already there" };
    }
    return { ok: false, storage: true, error: "database write failed", why: whyWrite(err) };
  }
}

function snapshot() {
  /* `writes` counts what really reached the database, `saves` every change kept
     in the copy in memory, and `pool` says whether a connection exists at all:
     three numbers a reader can check, and no host, no string and no record.
     `trade` says whether the trade core's own tables are there: a database
     without the migration keeps the case, the offers and the bids in this
     process only, and the page must not claim otherwise. */
  return { storage: mode, version: version, data: doc, reason: reason,
    writes: writes, saves: saves, pool: Boolean(pool),
    trade: Boolean(pool) && db.tradeReady(),
    /* Whether the deal's road and an offer's cost lines have their own columns:
       without them the stage is still kept, and the rest of the road lives in
       this process only, which the page must be able to say. */
    road: Boolean(pool) && db.tradeColumns().dealRoad,
    cost: Boolean(pool) && db.tradeColumns().offerCost,
    /* The person a row belongs to: without the proposed 005 column the stamp lives
       in this process, and a restart loses it, which the page must be able to say. */
    owner: Boolean(pool) && db.ownerReady(),
    /* How many of the five indexes 005 creates are really there, out of five: a
       number a page can check, and no index name. */
    indexes: Boolean(pool) ? db.ownerIndexes() : 0,
    /* The outbox: whether its rows really reach a table (a restart keeps them), and
       how many are waiting, sent or given up on. A number the owner can read. */
    outbox: Object.assign({ durable: Boolean(pool) && db.tradeReady() },
      outbox.stats((doc && doc.outbox) || [])) };
}

/* Aggregate read-only status of the data bank for the owner: counts, sample vs
   unflagged, coverage and last update, never a company name, contact or message
   body. Demo seed rows carry sample:true; an unflagged row in production is a
   real registry record, while in a preview/test memory instance unflagged rows
   may be test-created. */
function dataStampOf(row) {
  const stamp = Number(row && (row.updated || row.updatedAt || row.at || row.created ||
    row.createdAt));
  return Number.isFinite(stamp) && stamp > 0 ? stamp : 0;
}

function dataCounts(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const sample = list.filter(function (one) { return one && one.sample === true; }).length;
  let latest = 0;
  list.forEach(function (one) {
    const stamp = dataStampOf(one);
    if (stamp > latest) latest = stamp;
  });
  return { total: list.length, sample: sample, real: list.length - sample,
    lastUpdated: latest ? new Date(latest).toISOString() : null };
}

function addCount(box, key) {
  const name = String(key || "").trim();
  if (!name) return;
  box[name] = (box[name] || 0) + 1;
}

async function dataBankStatus(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  if (!rbac.allows(who.role, "report:read")) {
    return { ok: false, status: 403, permission: "report:read",
      error: "this role may not read the data-bank status" };
  }
  const source = doc || {};
  const lists = {};
  let documentLatest = 0;
  Object.keys(source).forEach(function (key) {
    if (!Array.isArray(source[key])) return;
    const box = dataCounts(source[key]);
    lists[key] = box;
    const stamp = box.lastUpdated ? Date.parse(box.lastUpdated) : 0;
    if (stamp > documentLatest) documentLatest = stamp;
  });
  const partyRows = await parties.every();
  const partyKinds = {};
  const partyStatuses = {};
  const partyCountries = {};
  const partyCategories = {};
  let partyLatest = 0;
  let partySample = 0;
  partyRows.forEach(function (one) {
    if (!one) return;
    if (one.sample === true) partySample += 1;
    addCount(partyKinds, one.kind || "company");
    addCount(partyStatuses, one.status || "unknown");
    addCount(partyCountries, one.country);
    addCount(partyCategories, one.category || one.sector);
    const stamp = dataStampOf(one);
    if (stamp > partyLatest) partyLatest = stamp;
  });
  const leadRows = await acquisition.every(true);
  const leadStatuses = {};
  const leadSources = {};
  const leadCountries = {};
  const leadCategories = {};
  let leadLatest = 0;
  let leadSample = 0;
  leadRows.forEach(function (one) {
    if (!one) return;
    if (one.sample === true) leadSample += 1;
    addCount(leadStatuses, one.status || "unknown");
    addCount(leadSources, one.source || "unknown");
    addCount(leadCountries, one.country);
    addCount(leadCategories, one.category);
    const stamp = dataStampOf(one);
    if (stamp > leadLatest) leadLatest = stamp;
  });
  const sourceRows = acquisition.sourcesMerged();
  const sourceStatuses = {};
  const sourceAccess = {};
  sourceRows.forEach(function (one) {
    addCount(sourceStatuses, one.status || "proposed");
    addCount(sourceAccess, one.access || "unknown");
  });
  const productRows = await products.every();
  const offeringRows = products.offeringIndex();
  const productCategories = {};
  let productLatest = 0;
  let productSample = 0;
  productRows.forEach(function (one) {
    if (!one) return;
    if (one.sample === true) productSample += 1;
    addCount(productCategories, one.category);
    const stamp = dataStampOf(one);
    if (stamp > productLatest) productLatest = stamp;
  });
  let offeringLatest = 0;
  let offeringSample = 0;
  let confirmedOfferings = 0;
  offeringRows.forEach(function (one) {
    if (!one) return;
    if (one.sample === true) offeringSample += 1;
    if (one.confirmed === true && one.state === "supplier_confirmed") confirmedOfferings += 1;
    const stamp = dataStampOf(one);
    if (stamp > offeringLatest) offeringLatest = stamp;
  });
  const demand = await demandintel.list();
  const demandRows = demand.records || [];
  const demandStatuses = {};
  const demandCountries = {};
  const demandCategories = {};
  const demandSources = {};
  let demandLatest = 0;
  let demandSample = 0;
  demandRows.forEach(function (one) {
    if (!one) return;
    if (one.sample === true) demandSample += 1;
    addCount(demandStatuses, one.status || "open");
    addCount(demandCountries, one.country);
    addCount(demandCategories, one.category);
    addCount(demandSources, one.source);
    const stamp = Number(one.updated || one.discoveredAt || one.created) || 0;
    if (stamp > demandLatest) demandLatest = stamp;
  });
  const outreachResult = await outreach.list({ id: "USR-STATUS", role: "owner" }, {});
  const outreachRows = outreachResult.outreach || [];
  const outreachStates = {};
  let outreachLatest = 0;
  outreachRows.forEach(function (one) {
    addCount(outreachStates, one.state || "prepared");
    const stamp = dataStampOf(one);
    if (stamp > outreachLatest) outreachLatest = stamp;
  });
  const referralResult = await referrals.list({ id: "USR-STATUS", role: "owner" }, {});
  const referralRows = referralResult.referrals || [];
  const referralStatuses = {};
  let referralLatest = 0;
  referralRows.forEach(function (one) {
    addCount(referralStatuses, one.status || "introduced");
    const stamp = dataStampOf(one);
    if (stamp > referralLatest) referralLatest = stamp;
  });
  const providerResult = await providers.list({ role: "owner" }, {}, services.KINDS);
  const providerRows = providerResult.providers || [];
  const providerKinds = {};
  const providerCountries = {};
  let providerLatest = 0;
  providerRows.forEach(function (one) {
    (one.kinds || []).forEach(function (kind) { addCount(providerKinds, kind); });
    addCount(providerCountries, one.country);
    const stamp = dataStampOf(one);
    if (stamp > providerLatest) providerLatest = stamp;
  });
  const releaseRows = await disclosure.everyContact();
  const marketRows = await markets.every();
  const releaseLatest = releaseRows.reduce(function (max, one) {
    return Math.max(max, Number(one && one.at) || 0);
  }, 0);
  return {
    ok: true,
    generatedAt: new Date().toISOString(),
    storage: mode,
    environment: String(process.env.IRX_ENV || "preview").toLowerCase(),
    scopeNote: "aggregate counts only; sample rows are demo data (sample:true), not market data; in preview/test memory instances unflagged rows may be test-created",
    documentLists: lists,
    parties: { total: partyRows.length, sample: partySample,
      real: partyRows.length - partySample, kinds: partyKinds, statuses: partyStatuses,
      countries: partyCountries, categories: partyCategories,
      lastUpdated: partyLatest ? new Date(partyLatest).toISOString() : null },
    acquisition: { leads: leadRows.length, sample: leadSample,
      real: leadRows.length - leadSample, statuses: leadStatuses, sources: leadSources,
      countries: leadCountries, categories: leadCategories,
      lastUpdated: leadLatest ? new Date(leadLatest).toISOString() : null,
      sourceRegistry: { total: sourceRows.length, byStatus: sourceStatuses,
        byAccess: sourceAccess } },
    products: { total: productRows.length, sample: productSample,
      real: productRows.length - productSample, categories: productCategories,
      lastUpdated: productLatest ? new Date(productLatest).toISOString() : null,
      offerings: { total: offeringRows.length, confirmed: confirmedOfferings,
        sample: offeringSample,
        lastUpdated: offeringLatest ? new Date(offeringLatest).toISOString() : null } },
    demand: { total: demandRows.length, sample: demandSample,
      real: demandRows.length - demandSample, statuses: demandStatuses,
      countries: demandCountries, categories: demandCategories, sources: demandSources,
      lastUpdated: demandLatest ? new Date(demandLatest).toISOString() : null },
    outreach: { total: outreachResult.total || outreachRows.length, states: outreachStates,
      lastUpdated: outreachLatest ? new Date(outreachLatest).toISOString() : null },
    referrals: { total: referralResult.total || referralRows.length,
      statuses: referralStatuses,
      lastUpdated: referralLatest ? new Date(referralLatest).toISOString() : null },
    logistics: { providers: providerResult.count || providerRows.length, kinds: providerKinds,
      countries: providerCountries,
      lastUpdated: providerLatest ? new Date(providerLatest).toISOString() : null },
    disclosure: { contactReleases: releaseRows.length,
      lastUpdated: releaseLatest ? new Date(releaseLatest).toISOString() : null },
    markets: { total: marketRows.length },
    lastUpdated: documentLatest ? new Date(documentLatest).toISOString() : null
  };
}

/* A request that arrives twice - a double tap, a retried fetch on a slow link -
   must not write twice. The same `requestId` within ten minutes returns the
   answer of the first and writes nothing. It lives in the process, so it is a
   guard against a repeat and not a table: a restart forgets it, and the durable
   answer is the `outbox` of the migration. */
const seen = new Map();
const TEN_MIN = 10 * 60 * 1000;
const SEEN_MAX = 500;

function earlier(key) {
  if (!key) return null;
  const found = seen.get(key);
  if (!found) return null;
  if (Date.now() - found.at > TEN_MIN) {
    seen.delete(key);
    return null;
  }
  return found.result;
}

function remember(key, result) {
  if (!key) return;
  seen.set(key, { at: Date.now(), result: result });
  /* The oldest fall out first, so the map cannot grow without a bound. */
  while (seen.size > SEEN_MAX) {
    const first = seen.keys().next();
    if (first.done) break;
    seen.delete(first.value);
  }
}

/* A change is made on a copy of the document, and the copy becomes the live
   document only when the database (or, in memory mode, the commit) accepts it. A
   refused change therefore leaves no trace, in memory mode as well as on Postgres,
   and the next successful write cannot save it by accident. */
function copyOf(value) {
  return JSON.parse(JSON.stringify(value));
}

async function changeWith(mutate) {
  const next = copyOf(doc);
  const result = mutate(next);
  if (!result.ok) return { result: result };
  /* A change that writes a row the trade core keeps — the case, its offers, an
     auction and its bids, an outbox row or the audit line that says who made it
     — needs the tables the migration makes. A database without them keeps none
     of that, so the change is refused here, before it is committed, instead of
     being answered as saved while only this process holds it. A change with no
     such row (a buyer, a contact, a unit) needs none of those tables. */
  if (pool && !db.tradeReady() && Array.isArray(result.audit) && result.audit.length) {
    return { result: { ok: false, storage: true, why: "a missing table",
      error: "the trade tables are not in this database yet (the migration has not " +
        "run): nothing is saved" } };
  }
  const previous = doc;
  const previousVersion = version;
  doc = next;
  /* The notes the change asked to be kept go with it into the same transaction:
     a record and the line that says who wrote it are kept or lost together. */
  const saved = await commit(false, result.audit);
  if (!saved.ok) {
    /* Keep the last known document if storage failed and the reload could not
       confirm a newer one. Never expose an uncommitted staged copy. */
    if (!pool || !fresh) {
      doc = previous;
      version = previousVersion;
    }
    return { result: saved, failed: true };
  }
  if (Array.isArray(result.audit) && result.audit.length) remember_audit(result.audit);
  return { result: result, saved: saved };
}

/* The audit trail in this process, for a server without a database: the same
   lines the table would hold, kept in order and bounded, so the owner's screen
   answers the same way in either mode. On Postgres the table is the record and
   this list is not used for reading. */
const trail = [];
const TRAIL_MAX = 200;

function remember_audit(entries) {
  entries.forEach(function (entry) {
    trail.unshift({
      id: 0, at: new Date().toISOString(), actor: entry.actor || "owner",
      role: entry.role || "owner", action: entry.action || "change",
      source: entry.source || "api", table: entry.recordTable || "",
      recordId: entry.recordId || "", requestId: entry.requestId || "",
      result: entry.result || "ok", note: entry.note || ""
    });
  });
  while (trail.length > TRAIL_MAX) trail.pop();
}

/* The last notes of the audit trail: from the table when there is one, from this
   process's own list otherwise. It only reads. */
async function auditTrail(limit) {
  const n = Math.min(Math.max(Number(limit) || 50, 1), 200);
  if (pool) {
    const rows = await db.readAudit(pool, n);
    if (rows.length) return { ok: true, storage: "postgres", trail: rows };
    /* An empty table on a database without the migration is not a lost history:
       say where the trail really is. */
    return { ok: true, storage: db.tradeReady() ? "postgres" : "memory", trail: [] };
  }
  return { ok: true, storage: mode, trail: trail.slice(0, n) };
}

/* An event that is not a change to the document — a refused access, an export, a
   sign-in note — written into the same trail beside the changes so one screen
   answers everything that happened. A database without the audit table keeps the
   line in the process, as every other trail line. */
async function recordEvent(entry) {
  const line = Object.assign({ actor: "owner", role: "owner", source: "api",
    result: "ok" }, entry || {});
  if (pool) {
    try {
      const written = await db.appendAudit(pool, [line]);
      if (written) return { ok: true, storage: "postgres", line: line };
    } catch (err) {
      console.error("[irx] audit event was not written:", err.message);
    }
  }
  remember_audit([line]);
  return { ok: true, storage: mode || "memory", line: line };
}

async function act(action) {
  return serializeWrite(async function () {
    const actor = await repAware(action && action.person);
    if (actor) {
      const allowed = scope.checkChange(actor, action, doc);
      if (!allowed.ok) return allowed;
    }
    /* The key of a repeat is `requestId` and nothing else: it names the request
       that is repeated, not the record the change is about. A change about a case
       says which case in `rfqId` / `requestTableId`, so the second offer on one
       case is a second offer and not a repeat of the first. */
    const requestId = String((action && action.requestId) || "");
    const first = earlier(requestId);
    if (first) {
      /* The same request again: the answer of the first, and nothing written. */
      return { ok: true, id: first.id, version: version, data: doc, repeated: true };
    }
    /* A message the command center took before a restart: the memory of repeats
       is gone with the process, and the outbox row the first send queued is what
       still says the message was made. The answer is the first one's and nothing
       is written a second time, so one request stays one message and one row. */
    if (action && action.type === "message-create" && requestId) {
      const key = ("REQ:" + requestId).slice(0, 64);
      const twin = (Array.isArray(doc.outbox) ? doc.outbox : []).filter(function (row) {
        return row && row.idempotencyKey === key &&
          row.status !== "failed" && row.status !== "dead";
      })[0];
      if (twin) {
        remember(requestId, { id: twin.messageId });
        return { ok: true, id: twin.messageId, version: version, data: doc,
          repeated: true, answer: { ok: true, id: twin.messageId, repeated: true,
            sent: twin.status === "sent", at: twin.at, outbox: twin.id, queued: false } };
      }
    }
    /* An out-of-catalogue request is linked to an opportunity or a party that
       exists: the register it names is read here, before the change, and the
       kind it resolved to is written into the copy the sync rule reads. */
    let dispatch = action;
    if (action && action.type === "rfq-catalog-link") {
      const copy = Object.assign({}, action);
      const ref = String(copy.catalogRef || "").trim().slice(0, 80);
      if (!ref) {
        return { ok: false, status: 400,
          error: "name the opportunity or the party: catalogRef" };
      }
      const wanted = String(copy.catalogType || "").trim().toLowerCase();
      if (wanted && wanted !== "opportunity" && wanted !== "party") {
        return { ok: false, status: 400,
          error: "catalogType is opportunity or party" };
      }
      const kind = wanted || (/^LEAD-/i.test(ref) ? "opportunity" : "party");
      copy.catalogType = kind;
      copy.catalogRef = ref;
      if (kind === "opportunity") {
        const lead = (await acquisition.load(ref)) ||
          (await acquisition.load(ref.toUpperCase()));
        if (!lead || String(lead.id || "").indexOf("LEAD-") !== 0) {
          return { ok: false, status: 404, error: "unknown opportunity: " + ref };
        }
        copy.catalogRef = lead.id;
      } else {
        const party = await parties.find(ref);
        if (!party) return { ok: false, status: 404, error: "unknown party: " + ref };
        copy.catalogRef = party.id;
      }
      dispatch = copy;
    }
    /* A list written from a page that read an older version is refused: another
       device changed the document after that page read it, and its list would
       delete the rows the other device added. A page that sends no version is
       unchanged, and the refusal is a conflict the page answers by reading
       again. */
    const readAt = Number(action && action.at);
    if (action && action.type === "records" && readAt > 0 && readAt !== version) {
      return { ok: false, conflict: true,
        error: "the data changed in another window; read it again" };
    }
    const change = await changeWith(function (draft) {
      if (actor) {
        const allowed = scope.checkChange(actor, dispatch, draft);
        if (!allowed.ok) return allowed;
      }
      const out = applyAction(draft, dispatch);
      /* The row this change made is stamped with the person who made it: one place,
         so no action can create a row nobody owns and a supplier or a seller can
         read its own. */
      if (out.ok) scope.stampChange(actor, draft, dispatch, out);
      return out;
    });
    if (!change.saved) return change.result;

    remember(requestId, { id: change.result.id || null });
    /* A supplier file approved in the queue confirms its product offering in the
       product registry; the public supplier count therefore changes only after a
       real approval, never on a bare submission. */
    let productRegistry = null;
    if (dispatch && dispatch.type === "intake-move" && dispatch.status === "approved") {
      const rows = doc && Array.isArray(doc.intake) ? doc.intake : [];
      const item = rows.filter(function (one) {
        return one && one.id === String(dispatch.id || "");
      })[0] || null;
      if (item) productRegistry = await syncIntakeProduct(item, actor || { id: "owner", role: "owner" });
    }
    /* The answer of the change is kept whole under `answer`, beside the version
       of the document: a page reads what the rule said (the status of an
       auction, the version of a bid) without a second route to ask for it. */
    return { ok: true, id: change.result.id || null, version: version,
      answer: change.result, data: doc,
      productRegistry: productRegistry ? { ok: productRegistry.ok === true,
        matched: Boolean(productRegistry.matched), probable: Boolean(productRegistry.probable),
        productId: productRegistry.product ? productRegistry.product.id : "",
        reviewId: productRegistry.review ? productRegistry.review.id : "" } : null };
  });
}

async function intake(payload) {
  return serializeWrite(async function () {
    const change = await changeWith(function (draft) {
      return submitRFQ(draft, payload);
    });
    if (!change.saved) return change.result;

    return Object.assign({ ok: true, id: change.result.id, version: version },
      change.result.caseId ? { caseId: change.result.caseId } : {},
      change.result.repeated ? { repeated: true,
        duplicateReason: change.result.duplicateReason || "" } : {});
  });
}


async function reset() {
  return serializeWrite(async function () {
    /* A live process never replaces its records with the sample ones: seeding is
       a setup step, and here the whole database would be replaced, so the route
       that calls this is closed before anything is staged. A preview and a
       blocked process are unchanged. */
    if (environment().production) {
      return Object.assign({}, snapshot(), {
        ok: false, closed: true,
        error: "IRX_ENV is production: the seed reset is closed on the live database"
      });
    }
    if (environment().blocked) {
      return Object.assign({}, snapshot(), {
        ok: false, storage: true, error: "IRX_ENV is not production or preview: nothing is saved"
      });
    }
    const previous = doc;
    const previousVersion = version;
    doc = irxSeedState();
    /* The seed is the records; the outbox is the record of what was said, and a
       reset does not unsay it. It is carried over rather than dropped, so no message
       that is still waiting is lost by restoring the sample data. */
    if (Array.isArray(previous.outbox) && previous.outbox.length) {
      doc.outbox = previous.outbox;
    }
    const saved = await commit(true);
    if (!saved.ok && (!pool || !fresh)) {
      doc = previous;
      version = previousVersion;
    }
    return Object.assign({}, snapshot(), saved);
  });
}

/* The supplier's own file number, counted in the document like every other
   record's number, so two devices cannot hand out the same one after a reload. */
function nextNumber(draft, kind) {
  if (!draft.seq) draft.seq = {};
  draft.seq[kind] = (draft.seq[kind] || 0) + 1;
  return draft.seq[kind];
}

/* A supplier registers a product in a short form. A product and a country of
   origin are enough to open a file; the same product from the same way back is
   the file already here, not a second one; and nothing is published until the
   owner approves it. The answer carries only the public words, never the private
   way back to the supplier. */
async function registerSupplier(payload) {
  const result = showcase.registration(payload);
  if (!result.ok) return result;
  return serializeWrite(async function () {
    const change = await changeWith(function (draft) {
      const record = result.record;
      if (!Array.isArray(draft.intake)) draft.intake = [];
      const twin = showcase.duplicate(draft.intake, record);
      if (twin) {
        return { ok: false, duplicate: true, error: "this product is already in a supplier file",
          code: twin.code || "" };
      }
      record.id = "SUP-INT-" + Date.now();
      record.code = "IRX-SUP-" + String(nextNumber(draft, "supplierFile")).padStart(6, "0");
      record.at = Date.now();
      draft.intake.unshift(record);
      draft.intake = draft.intake.slice(0, 500);
      return { ok: true, record: record };
    });
    if (!change.saved) return change.result;
    const record = change.result.record;
    const registry = await syncIntakeProduct(record, null);

    return { ok: true, code: record.code, product: record.product, country: record.country,
      status: record.status,
      productRegistry: registry ? { ok: registry.ok === true,
        matched: Boolean(registry.matched), probable: Boolean(registry.probable) } : null };
  });
}


async function sendNow(payload) {
  const body = payload || {};
  if (environment().blocked) {
    return { ok: false, storage: true, error: "IRX_ENV is not production or preview: nothing is saved" };
  }
  /* A message is a row of the outbox and of the audit trail — both are tables
     the migration makes: a database that has not had it keeps neither, and a
     message written without them would be kept here while the page was told it
     was saved. The send is refused before it is staged. */
  if (pool && !db.tradeReady()) {
    return { ok: false, storage: true, why: "a missing table",
      error: "the trade tables are not in this database yet (the migration has " +
        "not run): the message, its outbox row and its audit line are not saved" };
  }
  /* The same send twice - a double tap on a slow link - is one message. */
  const requestId = String(body.requestId || "");
  const first = earlier(requestId);
  if (first) return Object.assign({}, first, { repeated: true });

  /* The memory of repeats is gone after a restart, but the outbox rows are read
     back from the database: a request that already has its row is found there, so
     a retried send after a restart is still one message and one row. */
  const requestKey = requestId ? ("REQ:" + requestId).slice(0, 64) : "";
  if (requestKey) {
    const twin = (Array.isArray(doc.outbox) ? doc.outbox : []).filter(function (row) {
      return row.idempotencyKey === requestKey && row.status !== "failed" && row.status !== "dead";
    })[0];
    if (twin) {
      return { ok: true, repeated: true, id: twin.messageId, sent: twin.status === "sent",
        at: twin.at, outbox: twin.id, queued: false };
    }
  }

  /* The message, its outbox row (when a recipient is given) and the audit line
     are one change, made by the same rule as the command center's message: the
     draft is kept only when the one commit writes all of them. The route's own
     channel is the one the message is queued for; a command that names no
     channel keeps its row for the internal one. */
  const change = await changeWith(function (next) {
    return applyAction(next, Object.assign({}, body, {
      type: "message-create",
      channel: body.channel || "telegram"
    }));
  });
  if (!change.saved) return change.result;

  /* Delivery is the outbox's, never this function's: a message handed to the
     channel here while its row stayed `queued` would be handed over a second time
     by the relay. The route asks the relay to try this one row at once, so the
     row says what became of it. */
  const sent = false;
  const made = change.result;
  const answer = { ok: true, id: made.id, sent: sent, at: made.at,
    /* A message with a way to reach someone round IRX is held for the owner:
       it is not queued and its flags say what was found in it. */
    held: Boolean(made.held), flags: made.flags || null,
    /* The delivery's own row, so the page can say whether the message is waiting
       for a channel or was handed over in this request. */
    outbox: made.outbox || "",
    queued: Boolean(made.queued) };
  remember(requestId, answer);
  return answer;
}

function send(payload) {
  return serializeWrite(function () { return sendNow(payload); });
}

async function incoming(payload) {
  const body = payload || {};
  const text = String(body.text || "").slice(0, 4000);
  if (!text) return { ok: false, error: "empty message" };
  if (environment().blocked) {
    return { ok: false, storage: true, error: "IRX_ENV is not production or preview: nothing is saved" };
  }

  const en = await translate.toEnglish(text);
  return serializeWrite(async function () {
    const previous = doc;
    const previousVersion = version;
    const next = copyOf(doc);
    if (!Array.isArray(next.messages)) next.messages = [];
    const message = {
      id: "MSG-" + Date.now(),
      dir: "in",
      at: body.at || Date.now(),
      fa: text,
      en: en,
      buyer: String(body.name || "").slice(0, 160),
      /* A message from the bot's webhook arrived on Telegram. */
      channel: "telegram",
      read: false
    };

    next.messages.unshift(message);
    next.messages = next.messages.slice(0, 80);
    doc = next;

    const saved = await commit(false);
    if (!saved.ok) {
      if (!pool || !fresh) {
        doc = previous;
        version = previousVersion;
      }
      return saved;
    }

    return { ok: true, id: message.id, en: en };
  });
}

/* A connection string the owner types in the app's own screen, so it never has to
   be pasted into a key. It is tried at once; only a working one is kept, and it
   is never written to a file or logged. */
async function connectWith(raw) {
  /* A sandbox or a blocked environment never takes a string typed on the screen:
     a preview must not be pointed at the live database by anyone, and a blocked
     one opens nothing at all. Its own database is set in the environment. */
  const env = environment();
  if (env.sandboxed || env.blocked) {
    return { ok: false, error: "IRX_ENV is " + env.mode +
      ": the database is set for this environment, not typed here" };
  }
  const cleaned = normalise(raw);
  if (!cleaned || !/^postgres(ql)?:\/\//i.test(cleaned)) {
    return { ok: false, error: "the string must start with postgresql:// (a host alone is made into one)" };
  }
  if (pool) {
    try { await pool.end(); } catch (err) { /* nothing to do */ }
    pool = null;
  }
  override = cleaned;
  const info = await init();
  if (info.mode !== "postgres") {
    override = "";
    return { ok: false, error: info.reason || "the connection failed" };
  }
  const snap = snapshot();
  return {
    ok: true,
    storage: info.mode,
    version: info.version,
    buyers: (snap.data.buyers || []).length,
    suppliers: (snap.data.suppliers || []).length
  };
}

/* ---- the outbox: what is waiting to be delivered, and what became of it ----
   The rows are read from the document, which the database fills on a reload and
   this process fills without one. Delivery itself is the caller's, because only the
   server knows which channel a key card has switched on; this file writes down the
   outcome, in its own transaction, beside the audit line that says so. */
function outboxRows() {
  return doc && Array.isArray(doc.outbox) ? doc.outbox : [];
}

function outboxState(limit) {
  const rows = outboxRows();
  const n = Math.min(Math.max(Number(limit) || 50, 1), 200);
  return {
    ok: true,
    storage: mode,
    durable: Boolean(pool) && db.tradeReady(),
    channels: { telegram: telegram.configured() },
    stats: outbox.stats(rows),
    rows: rows.slice(0, n).map(function (row) {
      return {
        id: row.id, at: row.at, channel: row.channel, to: row.to,
        status: row.status, attempts: Number(row.attempts || 0),
        lastError: row.lastError || "", nextTryAt: Number(row.nextTryAt || 0),
        sentAt: Number(row.sentAt || 0), requestId: row.requestId || "",
        messageId: row.messageId || "", body: String(row.body || "").slice(0, 200)
      };
    })
  };
}

/* What may be tried now: the same rule the page reads, from the one engine. */
function outboxDueAt(now, limit) {
  return outbox.due(outboxRows(), now, limit);
}

async function outboxMarked(id, outcome) {
  return serializeWrite(async function () {
    const change = await changeWith(function (draft) {
      const row = outbox.find(draft.outbox || [], id);
      if (!row) return { ok: false, error: "unknown outbox row" };
      const at = Date.now();
      const done = outcome && outcome.ok
        ? outbox.sent(row, at, outcome.reference)
        : outbox.failed(row, at, (outcome && outcome.error) || "the channel refused it");
      if (!done.ok) return done;
      return { ok: true, id: row.id, status: row.status, attempts: row.attempts,
        audit: [{ action: outcome && outcome.ok ? "outbox.sent" : "outbox.failed",
          recordTable: "outbox", recordId: row.id, requestId: row.requestId || "",
          result: outcome && outcome.ok ? "ok" : "failed",
          note: String((outcome && outcome.error) || "").slice(0, 200) }] };
    });
    if (!change.saved) return change.result;
    return { ok: true, id: change.result.id, status: change.result.status,
      attempts: change.result.attempts, storage: mode };
  });
}

/* ---- the identity records: accounts and sessions ----
   Every rule is server/accounts.js; this file only carries calls to it and writes
   the audit line of what an account did, so the page, the route and the record
   cannot disagree about who may sign in. ---- */
function accountList() {
  return accounts.list();
}

/* The owner seeded once from the key cards: one record, and one audit line that says
   so. A second start finds the record and writes nothing. */
async function seedOwner() {
  const made = await accounts.seedOwner();
  if (made.created) {
    await auditLines([{ action: "account.seed", recordTable: "accounts",
      recordId: made.account.id, after: { role: "owner", email: made.account.email },
      note: "the owner's account was made from the key cards at start-up" }], "install");
  }
  return made;
}

function accountFind(id) {
  return accounts.find(id);
}

async function accountInvite(input) {
  const body = input && typeof input === "object" ? input : {};
  /* A supplier account linked to a file names a file that really exists: an id
     nobody made is refused before an account is written, so a session never
     points at a file that is not there. */
  const wanted = String(body.intakeId || "").trim();
  if (wanted) {
    const rows = doc && Array.isArray(doc.intake) ? doc.intake : [];
    const found = rows.some(function (one) { return one && one.id === wanted; });
    if (!found) return { ok: false, status: 404, error: "unknown supplier file: " + wanted };
  }
  const partyWanted = String(body.partyId || "").trim();
  if (partyWanted) {
    const party = await parties.find(partyWanted);
    if (!party) return { ok: false, status: 404, error: "unknown company: " + partyWanted };
  }
  const made = await accounts.create(input, "owner");
  if (made.ok && partyWanted && made.account && made.account.id) {
    await parties.link({ id: partyWanted, account: made.account.id,
      who: { id: "USR-OWNER", role: "owner" } });
  }
  return Object.assign({}, made, { storage: mode }, made.audit
    ? { audit: await auditLines(made.audit, "account") } : {});
}

async function accountAccept(input) {
  const made = await accounts.accept(input);
  return Object.assign({}, made, { storage: mode }, made.audit
    ? { audit: await auditLines(made.audit, "account") } : {});
}

async function accountSignin(input) {
  const checked = await accounts.signin(input);
  if (!checked.ok) return checked;
  /* A session is written down, and the record it acts with is in it, so a restart
     that keeps the session keeps the role: the cookie is a key, not the record. */
  const opened = await accounts.sessionStart({
    uid: checked.account.id,
    role: checked.account.role,
    address: (input && input.address) || ""
  });
  if (!opened) {
    return { ok: false, status: 403,
      error: "this account is not active or no longer exists" };
  }
  return { ok: true, account: accounts.view(checked.account), role: checked.account.role,
    mfa: Boolean(checked.account.mfaSecret), session: opened.id,
    hours: accounts.sessionHours(), storage: mode };
}

async function accountRole(input) {
  const body = input && typeof input === "object" ? input : {};
  const made = await accounts.setRole(body.id, body.role, "owner");
  return Object.assign({}, made, { storage: mode }, made.audit
    ? { audit: await auditLines(made.audit, "account") } : {});
}

async function accountActive(input) {
  const body = input && typeof input === "object" ? input : {};
  const made = await accounts.setActive(body.id, body.active, "owner");
  return Object.assign({}, made, { storage: mode }, made.audit
    ? { audit: await auditLines(made.audit, "account") } : {});
}

async function accountRemove(id) {
  const made = await accounts.remove(id, "owner");
  return Object.assign({}, made, { storage: mode }, made.audit
    ? { audit: await auditLines(made.audit, "account") } : {});
}

async function accountPassword(input) {
  const body = input && typeof input === "object" ? input : {};
  const made = await accounts.changePassword(body.id, body.current, body.next);
  return Object.assign({}, made, { storage: mode }, made.audit
    ? { audit: await auditLines(made.audit, "account") } : {});
}

async function accountMfaStart(id) {
  const made = await accounts.enrol(id);
  return Object.assign({}, made, { storage: mode });
}

async function accountMfaConfirm(input) {
  const body = input && typeof input === "object" ? input : {};
  const made = await accounts.confirmEnrol(body.id, body.secret, body.code);
  return Object.assign({}, made, { storage: mode }, made.audit
    ? { audit: await auditLines(made.audit, "account") } : {});
}

/* ---- international member profiles, member directory and the communication
   centre. Profiles stay on the existing account and party records; conversation
   records and templates live in the existing meta store. Every change keeps its
   audit line, and no call is made to an external channel. ---- */

async function accountProfileUpdate(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  return accounts.updateProfile(who.id, body, { id: who.id, role: who.role });
}

async function partyProfile(input) {
  const body = input && typeof input === "object" ? input : {};
  return parties.updateProfile(body, body.who || {});
}

async function memberDirectory(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  const allAccounts = await accounts.list();
  const full = rbac.allows(who && who.role, "records:all");
  const accountRows = full ? allAccounts : allAccounts.filter(function (one) {
    return one && one.id === who.id;
  });
  const partyRead = await parties.list(who, doc || {}, {});
  if (!partyRead.ok) return partyRead;
  const conversations = await commcenter.listConversations({ who: who });
  return members.directory({ who: who, accounts: accountRows,
    companies: partyRead.parties || [],
    conversations: conversations.conversations || [],
    filters: body.filters || body, storage: mode });
}

async function memberProfileRead(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  if (!who.id) return { ok: false, status: 401, error: "sign in as a member first" };
  const raw = await accounts.find(who.id);
  if (!raw) return { ok: false, status: 401, error: "sign in as a member first" };
  let company = null;
  const partyId = String(raw.partyId || who.partyId || "");
  if (partyId) {
    const record = await parties.find(partyId);
    if (record) company = parties.selfView(record);
  }
  return { ok: true, storage: mode, account: accounts.view(raw), company: company,
    languages: members.LANGUAGES.slice(), languageNames: members.LANGUAGE_NAMES,
    translation: commcenter.translationInfo() };
}

async function memberProfileUpdate(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  if (!who.id) return { ok: false, status: 401, error: "sign in as a member first" };
  const raw = await accounts.find(who.id);
  if (!raw) return { ok: false, status: 401, error: "sign in as a member first" };
  const made = await accounts.updateProfile(who.id, body, { id: who.id, role: who.role });
  if (!made.ok) return made;
  if (made.audit) await auditLines(made.audit, "account");
  let company = null;
  const partyId = String(raw.partyId || who.partyId || "");
  if (partyId && body.company && typeof body.company === "object") {
    const updated = await parties.updateProfile(Object.assign({ id: partyId }, body.company),
      Object.assign({}, who, { partyId: partyId }));
    if (!updated.ok) {
      return Object.assign({}, updated, { account: made.account });
    }
    company = updated.party;
    if (updated.audit && !pool) remember_audit(updated.audit);
  } else if (partyId) {
    const record = await parties.find(partyId);
    if (record) company = parties.selfView(record);
  }
  return { ok: true, storage: mode, account: made.account, company: company,
    languages: members.LANGUAGES.slice(), translation: commcenter.translationInfo() };
}

async function conversationContext() {
  const source = doc || {};
  return { accounts: await accounts.list(), parties: await parties.every(),
    requests: Array.isArray(source.requests) ? source.requests : [],
    deals: Array.isArray(source.deals) ? source.deals : [] };
}

async function conversationList(input) {
  const body = input && typeof input === "object" ? input : {};
  const filters = body.filters && typeof body.filters === "object" ? body.filters : body;
  const listed = await commcenter.listConversations({ who: body.who || {}, filters: filters });
  return Object.assign({}, listed, { channelStatus: commcenter.channelStatus(),
    translation: commcenter.translationInfo() });
}

async function conversationCreate(input) {
  const body = input && typeof input === "object" ? input : {};
  const context = await conversationContext();
  const made = await commcenter.createConversation(body, body.who || {}, context);
  if (!pool && made.audit && Array.isArray(made.audit)) remember_audit(made.audit);
  return made;
}

async function conversationAction(input) {
  const body = input && typeof input === "object" ? input : {};
  const context = await conversationContext();
  const made = await commcenter.conversationAction(body, body.who || {}, context);
  if (!pool && made.audit && Array.isArray(made.audit)) remember_audit(made.audit);
  return made;
}

async function templateList() {
  return commcenter.listTemplates();
}

async function templateSave(input) {
  const body = input && typeof input === "object" ? input : {};
  const made = await commcenter.saveTemplate(body, body.who || {});
  if (!pool && made.audit && Array.isArray(made.audit)) remember_audit(made.audit);
  return made;
}

function templateRender(input) {
  const body = input && typeof input === "object" ? input : {};
  return commcenter.renderTemplate(body);
}

/* The audit line of an account change goes into the same trail as a change to a
   record: on a database through the table, in this process otherwise. */
async function auditLines(entries, source) {
  const lines = (Array.isArray(entries) ? entries : []).map(function (entry) {
    return Object.assign({ actor: "owner", role: "owner", source: source,
      result: "ok" }, entry);
  });
  if (pool) {
    try {
      await db.appendAudit(pool, lines);
    } catch (err) {
      /* A trail that could not be written must not undo the change that already
         happened; it is kept here and the failure is logged, not hidden. */
      console.error("[irx] account audit line was not written:", err.message);
      remember_audit(lines);
    }
    return lines;
  }
  remember_audit(lines);
  return lines;
}

function sessionList(uid) {
  return uid ? accounts.sessionsOf(uid) : accounts.allSessions();
}

/* The session record a cookie points at, or null when it was ended. This is the one
   question every guard asks, so ending a session ends it everywhere at once. */
function sessionLive(id) {
  return accounts.live(id);
}

async function sessionEnd(id) {
  return accounts.sessionEnd(id);
}

/* The primary owner's sign-in also opens a session record, so "end every session"
   ends the owner's too and a lost phone is one button for everybody. */
async function ownerSessionStart(input) {
  const body = input && typeof input === "object" ? input : {};
  return accounts.sessionStart({ uid: body.uid || "USR-OWNER",
    role: body.role || "owner", address: body.address || "" });
}

async function sessionRevokeAll(uid) {
  return accounts.revokeAll(uid);
}

/* ---- the money of a deal: its cost file, its lines, its commission, its final
   offer and the currency rates. Every rule is server/costing.js and the file's own
   order is server/costs.js; this file hands them the deal from the document, and
   keeps the audit line in the process when there is no database. ---- */

/* The deal with the terms its case carries, so a cost file knows the product, the
   quantity, the unit and the value it is built on. */
function dealFor(dealId) {
  const wanted = String(dealId || "").trim();
  if (!wanted) return null;
  const deal = (doc && doc.deals || []).filter(function (one) {
    return one.id === wanted;
  })[0];
  if (!deal) return null;
  const request = deal.requestId
    ? (doc.requests || []).filter(function (one) { return one.id === deal.requestId; })[0]
    : null;
  return Object.assign({}, deal, {
    qty: request ? request.qty : "",
    unit: request ? request.unit : "",
    caseCode: request ? request.code : ""
  });
}

/* A change that was kept with its own audit line in the database needs no second
   write here; without a database the line is kept in this process. */
function costDone(out) {
  if (out && Array.isArray(out.audit) && !pool) {
    remember_audit(out.audit.map(function (entry) {
      return Object.assign({ actor: "owner", role: "owner", result: "ok" }, entry);
    }));
  }
  return out;
}

async function costRead(input) {
  const body = input && typeof input === "object" ? input : {};
  const deal = dealFor(body.dealId);
  if (!deal) return { ok: false, status: 404, error: "unknown deal" };
  return costDone(await costs.read({ deal: deal, viewer: body.viewer,
    at: body.at, rates: body.rates }));
}

async function costOpen(input) {
  const body = input && typeof input === "object" ? input : {};
  const deal = dealFor(body.dealId);
  if (!deal) return { ok: false, status: 404, error: "unknown deal" };
  return costDone(await costs.open({ deal: deal, viewer: body.viewer,
    baseCurrency: body.baseCurrency, by: body.by, byId: body.byId }));
}

async function costLine(input) {
  const body = input && typeof input === "object" ? input : {};
  const deal = dealFor(body.dealId);
  if (!deal) return { ok: false, status: 404, error: "unknown deal" };
  return costDone(await costs.addLine({ deal: deal, viewer: body.viewer, line: body.line,
    baseCurrency: body.baseCurrency, by: body.by, byId: body.byId,
    at: body.at, rates: body.rates }));
}

async function costVerify(input) {
  const body = input && typeof input === "object" ? input : {};
  const deal = dealFor(body.dealId);
  if (!deal) return { ok: false, status: 404, error: "unknown deal" };
  return costDone(await costs.verifyLine({ deal: deal, viewer: body.viewer,
    lineId: body.lineId, documentId: body.documentId, source: body.source, by: body.by,
    byId: body.byId, at: body.at, rates: body.rates }));
}

async function costMove(input) {
  const body = input && typeof input === "object" ? input : {};
  const deal = dealFor(body.dealId);
  if (!deal) return { ok: false, status: 404, error: "unknown deal" };
  return costDone(await costs.moveLine({ deal: deal, viewer: body.viewer,
    lineId: body.lineId, status: body.status, reason: body.reason, by: body.by,
    byId: body.byId }));
}

async function costCommission(input) {
  const body = input && typeof input === "object" ? input : {};
  const deal = dealFor(body.dealId);
  if (!deal) return { ok: false, status: 404, error: "unknown deal" };
  return costDone(await costs.commission({ deal: deal, viewer: body.viewer,
    mode: body.mode, value: body.value, currency: body.currency, note: body.note,
    baseCurrency: body.baseCurrency, by: body.by, byId: body.byId, rates: body.rates }));
}

async function costFinal(input) {
  const body = input && typeof input === "object" ? input : {};
  const deal = dealFor(body.dealId);
  if (!deal) return { ok: false, status: 404, error: "unknown deal" };
  return costDone(await costs.finalPrice({ deal: deal, viewer: body.viewer,
    currency: body.currency, incoterm: body.incoterm, validUntil: body.validUntil,
    price: body.price, at: body.at, rates: body.rates }));
}

async function costScenario(input) {
  const body = input && typeof input === "object" ? input : {};
  const deal = dealFor(body.dealId);
  if (!deal) return { ok: false, status: 404, error: "unknown deal" };
  return costs.scenario({ deal: deal, viewer: body.viewer, changes: body.changes,
    at: body.at, rates: body.rates });
}

async function rateList() {
  return { ok: true, storage: costs.mode(), at: Date.now(),
    kinds: require("./costing.js").RATE_KINDS, rates: await costs.rateList() };
}

async function rateAdd(input) {
  const body = input && typeof input === "object" ? input : {};
  return costDone(await costs.rateAdd(body, body.viewer));
}

async function rateExpire(input) {
  const body = input && typeof input === "object" ? input : {};
  return costDone(await costs.rateExpire(body.id, body.viewer));
}

/* ---- the representatives: one person per country and region, the customers and
   missions the owner gives them, their commission and their record. Every rule is
   server/reps.js; this file hands it the person the session acts with and keeps the
   audit line in the process when there is no database. ---- */
function repDone(made) {
  if (made && Array.isArray(made.audit) && !pool) {
    remember_audit(made.audit.map(function (entry) {
      return Object.assign({ actor: "owner", role: "owner", result: "ok" }, entry);
    }));
  }
  return made;
}

/* The person as the registry knows it: an account linked to a representative
   record (`rep: true`) is a representative; an account whose repId is not a
   record in the registry is not one, and keeps the changes of a company
   account. The act of a change asks this before the Scope checks it, so the
   registry is the one that says who is a representative. */
async function repAware(who) {
  if (!who || typeof who !== "object") return who;
  if (who.rep === true || who.rep === false) return who;
  if (!who.repId) return who;
  await reps.load();
  return Object.assign({}, who, { rep: Boolean(reps.find(who.repId)) });
}

async function repList(input) {
  return repDone(await reps.list(input));
}

/* Every visible representative with no page cut: the counting views of the
   network (its management report and its status view) read this one, so a page
   of the list never shrinks a number. */
async function repAll(input) {
  return repDone(await reps.all(input));
}

/* The dashboard of one representative: its own record, its customers and
   missions, the cases of its own customers and the introductions approved for
   it. The records (the buyers of the document and the approvals of the
   collection ledgers) are handed in here; the Scope and the ownership are the
   rules of server/reps.js, and nothing is changed or paid here. */
async function repDashboardRead(input) {
  const body = input && typeof input === "object" ? input : {};
  await reps.load();
  const snap = snapshot();
  const data = (snap && snap.data) || {};
  const approvals = await collections.allApprovals();
  const out = reps.dashboard({
    who: body.who || {},
    repId: body.repId,
    buyers: Array.isArray(data.buyers) ? data.buyers : [],
    requests: Array.isArray(data.requests) ? data.requests : [],
    approvals: approvals
  });
  if (!out || out.ok !== true) return out;
  return Object.assign({ storage: (snap && snap.storage) || mode }, out);
}

async function repCreate(input) {
  const body = input && typeof input === "object" ? input : {};
  return repDone(await reps.create(body, body.by));
}

async function repMove(input) {
  const body = input && typeof input === "object" ? input : {};
  return repDone(await reps.move(body, body.by));
}

async function repAssign(input) {
  const body = input && typeof input === "object" ? input : {};
  return repDone(await reps.assign(body, body.by));
}

async function repUnassign(input) {
  const body = input && typeof input === "object" ? input : {};
  return repDone(await reps.unassign(body, body.by));
}

async function repCommission(input) {
  const body = input && typeof input === "object" ? input : {};
  return repDone(await reps.commission(body, body.by));
}

async function repPerformance(input) {
  return reps.performance(input);
}

/* ---- the status view of the network and the introductions: the representatives
   are read by their own rule (server/reps.js), and the introductions are the
   rewards the owner approved in the collection ledgers (server/collections.js).
   The view itself is server/repstatus.js and keeps the Scope: a representative
   reads its own record and its own introductions only, and a representative
   whose agreement is suspended or ended reads nothing of the network. ---- */
async function repStatusRead(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  const network = await reps.all(who);
  if (!network.ok) return network;
  const full = rbac.allows(who.role, "records:all");
  const withheld = Array.isArray(network.withheld) ? network.withheld : [];
  const approvals = withheld.length ? [] : await collections.allApprovals();
  const out = repstatus.report({
    representatives: network.representatives || [],
    approvals: approvals, full: full,
    repId: full ? "" : String((who && who.repId) || "")
  });
  return Object.assign({ storage: network.storage || mode }, out,
    withheld.length ? { withheld: withheld } : {});
}

/* ---- the marketing of a representative: its campaigns at its own cost and
   the local market invitations, and the public alias-only list of those
   invitations (server/repmarketing.js). The audit lines go into this process's
   trail when there is no database, and into `audit_event` when there is. ---- */
function marketingDone(made) {
  if (made && Array.isArray(made.audit) && !pool) {
    remember_audit(made.audit.map(function (line) {
      return Object.assign({ actor: "owner", role: "owner", result: "ok" }, line);
    }));
  }
  return made;
}

async function repMarketingList(input) {
  const body = input && typeof input === "object" ? input : {};
  return marketingDone(await repmarketing.list(body, body.who || body));
}

async function repMarketingCreate(input) {
  const body = input && typeof input === "object" ? input : {};
  return marketingDone(await repmarketing.create(body, body.who || body));
}

async function repMarketingCost(input) {
  const body = input && typeof input === "object" ? input : {};
  return marketingDone(await repmarketing.cost(body, body.who || body));
}

async function repMarketingInvite(input) {
  const body = input && typeof input === "object" ? input : {};
  return marketingDone(await repmarketing.invite(body, body.who || body));
}

async function repMarketingPublic(input) {
  const body = input && typeof input === "object" ? input : {};
  return repmarketing.publicRead(body);
}

/* ---- the banners of the site (server/banners.js): a banner with its
   placement, its own start and end day and the owner who recorded it. The audit
   lines go into this process's trail when there is no database, and into
   `audit_event` in the same transaction with the record when there is. Only
   the owner records or takes one off; the public read carries the public
   words alone. ---- */
function bannerDone(made) {
  if (made && Array.isArray(made.audit) && !pool) {
    remember_audit(made.audit.map(function (line) {
      return Object.assign({ actor: "owner", role: "owner", result: "ok" }, line);
    }));
  }
  return made;
}

async function bannerList(input) {
  const body = input && typeof input === "object" ? input : {};
  return bannerDone(await banners.list(body, body.who || body));
}

async function bannerCreate(input) {
  const body = input && typeof input === "object" ? input : {};
  return bannerDone(await banners.create(body, body.who || body));
}

async function bannerRemove(input) {
  const body = input && typeof input === "object" ? input : {};
  return bannerDone(await banners.remove(body, body.who || body));
}

async function bannerPublicRead(input) {
  const body = input && typeof input === "object" ? input : {};
  return banners.publicRead(body);
}

/* ---- the service requests: a quote asked of a provider, approved by a person,
   queued through the outbox, and answered. `queue` is the one sender this file is
   given: the store's own `send`, which writes the message and its outbox row in one
   transaction; without it nothing is queued. ---- */
async function serviceDone(made) {
  if (made && Array.isArray(made.audit) && !pool) {
    remember_audit(made.audit.map(function (entry) {
      return Object.assign({ actor: "owner", role: "owner", result: "ok" }, entry);
    }));
  }
  return made;
}

async function serviceList(input) {
  return services.list(input, doc || {});
}

async function serviceCreate(input) {
  const body = input && typeof input === "object" ? input : {};
  return serviceDone(await services.create(body, body.person || body, {
    requests: Array.isArray(doc && doc.requests) ? doc.requests : [],
    deals: Array.isArray(doc && doc.deals) ? doc.deals : []
  }));
}

async function serviceStep(input) {
  const body = input && typeof input === "object" ? input : {};
  const person = body.person || body;
  return serviceDone(await services.step(body, person, senderFor(person)));
}

async function serviceCompare(input) {
  const body = input && typeof input === "object" ? input : {};
  return services.compare(body, body.person || body);
}

/* The award of a service request becomes one line of the deal's cost file, as an
   estimated cost linked to the request. The request must be one this person may read,
   and the line is written by the one cost writer, not by this file. */
async function costFromService(input) {
  const body = input && typeof input === "object" ? input : {};
  const deal = dealFor(body.dealId);
  if (!deal) return { ok: false, status: 404, error: "unknown deal" };
  const request = await services.find(body.serviceId);
  if (!request) return { ok: false, status: 404, error: "unknown service request" };
  if (!services.mine(body.person || {}, request, doc || {})) {
    return { ok: false, status: 403, permission: "records:own",
      error: "another representative's request is not yours" };
  }
  const made = services.costLine(request, body.person || {});
  if (!made.ok) return made;
  return costDone(await costs.addLine({ deal: deal, viewer: body.viewer,
    line: made.line, by: body.by, byId: body.byId, at: body.at, rates: body.rates }));
}

/* The message of an approved request goes into the outbox through the one send path,
   with its own idempotency key: a second queue of the same request is one message. */
function senderFor(person) {
  return async function (record) {
    /* A request with no provider named has nobody to deliver it to: it is not a
       send that could be claimed, so it is refused rather than queued for nobody. */
    if (!record.providers.length) {
      return { ok: false, error: "no provider is named on this request: nothing can be sent" };
    }
    const sent = await send({
      fa: services.compose(record),
      en: services.compose(record),
      buyer: "",
      requestId: record.requestId || "",
      requestKey: "service-" + record.id,
      channel: record.channel,
      to: record.providers.join(", "),
      person: person
    });
    if (!sent.ok) return { ok: false, error: sent.error || "the message was not queued" };
    return { ok: true, id: sent.id };
  };
}

/* ---- a buyer's own request: a case opened by the signed-in account, stamped with
   that account's id so server/scope.js shows it to nobody else and linked to the
   party it was opened for when one is named. Every rule of the case itself is
   server/request.js; the path is one of the four trade paths or none. ---- */
async function requestOpen(input) {
  return serializeWrite(async function () {
    const body = input && typeof input === "object" ? input : {};
    const who = body.who || {};
    if (!rbac.allows(who.role, "records:write")) {
      return { ok: false, status: 403, permission: "records:write",
        error: "this role may not open a request" };
    }
    if (!who.id) {
      return { ok: false, status: 403, permission: "records:own",
        error: "a request is opened by a signed-in account, not by an anonymous caller" };
    }
    /* The market the case is for: a country and trade path the owner turned
       off is refused with its rule before the case is made; no market record
       for the pair leaves the market open as it was. */
    const marketCountry = String(body.destCountry || body.country || "").trim().toUpperCase();
    const marketPath = String(body.path || "").trim().toLowerCase();
    if (marketCountry && marketPath) {
      const shut = await markets.closed(marketCountry, marketPath);
      if (shut) {
        return { ok: false, status: 400,
          error: "the market " + marketCountry + "/" + marketPath +
            " is not active: the owner turned it off (rule market-inactive)" };
      }
    }
    /* A country the owner restricted is refused for a case its destination or
       its origin names, with 403, the rule and an Audit line. */
    const originCountry = String(body.originCountry || "").trim().toUpperCase();
    if (marketCountry) {
      const blockedDest = await restrictionScreen({ country: marketCountry, path: marketPath,
        actor: who.id, role: who.role, table: "requests" });
      if (blockedDest.blocked) return blockedDest;
    }
    if (originCountry) {
      const blockedOrigin = await restrictionScreen({ country: originCountry, path: marketPath,
        actor: who.id, role: who.role, table: "requests" });
      if (blockedOrigin.blocked) return blockedOrigin;
    }
    const partyId = String(body.partyId || "").trim();
    if (partyId) {
      const party = await parties.find(partyId);
      if (!party) return { ok: false, status: 404, error: "unknown party: " + partyId };
    }
    /* A case opened for a company held by a sanction flag carries the hold on
       its record: nothing is blocked automatically, and the owner or compliance
       clears the flag by name. */
    const heldParty = partyId ? await sanctions.flagOf("party", partyId) : null;
    const partyHeld = Boolean(heldParty && heldParty.held);
    const namedBuyer = String(body.buyerId || "").trim();
    const change = await changeWith(function (draft) {
      if (!Array.isArray(draft.requests)) draft.requests = [];
      /* `buyer_id` in the requests table points at a row of `buyers`: an account id
         is not a buyer row, and an account id written there made the database
         refuse every case an account opened ("a link to a record that is not
         there") while the copy in memory kept it. The account is the owner of the
         row (`ownerId`, the owner index and `owner_role`), and `buyerId` is only a
         buyer company that really exists; the buyer name the page shows falls back
         to the name the session acts with, so no case opens with an empty buyer. */
      const buyerRow = namedBuyer && Array.isArray(draft.buyers)
        ? draft.buyers.filter(function (one) { return one && one.id === namedBuyer; })[0] || null
        : null;
      if (namedBuyer && !buyerRow) {
        return { ok: false, status: 404, error: "unknown buyer: " + namedBuyer };
      }
      const seq = (draft.seq && Number(draft.seq.req) > 0
        ? Number(draft.seq.req) : draft.requests.length) + 1;
      const made = requestEngine.create({
        id: "REQ-ACCT-" + seq,
        buyerId: buyerRow ? buyerRow.id : "",
        buyer: buyerRow ? String(buyerRow.company || "") : String(body.buyer || body.by || ""),
        product: body.product,
        category: body.category,
        activity: body.activity !== undefined ? body.activity : body.sector,
        qty: body.qty,
        unit: body.unit,
        quality: body.quality,
        packing: body.packing,
        specs: body.specs,
        currency: body.currency,
        originCountry: body.originCountry,
        destCountry: body.destCountry,
        port: body.port,
        incoterm: body.incoterm,
        deliveryPlace: body.deliveryPlace,
        deliveryWindow: body.deliveryWindow,
        dueDate: body.dueDate,
        readyDays: body.readyDays,
        transitDays: body.transitDays,
        targetPrice: body.targetPrice,
        budget: body.budget,
        paymentTerms: body.paymentTerms,
        payment: body.payment,
        documents: body.documents,
        buyerMessage: body.buyerMessage || body.message || "",
        path: body.path,
        source: "account",
        owner: String(who.id || "account"),
        ownerRole: who.role
      }, seq, Date.now());
      if (!made.ok) return { ok: false, status: 400, error: made.error };
      made.record.ownerId = String(who.id || "");
      if (partyId) made.record.partyId = partyId;
      /* A company held by a sanction flag is carried on the case itself: the
         hold is in the record the page reads and is kept after a restart. */
      if (partyHeld) {
        made.record.sanctionHold = true;
        made.record.sanctionFlag = heldParty.id;
      }
      if (!draft.seq) draft.seq = {};
      draft.seq.req = seq;
      draft.requests.unshift(made.record);
      draft.requests = draft.requests.slice(0, 500);
      return { ok: true, id: made.record.id, request: made.record,
        audit: [{ action: "request.open", recordTable: "requests",
          recordId: made.record.id, actor: String(who.id || ""), role: who.role,
          after: { product: made.record.product, qty: made.record.qty,
            path: made.record.path || "", partyId: partyId,
            sanctionHold: partyHeld },
          note: partyHeld ? "a request was opened by the account; the party is held " +
            "by a sanction flag" : "a request was opened by the account" }] };
    });
    if (!change.saved) return change.result;
    if (partyId) await parties.link({ id: partyId, requestId: change.result.id,
      requests: (doc && doc.requests) || [], deals: (doc && doc.deals) || [],
      who: who }, who);
    return { ok: true, id: change.result.id, request: change.result.request,
      version: version, storage: mode, sanctionHold: partyHeld,
      sanctionFlag: partyHeld ? heldParty.id : "" };
  });
}

/* ---- a supplier's own file: the account an invitation linked to one intake id
   reads that file and its status, and answers the owner's request for more
   information while the file is `needs_info`. The link is in the session record
   (never in the body); another file's id and an account with no link are both
   refused with the reason. Every rule of the file itself is server/showcase.js;
   this file finds the record and writes the answer in one change. ---- */
async function supplierFile(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  if (!rbac.allows(who.role, "records:own") && !rbac.allows(who.role, "records:all")) {
    return { ok: false, status: 403, permission: "records:own",
      error: "this role may not read a supplier file" };
  }
  if (!who.id) {
    return { ok: false, status: 403, permission: "records:own",
      error: "a supplier file is read by a signed-in account" };
  }
  const linked = String(who.intakeId || "");
  if (!linked) {
    return { ok: false, status: 403, permission: "records:own",
      error: "this account is not linked to a supplier file" };
  }
  const asked = String(body.id || "").trim();
  if (asked && asked !== linked) {
    return { ok: false, status: 403, permission: "records:own",
      error: "this supplier file belongs to another account" };
  }
  const rows = doc && Array.isArray(doc.intake) ? doc.intake : [];
  const record = rows.filter(function (one) { return one && one.id === linked; })[0] || null;
  if (!record) return { ok: false, status: 404, error: "unknown supplier file: " + linked };
  return { ok: true, storage: mode, file: showcase.viewFile(record),
    note: "the supplier's own file, read by the one account linked to it" };
}

async function supplierFileAnswer(input) {
  return serializeWrite(async function () {
    const body = input && typeof input === "object" ? input : {};
    const who = body.who || {};
    if (!rbac.allows(who.role, "records:own") && !rbac.allows(who.role, "records:all")) {
      return { ok: false, status: 403, permission: "records:own",
        error: "this role may not answer a supplier file" };
    }
    if (!who.id) {
      return { ok: false, status: 403, permission: "records:own",
        error: "a supplier file is answered by a signed-in account" };
    }
    const linked = String(who.intakeId || "");
    if (!linked) {
      return { ok: false, status: 403, permission: "records:own",
        error: "this account is not linked to a supplier file" };
    }
    const asked = String(body.id || "").trim();
    if (asked && asked !== linked) {
      return { ok: false, status: 403, permission: "records:own",
        error: "this supplier file belongs to another account" };
    }
    const change = await changeWith(function (draft) {
      const rows = Array.isArray(draft.intake) ? draft.intake : [];
      const record = rows.filter(function (one) { return one && one.id === linked; })[0] || null;
      if (!record) return { ok: false, status: 404, error: "unknown supplier file: " + linked };
      const answered = showcase.answer(record, body, { id: who.id }, Date.now());
      if (!answered.ok) return { ok: false, status: 400, error: answered.error };
      return { ok: true, id: record.id, at: answered.at, status: record.status,
        audit: [{ action: "supplierFile.answer", recordTable: "suppliers_intake",
          recordId: record.id, actor: String(who.id || ""), role: String(who.role || ""),
          after: { status: record.status },
          note: "the supplier answered the request for information" }] };
    });
    if (!change.saved) return change.result;
    const rows = doc && Array.isArray(doc.intake) ? doc.intake : [];
    const record = rows.filter(function (one) { return one && one.id === linked; })[0] || null;
    return { ok: true, id: change.result.id, status: change.result.status,
      at: change.result.at, file: showcase.viewFile(record), storage: mode,
      version: version };
  });
}

/* ---- the buyer corrects a term of its own case: the buyer of a case is the
   signed-in account that made it (or the owner, who reads every row), and the
   edit is refused once the case has reached `validated`. The rule itself is
   server/request.js (both values kept in one history line); this file checks
   the owner of the row and commits the change with its audit line. ---- */
async function requestEdit(input) {
  return serializeWrite(async function () {
    const body = input && typeof input === "object" ? input : {};
    const who = body.who || {};
    if (!rbac.allows(who.role, "records:write")) {
      return { ok: false, status: 403, permission: "records:write",
        error: "this role may not change a request" };
    }
    if (!who.id) {
      return { ok: false, status: 403, permission: "records:own",
        error: "a request is changed by a signed-in account" };
    }
    const id = String(body.id || body.caseId || "").trim();
    if (!id) return { ok: false, status: 400, error: "name the case: id" };
    const change = await changeWith(function (draft) {
      const rows = Array.isArray(draft.requests) ? draft.requests : [];
      const record = rows.filter(function (one) { return one && one.id === id; })[0] || null;
      if (!record) return { ok: false, status: 404, error: "unknown request: " + id };
      if (!scope.mine(who, "requests", record)) {
        return { ok: false, status: 403, permission: "records:own",
          error: "this request belongs to another account" };
      }
      return requestEngine.edit(record, body, { id: who.id, role: who.role }, Date.now());
    });
    if (!change.saved) return change.result;
    return { ok: true, id: change.result.id, changed: change.result.changed,
      before: change.result.before, after: change.result.after,
      history: change.result.history, version: version, storage: mode };
  });
}

/* ---- the internal discovery engine: which company of the registry fits a need
   — a kind of party, a country, a market and a product — and which open case or
   published listing one company could serve, read from the records already here
   (server/discovery.js). The registry is read as the internal reader, which is
   given no private contact; the cases and the published listings and the owner's
   markets are handed in as they are. Nothing is written and nothing is sent: the
   engine ranks, with a written reason for every point, and chooses nobody. ---- */
async function discoveryRead(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  if (!rbac.allows(who.role, "records:all")) {
    return { ok: false, status: 403, permission: "records:all",
      error: "the discovery engine is the company's own reading of its records" };
  }
  const snap = snapshot();
  const registry = await parties.list({ role: "system" });
  const listingRows = await listings.everyListing();
  const marketRows = await markets.every();
  const out = discovery.read({
    kind: body.kind, country: body.country, category: body.category,
    product: body.product, activity: body.activity, path: body.path,
    qty: body.qty, currency: body.currency, caseId: body.caseId, partyId: body.partyId,
    now: Date.now()
  }, {
    parties: (registry && registry.parties) || [],
    requests: (snap && snap.data && Array.isArray(snap.data.requests))
      ? snap.data.requests : [],
    listings: listingRows, markets: marketRows
  }, who);
  if (!out.ok) return out;
  return Object.assign({}, out, { storage: (snap && snap.storage) || mode });
}

/* ---- the saved discovery follow-ups (server/discoverysaves.js): a suggestion
   the discovery engine shows — a company, an open case or a published listing —
   the owner or a manager saves with a note and a day, so it stays on the
   command page. The registry is read as the internal reader (no private
   contact), the cases come from the document and the listings from the listings
   module; the audit lines go into this process's trail when there is no
   database, and into `audit_event` with the record when there is. ---- */
function discoverySaveDone(made) {
  if (made && Array.isArray(made.audit) && !pool) {
    remember_audit(made.audit.map(function (line) {
      return Object.assign({ actor: "owner", role: "owner", result: "ok" }, line);
    }));
  }
  return made;
}

async function discoverySaveList(input) {
  const body = input && typeof input === "object" ? input : {};
  return discoverySaveDone(await discoverysaves.list(body, body.who || body));
}

async function discoverySaveCreate(input) {
  const body = input && typeof input === "object" ? input : {};
  const snap = snapshot();
  const registry = await parties.list({ role: "system" });
  const listingRows = await listings.everyListing();
  const made = await discoverysaves.create(body, body.who || body, {
    parties: (registry && registry.parties) || [],
    requests: (snap && snap.data && Array.isArray(snap.data.requests))
      ? snap.data.requests : [],
    listings: listingRows
  });
  return discoverySaveDone(made);
}

async function discoverySaveRemove(input) {
  const body = input && typeof input === "object" ? input : {};
  return discoverySaveDone(await discoverysaves.remove(body, body.who || body));
}

/* ---- the periodic discovery report (server/discoveryreport.js): a reading of
   the internal discovery engine for a range of days — the needs, the candidates
   and the gaps of the range, counted by country, product and trade path with
   no identity in the answer and nothing counted except from the engine's own
   reading. The registry is read as the internal reader (no private contact),
   the cases come from the document, the listings from the listings module and
   the markets from the owner's registry; nothing is written and nothing is
   sent. ---- */
async function discoveryReportRead(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  if (!rbac.allows(who.role, "records:all")) {
    return { ok: false, status: 403, permission: "records:all",
      error: "the discovery report is the company's own reading of its records" };
  }
  const snap = snapshot();
  const registry = await parties.list({ role: "system" });
  const listingRows = await listings.everyListing();
  const marketRows = await markets.every();
  const out = discoveryreport.read({ from: body.from, to: body.to }, {
    parties: (registry && registry.parties) || [],
    requests: (snap && snap.data && Array.isArray(snap.data.requests))
      ? snap.data.requests : [],
    listings: listingRows, markets: marketRows
  }, who);
  if (!out.ok) return out;
  return Object.assign({}, out, { storage: (snap && snap.storage) || mode });
}

/* ---- the market gap alerts for the local representative
   (server/repgapalerts.js): the gaps the internal discovery engine reads, in
   the country of an active representative — an internal notification and an
   outbox row are queued for the account that representative holds, once for
   each gap on each day, with no contact in the words and on the internal
   channel. The registry is read as the internal reader (no private contact),
   the cases come from the document, the listings from the listings module,
   the markets from the owner's registry, the representatives from their own
   registry and the accounts from the account registry; nothing is sent — the
   row waits in the outbox for the relay. ---- */
async function repGapSources() {
  const snap = snapshot();
  const registry = await parties.list({ role: "system" });
  const listingRows = await listings.everyListing();
  const marketRows = await markets.every();
  const repRows = await reps.all({ role: "owner" });
  const accountRows = await accounts.list();
  return { snap: snap, parties: (registry && registry.parties) || [],
    requests: (snap && snap.data && Array.isArray(snap.data.requests))
      ? snap.data.requests : [],
    listings: listingRows, markets: marketRows,
    reps: (repRows && repRows.representatives) || [],
    accounts: accountRows || [] };
}

async function repGapAlertsRead(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  if (!rbac.allows(who.role, "records:all")) {
    return { ok: false, status: 403, permission: "records:all",
      error: "the market gap alerts are the company's own reading of its records" };
  }
  const source = await repGapSources();
  const out = repgapalerts.read({ day: body.day }, {
    parties: source.parties, requests: source.requests, listings: source.listings,
    markets: source.markets, reps: source.reps, accounts: source.accounts,
    outbox: outboxRows()
  }, who);
  if (!out.ok) return out;
  return Object.assign({}, out, { storage: (source.snap && source.snap.storage) || mode });
}

/* The pass: every gap of the engine's reading in the country of an active
   representative is queued once for each account of that representative on the
   day — an internal notification and an outbox row written in one change. A
   second pass of the same day writes nothing: the row of the day is already
   in the outbox and its key is the answer. */
async function repGapAlertsRun(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  if (!rbac.allows(who.role, "records:all")) {
    return { ok: false, status: 403, permission: "records:all",
      error: "the market gap alerts are the company's own reading of its records" };
  }
  const source = await repGapSources();
  return serializeWrite(async function () {
    const preview = repgapalerts.read({ day: body.day }, {
      parties: source.parties, requests: source.requests, listings: source.listings,
      markets: source.markets, reps: source.reps, accounts: source.accounts,
      outbox: outboxRows()
    }, who);
    if (!preview.ok) return preview;
    const fresh = preview.rows.filter(function (one) { return !one.queued; });
    if (!fresh.length) {
      return { ok: true, storage: mode, engine: preview.engine, channel: preview.channel,
        day: preview.day, gaps: preview.gaps, alerts: preview.alerts,
        queued: 0, repeated: preview.rows.length, notifications: [],
        counts: preview.counts, note: preview.note };
    }
    const change = await changeWith(function (draft) {
      const plan = repgapalerts.read({ day: body.day }, {
        parties: source.parties,
        requests: Array.isArray(draft.requests) ? draft.requests : source.requests,
        listings: source.listings, markets: source.markets, reps: source.reps,
        accounts: source.accounts,
        outbox: Array.isArray(draft.outbox) ? draft.outbox : []
      }, who);
      if (!plan.ok) return plan;
      const at = Date.now();
      const made = [];
      const audit = [];
      plan.rows.forEach(function (row) {
        if (row.queued) return;
        const alertMade = applyAction(draft, Object.assign({ type: "alert-create" },
          repgapalerts.alertOf(row)));
        if (!alertMade || alertMade.ok !== true) return;
        const alertRow = (Array.isArray(draft.alerts) ? draft.alerts : []).filter(function (one) {
          return one && one.id === alertMade.id;
        })[0] || null;
        if (alertRow) alertRow.ownerId = row.accountId;
        const queued = outbox.queue(draft, repgapalerts.outboxOf(row, at));
        if (!queued || queued.ok !== true) return;
        const outboxId = queued.entry ? String(queued.entry.id || "") : "";
        made.push({ key: row.key, day: row.day, repId: row.repId,
          accountId: row.accountId, country: row.country, path: row.path,
          alertId: alertMade.id, outboxId: outboxId });
        audit.push({ action: "gap.alert", recordTable: "alerts",
          recordId: alertMade.id, source: "discovery",
          actor: String(who.id || "") || "owner",
          role: String(who.role || "") || "owner",
          after: { repId: row.repId, accountId: row.accountId, country: row.country,
            path: row.path, day: row.day },
          note: "a market gap " + row.country + "/" + row.path +
            " was queued for " + row.accountId + " on " + row.day });
      });
      return { ok: true, engine: plan.engine, channel: plan.channel, day: plan.day,
        gaps: plan.gaps, alerts: plan.alerts, queued: made.length,
        repeated: plan.rows.length - made.length, notifications: made,
        counts: { gaps: plan.counts.gaps, alerts: plan.counts.alerts,
          queued: plan.counts.queued + made.length, fresh: made.length },
        audit: audit, note: plan.note };
    });
    if (!change.saved) return change.result;
    return Object.assign({}, change.result, { storage: mode });
  });
}

/* ---- the local market watch list (server/watchlist.js): a country and a
   trade path the owner puts on the watch list, and, for each market, the
   reading of the discovery engine's gap and the demand that is new since the
   previous reading — with counts and written reasons and no identity. The
   registry is read as the internal reader (no private contact), the cases
   come from the document, the listings from the listings module and the
   markets from the owner's registry. A reading that finds new demand or a
   new gap queues an internal alert and an outbox row for the owner's account
   in one change, once for each market on each day; an add, an import or a
   replacement that brings an account's watched markets to forty or more
   queues one internal alert and one outbox row for that account with the
   count used and the places left, once for each account on each day; nothing
   is sent, and the rows wait in the outbox for the relay. Every market taken
   off by remove, clear or replace leaves a snapshot in the archive kept in
   meta, read back after a restart; only the owner reads it, filtered by the
   account and a range of days, as rows or a CSV. ---- */
async function watchSources() {
  const snap = snapshot();
  const registry = await parties.list({ role: "system" });
  const listingRows = await listings.everyListing();
  const marketRows = await markets.every();
  return { snap: snap, parties: (registry && registry.parties) || [],
    requests: (snap && snap.data && Array.isArray(snap.data.requests))
      ? snap.data.requests : [],
    listings: listingRows, markets: marketRows };
}

function watchDone(made) {
  if (made && Array.isArray(made.audit) && !pool) {
    remember_audit(made.audit.map(function (line) {
      return Object.assign({ actor: "owner", role: "owner", result: "ok" }, line);
    }));
  }
  return made;
}

/* The near-cap alert: when an add, an import or a replacement plans one
   (the account holds forty watched markets or more and the day's key is not
   already queued), one internal alert on the account itself (`ownerId`) and
   one internal outbox row to the account id are queued in one change, with
   the count used and the places left and no contact in the words; the audit
   line says watch.cap. A second change on the same day finds the key in the
   outbox and queues nothing. Nothing is sent: the row waits for the relay. */
async function watchCapQueue(made, who) {
  if (!made || !made.capPlan) return made;
  const plan = made.capPlan;
  const out = Object.assign({}, made);
  delete out.capPlan;
  const change = await changeWith(function (draft) {
    const alertMade = applyAction(draft, Object.assign({ type: "alert-create" },
      plan.alert));
    if (!alertMade || alertMade.ok !== true) {
      return { ok: false,
        error: (alertMade && alertMade.error) || "the near-cap alert could not be made" };
    }
    const alertRow = (Array.isArray(draft.alerts) ? draft.alerts : []).filter(function (one) {
      return one && one.id === alertMade.id;
    })[0] || null;
    if (alertRow) alertRow.ownerId = plan.accountId;
    const queued = outbox.queue(draft, plan.outbox);
    if (!queued || queued.ok !== true) {
      return { ok: false,
        error: (queued && queued.error) || "the near-cap outbox row could not be queued" };
    }
    const outboxId = queued.entry ? String(queued.entry.id || "") : "";
    const auditLine = { action: "watch.cap", recordTable: "alerts",
      recordId: alertMade.id, source: "watchlist",
      actor: String(who && who.id || "") || "owner",
      role: String(who && who.role || "") || "owner",
      after: { day: plan.day, key: plan.key, accountId: plan.accountId,
        used: plan.used, left: plan.left },
      note: "the watch list of " + plan.accountId + " is near its cap on " +
        plan.day + ": " + plan.used + " of " + watchlist.ACCOUNT_CAP +
        " used, " + plan.left + " left" };
    return { ok: true, capAlert: { key: plan.key, day: plan.day,
      accountId: plan.accountId, used: plan.used, left: plan.left,
      alertId: alertMade.id, outboxId: outboxId }, audit: [auditLine] };
  });
  if (!change.saved) {
    return Object.assign(out, { capAlert: null,
      capError: (change.result && change.result.error) || "" });
  }
  return Object.assign(out, {
    capAlert: (change.result && change.result.capAlert) || null,
    audit: (made.audit || []).concat((change.result && change.result.audit) || []) });
}

async function watchList(input) {
  const body = input && typeof input === "object" ? input : {};
  const source = await watchSources();
  return watchDone(await watchlist.list(body, body.who || body, source));
}

async function watchAdd(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || body;
  return serializeWrite(async function () {
    const source = await watchSources();
    source.outbox = outboxRows();
    const made = await watchlist.add(body, who, source);
    return watchDone(await watchCapQueue(made, who));
  });
}

async function watchRemove(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || body;
  return serializeWrite(async function () {
    return watchDone(await watchlist.remove(body, who));
  });
}

/* The owner takes every market one account put on the watch list off at
   once, with its reason: only the markets whose `by` is that account, each
   with its watch.remove audit line, and the account's cap places freed. */
async function watchClear(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || body;
  return serializeWrite(async function () {
    return watchDone(await watchlist.clear(body, who));
  });
}

/* The owner replaces one watched market with a fresh one in a single action:
   the fresh market keeps the rules of the add, the current market leaves with
   its reason and a watch.remove audit and the fresh one takes its place with
   its previous reading and a watch.add audit in the same chain. */
async function watchReplace(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || body;
  return serializeWrite(async function () {
    const source = await watchSources();
    source.outbox = outboxRows();
    const made = await watchlist.replace(body, who, source);
    return watchDone(await watchCapQueue(made, who));
  });
}

/* The owner's short note on one watched market: kept in the same record in
   meta, so it is read back after a restart and comes beside the market in
   the list row and the CSV; only the owner writes it, and taking the market
   off takes its note with it. */
async function watchNote(input) {
  const body = input && typeof input === "object" ? input : {};
  return watchDone(await watchlist.note(body, body.who || body));
}

/* The import of a text of markets: one market a line, `country,path`, each
   line with the same rules of the add; a bad line is 400 naming its line and
   imports nothing, a market already on the list is counted in `existing` and
   not put on again, and a new market is saved with its previous reading.
   The registry is read as the internal reader, the cases come from the
   document and the listings and the markets as in the list. */
async function watchImport(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || body;
  return serializeWrite(async function () {
    const source = await watchSources();
    source.outbox = outboxRows();
    const made = await watchlist.importText(body, who, source);
    return watchDone(await watchCapQueue(made, who));
  });
}

/* The reading of the watch list and the alert it queues: when the reading
   finds new demand or a new gap in a watched market, an internal alert and an
   outbox row are queued for the owner's account in one change, once for each
   market on each day — the key is the day and the market, and a row already
   queued for that key is the same alert. The rows wait for the relay:
   nothing is sent from here. */
async function watchReading(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || body;
  return serializeWrite(async function () {
    const source = await watchSources();
    source.outbox = outboxRows();
    const read = watchDone(await watchlist.reading(body, who, source));
    if (!read.ok) return read;
    const plans = Array.isArray(read.alerts) ? read.alerts : [];
    const out = Object.assign({}, read, { alerts: [] });
    if (!plans.length) return out;
    const change = await changeWith(function (draft) {
      const at = Date.now();
      const made = [];
      const audit = [];
      plans.forEach(function (plan) {
        const alertMade = applyAction(draft, Object.assign({ type: "alert-create" },
          plan.alert));
        if (!alertMade || alertMade.ok !== true) return;
        const alertRow = (Array.isArray(draft.alerts) ? draft.alerts : []).filter(function (one) {
          return one && one.id === alertMade.id;
        })[0] || null;
        if (alertRow) alertRow.ownerId = plan.accountId;
        const queued = outbox.queue(draft, plan.outbox);
        if (!queued || queued.ok !== true) return;
        const outboxId = queued.entry ? String(queued.entry.id || "") : "";
        made.push({ key: plan.key, day: plan.day, country: plan.country,
          path: plan.path, accountId: plan.accountId, watchId: plan.watchId,
          alertId: alertMade.id, outboxId: outboxId });
        audit.push({ action: "watch.alert", recordTable: "alerts",
          recordId: alertMade.id, source: "watchlist",
          actor: String(who.id || "") || "owner",
          role: String(who.role || "") || "owner",
          after: { country: plan.country, path: plan.path, day: plan.day,
            key: plan.key, accountId: plan.accountId },
          note: "a watched market " + plan.country + "/" + plan.path +
            " was queued for " + plan.accountId + " on " + plan.day });
      });
      return { ok: true, alerts: made, audit: audit };
    });
    if (!change.saved) {
      return Object.assign(out, { alertError: (change.result && change.result.error) || "" });
    }
    return Object.assign(out, {
      alerts: (change.result && change.result.alerts) || [],
      audit: (read.audit || []).concat((change.result && change.result.audit) || []) });
  });
}

/* ---- the archive of removed watched markets: the snapshots kept by
   server/watchlist.js under `irx:watcharchive` in meta, read back after a
   restart; only the owner reads it, filtered by account and days, and brings
   one archived row back with the restore action, every row of one account
   with restore-account, or the rows that match the archive filters with
   restore-filter. ---- */
async function watchArchiveRead(input) {
  const body = input && typeof input === "object" ? input : {};
  return watchlist.archiveRead(body, body.who || body);
}

/* The owner restores one archived market to the watch list: the row is named
   by its removal time, country and path; it keeps the note and account of the
   row and takes a fresh previous reading, in one serialized write. */
async function watchArchiveRestore(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || body;
  return serializeWrite(async function () {
    const source = await watchSources();
    return watchDone(await watchlist.restore(body, who, source));
  });
}

/* The owner restores every archived market of one account to the watch list,
   newest first, under the account's cap; every restored market is saved like
   one restore, in one serialized write. */
async function watchArchiveRestoreAccount(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || body;
  return serializeWrite(async function () {
    const source = await watchSources();
    return watchDone(await watchlist.restoreAccount(body, who, source));
  });
}

/* The owner restores every archived market that matches the archive filters
   — account, country, trade path and a range of real removal days — newest
   first, under each row account's cap; every restored market is saved like
   one restore, in one serialized write. */
async function watchArchiveRestoreFilter(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || body;
  return serializeWrite(async function () {
    const source = await watchSources();
    return watchDone(await watchlist.restoreFilter(body, who, source));
  });
}

/* ---- the periodic watch summary (server/watchsummary.js): a reading of every
   market on the watch list for a range of days — the cases of the range that
   ask there, the quantity they ask for, the discovery engine's gap now and
   its written reasons — with totals, as numbers and as a CSV file. The
   registry is read as the internal reader (no private contact), the cases
   come from the document, the listings from the listings module and the
   markets from the owner's registry; the watch list is the watched markets
   themselves, the reading takes optional country and path filters, and
   nothing is written or sent. ---- */
async function watchSummaryRead(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  if (!rbac.allows(who.role, "state:read")) {
    return { ok: false, status: 403, permission: "state:read",
      error: "this role may not read the watch summary" };
  }
  const source = await watchSources();
  const out = watchsummary.read({ from: body.from, to: body.to,
    country: body.country, path: body.path,
    compareFrom: body.compareFrom, compareTo: body.compareTo }, {
    parties: source.parties, requests: source.requests, listings: source.listings,
    markets: source.markets, watches: await watchlist.every()
  }, who);
  if (!out.ok) return out;
  return Object.assign({}, out, { storage: (source.snap && source.snap.storage) || mode });
}

/* ---- the weekly watch digest (server/watchdigest.js): for each account with
   a watched market that has a new gap or new demand since its previous
   reading, one outbox row on the internal channel for that account with the
   list of that week's markets and the reason of each, once for each account
   in each ISO week; the rows wait in the outbox for the relay and nothing is
   sent. The reading takes the day and an optional account filter. ---- */
async function watchDigestSources() {
  const source = await watchSources();
  source.watches = await watchlist.every();
  return source;
}

async function watchDigestRead(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  if (!rbac.allows(who.role, "records:all")) {
    return { ok: false, status: 403, permission: "records:all",
      error: "the weekly watch digest is the company's own reading of its records" };
  }
  const source = await watchDigestSources();
  const out = watchdigest.read({ day: body.day, account: body.account }, {
    watches: source.watches, parties: source.parties, requests: source.requests,
    listings: source.listings, markets: source.markets, outbox: outboxRows()
  }, who);
  if (!out.ok) return out;
  return Object.assign({}, out, { storage: (source.snap && source.snap.storage) || mode });
}

/* The pass that queues the rows: one outbox row for each account of that
   week that is not queued yet, in one change with its audit line; a second
   pass in the same week finds every account's key in the outbox and writes
   nothing. */
async function watchDigestRun(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  if (!rbac.allows(who.role, "records:all")) {
    return { ok: false, status: 403, permission: "records:all",
      error: "the weekly watch digest is the company's own reading of its records" };
  }
  const source = await watchDigestSources();
  return serializeWrite(async function () {
    const preview = watchdigest.read({ day: body.day }, {
      watches: source.watches, parties: source.parties, requests: source.requests,
      listings: source.listings, markets: source.markets, outbox: outboxRows()
    }, who);
    if (!preview.ok) return preview;
    const fresh = preview.rows.filter(function (one) { return !one.queued; });
    if (!fresh.length) {
      return { ok: true, storage: mode, engine: preview.engine, channel: preview.channel,
        day: preview.day, week: preview.week, accounts: preview.accounts,
        markets: preview.markets, queued: 0, repeated: preview.rows.length,
        notifications: [], counts: preview.counts, note: preview.note };
    }
    const change = await changeWith(function (draft) {
      const plan = watchdigest.read({ day: body.day }, {
        watches: source.watches, parties: source.parties,
        requests: Array.isArray(draft.requests) ? draft.requests : source.requests,
        listings: source.listings, markets: source.markets,
        outbox: Array.isArray(draft.outbox) ? draft.outbox : []
      }, who);
      if (!plan.ok) return plan;
      const at = Date.now();
      const made = [];
      const audit = [];
      plan.rows.forEach(function (row) {
        if (row.queued) return;
        const queued = outbox.queue(draft, watchdigest.outboxOf(row, at));
        if (!queued || queued.ok !== true) return;
        const outboxId = queued.entry ? String(queued.entry.id || "") : "";
        made.push({ key: row.key, week: row.week, day: row.day,
          accountId: row.accountId, count: row.count, markets: row.markets,
          outboxId: outboxId });
        audit.push({ action: "watch.digest", recordTable: "outbox",
          recordId: outboxId, source: "watchlist",
          actor: String(who.id || "") || "owner",
          role: String(who.role || "") || "owner",
          after: { week: row.week, accountId: row.accountId, markets: row.count,
            key: row.key },
          note: "the weekly watch digest for " + row.accountId +
            " was queued on " + row.week });
      });
      return { ok: true, engine: plan.engine, channel: plan.channel, day: plan.day,
        week: plan.week, accounts: plan.accounts, markets: plan.markets,
        queued: made.length, repeated: plan.rows.length - made.length,
        notifications: made,
        counts: { accounts: plan.counts.accounts, markets: plan.counts.markets,
          queued: plan.counts.queued + made.length, fresh: made.length },
        audit: audit, note: plan.note };
    });
    if (!change.saved) return change.result;
    return Object.assign({}, change.result, { storage: mode });
  });
}

/* ---- the daily watch digest (server/watchdaily.js): for each account with a
   watched market that has a new gap or new demand since its previous
   reading, one outbox row on the internal channel for that account with the
   list of that day's markets and the reason of each, once for each account in
   each day; the rows wait in the outbox for the relay and nothing is sent.
   The reading and the queue pass take the day and an optional account filter,
   and the reading takes an optional range of days for the queued digests. ---- */
async function watchDailyRead(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  if (!rbac.allows(who.role, "records:all")) {
    return { ok: false, status: 403, permission: "records:all",
      error: "the daily watch digest is the company's own reading of its records" };
  }
  const source = await watchDigestSources();
  const out = watchdaily.read({ day: body.day, account: body.account,
    from: body.from, to: body.to }, {
    watches: source.watches, parties: source.parties, requests: source.requests,
    listings: source.listings, markets: source.markets, outbox: outboxRows()
  }, who);
  if (!out.ok) return out;
  return Object.assign({}, out, { storage: (source.snap && source.snap.storage) || mode });
}

/* The pass that queues the rows: one outbox row for each account of that day
   that is not queued yet — only the account named, when one is — in one change
   with its audit line; a second pass in the same day finds every account's key
   in the outbox and writes nothing. */
async function watchDailyRun(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  if (!rbac.allows(who.role, "records:all")) {
    return { ok: false, status: 403, permission: "records:all",
      error: "the daily watch digest is the company's own reading of its records" };
  }
  const source = await watchDigestSources();
  return serializeWrite(async function () {
    const preview = watchdaily.read({ day: body.day, account: body.account }, {
      watches: source.watches, parties: source.parties, requests: source.requests,
      listings: source.listings, markets: source.markets, outbox: outboxRows()
    }, who);
    if (!preview.ok) return preview;
    const fresh = preview.rows.filter(function (one) { return !one.queued; });
    if (!fresh.length) {
      return { ok: true, storage: mode, engine: preview.engine, channel: preview.channel,
        day: preview.day, accounts: preview.accounts,
        markets: preview.markets, queued: 0, repeated: preview.rows.length,
        notifications: [], counts: preview.counts, note: preview.note };
    }
    const change = await changeWith(function (draft) {
      const plan = watchdaily.read({ day: body.day, account: body.account }, {
        watches: source.watches, parties: source.parties,
        requests: Array.isArray(draft.requests) ? draft.requests : source.requests,
        listings: source.listings, markets: source.markets,
        outbox: Array.isArray(draft.outbox) ? draft.outbox : []
      }, who);
      if (!plan.ok) return plan;
      const at = Date.now();
      const made = [];
      const audit = [];
      plan.rows.forEach(function (row) {
        if (row.queued) return;
        const queued = outbox.queue(draft, watchdaily.outboxOf(row, at));
        if (!queued || queued.ok !== true) return;
        const outboxId = queued.entry ? String(queued.entry.id || "") : "";
        made.push({ key: row.key, day: row.day,
          accountId: row.accountId, count: row.count, markets: row.markets,
          outboxId: outboxId });
        audit.push({ action: "watch.daily", recordTable: "outbox",
          recordId: outboxId, source: "watchlist",
          actor: String(who.id || "") || "owner",
          role: String(who.role || "") || "owner",
          after: { day: row.day, accountId: row.accountId, markets: row.count,
            key: row.key },
          note: "the daily watch digest for " + row.accountId +
            " was queued on " + row.day });
      });
      return { ok: true, engine: plan.engine, channel: plan.channel, day: plan.day,
        accounts: plan.accounts, markets: plan.markets,
        queued: made.length, repeated: plan.rows.length - made.length,
        notifications: made,
        counts: { accounts: plan.counts.accounts, markets: plan.counts.markets,
          queued: plan.counts.queued + made.length, fresh: made.length },
        audit: audit, note: plan.note };
    });
    if (!change.saved) return change.result;
    return Object.assign({}, change.result, { storage: mode });
  });
}

/* ---- matching: which verified suppliers could serve one request, with the reasons.
   The engine (server/matching.js) is rules only; this file gathers the candidates
   from the buyer/supplier registry and the request from the case. It returns a
   ranking and never chooses: the decision is a person's, on the quote comparison. ---- */
async function matchRequest(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  if (!rbac.allows(who.role, "records:all")) {
    return { ok: false, status: 403, permission: "records:all",
      error: "the matching engine is the company's own reading of its records" };
  }
  const requestId = String(body.requestId || "").trim();
  let request = body.request && typeof body.request === "object" ? body.request : null;
  if (!request && requestId) {
    const rows = doc && Array.isArray(doc.requests) ? doc.requests : [];
    request = rows.filter(function (one) { return one && one.id === requestId; })[0] || null;
  }
  if (!request) {
    return { ok: false, status: 404,
      error: requestId ? "unknown request: " + requestId : "name the request or give its terms" };
  }
  /* The registry is read without the private contact details: the match needs the
     company, the country and the products, and nothing a buyer wrote privately. */
  const all = await parties.list({ role: "system" });
  const candidates = matching.rank(request, (all && all.parties) || []);
  return { ok: true, storage: mode,
    request: { id: request.id, product: request.product, qty: request.qty,
      destCountry: request.destCountry || request.destination || "" },
    candidates: candidates, note: "a reading of the records, never a choice" };
}

/* ---- the tools of one case: search, match, translate and contract, in one
   place and bound to its caseId (server/casetools.js). The module keeps the
   Scope and the ownership; this file hands it the cases of the document, the
   company registry read as the internal reader (no private contact), the
   published catalogue, the contract room and the trail. ---- */
async function caseToolOpen(input) {
  const body = input && typeof input === "object" ? input : {};
  const snap = snapshot();
  const requests = snap && snap.data && Array.isArray(snap.data.requests)
    ? snap.data.requests : [];
  return casetools.open({ caseId: body.caseId, requests: requests }, body.who || {});
}

async function caseToolRun(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  const tool = String(body.tool || body.action || "").trim().toLowerCase();
  const snap = snapshot();
  const requests = snap && snap.data && Array.isArray(snap.data.requests)
    ? snap.data.requests : [];
  const deals = snap && snap.data && Array.isArray(snap.data.deals)
    ? snap.data.deals : [];
  /* The offers of the document: one row per offer, each naming its case and
     its supplier, so the default amount of a draft contract is the latest
     offer of that supplier on the case. */
  const offers = snap && snap.data && Array.isArray(snap.data.offers)
    ? snap.data.offers : [];
  const shared = { caseId: body.caseId, tool: tool, q: body.q || body.query,
    text: body.text, from: body.from, to: body.to, supplierId: body.supplierId,
    title: body.title, amount: body.amount, currency: body.currency,
    kind: body.kind, terms: body.terms, obligations: body.obligations,
    dealId: body.dealId, requests: requests };
  if (tool === "search" || tool === "match") {
    const companies = await parties.list({ role: "system" });
    shared.parties = (companies && companies.parties) || [];
    shared.catalogue = catalogue.list();
  }
  if (tool === "contract") {
    shared.deals = deals;
    shared.offers = offers;
  }
  const out = casetools.run(shared, who);
  if (!out || out.ok !== true) return out;
  const lines = Array.isArray(out.audit) ? out.audit : [];
  const storage = (snap && snap.storage) || mode;
  if (tool === "contract") {
    /* The draft itself is the contract room's: it checks the case, the supplier
       and the writer again and writes the record with its own audit line. */
    const made = await contracts.create(Object.assign({}, shared, out.contract,
      { cases: requests, deals: deals, who: who }), who);
    if (!made || made.ok !== true) return made;
    for (const line of lines) await recordEvent(line);
    /* Without a database the contract room keeps the record in memory and writes
       its own line into this process's trail here: on a database the room wrote
       it with the row and it is not written a second time. */
    if (!pool && Array.isArray(made.audit)) {
      for (const line of made.audit) await recordEvent(line);
    }
    const withAccount = await withContractAccounting(made, who);
    return Object.assign({}, withAccount, { tool: "contract", caseId: out.caseId,
      storage: made.storage || storage });
  }
  for (const line of lines) await recordEvent(line);
  return Object.assign({ storage: storage }, out);
}

/* ---- architecture: the product registry, demand intelligence, partner
   outreach, logistics referrals and the central opportunity view. These modules
   keep their own durable records under their own meta prefixes and their own
   audit lines; this file only gathers the context each needs from the records it
   already owns and never copies a second truth. ---- */

function noteModuleAudit(result) {
  if (!pool && result && result.ok === true && Array.isArray(result.audit) &&
      result.audit.length) {
    remember_audit(result.audit);
  }
  return result;
}

function redactedProductRegistry(entries, who) {
  if (!Array.isArray(entries)) return entries || null;
  const full = rbac.allows(who && who.role, "records:all");
  return entries.map(function (one) {
    if (!one || typeof one !== "object") return one;
    if (full) return one;
    return { product: one.product, ok: one.ok === true,
      matched: Boolean(one.matched), probable: Boolean(one.probable) };
  });
}

function intakeSupplierKey(record) {
  const raw = (record && record.private && (record.private.email || record.private.company)) ||
    (record && record.id) || "";
  return "intake:" + String(raw).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

async function syncIntakeProduct(record, who) {
  if (!record || !record.product) return null;
  const approved = record.status === "approved";
  const actor = who && (who.id || who.role) ? who : { id: "public-supplier", role: "supplier" };
  try {
    const made = await products.register({
      product: record.product,
      category: record.category || "",
      unit: record.unit || "",
      supplierName: (record.private && (record.private.company || record.private.email)) ||
        record.publicAlias || ("supplier file " + (record.code || record.id)),
      supplierKey: intakeSupplierKey(record),
      email: record.private && record.private.email || "",
      moq: record.moq || "",
      levels: record.levels || [],
      certificates: record.certificates || [],
      specs: record.description ? [{ label: "description", value: record.description }] : [],
      intakeId: record.id,
      source: "supplier registration",
      confirmed: approved,
      state: approved ? "supplier_confirmed" : "registered",
      note: approved ? "supplier file " + (record.code || record.id) + " approved"
        : "supplier file " + (record.code || record.id) + " submitted"
    }, actor, { source: "supplier registration" });
    noteModuleAudit(made);
    return made;
  } catch (err) {
    console.error("[irx] the supplier file could not be linked to the product registry:", err.message);
    return { ok: false, error: "the product registry could not be updated" };
  }
}

async function syncPartyProduct(partyId, productName, status, body, who) {
  const party = await parties.find(partyId);
  if (!party || ["supplier", "provider", "forwarder"].indexOf(String(party.kind || "")) === -1) {
    return null;
  }
  if (!productName) return null;
  try {
    if (status === "rejected") {
      const released = await products.releaseOffering({
        partyId: party.id, product: productName, note: "party product rejected"
      }, who || { id: "owner", role: "owner" });
      noteModuleAudit(released);
      return released;
    }
    const made = await products.register({
      product: productName,
      category: party.category || "",
      partyId: party.id,
      supplierName: party.company,
      email: party.contact && party.contact.email || "",
      levels: body && (body.levels !== undefined ? body.levels : body.incoterms) || [],
      source: "party product verification",
      confirmed: status === "verified",
      state: status === "verified" ? "supplier_confirmed" : "registered",
      note: "party product " + status
    }, who || { id: "owner", role: "owner" }, {
      party: party, parties: await parties.every()
    });
    noteModuleAudit(made);
    return made;
  } catch (err) {
    console.error("[irx] the party product could not be linked to the product registry:", err.message);
    return { ok: false, error: "the product registry could not be updated" };
  }
}

async function syncLeadProducts(lead, who) {
  if (!lead) return [];
  const names = [];
  (Array.isArray(lead.products) ? lead.products : []).forEach(function (one) {
    const name = String(one || "").trim();
    if (name && names.indexOf(name) === -1) names.push(name);
  });
  const single = String(lead.product || "").trim();
  if (single && names.indexOf(single) === -1) names.unshift(single);
  const out = [];
  for (const name of names.slice(0, 20)) {
    try {
      const made = await products.discover({
        product: name,
        category: lead.category || "",
        source: lead.source || "discovery register",
        sourceUrl: lead.sourceUrl || "",
        evidence: lead.evidence || "discovered in the acquisition register",
        originKind: lead.origin === "source" ? "ai_discovered" : "manual"
      }, who || { id: "owner", role: "owner" });
      noteModuleAudit(made);
      out.push({ product: name, ok: made.ok === true, matched: Boolean(made.matched),
        probable: Boolean(made.probable), productId: made.product ? made.product.id : "",
        reviewId: made.review ? made.review.id : "" });
    } catch (err) {
      console.error("[irx] the discovered product could not be recorded:", err.message);
      out.push({ product: name, ok: false, error: "the product registry could not be updated" });
    }
  }
  return out;
}

async function productList(input) {
  const body = input && typeof input === "object" ? input : {};
  return products.list(body.who || {}, body);
}

async function productAct(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  const action = String(body.action || body.act || "list").trim().toLowerCase();
  if (!action || action === "list") return products.list(who, body);
  if (action === "discover") {
    if (!rbac.allows(who.role, "records:write")) {
      return { ok: false, status: 403, permission: "records:write",
        error: "this role may not add a product discovery" };
    }
    return serializeWrite(async function () {
      return noteModuleAudit(await products.discover(body, who));
    });
  }
  if (action === "review" || action === "decide") {
    return serializeWrite(async function () {
      return noteModuleAudit(await products.reviewDecide(body, who));
    });
  }
  if (action === "register" || action === "offering") {
    const shared = Object.assign({}, body);
    if (!rbac.allows(who.role, "records:all")) {
      if (!who.partyId) {
        return { ok: false, status: 403, permission: "records:own",
          error: "a scoped account registers an offering for the company linked to it" };
      }
      shared.partyId = who.partyId;
    }
    /* Only the owner or the manager confirms an offering. Any other role
       registers it as pending review; the owner confirms through the product
       verification of the company or the review decision. */
    if (products.DECIDERS.indexOf(String(who.role || "")) === -1) {
      shared.confirmed = false;
      shared.state = "registered";
      shared.preserveConfirmation = true;
    }
    return serializeWrite(async function () {
      return noteModuleAudit(await products.register(shared, who, {
        parties: await parties.every()
      }));
    });
  }
  return { ok: false, status: 400,
    error: "action must be list, discover, register or review" };
}

async function productPublic(input) {
  const body = input && typeof input === "object" ? input : {};
  return products.publicRead(body);
}

async function demandIntelRead(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  if (!rbac.allows(who.role, "records:all")) {
    return { ok: false, status: 403, permission: "records:all",
      error: "the internal demand desk is read by roles that see every row" };
  }
  if (body.raw === true || body.raw === "1" || body.raw === 1) {
    return Object.assign({ storage: mode }, await demandintel.list());
  }
  const context = {
    products: await products.every(),
    offerings: products.offeringIndex(),
    parties: await parties.every(),
    markets: await markets.every()
  };
  return Object.assign({ storage: mode }, await demandintel.readAll(body, context));
}

async function demandIntelAct(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  const action = String(body.action || "list").trim().toLowerCase();
  if (action === "list") {
    if (!rbac.allows(who.role, "records:all")) {
      return { ok: false, status: 403, permission: "records:all",
        error: "the internal demand list is read by roles that see every row" };
    }
    return Object.assign({ storage: mode }, await demandintel.list());
  }
  if (action === "add" || action === "record") {
    return serializeWrite(async function () {
      return noteModuleAudit(await demandintel.add(body, who));
    });
  }
  if (action === "close") {
    return serializeWrite(async function () {
      return noteModuleAudit(await demandintel.close(body, who));
    });
  }
  return { ok: false, status: 400, error: "action must be add, close or list" };
}

async function outreachList(input) {
  const body = input && typeof input === "object" ? input : {};
  return outreach.list(body.who || {}, body);
}

async function outreachPrepare(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  return serializeWrite(async function () {
    const full = rbac.allows(who.role, "records:all");
    let partyRows = await parties.every();
    let leadRows = await acquisition.every(true);
    if (!full) {
      const source = doc || {};
      partyRows = partyRows.filter(function (one) {
        return parties.sees(one, who, source);
      });
      leadRows = leadRows.filter(function (one) {
        if (!one || !who.id) return false;
        return String(one.by || "") === String(who.id) ||
          String(one.registrant || "") === String(who.id);
      });
    }
    const prepared = await outreach.prepare(body, who, {
      parties: partyRows,
      leads: leadRows,
      availability: outreach.availability()
    });
    return noteModuleAudit(prepared);
  });
}

async function outreachSend(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  return serializeWrite(async function () {
    const plan = await outreach.sendPlan(body, who, {
      availability: outreach.availability()
    });
    if (!plan.ok) return plan;
    const picked = plan.plan;
    const queueable = ["email", "telegram", "whatsapp", "instagram"].indexOf(picked.channel) !== -1;
    let sent = null;
    if (queueable) {
      sent = await sendNow({
        fa: picked.fa,
        en: picked.en,
        buyer: picked.record.partner && picked.record.partner.company || "",
        to: picked.to,
        channel: picked.channel,
        requestId: picked.requestId,
        person: who
      });
      if (!sent.ok) return sent;
    }
    const marked = await outreach.markQueued({
      id: picked.record.id,
      messageId: picked.message.id,
      channel: picked.channel,
      to: picked.to
    }, who, sent
      ? { outbox: sent.outbox, messageId: sent.id, held: Boolean(sent.held) }
      : { manual: true });
    if (!marked.ok) return marked;
    const recipientShown = outreach.contactVisible(who, picked.record) ? picked.to : "";
    return Object.assign({}, marked, {
      plan: { channel: picked.channel, to: recipientShown,
        recipientWithheld: !recipientShown,
        outbox: sent && sent.outbox || "", messageId: sent && sent.id || "",
        queued: Boolean(sent && sent.queued), held: Boolean(sent && sent.held),
        manual: !queueable },
      outbox: sent || null,
      held: Boolean(sent && sent.held)
    });
  });
}

async function outreachRespond(input) {
  const body = input && typeof input === "object" ? input : {};
  return serializeWrite(async function () {
    return noteModuleAudit(await outreach.respond(body, body.who || {}));
  });
}

async function outreachFollowUp(input) {
  const body = input && typeof input === "object" ? input : {};
  return serializeWrite(async function () {
    return noteModuleAudit(await outreach.followUp(body, body.who || {}));
  });
}

async function outreachEscalate(input) {
  const body = input && typeof input === "object" ? input : {};
  return serializeWrite(async function () {
    return noteModuleAudit(await outreach.escalate(body, body.who || {}));
  });
}

async function outreachRegistration(input) {
  const body = input && typeof input === "object" ? input : {};
  return serializeWrite(async function () {
    return noteModuleAudit(await outreach.registration(body, body.who || {}));
  });
}

async function outreachConfirm(input) {
  const body = input && typeof input === "object" ? input : {};
  return serializeWrite(async function () {
    return noteModuleAudit(await outreach.confirm(body, body.who || {}));
  });
}

async function outreachClose(input) {
  const body = input && typeof input === "object" ? input : {};
  return serializeWrite(async function () {
    return noteModuleAudit(await outreach.close(body, body.who || {}));
  });
}

async function outreachFaqAdd(input) {
  const body = input && typeof input === "object" ? input : {};
  return serializeWrite(async function () {
    return noteModuleAudit(await outreach.faqAdd(body, body.who || {}));
  });
}

async function outreachFaqList(input) {
  const body = input && typeof input === "object" ? input : {};
  return outreach.faqList(body.who || {});
}

async function referralList(input) {
  const body = input && typeof input === "object" ? input : {};
  return referrals.list(body.who || {}, body);
}

async function referralCreate(input) {
  const body = input && typeof input === "object" ? input : {};
  const source = doc || {};
  return serializeWrite(async function () {
    return noteModuleAudit(await referrals.create(body, body.who || {}, {
      provider: await providers.find(body.providerId),
      parties: await parties.every(),
      requests: source.requests || [],
      disclosures: (await disclosure.every()).concat(await disclosure.everyContact())
    }));
  });
}

async function referralEligible(input) {
  const body = input && typeof input === "object" ? input : {};
  return serializeWrite(async function () {
    return noteModuleAudit(await referrals.eligible(body, body.who || {}));
  });
}

async function referralReceive(input) {
  const body = input && typeof input === "object" ? input : {};
  return serializeWrite(async function () {
    return noteModuleAudit(await referrals.receive(body, body.who || {}));
  });
}

async function referralCancel(input) {
  const body = input && typeof input === "object" ? input : {};
  return serializeWrite(async function () {
    return noteModuleAudit(await referrals.cancel(body, body.who || {}));
  });
}

async function opportunityRead(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  if (!rbac.allows(who.role, "records:all")) {
    return { ok: false, status: 403, permission: "records:all",
      error: "the central opportunity view is read by roles that see every row" };
  }
  const source = doc || {};
  const provide = await providers.list({ role: "owner" }, {}, services.KINDS);
  const serviceRows = await services.list({ role: "owner" }, source);
  const shipmentRows = await logistics.list({ who: { role: "owner" },
    deals: Array.isArray(source.deals) ? source.deals : [] });
  const referralRows = await referrals.list({ role: "owner" }, {});
  const context = {
    requests: Array.isArray(source.requests) ? source.requests : [],
    buyers: Array.isArray(source.buyers) ? source.buyers : [],
    offers: Array.isArray(source.offers) ? source.offers : [],
    deals: Array.isArray(source.deals) ? source.deals : [],
    parties: await parties.every(),
    products: await products.every(),
    collections: await collections.every(),
    negotiations: await negotiations.every(),
    services: serviceRows && serviceRows.ok ? serviceRows.requests : [],
    shipments: shipmentRows && shipmentRows.ok ? shipmentRows.shipments : [],
    providers: provide && provide.ok ? provide.providers : [],
    referrals: referralRows && referralRows.ok ? referralRows.referrals : [],
    disclosures: await disclosure.every(),
    releases: await disclosure.everyContact()
  };
  const out = opportunity.view(body, context);
  return Object.assign({ storage: mode }, out);
}

/* ---- the acquisition register: discovered, reviewed, promoted or rejected ---- */
async function acqList(input) {
  const body = input && typeof input === "object" ? input : {};
  return acquisition.list(body);
}

async function acqDiscover(input) {
  const body = input && typeof input === "object" ? input : {};
  /* The whole central registry is handed: the discovered leads and the
     companies (server/parties.js), so a candidate is compared with both. */
  const who = body.who || {};
  const found = await acquisition.discover(body, who, await parties.every());
  if (!found || !found.ok || !found.lead) return found;
  const productRegistry = await syncLeadProducts(found.lead, who);
  return Object.assign({}, found, { productRegistry: redactedProductRegistry(productRegistry, who) });
}

async function acqMove(input) {
  const body = input && typeof input === "object" ? input : {};
  return acquisition.move(body, body.who || {});
}

/* What the central registry says about one candidate, without a write. */
async function acqCheck(input) {
  const body = input && typeof input === "object" ? input : {};
  return acquisition.check(body, body.who || {}, await parties.every());
}

async function acqValidate(input) {
  const body = input && typeof input === "object" ? input : {};
  return acquisition.validate(body, body.who || {});
}

async function acqCategoryList(input) {
  const body = input && typeof input === "object" ? input : {};
  return acquisition.categoryList({ who: body.who || {} });
}

async function acqCategory(input) {
  const body = input && typeof input === "object" ? input : {};
  return acquisition.category(body, body.who || {});
}

async function acqScopeList(input) {
  const body = input && typeof input === "object" ? input : {};
  return acquisition.scopeList({ who: body.who || {} });
}

async function acqScope(input) {
  const body = input && typeof input === "object" ? input : {};
  return acquisition.scope(body, body.who || {});
}

/* ---- the discovery sources (OD-19): the proposed sources of the register,
   the owner's approval, the fetch reports and the old records ---- */
async function acqSourcesList(input) {
  const body = input && typeof input === "object" ? input : {};
  return acquisition.sourcesList({ who: body.who || {} });
}

async function acqSourceSave(input) {
  const body = input && typeof input === "object" ? input : {};
  return acquisition.sourceSave(body, body.who || {});
}

async function acqSourceState(input) {
  const body = input && typeof input === "object" ? input : {};
  return acquisition.sourceState(body, body.who || {});
}

async function acqSourceApprove(input) {
  const body = input && typeof input === "object" ? input : {};
  return acquisition.sourceApprove(body, body.who || {});
}

async function acqSourceReport(input) {
  const body = input && typeof input === "object" ? input : {};
  return acquisition.sourceReport(body, body.who || {});
}

async function acqRecheck(input) {
  const body = input && typeof input === "object" ? input : {};
  return acquisition.recheck(body, body.who || {});
}

/* A prepared, limited test of one free source (OD-19, round 32): one query
   of gleif, wikidata or overpass, under the same control as `recheck`; the
   module allows it to the owner or the manager and to an approved open
   source only, and it writes no record. */
async function acqProbe(input) {
  const body = input && typeof input === "object" ? input : {};
  return acquisition.probe(body, body.who || {});
}

async function acqStale(input) {
  const body = input && typeof input === "object" ? input : {};
  return acquisition.stale({ who: body.who || {}, days: body.days, now: body.now });
}

/* An activity about a company already in the registry: the company is read here
   (server/parties.js) and an unknown id makes no activity. */
async function acqActivity(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  const party = await parties.find(body.partyId);
  if (!party) {
    return { ok: false, status: 404, error: "unknown company: " + String(body.partyId || "") };
  }
  if (!rbac.allows(who.role, "records:all") && !parties.sees(party, who, doc || {})) {
    return { ok: false, status: 404, error: "unknown company: " + String(body.partyId || "") };
  }
  return acquisition.activity(body, who, party);
}

async function acqActivityReview(input) {
  const body = input && typeof input === "object" ? input : {};
  return acquisition.activityReview(body, body.who || {});
}

async function acqReviewDecide(input) {
  const body = input && typeof input === "object" ? input : {};
  return acquisition.reviewDecide(body, body.who || {});
}

/* A promoted lead becomes a party record through server/parties.js: it starts at
   `registered` with no verification of its own, its products ahead of it, and the
   lead keeps its history and the new party's id. */
async function acqPromote(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  if (!rbac.allows(who.role, "party:write")) {
    return { ok: false, status: 403, permission: "party:write",
      error: "promoting a lead makes a party record" };
  }
  const lead = await acquisition.load(body.id);
  if (!lead) return { ok: false, status: 404, error: "unknown lead" };
  if (!rbac.allows(who.role, "records:all")) {
    const own = Boolean(who.id) && (String(lead.registrant || "") === String(who.id) ||
      String(lead.by || "") === String(who.id));
    if (!own) return { ok: false, status: 404, error: "unknown lead" };
  }
  if (lead.status === "promoted") {
    return { ok: false, duplicate: true,
      error: "this lead was already promoted (" + lead.partyId + ")" };
  }
  if (lead.status === "rejected") return { ok: false, error: "a rejected lead is not promoted" };
  /* A request named with the promotion must exist before the party is made: a
     promoted lead is linked to the case it was discovered for, and an unknown id
     leaves nothing behind. */
  const requestId = String(body.requestId || "").trim();
  if (requestId) {
    const rows = doc && Array.isArray(doc.requests) ? doc.requests : [];
    const found = rows.filter(function (one) { return one && one.id === requestId; })[0];
    if (!found) return { ok: false, status: 404, error: "unknown request: " + requestId };
  }
  const made = await parties.create({ kind: lead.kind, company: lead.company,
    officialName: lead.officialName || lead.company, aliases: lead.aliases || [],
    website: lead.website || "", registryIds: lead.registryIds || [],
    registeredBy: lead.registeredBy || "", relatedTo: lead.relatedTo || [],
    group: lead.group || "", category: lead.category || "",
    subcategory: lead.subcategory || "", country: lead.country, city: lead.city,
    sector: lead.product, fromLead: lead.id, contact: {} }, who);
  if (!made.ok) return made;
  const marked = await acquisition.promoted({ id: lead.id, by: body.by || who.id },
    made.party.id);
  let party = made.party;
  if (requestId) {
    const linked = await parties.link({ id: made.party.id, requestId: requestId,
      requests: (doc && doc.requests) || [], deals: (doc && doc.deals) || [],
      who: who }, who);
    if (linked.ok) party = linked.party;
  }
  /* A company held by a sanction flag is carried on the promoted company's
     answer: the hold the lead was screened under never looks cleared by the
     promotion. Nothing is blocked automatically. */
  const flagged = await sanctions.flagOf("party", made.party.id);
  if (flagged && flagged.held) {
    party = Object.assign({}, party, { sanctionHold: true, sanctionFlag: flagged.id });
  }
  /* The promoted company's discovered products become registered offerings, not
     confirmed ones: the company is registered and its products still wait for
     verification. An ambiguous match waits for the product review. */
  const productRegistry = [];
  if (["supplier", "provider", "forwarder"].indexOf(String(made.party.kind || "")) !== -1) {
    const names = [];
    (Array.isArray(lead.products) ? lead.products : []).forEach(function (one) {
      const name = String(one || "").trim();
      if (name && names.indexOf(name) === -1) names.push(name);
    });
    if (lead.product && names.indexOf(lead.product) === -1) names.unshift(lead.product);
    for (const name of names.slice(0, 20)) {
      try {
        const linked = await products.register({
          product: name,
          category: lead.category || "",
          partyId: made.party.id,
          supplierName: made.party.company,
          confirmed: false,
          state: "registered",
          source: "lead promotion",
          note: "promoted from lead " + lead.id + "; awaiting verification"
        }, who, { party: made.party, parties: await parties.every() });
        noteModuleAudit(linked);
        productRegistry.push({ product: name, ok: linked.ok === true,
          matched: Boolean(linked.matched), probable: Boolean(linked.probable),
          productId: linked.product ? linked.product.id : "",
          reviewId: linked.review ? linked.review.id : "" });
      } catch (err) {
        productRegistry.push({ product: name, ok: false });
      }
    }
  }
  return { ok: true, lead: marked.lead, party: party, requestId: requestId,
    productRegistry: redactedProductRegistry(productRegistry, who), storage: mode };
}

/* ---- the logistics register and cargo beacon: one shipment of one deal, its
   events, and a label on every event that says simulated or recorded ---- */
async function logisticList(input) {
  const body = input && typeof input === "object" ? input : {};
  return logistics.list(Object.assign({}, body, { deals: (doc && doc.deals) || [] }));
}

async function logisticCreate(input) {
  const body = input && typeof input === "object" ? input : {};
  return logistics.create(Object.assign({}, body, { deals: (doc && doc.deals) || [] }),
    body.who || {});
}

async function logisticEvent(input) {
  const body = input && typeof input === "object" ? input : {};
  return logistics.event(Object.assign({}, body, { deals: (doc && doc.deals) || [] }),
    body.who || {});
}

/* ---- the one commission truth of a deal: the verified commission line in the cost
   file is the source when the file exists; otherwise the deal record's own commission
   is reported as the fallback, named as such, so a report never mixes the two
   silently. Nothing is computed or written here. ---- */
async function commissionTruth(input) {
  const body = input && typeof input === "object" ? input : {};
  const viewer = body.viewer || {};
  const dealId = String(body.dealId || "").trim();
  if (!dealId) return { ok: false, error: "name the deal: ?deal=DEAL-…" };
  if (!rbac.allows(viewer.role, "cost:read")) {
    return { ok: false, status: 403, permission: "cost:read",
      error: "this role may not cost:read" };
  }
  const rows = doc && Array.isArray(doc.deals) ? doc.deals : [];
  const deal = rows.filter(function (one) { return one && one.id === dealId; })[0] || null;
  const dealCommission = deal && deal.commission !== undefined && deal.commission !== null
    ? deal.commission : null;
  let costError = "";
  try {
    const read = await costs.read({ deal: { id: dealId, product: deal ? deal.product : "",
      value: deal ? deal.value : 0 }, viewer: viewer });
    if (read && read.ok && read.totals && read.totals.commission &&
        read.totals.commission.value !== undefined) {
      return { ok: true, dealId: dealId, source: "cost-file",
        commission: { value: String(read.totals.commission.value),
          currency: read.totals.commission.currency ||
            (read.file && read.file.baseCurrency) || "" },
        dealCommission: dealCommission, storage: mode,
        degraded: false, costReadError: "", confidence: "verified" };
    }
    if (read && read.ok === false) {
      costError = String(read.error || read.why || "the cost file could not be read").slice(0, 200);
    }
  } catch (err) {
    console.error("[irx] the commission truth could not read the cost file:", err.message);
    costError = String((err && err.message) || "the cost file could not be read").slice(0, 200);
  }
  /* A fallback is not the same as a verified number: when the cost file could not
     be read the answer says so (degraded, with the reason and `confidence:
     "uncertain"`), so a caller never takes the deal record's own figure for the
     confirmed commission of the cost file. */
  return { ok: true, dealId: dealId,
    source: dealCommission === null ? "none" : "deal-record",
    commission: dealCommission === null ? null
      : { value: String(dealCommission), currency: "" },
    dealCommission: dealCommission, storage: mode,
    degraded: Boolean(costError), costReadError: costError,
    confidence: costError ? "uncertain" : "fallback" };
}

/* ---- the support centre: one ticket of one person, its thread and its closing ---- */
async function ticketList(input) {
  const body = input && typeof input === "object" ? input : {};
  return tickets.list(body);
}

async function ticketCreate(input) {
  const body = input && typeof input === "object" ? input : {};
  return tickets.create(body, body.who || {});
}

async function ticketReply(input) {
  const body = input && typeof input === "object" ? input : {};
  return tickets.reply(body, body.who || {});
}

async function ticketClose(input) {
  const body = input && typeof input === "object" ? input : {};
  return tickets.close(body, body.who || {});
}

/* ---- the one inbox: the tickets, messages and negotiation threads of this
   account in one list. Each family is read by its own rule first — the ticket
   owner, the messages' scope and the threads the account sees — and the already
   scoped rows are joined by server/inbox.js, so the inbox can never show a row
   its own module would refuse. The channel and status filters are the server's:
   a value outside the allowed lists is refused, never silently ignored. ---- */
async function inboxRead(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  const listed = await tickets.list({ who: who });
  if (!listed.ok) return listed;
  const snap = doc || {};
  const messages = scope.visible(who, "messages",
    Array.isArray(snap.messages) ? snap.messages : []);
  if (!messages.ok) {
    return { ok: false, status: 403, permission: messages.permission,
      error: messages.error };
  }
  const threads = await negotiations.read({ who: who });
  if (!threads.ok) return threads;
  const conversations = await commcenter.listConversations({
    who: who,
    filters: { q: body.q, memberId: body.memberId, partyId: body.partyId,
      assignee: body.assignee, followUp: body.followUp,
      channel: body.channel, status: body.status }
  });
  if (!conversations.ok) return conversations;
  const joined = inbox.read({
    tickets: listed.tickets || [],
    messages: messages.rows || [],
    negotiations: threads.negotiations || [],
    conversations: conversations.conversations || [],
    outbox: Array.isArray(snap.outbox) ? snap.outbox : [],
    channel: body.channel,
    status: body.status,
    storage: mode
  });
  return Object.assign({}, joined, {
    conversations: conversations.conversations || [],
    conversationStatuses: inbox.CONVERSATION_STATUSES.slice(),
    channelStatus: commcenter.channelStatus(),
    translation: commcenter.translationInfo()
  });
}

/* ---- the invoice register: the commission IRX invoices for a deal, its payments
   (each naming its collection-ledger event) and its void ---- */
async function invoiceList(input) {
  const body = input && typeof input === "object" ? input : {};
  return invoices.list(body);
}

async function invoiceCreate(input) {
  const body = input && typeof input === "object" ? input : {};
  return invoices.create(Object.assign({}, body,
    { deals: Array.isArray(doc && doc.deals) ? doc.deals : [] }), body.who || {});
}

async function invoiceIssue(input) {
  const body = input && typeof input === "object" ? input : {};
  return invoices.issue(body, body.who || {});
}

async function invoicePay(input) {
  const body = input && typeof input === "object" ? input : {};
  return invoices.pay(body, body.who || {});
}

async function invoiceChequeAdd(input) {
  const body = input && typeof input === "object" ? input : {};
  return invoices.chequeAdd(body, body.who || {});
}

async function invoiceChequeClear(input) {
  const body = input && typeof input === "object" ? input : {};
  return invoices.chequeClear(body, body.who || {});
}

async function invoiceChequeBounce(input) {
  const body = input && typeof input === "object" ? input : {};
  return invoices.chequeBounce(body, body.who || {});
}

async function invoiceVoid(input) {
  const body = input && typeof input === "object" ? input : {};
  return invoices.voidInvoice(body, body.who || {});
}

/* ---- the AI usage ledger and its ceiling ----
   Every model call is written down with its cost in micro-USD, and no call is made
   without a ceiling the owner set (`IRX_AI_BUDGET_USD` for the day). The rules are
   server/aiusage.js; rows live in `meta` under `irx:aiuse:<id>` with an audit line
   in the same write, and in this process when no database is attached. An unset or
   zero ceiling refuses every call: fail-closed, not "no limit". */
let aiRows = [];

function aiBudgetMicros() {
  const raw = String(process.env.IRX_AI_BUDGET_USD || "").trim();
  const usd = Number(raw);
  if (!raw || !isFinite(usd) || usd <= 0) return 0;
  return Math.round(usd * 1000000);
}

async function aiRead() {
  if (!pool) return aiRows.slice();
  try {
    const rows = await db.readMeta(pool, "irx:aiuse:");
    const out = [];
    rows.forEach(function (row) {
      try {
        const one = JSON.parse(row.value);
        if (one && one.id) out.push(one);
      } catch (err) { /* a value this file did not write is left alone */ }
    });
    out.sort(function (left, right) { return Number(right.at || 0) - Number(left.at || 0); });
    aiRows = out.slice(0, 500);
    return aiRows;
  } catch (err) {
    console.error("[irx] the AI usage could not be read:", err.message);
    return aiRows.slice();
  }
}

async function aiPolicyRead(input) {
  const body = input && typeof input === "object" ? input : {};
  return policy.read(body.who || {});
}

/* ---- the Owner Decision Register: the current owner-approved policies, their
   version history and account grants. Only the owner changes it; a grant is
   account-specific and topic-limited. A read is written in the audit trail so
   access to the register is visible, and the module never returns confidential
   management or personal data. ---- */
async function odrRead(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  const listed = await odr.read(body, who);
  if (listed && listed.ok) {
    try {
      await recordEvent({ action: "odr.read", recordTable: "odr",
        recordId: String(body.topic || "all").slice(0, 80), source: "odr",
        actor: String(who.id || who.role || "anonymous").slice(0, 80),
        role: String(who.role || "none").slice(0, 40), result: "ok",
        note: listed.full ? "full register" : "granted topics: " + listed.access.topics.join(",") });
    } catch (err) { /* the trail never blocks a permitted read */ }
  }
  return listed;
}

async function barterList(input) {
  const body = input && typeof input === "object" ? input : {};
  return barter.list(body, body.who || {});
}
async function barterCreate(input) {
  const body = input && typeof input === "object" ? input : {};
  const made = await barter.create(body, body.who || {});
  if (!pool && made.ok && Array.isArray(made.audit)) remember_audit(made.audit);
  return made;
}
async function barterAction(input) {
  const body = input && typeof input === "object" ? input : {};
  const made = await barter.action(body, body.who || {},
    { requests: Array.isArray((doc || {}).requests) ? doc.requests : [] });
  if (!pool && made.ok && Array.isArray(made.audit)) remember_audit(made.audit);
  return made;
}
function assistantAnalyze(input) {
  return assistant.analyze(input);
}

async function odrAct(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  const action = String(body.action || "set").toLowerCase();
  let made;
  if (action === "set" || action === "change") made = await odr.set(body, who);
  else if (action === "grant") made = await odr.grant(body, who);
  else if (action === "revoke") made = await odr.revoke(body, who);
  else return { ok: false, status: 400, error: "action must be set, grant or revoke" };
  if (!pool && made && made.ok && Array.isArray(made.audit)) remember_audit(made.audit);
  return made;
}

async function aiPolicySet(input) {
  const body = input && typeof input === "object" ? input : {};
  return policy.set(body, body.who || {});
}

async function aiPolicyCheck(input) {
  const body = input && typeof input === "object" ? input : {};
  return Object.assign({ ok: true }, await policy.decide(body.stage));
}

async function aiBudget(input) {
  const body = input && typeof input === "object" ? input : {};
  const rows = await aiRead();
  const budgetMicros = aiBudgetMicros();
  const at = Number(body.at) || Date.now();
  const verdict = usage.allowed(rows, { budgetMicros: budgetMicros, at: at,
    estimateMicros: Number(body.estimateMicros) || 0,
    periodMs: Number(body.periodMs) || usage.DAY });
  return Object.assign({}, verdict, { budgetMicros: budgetMicros,
    storage: mode, at: at });
}

async function aiRecord(input) {
  const body = input && typeof input === "object" ? input : {};
  const result = body.result && typeof body.result === "object" ? body.result : {};
  const at = Date.now();
  const made = usage.row({ model: result.model, task: body.task || "assistant",
    actor: body.actor || "owner",
    tokens: (Number(result.tokensIn) || 0) + (Number(result.tokensOut) || 0),
    usdMicros: Math.round((Number(result.usd) || 0) * 1000000),
    note: String(result.provider || "") }, at);
  if (!made.ok) return made;
  aiRows.unshift(made.row);
  aiRows = aiRows.slice(0, 500);
  if (pool) {
    try {
      await db.writeMetaAudited(pool, "irx:aiuse:" + made.row.id, JSON.stringify(made.row),
        [{ action: "ai.call", recordTable: "ai_usage", recordId: made.row.id,
          actor: made.row.actor, role: "owner",
          after: { model: made.row.model, tokens: made.row.tokens,
            usdMicros: made.row.usdMicros }, note: made.row.task }]);
    } catch (err) {
      console.error("[irx] the AI usage row could not be saved:", err.message);
    }
  }
  return { ok: true, row: made.row, storage: mode };
}

async function aiUsage() {
  const rows = await aiRead();
  const at = Date.now();
  const budgetMicros = aiBudgetMicros();
  const today = usage.totals(usage.since(rows, at, usage.DAY));
  const verdict = usage.allowed(rows, { budgetMicros: budgetMicros, at: at });
  return { ok: true, storage: mode, budgetMicros: budgetMicros, today: today,
    allowed: Boolean(verdict.ok), why: verdict.ok ? "" : verdict.why,
    rows: rows.slice(0, 100) };
}

/* ---- the collection ledger and the reward it makes payable ----
   The ledger is server/collections.js and the reward is server/rewards.js, the
   owner's policy. This file joins them to the deal and to the registry, and
   keeps nothing of its own: no second total lives here. */

async function collectionRead(input) {
  const body = input && typeof input === "object" ? input : {};
  const dealId = String(body.dealId || "").trim();
  if (!dealId) return { ok: false, error: "name the deal: ?deal=DEAL-…" };
  const record = await collections.load(dealId);
  return { ok: true, dealId: dealId, storage: collections.mode(),
    ledger: collections.view(record),
    approvals: await collections.approvalsOf(dealId) };
}

async function collectionDue(input) {
  return collections.due(input);
}

async function collectionEvent(input) {
  return collections.event(input);
}

/* The reward of a deal's collected money: the income is the ledger's own, and
   every attribution must name a representative this registry holds and that may
   act. Nothing is paid here; the answer says estimated, confirmed or payable. */
async function collectionReward(input) {
  const body = input && typeof input === "object" ? input : {};
  const dealId = String(body.dealId || "").trim();
  if (!dealId) return { ok: false, error: "name the deal: dealId" };
  const record = await collections.load(dealId);
  if (!record) return { ok: false, status: 404, error: "this deal has no collection ledger yet" };
  const income = collections.incomeOf(record, body.eventId);
  if (!income.ok) return { ok: false, error: income.why };
  await reps.load();
  const list = Array.isArray(body.attributions) ? body.attributions : [];
  for (const one of list) {
    const found = reps.find(one && one.repId);
    if (!found) {
      return { ok: false, error: "unknown representative: " + String((one && one.repId) || "") };
    }
    if (["suspended", "inactive"].indexOf(found.status) !== -1) {
      return { ok: false,
        error: "a representative that is " + found.status + " earns no reward" };
    }
  }
  const out = rewards.reward({ income: income.income, attributions: list,
    serviceRateBp: body.serviceRateBp, agreedMinor: body.agreedMinor,
    agreedBp: body.agreedBp, ownerApproved: body.ownerApproved === true,
    seen: Array.isArray(body.seen) ? body.seen : [] });
  return Object.assign({ dealId: dealId, income: income.income.id }, out);
}

/* The owner's approval of a collected income's reward. Every attribution is
   checked against the registry as in the computation; the one record the owner
   writes is server/collections.js (`approveReward`, role `owner` only). No payment
   is recorded here: the approval names the exact numbers the owner approved. */
async function collectionApprove(input) {
  const body = input && typeof input === "object" ? input : {};
  await reps.load();
  const list = Array.isArray(body.attributions) ? body.attributions : [];
  for (const one of list) {
    const found = reps.find(one && one.repId);
    if (!found) {
      return { ok: false, error: "unknown representative: " + String((one && one.repId) || "") };
    }
    if (["suspended", "inactive"].indexOf(found.status) !== -1) {
      return { ok: false,
        error: "a representative that is " + found.status + " earns no reward" };
    }
  }
  const made = await collections.approveReward(body);
  /* A refused introduction (a duplicate or an ownership conflict) is written in
     the Audit trail with the deal it was claimed on and the rule's own words;
     the approval it claims to be was not written. */
  if (made && made.ok !== true && made.duplicate === true) {
    await recordEvent({ action: "reward.conflict", recordTable: "rewards",
      recordId: String((body && body.dealId) || "").trim(), source: "collection",
      result: "conflict", note: String(made.error || "").slice(0, 300) });
  }
  return made;
}

/* ---- the representative's commission payment: what is owed and the real deposit
   that settles it (server/payments.js). A representative reads its own rows and
   receipt; only the owner or a finance role records a payment, after it happened.
   Nothing here pays or transfers money. ---- */

async function repPaymentsList(input) {
  const body = input && typeof input === "object" ? input : {};
  return payments.list({ who: body.who || {}, repId: body.repId, dealId: body.dealId });
}

async function repPaymentRecord(input) {
  return payments.record(input);
}

async function repPaymentReceipt(input) {
  const body = input && typeof input === "object" ? input : {};
  return payments.receipt({ id: body.id, who: body.who || {} });
}

/* ---- meetings: the online room of a case or a deal, its schedule in each
   participant's time zone, the invitations and the free translation substitute
   (server/meetings.js). No private contact detail is kept in a meeting. ---- */

async function meetingList(input) {
  const body = input && typeof input === "object" ? input : {};
  return body.id ? meetings.read({ id: body.id, who: body.who || {} })
    : meetings.list({ who: body.who || {} });
}

async function meetingCreate(input) {
  const body = input && typeof input === "object" ? input : {};
  /* The cases and the deals go to the module, so a scoped account links a
     meeting to a case or a deal of its own only. */
  return meetings.create(Object.assign({}, body,
    { cases: (doc && doc.requests) || [], deals: (doc && doc.deals) || [] }));
}

async function meetingAct(input) {
  return meetings.act(input);
}

async function meetingPropose(input) {
  return meetings.suggest(input);
}

async function meetingTranslate(input) {
  return meetings.translate(input);
}

/* ---- the negotiation room: one thread per case and per supplier. Every rule
   (the case and its supplier, the two sides, the channel account each message is
   written from, one event per requestId, the scoped read and the close) is in
   server/negotiations.js; this file hands it the caller and the case it names. ---- */
async function negotiationOpen(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  if (!rbac.allows(who.role, "message:write") &&
      !rbac.allows(who.role, "records:all")) {
    return { ok: false, status: 403, permission: "message:write",
      error: "this role may not open a negotiation" };
  }
  return negotiations.open(Object.assign({}, body,
    { cases: (doc && Array.isArray(doc.requests)) ? doc.requests : [] }), who);
}

async function negotiationPost(input) {
  const body = input && typeof input === "object" ? input : {};
  return negotiations.post(body, body.who || {});
}

async function negotiationClose(input) {
  const body = input && typeof input === "object" ? input : {};
  return negotiations.close(body, body.who || {});
}

async function negotiationRead(input) {
  const body = input && typeof input === "object" ? input : {};
  return negotiations.read(body, body.who || {});
}

/* ---- the sanctions register: the owner's own list of a named public source,
   and the reading of a name against it. Every rule (only the owner adds or
   takes off an entry, only the owner, the manager or compliance screens a name,
   the normal form of a name and the size of the list at that moment) is in
   server/sanctions.js; this file only hands it the caller. ---- */
async function sanctionList(input) {
  const body = input && typeof input === "object" ? input : {};
  return sanctions.read(body, body.who || {});
}

async function sanctionAdd(input) {
  const body = input && typeof input === "object" ? input : {};
  return sanctions.add(body, body.who || {});
}

async function sanctionRemove(input) {
  const body = input && typeof input === "object" ? input : {};
  return sanctions.remove(body, body.who || {});
}

async function sanctionScreen(input) {
  const body = input && typeof input === "object" ? input : {};
  return sanctions.screen(body, body.who || {});
}

async function sanctionFlags(input) {
  const body = input && typeof input === "object" ? input : {};
  return sanctions.flagsList(body, body.who || {});
}

async function sanctionClear(input) {
  const body = input && typeof input === "object" ? input : {};
  return sanctions.clearFlag(body, body.who || {});
}

/* The deal's accounting read beside a contract: the collection ledger and the
   invoices of the linked deal, only for a role that may read the cost. A
   supplier or any other role without cost:read gets no accounting summary. */
async function contractAccounting(dealId, who) {
  if (!dealId || !rbac.allows(who && who.role, "cost:read")) return null;
  const ledger = await collections.load(dealId);
  const totals = ledger ? collections.totals(ledger) : null;
  const rows = (await invoices.every()).filter(function (one) {
    return one && one.dealId === dealId;
  });
  let invoiced = 0;
  let paid = 0;
  rows.forEach(function (one) {
    invoiced += Number(one.amount || 0);
    paid += Number(invoices.view(one).paid || 0);
  });
  return { dealId: dealId, collected: Number((totals && totals.collected) || 0),
    invoices: rows.length, invoiced: invoiced, paid: paid };
}

async function withContractAccounting(result, who) {
  if (!result || !result.ok) return result;
  if (result.contract) result.contract.accounting = await contractAccounting(result.contract.dealId, who);
  if (Array.isArray(result.contracts)) {
    for (let i = 0; i < result.contracts.length; i += 1) {
      result.contracts[i].accounting = await contractAccounting(result.contracts[i].dealId, who);
    }
  }
  return result;
}

/* ---- the contract room: one commercial paper of one case and one supplier,
   made from the case, versioned and accepted by both sides. Every rule (the
   case, the supplier still on it, the deal of the case, the frozen digest of a
   final version, both-side acceptance and the archive) is in
   server/contracts.js; this file hands it the caller, the cases and the deals,
   and adds the deal's accounting for a role that may read the cost. ---- */
async function contractList(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  return withContractAccounting(await contracts.read(body, who), who);
}

async function contractCreate(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  return withContractAccounting(await contracts.create(Object.assign({}, body,
    { cases: (doc && Array.isArray(doc.requests)) ? doc.requests : [],
      deals: (doc && Array.isArray(doc.deals)) ? doc.deals : [] }), who), who);
}

async function contractEdit(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  return withContractAccounting(await contracts.edit(Object.assign({}, body,
    { deals: (doc && Array.isArray(doc.deals)) ? doc.deals : [] }), who), who);
}

async function contractFinalize(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  return withContractAccounting(await contracts.finalize(body, who), who);
}

async function contractRevise(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  return withContractAccounting(await contracts.revise(body, who), who);
}

async function contractAccept(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  return withContractAccounting(await contracts.accept(body, who), who);
}

async function contractArchive(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  return withContractAccounting(await contracts.archive(body, who), who);
}

/* An obligation of an agreed contract is marked done by its side or waived by
   the owner or the manager: the frozen snapshot, its digest and the signatures
   stay as they are. */
async function contractObligation(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  return withContractAccounting(await contracts.obligation(body, who), who);
}

/* A version held for the owner is released or rejected by the owner, the
   manager or compliance: the frozen snapshot and its digest stay as they are. */
async function contractReview(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  return withContractAccounting(await contracts.review(body, who), who);
}

/* A negotiation message held for the owner is released or rejected by the
   owner or the manager: the message stays in the thread with its words. */
async function negotiationReview(input) {
  const body = input && typeof input === "object" ? input : {};
  return negotiations.review(body, body.who || {});
}

/* ---- disclosure control: a few allow-listed fields of a case or a company
   released to one named recipient, held when their words carry a way to reach
   someone round IRX. Every rule is server/disclosure.js. ---- */
async function disclosureMark(input) {
  const body = input && typeof input === "object" ? input : {};
  return noteModuleAudit(await disclosure.mark(body, body.who || {}));
}

async function disclosureRelease(input) {
  const body = input && typeof input === "object" ? input : {};
  return noteModuleAudit(await disclosure.release(body, body.who || {}));
}

async function disclosureRead(input) {
  const body = input && typeof input === "object" ? input : {};
  return disclosure.read(body, body.who || {});
}

/* ---- explicit contact release: one company's contact details released by the
   owner or the manager to one named recipient. It is not produced by a match,
   a registration or an invitation, and a recipient reads only its own release. */
async function contactReleaseMark(input) {
  const body = input && typeof input === "object" ? input : {};
  const made = await disclosure.contactMark(body, body.who || {});
  return noteModuleAudit(made);
}

async function contactReleaseRead(input) {
  const body = input && typeof input === "object" ? input : {};
  return disclosure.contactRead(body, body.who || {});
}

/* ---- the one disclosure ladder as a written policy (server/reveal.js): the
   levels and what each allows, the steps of a case with the rung each proves,
   every kind of subject with the fields it adds at each rung, and the coverage
   of the bypass scan and its one queue. Nothing is stored: the rule is read, and
   a role without `state:read` reads none of it. ---- */
async function disclosurePolicyRead(input) {
  const body = input && typeof input === "object" ? input : {};
  if (!rbac.allows((body.who || {}).role, "state:read")) {
    return { ok: false, status: 403, permission: "state:read",
      error: "this role may not read the disclosure policy" };
  }
  return Object.assign(reveal.policy(), { storage: mode });
}

/* ---- the product listings and My Lists: a supplier's listing with its trade
   path, its stats and its display rank, and a customer's own saved lists. Every
   rule (the draft → published → archived flow, who may change a listing, the
   public allow-list, one view per account per day, the rank, whose saved list
   it is) is in server/listings.js; this file only hands it the caller. ---- */
async function listingRead(input) {
  const body = input && typeof input === "object" ? input : {};
  return listings.read(body, body.who || {});
}

async function listingAct(input) {
  const body = input && typeof input === "object" ? input : {};
  const made = await listings.act(body, body.who || {});
  /* On PostgreSQL the module writes its audit line in the same transaction as
     the record; in the process-only copy the same line goes onto the one trail
     the owner's audit page reads, so a listing's line is not missing there. */
  if (!pool && made && made.ok && Array.isArray(made.audit) && made.audit.length) {
    remember_audit(made.audit);
  }
  return made;
}

async function myListRead(input) {
  const body = input && typeof input === "object" ? input : {};
  return listings.readLists(body, body.who || {});
}

/* ---- the periodic finance summary: a reading of the ledgers, the invoices
   and the commission payments for one period, by currency. ---- */
async function financeSummary(input) {
  const body = input && typeof input === "object" ? input : {};
  return finance.summary(body, body.who || {});
}

/* ---- the company's operating costs and the profit statement over them ----
   The register is server/expenses.js and the statement is server/pnl.js; both
   read the records the other modules already keep, and nothing is copied here. */
async function expenseList(input) {
  const body = input && typeof input === "object" ? input : {};
  return expenses.list(body, body.who || {});
}

async function expenseRecord(input) {
  const body = input && typeof input === "object" ? input : {};
  return expenses.record(body, body.who || {});
}

async function expenseApprove(input) {
  const body = input && typeof input === "object" ? input : {};
  return expenses.approve(body, body.who || {});
}

async function expenseReject(input) {
  const body = input && typeof input === "object" ? input : {};
  return expenses.reject(body, body.who || {});
}

async function pnlRead(input) {
  const body = input && typeof input === "object" ? input : {};
  return pnl.statement(body, body.who || {});
}

async function liabilitiesRead(input) {
  const body = input && typeof input === "object" ? input : {};
  if (!rbac.allows((body.who || {}).role, "cost:read")) {
    return { ok: false, status: 403, permission: "cost:read",
      error: "this role may not read the money the company owes and is owed" };
  }
  return Object.assign({ ok: true, storage: expenses.mode() }, await pnl.liabilities());
}

/* ---- the brokerage boundary: the position, the data contract of its fields and
   the one check a write goes through (server/broker.js). Nothing is stored and
   nothing is changed here: the rule is read, and a payload is answered. ---- */
async function brokerView(input) {
  const body = input && typeof input === "object" ? input : {};
  if (!rbac.allows((body.who || {}).role, "state:read")) {
    return { ok: false, status: 403, permission: "state:read",
      error: "this role may not read the model of the platform" };
  }
  return Object.assign(broker.view(), { storage: mode });
}

async function brokerCheck(input) {
  const body = input && typeof input === "object" ? input : {};
  if (!rbac.allows((body.who || {}).role, "state:read")) {
    return { ok: false, status: 403, permission: "state:read",
      error: "this role may not ask the brokerage boundary" };
  }
  const record = body.record && typeof body.record === "object" ? body.record : body;
  const out = broker.check(record);
  return Object.assign({ storage: mode }, out);
}

/* ---- the market registry (server/markets.js): one record per country and
   trade path, added and turned on or off by the owner without a code change,
   with the settings of each market — its currency, language and appearance.
   Any signed-in account reads the list; only the owner writes. ---- */
async function marketsList(input) {
  const body = input && typeof input === "object" ? input : {};
  return markets.list(body, body.who || {});
}

async function marketsSave(input) {
  const body = input && typeof input === "object" ? input : {};
  return markets.save(body, body.who || {});
}

async function marketsRemove(input) {
  const body = input && typeof input === "object" ? input : {};
  return markets.remove(body, body.who || {});
}

/* ---- the country restrictions (server/restrictions.js): one record per country
   the owner restricted, with its reason and optional trade paths. Only the owner
   adds or takes one off; any signed-in account reads the list. `restrictionScreen`
   is the one gate the case, offer and party writes ask, and a refusal is written
   in the Audit trail before anything is stored. ---- */
async function restrictionList(input) {
  const body = input && typeof input === "object" ? input : {};
  return restrictions.list(body, body.who || {});
}

async function restrictionAdd(input) {
  const body = input && typeof input === "object" ? input : {};
  return restrictions.add(body, body.who || {});
}

async function restrictionRemove(input) {
  const body = input && typeof input === "object" ? input : {};
  return restrictions.remove(body, body.who || {});
}

async function restrictionScreen(input) {
  const body = input && typeof input === "object" ? input : {};
  const out = await restrictions.screen({ country: body.country, path: body.path });
  if (!out.blocked) return out;
  const cut = function (value, max) {
    return String(value === null || value === undefined ? "" : value).trim().slice(0, max);
  };
  try {
    await recordEvent({ action: "restriction.block",
      actor: cut(body.actor, 80) || "owner",
      role: cut(body.role, 40) || "owner", result: "refused",
      recordTable: cut(body.table, 40) || "requests",
      recordId: cut(body.recordId, 120), source: "restriction",
      note: "country " + out.country + " is restricted (rule country-restricted)" });
  } catch (err) { /* the trail never blocks the refusal itself */ }
  return out;
}

/* ---- the pilot readiness reading: one answer about this process and its
   database from the facts the server already holds; no secret, no host and
   no record is in it. ---- */
async function readinessRead(input) {
  const body = input && typeof input === "object" ? input : {};
  return readiness.read(body);
}

/* ---- the market data store: price records and the review of a CSV import,
   held for the owner's approval before anything is recorded. Every rule is in
   server/marketstore.js and the price record's own rules in server/market.js. ---- */
async function marketList(input) {
  const body = input && typeof input === "object" ? input : {};
  return marketstore.list(body, body.who || {});
}

async function marketImport(input) {
  const body = input && typeof input === "object" ? input : {};
  return marketstore.propose(body, body.who || {});
}

async function marketApprove(input) {
  const body = input && typeof input === "object" ? input : {};
  return marketstore.approve(body, body.who || {});
}

async function marketReject(input) {
  const body = input && typeof input === "object" ? input : {};
  return marketstore.reject(body, body.who || {});
}

/* ---- the buyers and the suppliers: one company each, its verification and the
   verification of each of its products apart. The registry is server/parties.js
   and this file only hands it the caller's role, so a page never decides who may
   see the private contact details. ---- */

async function partyList(input) {
  const body = input && typeof input === "object" ? input : {};
  /* The kind and the four taxonomy keys narrow the list inside the registry,
     after the account's own scope: a filter never widens what is read. */
  return parties.list(body.who || body, doc || {}, body);
}

/* The aggregate demand: the cases of the whole document counted by country,
   product and trade path. The answer names no buyer, no owner and no case id,
   so it is read from the document as it is and never from one account's rows
   only — a case is one demand wherever it came from. */
async function demandRead(input) {
  const body = input && typeof input === "object" ? input : {};
  const snap = snapshot();
  const out = demand.report(snap && snap.data, body);
  if (!out.ok) return out;
  return Object.assign({ storage: (snap && snap.storage) || mode }, out);
}

/* ---- the anonymous analytics: the published listings' views and inquiries,
   the cases and the markets they fall in, grouped by country, product and trade
   path with no identity (server/analytics.js). The numbers are read from the
   records themselves: the published catalogue (server/listings.js) and the
   cases of the document, and the owner's markets (server/markets.js). ---- */
async function analyticsRead(input) {
  const body = input && typeof input === "object" ? input : {};
  const snap = snapshot();
  const listingRows = await listings.everyListing();
  const marketRows = await markets.every();
  const out = analytics.report({
    listings: listingRows,
    requests: (snap && snap.data && Array.isArray(snap.data.requests))
      ? snap.data.requests : [],
    markets: marketRows,
    country: body.country, product: body.product, path: body.path
  });
  if (!out.ok) return out;
  return Object.assign({ storage: (snap && snap.storage) || mode }, out);
}

async function partyCheck(input) {
  const body = input && typeof input === "object" ? input : {};
  return parties.check(body, body.who || {});
}

async function partyCreate(input) {
  const body = input && typeof input === "object" ? input : {};
  const made = await parties.create(body, body.who || {});
  /* A company that matches a held sanction flag is carried with the hold on its
     record; nothing is blocked automatically and the owner clears it by name. */
  if (made && made.ok && made.party && made.party.id) {
    const flagged = await sanctions.flagOf("party", made.party.id);
    if (flagged && flagged.held) {
      made.party.sanctionHold = true;
      made.party.sanctionFlag = flagged.id;
    }
  }
  return made;
}

async function partyMove(input) {
  const body = input && typeof input === "object" ? input : {};
  return parties.move(Object.assign({}, body, { requests: (doc && doc.requests) || [],
    deals: (doc && doc.deals) || [] }), body.who || {});
}

async function partyProduct(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  const made = await parties.product(Object.assign({}, body, { requests: (doc && doc.requests) || [],
    deals: (doc && doc.deals) || [] }), who);
  if (!made || !made.ok) return made;
  const registry = await syncPartyProduct(String(body.id || ""), String(body.product || ""),
    String(body.status || "pending"), body, who);
  return Object.assign({}, made, { productRegistry: registry ? redactedProductRegistry([{
    ok: registry.ok === true, matched: Boolean(registry.matched),
    probable: Boolean(registry.probable),
    productId: registry.product ? registry.product.id : "",
    reviewId: registry.review ? registry.review.id : ""
  }], who)[0] : null });
}

async function partyLink(input) {
  const body = input && typeof input === "object" ? input : {};
  /* The cases and the deals go to the module, so a scoped account links a case
     or a deal of its own only; the document's rows win over any the caller sent. */
  const made = await parties.link(Object.assign({}, body,
    { requests: (doc && doc.requests) || [], deals: (doc && doc.deals) || [] }),
    body.who || {});
  if (!made || !made.ok) return made;
  /* A company or case held by a sanction flag is named on the answer, so the
     link never looks clear of the hold; nothing is blocked automatically. */
  const flagged = body.id ? await sanctions.flagOf("party", body.id) : null;
  if (flagged && flagged.held && made.party) {
    made.party = Object.assign({}, made.party, { sanctionHold: true, sanctionFlag: flagged.id });
  }
  const requestId = String(body.requestId || "").trim();
  if (requestId) {
    const requestFlag = await sanctions.flagOf("request", requestId);
    if (requestFlag && requestFlag.held) {
      made.requestHold = { id: requestFlag.id, kind: "request", subjectId: requestId };
    }
  }
  return made;
}

/* ---- the service-provider registry (server/providers.js): a forwarder, a
   broker or an inspector registered once and named by its id on a service
   request. The kinds it may offer are the one list of server/services.js. ---- */
async function providerList(input) {
  const body = input && typeof input === "object" ? input : {};
  /* The category, the country and the transport mode narrow the registry;
     the kinds it may offer are still the one list of server/services.js. */
  return providers.list(body.who || {}, body, services.KINDS);
}

/* The public profile of the service providers: the allow-list projection of
   server/providers.js, read without a session and never a contact. */
async function providerPublic(input) {
  const body = input && typeof input === "object" ? input : {};
  return providers.publicRead(body);
}

async function providerCreate(input) {
  const body = input && typeof input === "object" ? input : {};
  return providers.create(body, body.who || {}, services.KINDS);
}

/* ---- the duplicate check across the entities (server/dedupe.js): the central
   registry and the buyer, supplier and contact lists are read together, and the
   records that say one company are reported with their ids. Nothing is merged
   and no private contact detail is part of the answer. ---- */
async function dedupeList(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  if (!rbac.allows(who.role, "party:read")) {
    return { ok: false, status: 403, permission: "party:read",
      error: "this role may not read the duplicate check" };
  }
  const source = doc || {};
  const records = [];
  const full = scope.everything(who);
  /* A role that reads every row compares the whole registry and the whole
     document; any other account compares only the rows that are its own, never
     another account's rows or names. */
  const partyRows = full ? await parties.every()
    : ((await parties.list(who, source)).parties || []);
  partyRows.forEach(function (one) {
    records.push(Object.assign({}, one, { entity: "party" }));
  });
  [["buyers", "buyer"], ["suppliers", "supplier"], ["contacts", "contact"]]
    .forEach(function (pair) {
      const rows = Array.isArray(source[pair[0]]) ? source[pair[0]] : [];
      let mineRows = rows;
      if (!full) {
        const seen = scope.visible(who, pair[0], rows);
        mineRows = seen.ok ? seen.rows : [];
      }
      mineRows.forEach(function (one) {
        if (one && typeof one === "object") {
          records.push(Object.assign({}, one, { entity: pair[1] }));
        }
      });
    });
  const groups = dedupe.find(records);
  return { ok: true, storage: mode, groups: groups,
    note: "the records that say one company: nothing is merged" };
}

/* ---- company 360: one company's cases, deals, contacts and messages read
   together by its id, scoped to the caller: a role that reads every row reads
   every related record, and a scoped account reads only the rows that are its
   own (the rows another account made are not this caller's to read). The join
   is read-only; nothing here is changed or merged. ---- */
async function companyView(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  if (!rbac.allows(who.role, "party:read")) {
    return { ok: false, status: 403, permission: "party:read",
      error: "this role may not read a company" };
  }
  const id = String(body.id || "").trim();
  if (!id) return { ok: false, status: 400, error: "name the company: ?id=…" };
  const party = await parties.find(id);
  const fullView = scope.everything(who);
  if (!party) {
    if (!fullView) {
      return { ok: false, status: 403, permission: "records:own",
        error: "this company belongs to another account" };
    }
    return { ok: false, status: 404, error: "unknown company: " + id };
  }
  const registry = require("./registry.js");
  const companyKey = registry.normalName(party.company);
  const source = doc || {};
  const allRequests = Array.isArray(source.requests) ? source.requests : [];
  const allDeals = Array.isArray(source.deals) ? source.deals : [];
  const allContacts = Array.isArray(source.contacts) ? source.contacts : [];
  const allMessages = Array.isArray(source.messages) ? source.messages : [];
  const linkedRequests = new Set(Array.isArray(party.requests) ? party.requests : []);
  const buyerIds = new Set((Array.isArray(source.buyers) ? source.buyers : []).filter(function (one) {
    return one && companyKey && registry.normalName(one.company) === companyKey;
  }).map(function (one) { return one.id; }));
  const requests = allRequests.filter(function (row) {
    if (!row) return false;
    if (linkedRequests.has(row.id)) return true;
    if (row.partyId && row.partyId === party.id) return true;
    if (row.buyerId && buyerIds.has(row.buyerId)) return true;
    return Boolean(companyKey) && registry.normalName(row.buyer) === companyKey;
  });
  const requestIds = new Set(requests.map(function (one) { return one.id; }));
  const linkedDeals = new Set(Array.isArray(party.deals) ? party.deals : []);
  const deals = allDeals.filter(function (row) {
    if (!row) return false;
    if (linkedDeals.has(row.id)) return true;
    if (row.requestId && requestIds.has(row.requestId)) return true;
    return Boolean(companyKey) && registry.normalName(row.buyerCompany) === companyKey;
  });
  const contactName = String((party.contact && party.contact.name) || "").trim();
  const contacts = allContacts.filter(function (row) {
    if (!row) return false;
    const nameKey = registry.normalName(row.name);
    if (companyKey && nameKey === companyKey) return true;
    if (contactName && nameKey === registry.normalName(contactName)) return true;
    return Boolean(companyKey && row.company && registry.normalName(row.company) === companyKey);
  });
  const messages = allMessages.filter(function (row) {
    if (!row) return false;
    return Boolean(companyKey) && registry.normalName(row.buyer) === companyKey;
  });
  const out = { ok: true, storage: mode, company: parties.view(party, who),
    requests: [], deals: [], contacts: [], messages: [], withheld: [],
    note: "a reading of the records: nothing is changed" };
  [["requests", requests], ["deals", deals], ["contacts", contacts],
    ["messages", messages]].forEach(function (pair) {
    const visible = scope.visible(who, pair[0], pair[1]);
    if (!visible.ok) {
      out.withheld.push({ list: pair[0], why: visible.error });
      return;
    }
    out[pair[0]] = visible.rows;
  });
  /* A scoped account reaches a company only when it is linked to it (the
     registry's own rule) or when its own visible case or deal is the relationship
     to that company. A direct id never opens another party's identity file. */
  if (!scope.everything(who)) {
    const linked = parties.sees(party, who, source);
    const ownRelation = (out.requests || []).length > 0 || (out.deals || []).length > 0;
    if (!linked && !ownRelation) {
      return { ok: false, status: 403, permission: "records:own",
        error: "this company belongs to another account" };
    }
  }
  return out;
}

/* ---- the Document Center: a private file attached to a deal or a party. Every
   rule (the allow-list, the size cap, the version chain, the verifiers) is in
   server/documents.js; this file only hands the caller's role to it. ---- */

async function documentList(input) {
  const body = input && typeof input === "object" ? input : {};
  return documents.list(body);
}

async function documentCreate(input) {
  const body = input && typeof input === "object" ? input : {};
  return documents.create(body);
}

async function documentVerify(input) {
  const body = input && typeof input === "object" ? input : {};
  return documents.verify(body);
}

async function documentFile(input) {
  const body = input && typeof input === "object" ? input : {};
  return documents.file(body);
}

/* ---- the held evidence of the bypass scan: one queue over the five families
   that can be held for review (server/evidence.js), with its list and its
   filter, and the release or the rejection of one held record through the
   module that owns it. Only the owner, the manager and compliance read the
   queue and decide (`held:read`); a rejection needs its reason, and the
   decision is written in the Audit trail by the module's own review (or by the
   action for a message of the document). ---- */

async function heldList(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  if (!rbac.allows(who && who.role, "held:read")) {
    return { ok: false, status: 403, permission: "held:read",
      error: "only the owner, the manager or compliance reads the held evidence" };
  }
  const all = evidence.collect({
    messages: (doc && Array.isArray(doc.messages)) ? doc.messages : [],
    negotiations: await negotiations.every(),
    contracts: await contracts.every(),
    documents: await documents.every(),
    disclosures: await disclosure.every()
  });
  const rows = evidence.filter(all, { kind: body.kind, flag: body.flag });
  return Object.assign({ ok: true, storage: mode, kinds: evidence.KINDS.slice(),
    flags: evidence.FLAGS.slice(), items: rows }, evidence.summary(rows));
}

async function heldReview(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  if (!rbac.allows(who && who.role, "held:read")) {
    return { ok: false, status: 403, permission: "held:read",
      error: "only the owner, the manager or compliance reviews the held evidence" };
  }
  const kind = String(body.kind || "").trim().toLowerCase();
  if (evidence.KINDS.indexOf(kind) === -1) {
    return { ok: false, status: 400,
      error: "the kind is one of: " + evidence.KINDS.join(", ") };
  }
  const decision = String(body.decision || "").trim().toLowerCase() || "release";
  if (decision !== "release" && decision !== "reject") {
    return { ok: false, status: 400, error: "the decision is release or reject" };
  }
  const reason = String(body.reason || body.why || "").trim().slice(0, 300);
  if (decision === "reject" && !reason) {
    return { ok: false, status: 400, error: "rejecting held evidence needs its reason" };
  }
  const id = String(body.id || "").trim();
  if (!id) return { ok: false, status: 400, error: "name the held record: id" };
  const actor = { id: who.id || "", role: who.role || "" };
  if (kind === "messages") {
    const made = await act({ type: "message-review", id: id, decision: decision,
      reason: reason, person: actor });
    if (!made.ok) return made;
    return { ok: true, kind: kind, id: id, decision: decision,
      answer: made.answer || null, storage: mode };
  }
  if (kind === "negotiations") {
    let recordId = String(body.recordId || "").trim();
    if (!recordId) {
      const all = await negotiations.every();
      const found = all.filter(function (one) {
        return one && (one.events || []).some(function (event) {
          return event && event.id === id;
        });
      })[0];
      recordId = found ? found.id : "";
    }
    return Object.assign({}, await negotiationReview({ id: recordId, eventId: id,
      decision: decision, reason: reason, who: actor }), { kind: kind });
  }
  if (kind === "contracts") {
    return Object.assign({}, await contractReview({ id: id, decision: decision,
      reason: reason, who: actor }), { kind: kind });
  }
  if (kind === "documents") {
    return Object.assign({}, await documentReview({ id: id, decision: decision,
      reason: reason, who: actor }), { kind: kind });
  }
  return Object.assign({}, await disclosureRelease({ id: id, decision: decision,
    reason: reason, who: actor }), { kind: kind });
}

async function documentReview(input) {
  const body = input && typeof input === "object" ? input : {};
  return documents.review(body);
}

/* A live process with no database accepts no change: a change kept in this
   process only is lost on the next restart, and the page that made it would have
   been told it succeeded. The refusal is 503, names the reason, and leaves the
   document as it was. A production process without a database no longer starts
   (see init), so this guard stays as a defence for a process that holds no pool.
   A preview with no database of its own is the one place a memory copy is
   written, and it never touches the live database. */
function storageRefusal() {
  if (!environment().production || pool) return null;
  return { ok: false, status: 503, storage: true,
    error: "IRX_ENV is production and there is no database: no change is accepted, " +
      "because nothing written here would survive a restart" };
}

function guarded(fn) {
  return async function () {
    const refusal = storageRefusal();
    if (refusal) return refusal;
    return fn.apply(null, arguments);
  };
}

/* A change judged by the stage table (server/stage.js) before its module runs:
   a role that may not act at the record's stage is 403, a record in a stage
   that does not take the change is 400. The refusal is written in the same
   trail as the changes (access.denied, source "stage"), so an attempt to act
   on a record at a stage the role may not act on is visible instead of silent. */
function stageGate(family, action, fn) {
  return async function (input) {
    const body = input && typeof input === "object" ? input : {};
    const who = body.who || {};
    const gate = await stage.check(family, action, body);
    if (!gate.ok) {
      try {
        await recordEvent({ action: "access.denied",
          actor: who.id || who.role || "anonymous", role: who.role || "none",
          result: "refused", recordTable: family, recordId: String(body.id || ""),
          source: "stage",
          note: action + " " + family + " in stage " + (gate.stage || "") + ": " + gate.error });
      } catch (err) { /* the trail never blocks the refusal itself */ }
      return gate;
    }
    return fn.apply(null, arguments);
  };
}

module.exports = {
  init: init,
  environment: environment,
  targetUrl: databaseUrl,
  mode: function () { return mode; },
  act: guarded(act),
  intake: guarded(intake),
  requestOpen: guarded(requestOpen),
  requestEdit: guarded(requestEdit),
  supplierFile: supplierFile,
  supplierFileAnswer: guarded(supplierFileAnswer),
  providerList: providerList,
  providerPublic: providerPublic,
  providerCreate: guarded(providerCreate),
  dedupeList: dedupeList,
  companyView: companyView,
  registerSupplier: guarded(registerSupplier),
  send: guarded(send),
  incoming: guarded(incoming),
  reset: reset,
  snapshot: snapshot,
  dataStatus: dataBankStatus,
  auditTrail: auditTrail,
  recordEvent: recordEvent,
  outboxState: outboxState,
  outboxDueAt: outboxDueAt,
  outboxMarked: guarded(outboxMarked),
  accountList: accountList,
  seedOwner: seedOwner,
  accountFind: accountFind,
  accountInvite: guarded(accountInvite),
  accountAccept: guarded(accountAccept),
  accountSignin: accountSignin,
  accountRole: guarded(accountRole),
  accountActive: guarded(accountActive),
  accountRemove: guarded(accountRemove),
  accountPassword: guarded(accountPassword),
  accountMfaStart: guarded(accountMfaStart),
  accountMfaConfirm: guarded(accountMfaConfirm),
  accountProfileUpdate: guarded(accountProfileUpdate),
  memberDirectory: memberDirectory,
  memberProfileRead: memberProfileRead,
  memberProfileUpdate: guarded(memberProfileUpdate),
  partyProfile: guarded(partyProfile),
  conversationList: conversationList,
  conversationCreate: guarded(conversationCreate),
  conversationAction: guarded(conversationAction),
  templateList: templateList,
  templateSave: guarded(templateSave),
  templateRender: templateRender,
  channelStatus: function () { return commcenter.channelStatus(); },
  sessionList: sessionList,
  sessionLive: sessionLive,
  costRead: costRead,
  costOpen: guarded(costOpen),
  costLine: guarded(costLine),
  costVerify: guarded(costVerify),
  costMove: guarded(costMove),
  costCommission: guarded(costCommission),
  costFinal: guarded(costFinal),
  costScenario: costScenario,
  rateList: rateList,
  rateAdd: guarded(rateAdd),
  rateExpire: guarded(rateExpire),
  repList: repList,
  repAll: repAll,
  repAware: repAware,
  repDashboardRead: repDashboardRead,
  repCreate: guarded(repCreate),
  repMove: guarded(repMove),
  repAssign: guarded(repAssign),
  repUnassign: guarded(repUnassign),
  repCommission: guarded(repCommission),
  repPerformance: repPerformance,
  repStatusRead: repStatusRead,
  repMarketingList: repMarketingList,
  repMarketingCreate: guarded(repMarketingCreate),
  repMarketingCost: guarded(repMarketingCost),
  repMarketingInvite: guarded(repMarketingInvite),
  repMarketingPublic: repMarketingPublic,
  bannerList: bannerList,
  bannerCreate: guarded(bannerCreate),
  bannerRemove: guarded(bannerRemove),
  bannerPublicRead: bannerPublicRead,
  serviceList: serviceList,
  serviceCreate: guarded(serviceCreate),
  serviceStep: guarded(serviceStep),
  serviceCompare: serviceCompare,
  costFromService: guarded(costFromService),
  collectionRead: collectionRead,
  collectionDue: guarded(collectionDue),
  collectionEvent: guarded(collectionEvent),
  collectionReward: collectionReward,
  collectionApprove: guarded(collectionApprove),
  repPaymentsList: repPaymentsList,
  repPaymentRecord: guarded(repPaymentRecord),
  repPaymentReceipt: repPaymentReceipt,
  meetingList: meetingList,
  meetingCreate: guarded(meetingCreate),
  meetingAct: guarded(meetingAct),
  meetingPropose: meetingPropose,
  meetingTranslate: meetingTranslate,
  negotiationOpen: guarded(negotiationOpen),
  negotiationPost: guarded(negotiationPost),
  negotiationClose: guarded(negotiationClose),
  negotiationReview: guarded(negotiationReview),
  negotiationRead: negotiationRead,
  sanctionList: sanctionList,
  sanctionAdd: guarded(sanctionAdd),
  sanctionRemove: guarded(sanctionRemove),
  sanctionScreen: guarded(sanctionScreen),
  sanctionFlags: sanctionFlags,
  sanctionClear: guarded(sanctionClear),
  contractList: contractList,
  contractCreate: guarded(contractCreate),
  contractEdit: guarded(stageGate("contract", "edit", contractEdit)),
  contractFinalize: guarded(stageGate("contract", "finalize", contractFinalize)),
  contractRevise: guarded(stageGate("contract", "revise", contractRevise)),
  contractAccept: guarded(stageGate("contract", "accept", contractAccept)),
  contractObligation: guarded(stageGate("contract", "obligation", contractObligation)),
  contractArchive: guarded(stageGate("contract", "archive", contractArchive)),
  contractReview: guarded(stageGate("contract", "review", contractReview)),
  disclosureMark: guarded(disclosureMark),
  disclosureRelease: guarded(disclosureRelease),
  disclosureRead: disclosureRead,
  disclosurePolicyRead: disclosurePolicyRead,
  contactReleaseMark: guarded(contactReleaseMark),
  contactReleaseRead: contactReleaseRead,
  productList: productList,
  productAct: guarded(productAct),
  productPublic: productPublic,
  demandIntelRead: demandIntelRead,
  demandIntelAct: guarded(demandIntelAct),
  outreachList: outreachList,
  outreachPrepare: guarded(outreachPrepare),
  outreachSend: guarded(outreachSend),
  outreachRespond: guarded(outreachRespond),
  outreachFollowUp: guarded(outreachFollowUp),
  outreachEscalate: guarded(outreachEscalate),
  outreachRegistration: guarded(outreachRegistration),
  outreachConfirm: guarded(outreachConfirm),
  outreachClose: guarded(outreachClose),
  outreachFaqAdd: guarded(outreachFaqAdd),
  outreachFaqList: outreachFaqList,
  referralList: referralList,
  referralCreate: guarded(referralCreate),
  referralEligible: guarded(referralEligible),
  referralReceive: guarded(referralReceive),
  referralCancel: guarded(referralCancel),
  opportunityRead: opportunityRead,
  listingRead: listingRead,
  listingAct: guarded(listingAct),
  myListRead: myListRead,
  financeSummary: financeSummary,
  expenseList: expenseList,
  expenseRecord: guarded(expenseRecord),
  expenseApprove: guarded(expenseApprove),
  expenseReject: guarded(expenseReject),
  pnlRead: pnlRead,
  liabilitiesRead: liabilitiesRead,
  brokerView: brokerView,
  brokerCheck: brokerCheck,
  readinessRead: readinessRead,
  marketsList: marketsList,
  marketsSave: guarded(marketsSave),
  marketsRemove: guarded(marketsRemove),
  restrictionList: restrictionList,
  restrictionAdd: guarded(restrictionAdd),
  restrictionRemove: guarded(restrictionRemove),
  restrictionScreen: restrictionScreen,
  marketList: marketList,
  marketImport: guarded(marketImport),
  marketApprove: guarded(marketApprove),
  marketReject: guarded(marketReject),
  partyList: partyList,
  demandRead: demandRead,
  analyticsRead: analyticsRead,
  partyCheck: partyCheck,
  partyCreate: guarded(partyCreate),
  partyMove: guarded(partyMove),
  partyProduct: guarded(partyProduct),
  partyLink: guarded(partyLink),
  documentList: documentList,
  documentCreate: guarded(documentCreate),
  documentVerify: guarded(stageGate("document", "verify", documentVerify)),
  documentFile: documentFile,
  heldList: heldList,
  heldReview: guarded(heldReview),
  matchRequest: matchRequest,
  discoveryRead: discoveryRead,
  discoverySaveList: discoverySaveList,
  discoverySaveCreate: guarded(discoverySaveCreate),
  discoverySaveRemove: guarded(discoverySaveRemove),
  discoveryReportRead: discoveryReportRead,
  repGapAlertsRead: repGapAlertsRead,
  repGapAlertsRun: guarded(repGapAlertsRun),
  watchList: watchList,
  watchAdd: guarded(watchAdd),
  watchRemove: guarded(watchRemove),
  watchClear: guarded(watchClear),
  watchReplace: guarded(watchReplace),
  watchNote: guarded(watchNote),
  watchImport: guarded(watchImport),
  watchReading: guarded(watchReading),
  watchArchiveRead: watchArchiveRead,
  watchArchiveRestore: guarded(watchArchiveRestore),
  watchArchiveRestoreAccount: guarded(watchArchiveRestoreAccount),
  watchArchiveRestoreFilter: guarded(watchArchiveRestoreFilter),
  watchSummaryRead: watchSummaryRead,
  watchDigestRead: watchDigestRead,
  watchDigestRun: guarded(watchDigestRun),
  watchDailyRead: watchDailyRead,
  watchDailyRun: guarded(watchDailyRun),
  caseToolOpen: caseToolOpen,
  caseToolRun: guarded(caseToolRun),
  acqList: acqList,
  acqDiscover: guarded(acqDiscover),
  acqMove: guarded(acqMove),
  acqPromote: guarded(acqPromote),
  acqCheck: acqCheck,
  acqValidate: guarded(acqValidate),
  acqCategoryList: acqCategoryList,
  acqCategory: guarded(acqCategory),
  acqScopeList: acqScopeList,
  acqScope: guarded(acqScope),
  acqSourcesList: acqSourcesList,
  acqSourceSave: guarded(acqSourceSave),
  acqSourceState: guarded(acqSourceState),
  acqSourceApprove: guarded(acqSourceApprove),
  acqSourceReport: guarded(acqSourceReport),
  acqRecheck: guarded(acqRecheck),
  acqProbe: guarded(acqProbe),
  acqStale: acqStale,
  acqActivity: guarded(acqActivity),
  acqActivityReview: guarded(acqActivityReview),
  acqReviewDecide: guarded(acqReviewDecide),
  aiBudget: aiBudget,
  aiRecord: aiRecord,
  aiUsage: aiUsage,
  aiPolicyRead: aiPolicyRead,
  aiPolicySet: guarded(aiPolicySet),
  aiPolicyCheck: aiPolicyCheck,
  odrRead: odrRead,
  odrAct: guarded(odrAct),
  barterList: barterList,
  barterCreate: guarded(barterCreate),
  barterAction: guarded(barterAction),
  assistantAnalyze: assistantAnalyze,
  logisticList: logisticList,
  logisticCreate: guarded(logisticCreate),
  logisticEvent: guarded(stageGate("shipment", "event", logisticEvent)),
  ticketList: ticketList,
  ticketCreate: guarded(ticketCreate),
  ticketReply: guarded(stageGate("ticket", "reply", ticketReply)),
  ticketClose: guarded(stageGate("ticket", "close", ticketClose)),
  inboxRead: inboxRead,
  commissionTruth: commissionTruth,
  invoiceList: invoiceList,
  invoiceCreate: guarded(invoiceCreate),
  invoiceIssue: guarded(stageGate("invoice", "issue", invoiceIssue)),
  invoicePay: guarded(stageGate("invoice", "pay", invoicePay)),
  invoiceChequeAdd: guarded(stageGate("invoice", "cheque-add", invoiceChequeAdd)),
  invoiceChequeClear: guarded(stageGate("invoice", "cheque-clear", invoiceChequeClear)),
  invoiceChequeBounce: guarded(stageGate("invoice", "cheque-bounce", invoiceChequeBounce)),
  invoiceVoid: guarded(stageGate("invoice", "void", invoiceVoid)),
  sessionEnd: guarded(sessionEnd),
  sessionRevokeAll: guarded(sessionRevokeAll),
  sessionStart: ownerSessionStart,
  connectWith: connectWith
};
