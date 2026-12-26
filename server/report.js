/* IRX — the owner's own report, counted from the records as they are.
   It reads the document and returns numbers; it never writes, and it never
   changes a record. It carries no supplier's private field, no contact, no email,
   no phone and no message body: only counts and sums of what the records already
   hold, so a copy of the report that leaves the phone leaks nothing about a
   supplier or a buyer's correspondence.

   Two shapes: the numbers (JSON, for the page) and the same numbers as a CSV
   (for a spreadsheet). Nothing is invented: a section with no record counts 0,
   and the sample records of `irx-data.js` are counted exactly as they are. */

const STAGES = ["lead", "verified", "quoted", "negotiation", "deal"];

function num(value) {
  const n = Number(value);
  return isFinite(n) ? n : 0;
}

function list(doc, key) {
  return Array.isArray(doc[key]) ? doc[key] : [];
}

/* Every count is over the records themselves, so the answer cannot drift from
   the lists the dashboard shows. */
function countBy(rows, field) {
  const out = {};
  rows.forEach(function (row) {
    const key = String((row && row[field]) || "");
    if (!key) return;
    out[key] = (out[key] || 0) + 1;
  });
  return out;
}

function sumBy(rows, field) {
  return rows.reduce(function (total, row) {
    return total + num(row && row[field]);
  }, 0);
}

/* The same record written twice is one record counted twice, which would make a
   figure wrong without anyone noticing. It is counted here as `duplicates` and
   reported, so a list with a repeated id is seen rather than trusted. */
function duplicateIds(rows) {
  const seen = {};
  let repeats = 0;
  rows.forEach(function (row) {
    const id = String((row && row.id) || "");
    if (!id) return;
    if (seen[id]) {
      repeats += 1;
      return;
    }
    seen[id] = true;
  });
  return repeats;
}

/* The commission truth of the deals in this report, as one flat block: how many
   dealt from the cost file, from the deal record or had none; the two totals so a
   reader can compare them; and how many disagree (`conflicts`). `source` is
   `cost-file`, `deal-record`, `none`, or `mixed` when any deal differs — the report
   names the difference and never replaces one number with the other. */
function truthBlock(truths) {
  const list_ = Array.isArray(truths) ? truths : [];
  let costFile = 0;
  let dealRecord = 0;
  let none = 0;
  let conflicts = 0;
  let costFileTotal = 0;
  let dealTotal = 0;
  let degraded = 0;
  list_.forEach(function (one) {
    if (!one) return;
    if (one.source === "cost-file") costFile += 1;
    else if (one.source === "deal-record") dealRecord += 1;
    else none += 1;
    if (one.source === "cost-file" && one.commission) {
      costFileTotal += num(one.commission.value);
    }
    if (one.dealCommission !== null && one.dealCommission !== undefined) {
      dealTotal += num(one.dealCommission);
    }
    if (one.differs === true) conflicts += 1;
    if (one.degraded === true) degraded += 1;
  });
  return {
    deals: list_.length,
    fromCostFile: costFile,
    fromDealRecord: dealRecord,
    none: none,
    conflicts: conflicts,
    /* A deal whose cost file could not be read: its row is the fallback, not a
       verified figure, and the report counts it so the reader can see it. */
    degraded: degraded,
    costFileTotal: costFileTotal,
    dealRecordTotal: dealTotal,
    source: conflicts ? "mixed"
      : (costFile ? "cost-file" : (dealRecord ? "deal-record" : "none"))
  };
}

/* The held evidence of the bypass scan: the counts by kind and by the sign
   that held a record, and the list of the records waiting for a decision.
   The list carries the kind, the id, the signs and the parts that carried
   them and the moment — never the held words themselves, so a copy of the
   report still carries no e-mail, no phone and no message body. A caller
   without `held:read` is told the block is withheld and given nothing of it. */
function heldBlock(held) {
  if (!held || held.ok !== true) {
    return { withheld: true, permission: "held:read" };
  }
  const items = Array.isArray(held.items) ? held.items : [];
  return {
    total: items.length,
    byKind: Object.assign({}, held.byKind || {}),
    byFlag: Object.assign({}, held.byFlag || {}),
    items: items.map(function (one) {
      return { kind: one.kind, id: one.id, recordId: one.recordId,
        flags: one.flags, sources: one.sources, at: one.at };
    })
  };
}

