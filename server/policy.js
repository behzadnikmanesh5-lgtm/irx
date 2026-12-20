/* IRX — the owner's AI policy: allowed, limited or prohibited. A limited policy
   names the stages where the assistant may be used. One record in `meta` under
   `irx:policy:ai`, written whole with its audit line; only the owner sets it,
   and any signed-in account reads it. No model is called here. */
const db = require("./db.js");
const rbac = require("./rbac.js");

const KEY = "irx:policy:ai";
const MODES = ["allowed", "limited", "prohibited"];
const STAGES = ["case", "offer", "deal", "contract", "invoice", "meeting",
  "discovery", "support", "admin"];

let pool = null;
let held = null;

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

async function attach(connection) { pool = connection || null; held = null; }

async function load() {
  if (!pool) return held;
  try {
    const rows = await db.readMeta(pool, KEY);
    const found = rows.filter(function (row) { return row.key === KEY; })[0];
    if (!found) return null;
    const record = JSON.parse(found.value);
    held = record && record.mode ? record : null;
    return held;
  } catch (err) {
    console.error("[irx] the AI policy could not be read:", err.message);
    return null;
  }
}

async function save(record, audit) {
  held = record;
  if (pool) await db.writeMetaAudited(pool, KEY, JSON.stringify(record), audit);
  return audit;
}

function view(record) {
  if (!record) {
    return { mode: "allowed", stages: [], note: "", updatedAt: 0, updatedBy: "",
      default: true };
  }
  return { mode: record.mode, stages: (record.stages || []).slice(),
    note: record.note || "", updatedAt: record.updatedAt || 0,
    updatedBy: record.updatedBy || "", default: false };
}

async function read(who) {
  if (!rbac.allows(who && who.role, "state:read")) {
    return { ok: false, status: 403, permission: "state:read",
      error: "this role may not read the AI policy" };
  }
  return { ok: true, storage: pool ? "postgres" : "memory", policy: view(await load()) };
}

async function set(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || {};
  if (String(actor.role || "") !== "owner") {
    return { ok: false, status: 403, permission: "policy:owner",
      error: "only the owner sets the AI policy" };
  }
  const mode = text(body.mode, 20).toLowerCase();
  if (MODES.indexOf(mode) === -1) {
    return { ok: false, status: 400, error: "the AI mode is one of: " + MODES.join(", ") };
  }
  let stages = [];
  if (mode === "limited") {
    stages = (Array.isArray(body.stages) ? body.stages : String(body.stages || "").split(","))
      .map(function (one) { return text(one, 40).toLowerCase(); }).filter(Boolean);
    if (!stages.length) {
      return { ok: false, status: 400,
        error: "a limited AI policy names the stages where the assistant may be used" };
    }
    const bad = stages.filter(function (one) { return STAGES.indexOf(one) === -1; });
    if (bad.length) {
      return { ok: false, status: 400,
        error: "the AI stage is one of: " + STAGES.join(", ") };
    }
    stages = stages.filter(function (one, index) { return stages.indexOf(one) === index; });
  }
  const at = Date.now();
  const by = text(actor.id, 80) || "owner";
  const note = text(body.note, 300);
  const record = { id: "policy.ai", mode: mode, stages: stages, note: note,
    updatedAt: at, updatedBy: by };
  const audit = [{ action: "policy.ai.set", recordTable: "policy", recordId: "policy.ai",
    source: "policy", actor: by, role: "owner",
    after: { mode: mode, stages: stages }, note: note }];
  await save(record, audit);
  return { ok: true, policy: view(record), storage: pool ? "postgres" : "memory",
    audit: audit };
}

/* May the assistant be used at this stage under the owner's policy? With no
   record the assistant stays as it was (allowed), and the answer says so. */
async function decide(stage) {
  const record = view(await load());
  const name = text(stage, 40).toLowerCase() || "admin";
  if (record.default) {
    return { allowed: true, mode: "allowed", stage: name,
      note: "no owner AI policy is set" };
  }
  if (record.mode === "prohibited") {
    return { allowed: false, mode: "prohibited", stage: name,
      note: "the owner's AI policy prohibits the assistant" };
  }
  if (record.mode === "limited" && record.stages.indexOf(name) === -1) {
    return { allowed: false, mode: "limited", stage: name,
      note: "the owner's AI policy allows the assistant only at: " + record.stages.join(", ") };
  }
  return { allowed: true, mode: record.mode, stage: name, note: "" };
}

function forget() { held = null; }

module.exports = { KEY: KEY, MODES: MODES, STAGES: STAGES, attach: attach, load: load,
  view: view, read: read, set: set, decide: decide, forget: forget };
