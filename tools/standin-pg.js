/* IRX — a stand-in PostgreSQL for the Stage A gap tests only (never for the
   app, never for a preview, never for a live database).

   Why it exists: two Stage A gaps need the database path itself — a message
   whose repeat after a real Store restart is answered from the Outbox row, and
   a change refused before anything is written when the trade tables the
   migration makes are not in the database. The build has no database and the
   Preview must not be used as a test runner, so this file answers the handful
   of statements server/db.js and server/store.js issue, keeps the rows in a
   JSON file (the persistence a restart reads back), and records every
   statement it is given so a test can say whether any write happened at all.

   What it is, and what it is not:
   - it is a stand-in: no SQL engine, no constraints, no types. It matches the
     statements those two files issue by their own shape, and an unknown
     statement throws instead of being guessed at — so a change in the SQL
     breaks the test loudly rather than passing it quietly;
   - the JSON file it keeps is the database's rows: each process reads it at
     start and writes it after a committed statement, so a second process (a
     real restart) reads back what the first one committed;
   - `begin` copies the rows and `rollback` puts them back, so a refused
     transaction leaves the rows as they were;
   - it is never opened by the server: tools/stage-a-child.js hands it to
     server/store.js in place of the `pg` module, in a child process only;
   - it does not prove what real PostgreSQL does with two writers, a lost
     connection or an abort mid-transaction. Those need a real database and
     are reported as NOT RUN, not claimed here. */

const fs = require("fs");

const BASE_TABLES = ["meta", "units", "buyers", "suppliers", "rfqs", "deals", "tasks",
  "alerts", "products", "channels", "messages", "activity", "trash", "contacts",
  "suppliers_intake", "seq"];

/* The tables the migration makes: a stand-in database without them is the one
   the gap test of the refusal opens. */
const TRADE_TABLES = ["requests", "offers", "auctions", "auction_participants",
  "auction_bids", "audit_event", "outbox"];

function copy(value) {
  return JSON.parse(JSON.stringify(value));
}

function keyOf(table) {
  if (table === "meta") return "key";
  if (table === "seq") return "kind";
  return "id";
}

function blank(options) {
  const opts = options && typeof options === "object" ? options : {};
  const tables = BASE_TABLES.slice();
  if (opts.trade !== false) tables.push.apply(tables, TRADE_TABLES);
  const rows = {};
  tables.forEach(function (table) { rows[table] = []; });
  rows.meta.push({ key: "version", value: "1" });
  return { tables: tables, rows: rows, auditNext: 1 };
}

/* One stand-in database, opened from `file` (made empty when the file is not
   there yet). `options.trade === false` opens it without the trade tables, the
   way a database that has not had the migration is. */