function summary(doc, meta, truths, held) {
  const buyers = list(doc, "buyers");
  const suppliers = list(doc, "suppliers");
  const rfqs = list(doc, "rfqs");
  const deals = list(doc, "deals");
  const tasks = list(doc, "tasks");
  const alerts = list(doc, "alerts");
  const messages = list(doc, "messages");
  const contacts = list(doc, "contacts");
  const intake = list(doc, "intake");
  const channels = list(doc, "channels");

  const stages = countBy(buyers, "stage");
  STAGES.forEach(function (stage) {
    if (!(stage in stages)) stages[stage] = 0;
  });

  return {
    at: new Date().toISOString(),
    storage: String((meta && meta.storage) || "memory"),
    version: num(meta && meta.version),
    buyers: {
      total: buyers.length,
      verified: buyers.filter(function (buyer) { return Boolean(buyer && buyer.verified); }).length,
      byStage: stages,
      value: sumBy(buyers, "value")
    },
    suppliers: {
      total: suppliers.length,
      byLevel: countBy(suppliers, "level")
    },
    rfqs: {
      total: rfqs.length,
      unanswered: rfqs.filter(function (rfq) { return num(rfq && rfq.quotes) === 0; }).length,
      byStage: countBy(rfqs, "stage")
    },
    deals: {
      total: deals.length,
      byStage: countBy(deals, "stage"),
      value: sumBy(deals, "value"),
      commission: sumBy(deals, "commission"),
      fee: sumBy(deals, "fee")
    },
    /* The commission truth of the deals, counted apart from the raw record sum
       above: the raw sum is shown for comparison and never silently replaced. */
    commissionTruth: truthBlock(truths),
    tasks: {
      total: tasks.length,
      open: tasks.filter(function (task) { return String(task && task.status) === "open"; }).length,
      late: tasks.filter(function (task) { return num(task && task.dueInDays) < 0; }).length
    },
    alerts: {
      total: alerts.length,
      open: alerts.filter(function (alert) { return !(alert && alert.done); }).length
    },
    messages: {
      total: messages.length,
      unread: messages.filter(function (message) { return !(message && message.read); }).length
    },
    contacts: { total: contacts.length },
    supplierFiles: {
      total: intake.length,
      byStatus: countBy(intake, "status")
    },
    channels: {
      total: channels.length,
      spend: sumBy(channels, "spend"),
      leads: sumBy(channels, "leads"),
      deals: sumBy(channels, "deals")
    },
    /* A figure is right only if the list it came from has no repeated record:
       these are the repeats found, and they are 0 when the data is clean. */
    duplicates: {
      buyers: duplicateIds(buyers),
      suppliers: duplicateIds(suppliers),
      rfqs: duplicateIds(rfqs),
      deals: duplicateIds(deals),
      contacts: duplicateIds(contacts),
      supplierFiles: duplicateIds(intake)
    },
    /* The held evidence of the bypass scan, counted and listed: the same
       numbers the command page reads, and never the held words. */
    held: heldBlock(held)
  };
}

/* The CSV is the same numbers, one per line, so a spreadsheet can read it
   without a second calculation: `section, key, value`. */
function rows(report) {
  const out = [["section", "key", "value"]];
  function add(section, key, value) {
    out.push([section, key, String(value)]);
  }
  add("report", "at", report.at);
  add("report", "storage", report.storage);
  add("report", "version", report.version);
  Object.keys(report).forEach(function (section) {
    if (section === "at" || section === "storage" || section === "version") return;
    const block = report[section];
    if (!block || typeof block !== "object") return;
    Object.keys(block).forEach(function (key) {
      const value = block[key];
      if (Array.isArray(value)) {
        add(section, key + ".count", value.length);
        return;
      }
      if (value && typeof value === "object") {
        Object.keys(value).forEach(function (inner) {
          add(section, key + "." + inner, value[inner]);
        });
        return;
      }
      add(section, key, value);
    });
  });
  return out;
}

/* A spreadsheet runs a cell that starts with =, +, - or @ as a formula, and a
   cell that starts with a tab or a carriage return can hide one. Such a value is
   prefixed with a quote, so the file stays a list of numbers and words and never
   becomes a program. Nothing in this report is real text today, and this is here
   so that it stays true when it is. */
function defuse(text) {
  const value = String(text === null || text === undefined ? "" : text);
  if (/^[=+\-@\t\r]/.test(value)) return "'" + value;
  return value;
}

/* A cell that holds a comma or a quote is quoted, so a spreadsheet reads one
   value per column and not two. */
function cell(value) {
  const text = defuse(value);
  if (/[",\n]/.test(text)) return '"' + text.replace(/"/g, '""') + '"';
  return text;
}

/* The file starts with a byte-order mark so a spreadsheet reads its UTF-8 as
   UTF-8, which matters the day a value carries a Persian word. */
function csv(report) {
  return "\uFEFF" + rows(report).map(function (row) {
    return row.map(cell).join(",");
  }).join("\n") + "\n";
}

module.exports = { summary: summary, csv: csv, rows: rows, defuse: defuse, STAGES: STAGES };
