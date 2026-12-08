/* IRX — the normalized schema and the document <-> tables mapping.
   Every write happens inside one transaction: the tables are rewritten from
   the in-memory document, and the activity log is append-only. */

const { irxSeedState } = require("../irx-data.js");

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

const TABLES = ["units", "buyers", "suppliers", "messages", "rfqs", "deals", "tasks", "alerts", "products", "channels", "trash", "contacts", "suppliers_intake", "seq"];

function pad(index) {
  const n = index + 1;
  return n < 10 ? "0" + n : String(n);
}

async function ensure(pool) {
  for (const statement of SCHEMA) {
    await pool.query(statement);
  }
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

async function write(client, doc, full) {
  if (full) {
    await client.query("delete from activity");
  }

  for (const table of TABLES) {
    await client.query("delete from " + table);
  }

  for (const unit of doc.units || []) {
    await client.query(
      "insert into units (id, fa, en, status, task_fa, task_en, outputs, rate, month_cost, last_minutes) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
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
  }

  for (const buyer of doc.buyers || []) {
    await client.query(
      "insert into buyers (id, company, country_fa, country_en, city, industry_fa, industry_en, product, stage, value, score, verified, last_minutes, email) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)",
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
  }

  for (const supplier of doc.suppliers || []) {
    await client.query(
      "insert into suppliers (id, name, city_fa, city_en, product, level, capacity, moq, score) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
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
  }

  for (const rfq of doc.rfqs || []) {
    await client.query(
      "insert into rfqs (id, product, qty, dest_fa, dest_en, buyer, due_in_days, matched, quotes, stage, source) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)",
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
  }

  for (const deal of doc.deals || []) {
    await client.query(
      "insert into deals (id, product, buyer_company, supplier_name, value, commission, fee, stage) values ($1,$2,$3,$4,$5,$6,$7,$8)",
      [deal.id, deal.product, deal.buyerCompany, deal.supplierName, deal.value || 0, deal.commission || 0, deal.fee || 0, deal.stage]
    );
  }

  for (const task of doc.tasks || []) {
    await client.query(
      "insert into tasks (id, title, owner, due_in_days, status) values ($1,$2,$3,$4,$5)",
      [task.id, task.title, task.owner, task.dueInDays || 0, task.status || "open"]
    );
  }

  for (const alert of doc.alerts || []) {
    await client.query(
      "insert into alerts (id, level, fa, en, ref, age_minutes, done) values ($1,$2,$3,$4,$5,$6,$7)",
      [alert.id, alert.level, alert.fa, alert.en, alert.ref, alert.age || 0, Boolean(alert.done)]
    );
  }

  for (const message of doc.messages || []) {
    await client.query(
      "insert into messages (id, dir, at_ms, fa, en, buyer, read) values ($1,$2,$3,$4,$5,$6,$7)",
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
  }

  /* The address book: each name with its short title, so a message can be
     answered by the name on it from any device. */
  for (const contact of (doc.contacts || []).slice(0, 500)) {
    await client.query(
      "insert into contacts (id, name, title, channel, at_ms) values ($1,$2,$3,$4,$5)",
      [
        contact.id || "C-" + String(contact.name || "").slice(0, 20),
        String(contact.name || "").slice(0, 120),
        String(contact.title || "").slice(0, 160),
        String(contact.channel || "").slice(0, 40),
        Number(contact.at) || 0
      ]
    );
  }

  /* The supplier intake: the two answers a supplier gives, its own private
     details beside them, and the status that decides whether the product may
     appear in the showcase. The whole record is kept in body as well, so a field
     added later is never lost by a column that does not exist yet. */
  for (const item of (doc.intake || []).slice(0, 500)) {
    await client.query(
      "insert into suppliers_intake (id, code, product, country, category, description, status, company, contact, email, phone, at_ms, body) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)",
      [
        String(item.id || "SUP-INT-" + Date.now()),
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
  }

  const productList = doc.products || [];
  for (let p = 0; p < productList.length; p += 1) {
    const product = productList[p];
    await client.query("insert into products (id, fa, en, grp, ord) values ($1,$2,$3,$4,$5)", [
      "p" + pad(p),
      product.fa,
      product.en,
      product.group || null,
      p
    ]);
  }

  const channelList = doc.channels || [];
  for (let c = 0; c < channelList.length; c += 1) {
    const channel = channelList[c];
    await client.query("insert into channels (id, fa, en, spend, leads, deals) values ($1,$2,$3,$4,$5,$6)", [
      "c" + pad(c),
      channel.fa,
      channel.en,
      channel.spend || 0,
      channel.leads || 0,
      channel.deals || 0
    ]);
  }

  for (const kind of Object.keys(doc.seq || {})) {
    await client.query("insert into seq (kind, value) values ($1,$2)", [kind, doc.seq[kind]]);
  }

  /* The basket: each deleted record is kept whole, so it can always be put back
     exactly as it was. */
  for (const item of (doc.trash || []).slice(0, 120)) {
    await client.query("insert into trash (id, kind, at_ms, body) values ($1,$2,$3,$4)", [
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

async function read(pool) {
  const seedDoc = irxSeedState();
  const results = await Promise.all([
    pool.query("select * from units order by id"),
    pool.query("select * from buyers order by id"),
    pool.query("select * from suppliers order by id"),
    pool.query("select * from rfqs order by id"),
    pool.query("select * from messages order by at_ms desc limit 80"),
    pool.query("select * from deals order by id"),
    pool.query("select * from tasks order by id"),
    pool.query("select * from alerts order by id"),
    pool.query("select * from products order by ord"),
    pool.query("select * from channels order by id"),
    pool.query("select * from activity order by at_ms desc limit 200"),
    pool.query("select * from trash order by at_ms desc limit 120"),
    pool.query("select * from seq"),
    pool.query("select * from contacts order by at_ms desc limit 500"),
    pool.query("select * from suppliers_intake order by at_ms desc limit 500")
  ]);

  const units = results[0];
  const buyers = results[1];
  const suppliers = results[2];
  const messages = results[3];
  const rfqs = results[4];
  const deals = results[5];
  const tasks = results[6];
  const alerts = results[7];
  const products = results[8];
  const channels = results[9];
  const activity = results[10];
  const trash = results[11];
  const seq = results[12];
  const contacts = results[13];
  const intake = results[14];

  const doc = {
    version: 2,
    fixedCost: seedDoc.fixedCost,
    regions: seedDoc.regions,
    seq: {},
    units: units.rows.map(function (row) {
      return {
        id: row.id,
        name: { fa: row.fa, en: row.en },
        status: row.status,
        task: { fa: row.task_fa || "", en: row.task_en || "" },
        outputs: row.outputs,
        rate: row.rate,
        monthCost: row.month_cost,
        last: row.last_minutes
      };
    }),
    messages: messages.rows.map(function (row) {
      return {
        id: row.id,
        dir: row.dir,
        at: Number(row.at_ms),
        fa: row.fa || "",
        en: row.en || "",
        buyer: row.buyer || "",
        read: row.read
      };
    }),
    buyers: buyers.rows.map(function (row) {
      return {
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
        email: row.email || ""
      };
    }),
    suppliers: suppliers.rows.map(function (row) {
      return {
        id: row.id,
        name: row.name,
        city: { fa: row.city_fa || "", en: row.city_en || "" },
        product: row.product || "",
        level: row.level,
        capacity: row.capacity || "",
        moq: row.moq || "",
        score: row.score
      };
    }),
    rfqs: rfqs.rows.map(function (row) {
      return {
        id: row.id,
        product: row.product,
        qty: row.qty || "",
        dest: { fa: row.dest_fa || "", en: row.dest_en || "" },
        buyer: row.buyer || "",
        dueInDays: row.due_in_days,
        matched: row.matched,
        quotes: row.quotes,
        stage: row.stage,
        source: row.source
      };
    }),
    deals: deals.rows.map(function (row) {
      return {
        id: row.id,
        product: row.product || "",
        buyerCompany: row.buyer_company || "",
        supplierName: row.supplier_name || "",
        value: row.value,
        commission: row.commission,
        fee: row.fee,
        stage: row.stage
      };
    }),
    tasks: tasks.rows.map(function (row) {
      return {
        id: row.id,
        title: row.title,
        owner: row.owner || "",
        dueInDays: row.due_in_days,
        status: row.status
      };
    }),
    alerts: alerts.rows.map(function (row) {
      return {
        id: row.id,
        level: row.level,
        fa: row.fa || "",
        en: row.en || "",
        ref: row.ref || "",
        age: row.age_minutes,
        done: row.done
      };
    }),
    products: products.rows.map(function (row) {
      return { fa: row.fa || "", en: row.en || "", group: row.grp || "" };
    }),
    channels: channels.rows.map(function (row) {
      return { fa: row.fa || "", en: row.en || "", spend: row.spend, leads: row.leads, deals: row.deals };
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
      return { id: row.id, name: row.name, title: row.title || "",
        channel: row.channel || "", at: Number(row.at_ms) };
    }),
    intake: intake.rows.map(function (row) {
      let whole = null;
      try { whole = JSON.parse(row.body || "null"); } catch (err) { whole = null; }
      if (whole && whole.product) return whole;
      return {
        id: row.id, code: row.code || "", product: row.product, country: row.country,
        category: row.category || "", description: row.description || "",
        status: row.status, at: Number(row.at_ms),
        private: { company: row.company || "", contact: row.contact || "",
          email: row.email || "", phone: row.phone || "" }
      };
    })
  };

  seq.rows.forEach(function (row) {
    doc.seq[row.kind] = row.value;
  });

  if (!Object.keys(doc.seq).length) doc.seq = Object.assign({}, seedDoc.seq);
  if (!doc.products.length) doc.products = seedDoc.products;

  return doc;
}

module.exports = {
  ensure: ensure,
  isEmpty: isEmpty,
  seed: seed,
  read: read,
  write: write,
  readVersion: readVersion,
  writeVersion: writeVersion
};