function open(file, options) {
  const opts = options && typeof options === "object" ? options : {};
  let data = null;
  if (file && fs.existsSync(file)) {
    try { data = JSON.parse(fs.readFileSync(file, "utf8")); } catch (err) { data = null; }
  }
  if (!data || !Array.isArray(data.tables) || !data.rows) data = blank(opts);
  if (opts.trade === false) {
    /* A file made with the trade tables is never reused as one without them. */
    data.tables = data.tables.filter(function (table) {
      return TRADE_TABLES.indexOf(table) === -1;
    });
    TRADE_TABLES.forEach(function (table) { delete data.rows[table]; });
  }

  const state = {
    data: data,
    queries: [],
    writes: 0,
    snapshot: null,
    columns: opts.columns && typeof opts.columns === "object" ? opts.columns : {}
  };

  function has(table) {
    return data.tables.indexOf(table) !== -1;
  }

  function rowsOf(table) {
    if (!data.rows[table]) data.rows[table] = [];
    return data.rows[table];
  }

  function save() {
    if (!file) return;
    fs.writeFileSync(file, JSON.stringify(data));
  }

  function out(rows, rowCount) {
    const list = Array.isArray(rows) ? rows : [];
    return { rows: list,
      rowCount: typeof rowCount === "number" ? rowCount : list.length };
  }

  function versionRow() {
    return rowsOf("meta").filter(function (row) { return row.key === "version"; })[0] || null;
  }

  function run(text, args) {
    if (/^begin$/i.test(text)) {
      state.snapshot = copy(data.rows);
      return out([], null);
    }
    if (/^commit$/i.test(text)) {
      state.snapshot = null;
      save();
      return out([], null);
    }
    if (/^rollback$/i.test(text)) {
      if (state.snapshot) data.rows = state.snapshot;
      state.snapshot = null;
      save();
      return out([], null);
    }

    let match = /^create table if not exists (\w+)/i.exec(text);
    if (match) {
      if (!has(match[1])) {
        data.tables.push(match[1]);
        rowsOf(match[1]);
      }
      return out([], null);
    }
    if (/^alter table /i.test(text)) return out([], null);

    if (/^select to_regclass/i.test(text)) {
      const names = Array.isArray(args[0]) ? args[0] : [];
      return out(names.map(function (name) {
        return { present: has(String(name)) ? String(name) : null };
      }));
    }
    match = /^select table_name from information_schema\.tables where table_schema = 'public'/i.exec(text);
    if (match) {
      return out(data.tables.map(function (name) { return { table_name: name }; }));
    }
    if (/^select 1 from information_schema\.columns/i.test(text)) {
      const table = String(args[0] || "");
      const column = String(args[1] || "");
      const list = (state.columns && state.columns[table]) || [];
      return out(list.indexOf(column) !== -1 ? [{ one: 1 }] : []);
    }
    if (/^select table_name from information_schema\.columns/i.test(text)) {
      /* No owner_id column exists in this stand-in database. */
      return out([]);
    }
    if (/^select indexname from pg_indexes/i.test(text)) return out([]);

    match = /^select count\(\*\)::int as n from (\w+)/i.exec(text);
    if (match) return out([{ n: rowsOf(match[1]).length }]);

    if (/^select value from meta where key = 'version'$/i.test(text)) {
      const row = versionRow();
      return out(row ? [{ value: String(row.value) }] : []);
    }
    if (/^select 1 from meta where key = 'version'$/i.test(text)) {
      return out(versionRow() ? [{ one: 1 }] : []);
    }
    if (/^select key, value from meta where key like \$1/i.test(text)) {
      const prefix = String(args[0] || "").replace(/%$/, "");
      const found = rowsOf("meta")
        .filter(function (row) { return String(row.key || "").indexOf(prefix) === 0; })
        .sort(function (left, right) {
          return String(left.key) < String(right.key) ? -1 : 1;
        });
      return out(found.map(copy));
    }
    if (/^select coalesce\(max\(at_ms\),\s*0\) as m from activity$/i.test(text)) {
      const most = rowsOf("activity").reduce(function (top, row) {
        return Math.max(top, Number(row.at_ms) || 0);
      }, 0);
      return out([{ m: most }]);
    }

    match = /^select \* from (\w+)(?: order by (\w+)( desc)?(?:,\s*(\w+)( desc)?)?)?(?: limit (\d+))?$/i.exec(text);
    if (match) {
      const table = match[1];
      const orderCol = match[2] || "";
      const desc = Boolean(match[3]);
      const tieCol = match[4] || "";
      const tieDesc = Boolean(match[5]);
      const limit = match[6] ? Number(match[6]) : null;
      let rows = rowsOf(table).slice();
      if (orderCol) {
        const compare = function (left, right, column, descending) {
          const one = left[column];
          const two = right[column];
          let result;
          if (typeof one === "number" && typeof two === "number") {
            result = one - two;
          } else {
            const first = String(one === null || one === undefined ? "" : one);
            const second = String(two === null || two === undefined ? "" : two);
            result = first < second ? -1 : (first > second ? 1 : 0);
          }
          return descending ? -result : result;
        };
        rows.sort(function (left, right) {
          const primary = compare(left, right, orderCol, desc);
          return primary || (tieCol ? compare(left, right, tieCol, tieDesc) : 0);
        });
      }
      if (limit !== null) rows = rows.slice(0, limit);
      return out(rows.map(copy));
    }

    if (/^update meta set value = \$2 where key = 'version' and value = \$1$/i.test(text)) {
      const row = versionRow();
      if (row && String(row.value) === String(args[0])) {
        row.value = String(args[1]);
        return out([], 1);
      }
      return out([], 0);
    }

    match = /^update (\w+) set (\w+) = \$2 where id = \$1$/i.exec(text);
    if (match) {
      const rows = rowsOf(match[1]).filter(function (row) {
        return String(row.id) === String(args[0]);
      });
      rows.forEach(function (row) { row[match[2]] = args[1]; });
      return out([], rows.length);
    }

    /* writeVersion writes the version with the key in the statement itself. */
    if (/^insert into meta \(key, value\) values \('version', \$1\)/i.test(text)) {
      const row = versionRow();
      if (row) row.value = String(args[0]);
      else rowsOf("meta").push({ key: "version", value: String(args[0]) });
      return out([], 1);
    }

    match = /^insert into (\w+) \(([^)]+)\) values \(([^)]*)\)/i.exec(text);
    if (match) {
      const table = match[1];
      const columns = match[2].split(",").map(function (one) { return one.trim(); });
      const row = {};
      columns.forEach(function (column, at) {
        row[column] = args[at] === undefined ? null : args[at];
      });
      const list = rowsOf(table);
      if (table === "audit_event") {
        row.id = data.auditNext;
        data.auditNext += 1;
        list.unshift(row);
        return out([], 1);
      }
      if (table === "activity") {
        const twin = list.filter(function (one) {
          return Number(one.at_ms) === Number(row.at_ms) && one.fa === row.fa;
        })[0];
        if (twin) return out([], 0);
        list.push(row);
        return out([], 1);
      }
      const key = keyOf(table);
      const conflict = / on conflict \([^)]+\) do nothing/i.test(text);
      const existing = list.filter(function (one) {
        return String(one[key]) === String(row[key]);
      })[0];
      if (existing) {
        if (conflict) return out([], 0);
        Object.assign(existing, row);
        existing.rev = (Number(existing.rev) || 1) + 1;
        return out([], 1);
      }
      row.rev = 1;
      list.push(row);
      return out([], 1);
    }

    match = /^delete from (\w+) where (\w+) <> all\(\$1::text\[\]\) and \w+ in \(select \w+ from \w+ order by (\w+) desc, \w+ desc limit (\d+)\)$/i.exec(text);
    if (match) {
      const table = match[1];
      const key = match[2];
      const onCol = match[3];
      const cap = Number(match[4]);
      const keep = Array.isArray(args[0]) ? args[0].map(String) : [];
      const list = rowsOf(table);
      const newest = list.slice().sort(function (left, right) {
        return ((Number(right[onCol]) || 0) - (Number(left[onCol]) || 0)) ||
          (String(right[key]) > String(left[key]) ? 1 : (String(right[key]) < String(left[key]) ? -1 : 0));
      }).slice(0, cap);
      const inWindow = {};
      newest.forEach(function (row) { inWindow[String(row[key])] = true; });
      data.rows[table] = list.filter(function (row) {
        return keep.indexOf(String(row[key])) !== -1 || !inWindow[String(row[key])];
      });
      return out([], 0);
    }

    match = /^delete from (\w+) where (\w+) <> all\(\$1::text\[\]\)$/i.exec(text);
    if (match) {
      const table = match[1];
      const key = match[2];
      const keep = Array.isArray(args[0]) ? args[0].map(String) : [];
      data.rows[table] = rowsOf(table).filter(function (row) {
        return keep.indexOf(String(row[key])) !== -1;
      });
      return out([], 0);
    }

    if (/^delete from activity$/i.test(text)) {
      data.rows.activity = [];
      return out([], null);
    }
    match = /^delete from meta where key like \(\$1 \|\| '%'\) and substring\(key from char_length\(\$1\) \+ 1\) not in \(select id from (\w+)\)$/i.exec(text);
    if (match) {
      const prefix = String(args[0] || "").replace(/%$/, "");
      const ids = {};
      rowsOf(match[1]).forEach(function (row) { ids[String(row.id)] = true; });
      const kept = [];
      let removed = 0;
      rowsOf("meta").forEach(function (row) {
        const key = String(row.key || "");
        if (key.indexOf(prefix) === 0 && !ids[key.slice(prefix.length)]) { removed += 1; return; }
        kept.push(row);
      });
      data.rows.meta = kept;
      return out([], removed);
    }
    if (/^delete from meta where key = \$1$/i.test(text)) {
      const list = rowsOf("meta");
      const at = list.findIndex(function (row) {
        return String(row.key) === String(args[0]);
      });
      if (at < 0) return out([], 0);
      list.splice(at, 1);
      return out([], 1);
    }

    throw new Error("the stand-in database does not know this statement: " +
      text.slice(0, 140));
  }

  async function query(sql, params) {
    const text = String(sql === null || sql === undefined ? "" : sql)
      .replace(/\s+/g, " ").trim();
    const args = Array.isArray(params) ? params : [];
    const write = /^(insert|update|delete|begin|commit|rollback)\b/i.test(text);
    state.queries.push({ sql: text.slice(0, 120), write: write });
    if (write) state.writes += 1;
    const answer = run(text, args);
    /* Inside a transaction the rows reach the file on commit; outside one they
       reach it at once. */
    if (write && state.snapshot === null) save();
    return answer;
  }

  const pool = {
    query: function (sql, params) { return query(sql, params); },
    connect: async function () {
      return {
        query: function (sql, params) { return query(sql, params); },
        release: function () { return; }
      };
    },
    end: async function () { return; }
  };

  function Pool() { return pool; }

  return { state: state, pool: pool, Pool: Pool, query: query };
}

module.exports = {
  open: open,
  BASE_TABLES: BASE_TABLES,
  TRADE_TABLES: TRADE_TABLES
};
