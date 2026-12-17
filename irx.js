/* IRX — command center: state, rendering and actions. */

const DB_KEY = "irx.state.v2";
const UI_KEY = "irx.ui.v2";

function byId(id) {
  return document.getElementById(id);
}

function readJSON(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch (err) {
    return null;
  }
}

function writeJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    /* storage full or blocked: the session keeps working in memory */
  }
}

const savedUI = readJSON(UI_KEY) || {};
const ui = {
  view: savedUI.view || "dashboard",
  lang: savedUI.lang || "fa",
  theme: savedUI.theme || "dark",
  q: "",
  unitFilter: "all",
  unit: null,
  buyerId: null,
  risk: "",
  draft: ""
};

let state = readJSON(DB_KEY);
if (!state || state.version !== 2 || !Array.isArray(state.units) || !state.units.length) {
  state = irxSeedState();
}

/* Server mode: the API owns the IRX document. Without a reachable API (for
   example when irx.html is opened straight from static files) the dashboard keeps
   working on the browser copy instead. */
let serverMode = false;
let serverStorage = "local";
let serverVersion = 0;
let systemInfo = null;

/* The secretary: the conversation with the desk, kept on the device. */
const CHAT_KEY = "irx.chat.v1";
let chat = readJSON(CHAT_KEY) || [];
if (!Array.isArray(chat)) chat = [];
let thinking = false;

/* ---------------- labels ---------------- */

/* Labels, stage names, levels, icons and navigation live in irx-labels.js,
   which loads before this file. */

/* ---------------- helpers ---------------- */

function t(key) {
  const pack = DICT[ui.lang] || DICT.en;
  return pack[key] || DICT.en[key] || key;
}

function L(value) {
  if (value == null) return "";
  if (typeof value === "string") return value;
  return value[ui.lang] || value.en || value.fa || "";
}

function esc(value) {
  return String(value == null ? "" : value).replace(/[&<>"']/g, function (ch) {
    if (ch === "&") return "&amp;";
    if (ch === "<") return "&lt;";
    if (ch === ">") return "&gt;";
    if (ch === '"') return "&quot;";
    return "&#39;";
  });
}

function nf(value) {
  const number = Math.round(Number(value) || 0);
  const locale = ui.lang === "fa" ? "fa-IR" : "en-US";
  try {
    return new Intl.NumberFormat(locale).format(number);
  } catch (err) {
    return String(number);
  }
}

function money(value) {
  const number = Math.round(Number(value) || 0);
  return ui.lang === "fa" ? nf(number) + " دلار" : "$" + nf(number);
}

function pct(part, total) {
  if (!total) return 0;
  return Math.round((part / total) * 100);
}

function ago(at) {
  const minutes = Math.max(1, Math.round((Date.now() - Number(at)) / 60000));
  if (minutes < 60) {
    return ui.lang === "fa" ? nf(minutes) + " دقیقه پیش" : nf(minutes) + " min ago";
  }
  const hours = Math.round(minutes / 60);
  if (hours < 24) {
    return ui.lang === "fa" ? nf(hours) + " ساعت پیش" : nf(hours) + " h ago";
  }
  const days = Math.round(hours / 24);
  return ui.lang === "fa" ? nf(days) + " روز پیش" : nf(days) + " d ago";
}

function dueLabel(days) {
  const date = new Date(Date.now() + Number(days || 0) * 86400000);
  try {
    return date.toLocaleDateString(ui.lang === "fa" ? "fa-IR" : "en-GB", { day: "2-digit", month: "short" });
  } catch (err) {
    return String(days) + "d";
  }
}

function toneOf(stage) {
  const map = {
    lead: "mute",
    new: "mute",
    verified: "info",
    quoted: "gold",
    matching: "gold",
    negotiation: "warn",
    deal: "ok",
    contract: "ok",
    inspection: "info",
    shipping: "info",
    closed: "ok"
  };
  return map[stage] || "mute";
}

/* ---------------- state writes ---------------- */

function pushLog(fa, en) {
  state.log.unshift({ at: Date.now(), fa: fa, en: en });
  state.log = state.log.slice(0, 200);
}

function saveState() {
  writeJSON(DB_KEY, state);
}

async function loadServer() {
  try {
    const res = await fetch("/api/state", { cache: "no-store" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const payload = await res.json();
    if (!payload || !payload.data) throw new Error("empty state");
    state = payload.data;
    if (Array.isArray(state.messages) && state.messages.length) inbox = state.messages;
    serverVersion = payload.version || 0;
    serverStorage = payload.storage || "server";
    serverMode = true;
  } catch (err) {
    serverMode = false;
    serverStorage = "local";
  }
}

async function loadSystem() {
  try {
    const res = await fetch("/api/system", { cache: "no-store" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    systemInfo = await res.json();
  } catch (err) {
    systemInfo = null;
  }
}

async function postAction(pathname, body) {
  const res = await fetch(pathname, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body || {})
  });
  const payload = await res.json();
  if (!res.ok || !payload || payload.ok === false) {
    throw new Error((payload && payload.error) || "HTTP " + res.status);
  }
  return payload;
}

async function serverAct(type, id, text, unit) {
  const payload = await postAction("/api/action", { type: type, id: id || null, text: text || "", unit: unit || null });
  if (payload.data) state = payload.data;
  serverVersion = payload.version || serverVersion;
  render();
}

function nextId(kind, prefix) {
  state.seq[kind] = (state.seq[kind] || 1) + 1;
  return prefix + "-" + String(state.seq[kind]).padStart(6, "0");
}

/* ---------------- numbers ---------------- */

function kpis() {
  const buyers = state.buyers;
  const suppliers = state.suppliers;
  const rfqs = state.rfqs;
  const deals = state.deals;
  const closed = deals.filter(function (deal) { return deal.stage === "closed"; });
  const revenue = closed.reduce(function (sum, deal) { return sum + deal.commission + (deal.fee || 0); }, 0);
  const pending = deals.filter(function (deal) { return deal.stage !== "closed"; });
  const expected = pending.reduce(function (sum, deal) { return sum + deal.commission; }, 0);
  const unitCost = state.units.reduce(function (sum, unit) { return sum + unit.monthCost; }, 0);
  const marketing = state.channels.reduce(function (sum, channel) { return sum + channel.spend; }, 0);
  const costs = unitCost + marketing + (state.fixedCost || 0);
  const openTasks = state.tasks.filter(function (task) { return task.status !== "done"; });

  return {
    buyers: buyers.length,
    verifiedBuyers: buyers.filter(function (buyer) { return buyer.verified; }).length,
    suppliers: suppliers.length,
    evaluated: suppliers.filter(function (supplier) { return supplier.level >= 2; }).length,
    products: state.products.length,
    rfqs: rfqs.length,
    newRfq: rfqs.filter(function (rfq) { return rfq.stage === "new"; }).length,
    negotiations: deals.filter(function (deal) { return deal.stage === "negotiation"; }).length,
    activeDeals: pending.length,
    quotes: rfqs.reduce(function (sum, rfq) { return sum + rfq.quotes; }, 0),
    revenue: revenue,
    expected: expected,
    commission: closed.reduce(function (sum, deal) { return sum + deal.commission; }, 0),
    costs: costs,
    unitCost: unitCost,
    marketing: marketing,
    profit: revenue - costs,
    overdue: openTasks.filter(function (task) { return task.dueInDays < 0; }).length,
    openTasks: openTasks.length,
    units: state.units.length,
    activeUnits: state.units.filter(function (unit) { return unit.status === "active"; }).length,
    openAlerts: state.alerts.filter(function (alert) { return !alert.done; }).length,
    critical: state.alerts.filter(function (alert) { return !alert.done && alert.level === "critical"; }).length
  };
}

/* ---------------- shared blocks ---------------- */

function pageHead(title, sub, actions) {
  return '<section class="page-head">' +
    '<div>' +
    '<p class="eyebrow">IRX · Iran Sourcing &amp; Trade</p>' +
    "<h1>" + title + "</h1>" +
    '<p class="sub">' + sub + "</p>" +
    "</div>" +
    '<div class="head-actions">' + (actions || "") + "</div>" +
    "</section>";
}

function emptyHTML() {
  return '<p class="muted">' + t("empty") + "</p>";
}

function stageTag(stage) {
  return '<span class="tag tag-' + toneOf(stage) + '">' + esc(L(STAGE[stage]) || stage) + "</span>";
}

function matchesQuery(record) {
  if (!ui.q) return true;
  try {
    return JSON.stringify(record).toLowerCase().indexOf(ui.q.toLowerCase()) !== -1;
  } catch (err) {
    return false;
  }
}

function kpiCards(k) {
  const cards = [
    { label: t("kBuyers"), value: nf(k.buyers), sub: nf(k.verifiedBuyers) + " " + t("verified") },
    { label: t("kSuppliers"), value: nf(k.suppliers), sub: nf(k.evaluated) + " " + t("evaluated") },
    { label: t("kProducts"), value: nf(k.products), sub: nf(k.rfqs) + " " + t("openRfq") },
    { label: t("kNewRfq"), value: nf(k.newRfq), sub: t("todayLabel") },
    { label: t("kActiveDeals"), value: nf(k.activeDeals), sub: nf(k.negotiations) + " " + t("inTalks") },
    { label: t("kQuotes"), value: nf(k.quotes), sub: t("outbound") },
    { label: t("kRevenue"), value: money(k.revenue), sub: t("commission") + " " + money(k.commission) },
    { label: t("kCosts"), value: money(k.costs), sub: t("monthly") },
    { label: t("kProfit"), value: money(k.profit), sub: k.profit >= 0 ? t("positive") : t("negative") },
    { label: t("kOverdue"), value: nf(k.overdue), sub: nf(k.openTasks) + " " + t("openTasks") },
    { label: t("kUnits"), value: nf(k.activeUnits) + "/" + nf(k.units), sub: t("aiOnline") },
    { label: t("kAlerts"), value: nf(k.openAlerts), sub: nf(k.critical) + " " + t("critical") }
  ];

  return cards.map(function (card, index) {
    return '<article class="kpi' + (index === 0 ? " kpi-hero" : "") + '">' +
      '<p class="kpi-label">' + card.label + "</p>" +
      '<p class="kpi-value">' + card.value + "</p>" +
      '<p class="kpi-sub">' + card.sub + "</p>" +
      "</article>";
  }).join("");
}

function funnelHTML() {
  const stages = ["lead", "verified", "quoted", "negotiation", "deal"];
  const counts = stages.map(function (stage) {
    return state.buyers.filter(function (buyer) { return buyer.stage === stage; }).length;
  });
  const max = Math.max.apply(null, counts.concat([1]));

  return '<div class="funnel">' + stages.map(function (stage, index) {
    const width = Math.max(6, Math.round((counts[index] / max) * 100));
    return '<div class="funnel-row">' +
      '<span class="funnel-label">' + esc(L(STAGE[stage])) + "</span>" +
      '<span class="funnel-bar"><span style="width:' + width + '%"></span></span>' +
      '<span class="funnel-value">' + nf(counts[index]) + "</span>" +
      "</div>";
  }).join("") + "</div>";
}

function donutHTML() {
  const groups = [
    { key: "active", color: "var(--ok)" },
    { key: "waiting", color: "var(--info)" },
    { key: "paused", color: "var(--muted)" },
    { key: "error", color: "var(--bad)" }
  ];
  const segments = groups.map(function (group) {
    return {
      key: group.key,
      color: group.color,
      value: state.units.filter(function (unit) { return unit.status === group.key; }).length
    };
  });
  const total = segments.reduce(function (sum, seg) { return sum + seg.value; }, 0) || 1;
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  const rings = segments.map(function (seg) {
    const length = (seg.value / total) * circumference;
    const circle = '<circle cx="66" cy="66" r="' + radius + '" fill="none" stroke="' + seg.color + '" stroke-width="14" stroke-dasharray="' + length.toFixed(2) + " " + (circumference - length).toFixed(2) + '" stroke-dashoffset="' + (-offset).toFixed(2) + '" transform="rotate(-90 66 66)" />';
    offset += length;
    return circle;
  }).join("");

  const legend = segments.map(function (seg) {
    return '<li><span class="swatch" style="background:' + seg.color + '"></span>' +
      '<span class="legend-label">' + t("status_" + seg.key) + "</span>" +
      '<span class="legend-value">' + nf(seg.value) + "</span></li>";
  }).join("");

  return '<div class="donut-wrap">' +
    '<svg viewBox="0 0 132 132" width="132" height="132" role="img" aria-label="' + t("unitsStatus") + '">' +
    '<circle cx="66" cy="66" r="' + radius + '" fill="none" stroke="var(--panel-2)" stroke-width="14" />' +
    rings +
    '<text x="66" y="62" text-anchor="middle" class="donut-total">' + nf(total) + "</text>" +
    '<text x="66" y="80" text-anchor="middle" class="donut-sub">' + t("unitsWord") + "</text>" +
    "</svg>" +
    '<ul class="legend">' + legend + "</ul>" +
    "</div>";
}

function regionsHTML() {
  const max = Math.max.apply(null, state.regions.map(function (region) { return region.buyers; }).concat([1]));

  return '<ul class="regions">' + state.regions.map(function (region) {
    const width = Math.max(6, Math.round((region.buyers / max) * 100));
    return "<li>" +
      '<div class="region-top"><span>' + esc(L(region)) + "</span><span class=\"muted\">" + nf(region.buyers) + " · " + nf(region.rfqs) + " RFQ</span></div>" +
      '<span class="region-bar"><span style="width:' + width + '%"></span></span>' +
      "</li>";
  }).join("") + "</ul>";
}

function alertListHTML(list, compact) {
  if (!list.length) return '<p class="muted">' + t("empty") + "</p>";

  return '<ul class="alerts">' + list.map(function (alert) {
    return '<li class="alert alert-' + alert.level + '">' +
      "<div>" +
      '<p class="alert-text">' + esc(L(alert)) + "</p>" +
      '<p class="alert-meta"><span class="mono">' + esc(alert.ref) + "</span> · " + ago(Date.now() - alert.age * 60000) + "</p>" +
      "</div>" +
      (compact ? "" : '<button class="btn btn-mini" data-action="alert-resolve" data-id="' + alert.id + '">' + t("resolve") + "</button>") +
      "</li>";
  }).join("") + "</ul>";
}

function dealsTableHTML(list) {
  if (!list.length) return emptyHTML();

  const rows = list.map(function (deal) {
    return "<tr>" +
      '<td class="mono">' + deal.id + "</td>" +
      "<td>" + esc(deal.product) + "</td>" +
      "<td>" + esc(deal.buyerCompany) + "</td>" +
      '<td class="hide-sm">' + esc(deal.supplierName) + "</td>" +
      '<td class="num">' + money(deal.value) + "</td>" +
      '<td class="num">' + money(deal.commission) + "</td>" +
      "<td>" + stageTag((window.IRX_P1 && IRX_P1.onRoad(deal.stage)) || deal.stage) + "</td>" +
      '<td class="num"><button class="btn btn-mini" data-action="deal-advance" data-id="' + deal.id + '"' +
      (!window.IRX_P1 || !IRX_P1.next(IRX_P1.onRoad(deal.stage)) ? " disabled" : "") + ">" + t("advance") + "</button></td>" +
      "</tr>";
  }).join("");

  return '<div class="table-wrap"><table class="table">' +
    "<thead><tr>" +
    "<th>ID</th>" +
    "<th>" + t("product") + "</th>" +
    "<th>" + t("buyer") + "</th>" +
    '<th class="hide-sm">' + t("supplier") + "</th>" +
    '<th class="num">' + t("value") + "</th>" +
    '<th class="num">' + t("commission") + "</th>" +
    "<th>" + t("stage") + "</th>" +
    "<th></th>" +
    "</tr></thead><tbody>" + rows + "</tbody></table></div>";
}

function tasksMiniHTML() {
  const list = state.tasks.filter(function (task) { return task.status !== "done"; }).slice(0, 4);
  if (!list.length) return '<p class="muted">' + t("empty") + "</p>";

  return '<ul class="tasks">' + list.map(function (task) {
    const unit = state.units.find(function (item) { return item.id === task.owner; });
    return "<li>" +
      "<div>" +
      '<p class="task-title">' + esc(task.title) + "</p>" +
      '<p class="task-meta">' + esc(unit ? L(unit.name) : task.owner) + " · " + dueLabel(task.dueInDays) + "</p>" +
      "</div>" +
      (task.dueInDays < 0 ? '<span class="tag tag-bad">' + t("kOverdue") + "</span>" : '<button class="btn btn-mini" data-action="task-done" data-id="' + task.id + '">' + t("done") + "</button>") +
      "</li>";
  }).join("") + "</ul>";
}

/* ---------------- views ---------------- */

function dashboardHTML() {
  const k = kpis();

  return '<section class="command-banner">' +
    '<div class="banner-globe" aria-hidden="true"></div>' +
    '<p class="eyebrow">IRX · International Trade</p>' +
    "<h1>" + t("dashTitle") + "</h1>" +
    '<p class="banner-line">Source · Represent · Inspect · Deliver</p>' +
    '<p class="banner-note">' + t("dashSub") + "</p>" +
    '<div class="banner-actions">' +
    '<span class="live"><span class="dot"></span>' + t("live") + "</span>" +
    '<button class="btn btn-gold" data-action="nav" data-view="command">' + t("navCommand") + "</button>" +
    '<button class="btn btn-quiet" data-action="nav" data-view="org">' + t("navOrg") + "</button>" +
    "</div>" +
    "</section>" +

    '<section class="kpi-grid">' + kpiCards(k) + "</section>" +

    '<section class="panels">' +
    '<article class="panel span-2">' +
    '<div class="panel-head"><h2>' + t("funnel") + '</h2><span class="muted">' + t("buyerStages") + "</span></div>" +
    funnelHTML() +
    "</article>" +

    '<article class="panel">' +
    '<div class="panel-head"><h2>' + t("unitsStatus") + "</h2></div>" +
    donutHTML() +
    "</article>" +

    '<article class="panel span-2">' +
    '<div class="panel-head"><h2>' + t("navAlerts") + '</h2><button class="btn btn-mini" data-action="nav" data-view="alerts">' + t("seeAll") + "</button></div>" +
    alertListHTML(state.alerts.filter(function (alert) { return !alert.done; }).slice(0, 4), true) +
    "</article>" +

    '<article class="panel">' +
    '<div class="panel-head"><h2>' + t("markets") + "</h2></div>" +
    regionsHTML() +
    "</article>" +

    '<article class="panel span-2">' +
    '<div class="panel-head"><h2>' + t("dealsInMotion") + '</h2><button class="btn btn-mini" data-action="nav" data-view="deals">' + t("seeAll") + "</button></div>" +
    dealsTableHTML(state.deals.filter(function (deal) { return deal.stage !== "closed"; }).slice(0, 5)) +
    "</article>" +

    '<article class="panel">' +
    '<div class="panel-head"><h2>' + t("followUpsToday") + "</h2></div>" +
    tasksMiniHTML() +
    "</article>" +

    '<article class="panel span-3">' +
    '<div class="panel-head"><h2>' + t("activity") + "</h2></div>" +
    '<ul class="feed">' + state.log.slice(0, 7).map(function (item) {
      return '<li><span class="feed-dot"></span><p>' + esc(L(item)) + "</p><time>" + ago(item.at) + "</time></li>";
    }).join("") + "</ul>" +
    "</article>" +
    "</section>";
}

function unitCard(unit) {
  const tone = unit.status === "active" ? "ok" : unit.status === "waiting" ? "info" : unit.status === "paused" ? "mute" : "bad";
  const rate = Math.max(4, Math.min(100, Number(unit.rate) || 0));

  return '<article class="card">' +
    '<div class="card-top">' +
    "<div>" +
    '<p class="card-id">' + unit.id.toUpperCase() + "</p>" +
    "<h3>" + esc(L(unit.name)) + "</h3>" +
    "</div>" +
    '<span class="tag tag-' + tone + '">' + t("status_" + unit.status) + "</span>" +
    "</div>" +
    '<p class="card-task">' + esc(L(unit.task)) + "</p>" +
    '<div class="meter"><span style="width:' + rate + '%"></span></div>' +
    '<dl class="facts">' +
    "<div><dt>" + t("outputs") + "</dt><dd>" + nf(unit.outputs) + "</dd></div>" +
    "<div><dt>" + t("successRate") + "</dt><dd>" + nf(unit.rate) + "%</dd></div>" +
    "<div><dt>" + t("costMonth") + "</dt><dd>" + money(unit.monthCost) + "</dd></div>" +
    "<div><dt>" + t("lastActive") + "</dt><dd>" + ago(Date.now() - unit.last * 60000) + "</dd></div>" +
    "</dl>" +
    '<div class="card-actions">' +
    '<button class="btn btn-mini" data-action="unit-toggle" data-id="' + unit.id + '">' +
    (unit.status === "active" || unit.status === "waiting" ? t("pause") : t("resume")) +
    "</button>" +
    '<button class="btn btn-mini" data-action="unit-focus" data-id="' + unit.id + '">' + t("assign") + "</button>" +
    "</div>" +
    "</article>";
}

function unitsHTML() {
  const filters = ["all", "active", "waiting", "paused", "error"];
  const list = state.units.filter(function (unit) {
    return ui.unitFilter === "all" || unit.status === ui.unitFilter;
  });

  return pageHead(t("navUnits"), t("unitsSub"), '<button class="btn btn-gold" data-action="nav" data-view="command">' + t("askAi") + "</button>") +
    '<div class="chips">' + filters.map(function (filter) {
      return '<button class="chip' + (ui.unitFilter === filter ? " is-active" : "") + '" data-action="unit-filter" data-value="' + filter + '">' + t("status_" + filter) + "</button>";
    }).join("") + "</div>" +
    '<div class="cards">' + (list.map(unitCard).join("") || emptyHTML()) + "</div>";
}

function buyersHTML() {
  const list = state.buyers.filter(matchesQuery);

  return pageHead(t("navBuyers"), t("buyersSub")) +
    '<div class="cards">' + (list.map(function (buyer) {
      return '<article class="card">' +
        '<div class="card-top">' +
        "<div>" +
        '<p class="card-id">' + buyer.id + "</p>" +
        "<h3>" + esc(buyer.company) + "</h3>" +
        '<p class="muted">' + esc(L(buyer.country)) + " · " + esc(buyer.city) + "</p>" +
        "</div>" +
        stageTag(buyer.stage) +
        "</div>" +
        '<dl class="facts">' +
        "<div><dt>" + t("product") + "</dt><dd>" + esc(buyer.product) + "</dd></div>" +
        "<div><dt>" + t("value") + "</dt><dd>" + money(buyer.value) + "</dd></div>" +
        "<div><dt>" + t("score") + "</dt><dd>" + nf(buyer.score) + "/100</dd></div>" +
        "<div><dt>" + t("lastContact") + "</dt><dd>" + ago(Date.now() - buyer.last * 60000) + "</dd></div>" +
        "</dl>" +
        '<p class="card-note">' + esc(buyer.email) + " · " + (buyer.verified ? "✓ " + t("verified") : t("status_waiting")) + "</p>" +
        '<div class="card-actions">' +
        '<button class="btn btn-mini" data-action="buyer-advance" data-id="' + buyer.id + '">' + t("advance") + "</button>" +
        '<button class="btn btn-mini" data-action="task-create" data-id="' + buyer.id + '">' + t("followUp") + "</button>" +
        "</div>" +
        "</article>";
    }).join("") || emptyHTML()) + "</div>";
}

function suppliersHTML() {
  const list = state.suppliers.filter(matchesQuery);

  return pageHead(t("navSuppliers"), t("suppliersSub")) +
    '<div class="cards">' + (list.map(function (supplier) {
      return '<article class="card">' +
        '<div class="card-top">' +
        "<div>" +
        '<p class="card-id">' + supplier.id + "</p>" +
        "<h3>" + esc(supplier.name) + "</h3>" +
        '<p class="muted">' + esc(L(supplier.city)) + " · " + esc(supplier.product) + "</p>" +
        "</div>" +
        '<span class="tag tag-' + (supplier.level >= 3 ? "ok" : supplier.level >= 2 ? "gold" : supplier.level >= 1 ? "info" : "mute") + '">' + esc(L(LEVEL[supplier.level])) + "</span>" +
        "</div>" +
        '<dl class="facts">' +
        "<div><dt>" + t("capacity") + "</dt><dd>" + esc(supplier.capacity) + "</dd></div>" +
        "<div><dt>" + t("moq") + "</dt><dd>" + esc(supplier.moq) + "</dd></div>" +
        "<div><dt>" + t("score") + "</dt><dd>" + nf(supplier.score) + "/100</dd></div>" +
        "<div><dt>" + t("confidential") + "</dt><dd>" + t("internalOnly") + "</dd></div>" +
        "</dl>" +
        '<div class="card-actions">' +
        '<button class="btn btn-mini" data-action="supplier-verify" data-id="' + supplier.id + '"' + (supplier.level >= 3 ? " disabled" : "") + ">" + t("upgradeLevel") + "</button>" +
        '<button class="btn btn-mini" data-action="supplier-quote" data-id="' + supplier.id + '">' + t("requestQuote") + "</button>" +
        "</div>" +
        "</article>";
    }).join("") || emptyHTML()) + "</div>";
}

function rfqsHTML() {
  const list = state.rfqs.filter(matchesQuery);

  return pageHead(t("navRfqs"), t("rfqsSub")) +
    '<div class="cards">' + (list.map(function (rfq) {
      return '<article class="card">' +
        '<div class="card-top">' +
        "<div>" +
        '<p class="card-id">' + rfq.id + "</p>" +
        "<h3>" + esc(rfq.product) + "</h3>" +
        '<p class="muted">' + esc(rfq.qty) + " → " + esc(L(rfq.dest)) + "</p>" +
        "</div>" +
        stageTag(rfq.stage) +
        "</div>" +
        '<dl class="facts">' +
        "<div><dt>" + t("deadline") + "</dt><dd>" + dueLabel(rfq.dueInDays) + "</dd></div>" +
        "<div><dt>" + t("matched") + "</dt><dd>" + nf(rfq.matched) + "</dd></div>" +
        "<div><dt>" + t("quotes") + "</dt><dd>" + nf(rfq.quotes) + "</dd></div>" +
        "<div><dt>" + t("buyer") + "</dt><dd>" + esc(rfq.buyer) + "</dd></div>" +
        "</dl>" +
        '<div class="card-actions">' +
        '<button class="btn btn-gold" data-action="rfq-match" data-id="' + rfq.id + '">' + t("matchMore") + "</button>" +
        '<button class="btn btn-mini" data-action="rfq-quote" data-id="' + rfq.id + '">' + t("sendQuote") + "</button>" +
        "</div>" +
        "</article>";
    }).join("") || emptyHTML()) + "</div>";
}

function dealsHTML() {
  const list = state.deals.filter(matchesQuery);
  const k = kpis();

  return pageHead(t("navDeals"), t("dealsSub")) +
    '<section class="kpi-grid small">' +
    '<article class="kpi"><p class="kpi-label">' + t("kActiveDeals") + '</p><p class="kpi-value">' + nf(k.activeDeals) + "</p></article>" +
    '<article class="kpi"><p class="kpi-label">' + t("expected") + '</p><p class="kpi-value">' + money(k.expected) + "</p></article>" +
    '<article class="kpi"><p class="kpi-label">' + t("commission") + '</p><p class="kpi-value">' + money(k.commission) + "</p></article>" +
    '<article class="kpi"><p class="kpi-label">' + t("revenue") + '</p><p class="kpi-value">' + money(k.revenue) + "</p></article>" +
    "</section>" +
    '<section class="panel">' + dealsTableHTML(list) + "</section>";
}

function alertsHTML() {
  const open = state.alerts.filter(function (alert) { return !alert.done; });
  const done = state.alerts.filter(function (alert) { return alert.done; });

  return pageHead(t("navAlerts"), t("alertsSub")) +
    '<section class="panel">' +
    '<div class="panel-head"><h2>' + t("alerts") + '</h2><span class="muted">' + nf(open.length) + "</span></div>" +
    alertListHTML(open, false) +
    "</section>" +
    (done.length
      ? '<section class="panel"><div class="panel-head"><h2>' + t("done") + '</h2><span class="muted">' + nf(done.length) + "</span></div>" + alertListHTML(done, true) + "</section>"
      : "");
}

function financeHTML() {
  const k = kpis();
  const topUnits = state.units.slice().sort(function (a, b) { return b.monthCost - a.monthCost; }).slice(0, 8);

  return pageHead(t("navFinance"), t("financeSub")) +
    '<section class="kpi-grid">' +
    '<article class="kpi"><p class="kpi-label">' + t("revenue") + '</p><p class="kpi-value">' + money(k.revenue) + "</p></article>" +
    '<article class="kpi"><p class="kpi-label">' + t("unitCost") + '</p><p class="kpi-value">' + money(k.unitCost) + "</p></article>" +
    '<article class="kpi"><p class="kpi-label">' + t("spend") + '</p><p class="kpi-value">' + money(k.marketing + (state.fixedCost || 0)) + "</p></article>" +
    '<article class="kpi"><p class="kpi-label">' + t("profit") + '</p><p class="kpi-value">' + money(k.profit) + "</p></article>" +
    "</section>" +

    '<section class="panel">' +
    '<div class="panel-head"><h2>' + t("channelRoi") + "</h2></div>" +
    '<div class="table-wrap"><table class="table">' +
    "<thead><tr>" +
    "<th>" + t("channelRoi") + "</th>" +
    '<th class="num">' + t("spend") + "</th>" +
    '<th class="num">' + t("leads") + "</th>" +
    '<th class="num">' + t("deal") + "</th>" +
    '<th class="num">' + t("cvr") + "</th>" +
    "</tr></thead><tbody>" +
    state.channels.map(function (channel) {
      return "<tr>" +
        "<td>" + esc(L(channel)) + "</td>" +
        '<td class="num">' + money(channel.spend) + "</td>" +
        '<td class="num">' + nf(channel.leads) + "</td>" +
        '<td class="num">' + nf(channel.deals) + "</td>" +
        '<td class="num">' + nf(pct(channel.deals, channel.leads)) + "%</td>" +
        "</tr>";
    }).join("") +
    "</tbody></table></div>" +
    "</section>" +

    '<section class="panel">' +
    '<div class="panel-head"><h2>' + t("unitCost") + "</h2></div>" +
    '<div class="table-wrap"><table class="table">' +
    "<thead><tr><th>" + t("navUnits") + "</th><th>" + t("status") + '</th><th class="num">' + t("costMonth") + "</th></tr></thead><tbody>" +
    topUnits.map(function (unit) {
      return "<tr>" +
        "<td>" + esc(L(unit.name)) + "</td>" +
        "<td>" + t("status_" + unit.status) + "</td>" +
        '<td class="num">' + money(unit.monthCost) + "</td>" +
        "</tr>";
    }).join("") +
    "</tbody></table></div>" +
    "</section>";
}

function findings() {
  const list = [];

  state.suppliers.forEach(function (supplier) {
    if (supplier.level === 0) {
      list.push({ level: "info", fa: "تأمین‌کننده ثبت‌شده اما ارزیابی‌نشده: " + supplier.name, en: "Registered but unevaluated supplier: " + supplier.name });
    }
  });

  state.rfqs.forEach(function (rfq) {
    if (rfq.matched === 0) {
      list.push({ level: "critical", fa: "درخواست خرید بدون تأمین‌کننده تطبیق‌شده: " + rfq.id, en: "RFQ with no matched supplier: " + rfq.id });
    }
  });

  state.units.forEach(function (unit) {
    if (unit.status === "error") {
      list.push({ level: "critical", fa: "واحد هوش مصنوعی در وضعیت خطا: " + L(unit.name), en: "AI unit in error state: " + L(unit.name) });
    }
  });

  state.alerts.forEach(function (alert) {
    if (!alert.done && alert.level === "critical") {
      list.push({ level: "warning", fa: "هشدار بحرانی رسیدگی‌نشده: " + alert.fa, en: "Unresolved critical alert: " + alert.en });
    }
  });

  return list;
}

function auditHTML() {
  const list = findings();

  return pageHead(t("navAudit"), t("auditSub")) +
    '<section class="panel">' +
    '<div class="panel-head"><h2>' + t("findings") + '</h2><span class="muted">' + nf(list.length) + "</span></div>" +
    (list.length
      ? '<ul class="alerts">' + list.map(function (item) {
        return '<li class="alert alert-' + item.level + '"><div><p class="alert-text">' + esc(L(item)) + "</p></div></li>";
      }).join("") + "</ul>"
      : '<p class="muted">' + t("noFindings") + "</p>") +
    "</section>" +

    '<section class="panel">' +
    '<div class="panel-head"><h2>' + t("logTable") + "</h2></div>" +
    '<div class="table-wrap"><table class="table">' +
    "<thead><tr><th>" + t("activity") + "</th><th>" + t("lastActive") + "</th></tr></thead><tbody>" +
    state.log.slice(0, 20).map(function (item) {
      return "<tr><td>" + esc(L(item)) + '</td><td class="nowrap muted">' + ago(item.at) + "</td></tr>";
    }).join("") +
    "</tbody></table></div>" +
    "</section>";
}

function commandHTML() {
  const openTasks = state.tasks.filter(function (task) { return task.status !== "done"; });
  const chips = [t("chip1"), t("chip2"), t("chip3")];

  return pageHead(t("navCommand"), t("commandSub")) +
    '<section class="panel">' +
    '<form id="commandForm" class="command-form">' +
    '<label class="sr-only" for="commandText">' + t("navCommand") + "</label>" +
    '<textarea id="commandText" rows="3" placeholder="' + esc(t("commandPh")) + '">' + esc(ui.draft || "") + "</textarea>" +
    '<div class="command-actions">' +
    '<div class="chips">' + chips.map(function (chip) {
      return '<button type="button" class="chip" data-action="command-chip" data-text="' + esc(chip) + '">' + esc(chip) + "</button>";
    }).join("") + "</div>" +
    '<button type="submit" class="btn btn-gold">' + t("run") + "</button>" +
    "</div>" +
    "</form>" +
    "</section>" +

    '<section class="panel">' +
    '<div class="panel-head"><h2>' + t("tasks") + '</h2><span class="muted">' + nf(openTasks.length) + "</span></div>" +
    '<div class="table-wrap"><table class="table">' +
    "<thead><tr>" +
    "<th>ID</th>" +
    "<th>" + t("tasks") + "</th>" +
    "<th>" + t("owner") + "</th>" +
    '<th class="nowrap">' + t("dueLabel") + "</th>" +
    "<th></th>" +
    "</tr></thead><tbody>" +
    (state.tasks.map(function (task) {
      const unit = state.units.find(function (item) { return item.id === task.owner; });
      const overdue = task.status !== "done" && task.dueInDays < 0;
      return "<tr>" +
        '<td class="mono">' + task.id + "</td>" +
        "<td>" + esc(task.title) + "</td>" +
        '<td class="nowrap">' + esc(unit ? L(unit.name) : task.owner) + "</td>" +
        '<td class="nowrap">' + (overdue ? '<span class="tag tag-bad">' + dueLabel(task.dueInDays) + "</span>" : dueLabel(task.dueInDays)) + "</td>" +
        '<td class="num">' + (task.status === "done"
          ? '<span class="tag tag-ok">' + t("done") + "</span>"
          : '<button class="btn btn-mini" data-action="task-done" data-id="' + task.id + '">' + t("done") + "</button>") + "</td>" +
        "</tr>";
    }).join("")) +
    "</tbody></table></div>" +
    "</section>";
}

/* ---------------- system view ---------------- */

const BUILT = [
  { fa: "داشبورد فرماندهی، دوزبانه و ریسپانسیو", en: "Command dashboard, bilingual and responsive" },
  { fa: "سرور و API روی پایگاه‌داده رابطه‌ای (خریدار، تأمین‌کننده، محصول، RFQ، معامله، وظیفه، هشدار، فعالیت)", en: "Server and API on a relational database (buyers, suppliers, products, RFQs, deals, tasks, alerts, activity)" },
  { fa: "فرم واقعی درخواست خرید در سایت که مستقیم در بانک ثبت می‌شود", en: "Live website RFQ form saved straight into the database" },
  { fa: "وضعیت واقعی سرویس‌ها از روی متغیرهای سرور", en: "Real service status read from the server's environment" },
  { fa: "اصلاح خطاهای امنیتی: کلید نوشتن اختیاری، محدودیت ارسال فرم، پنهان بودن فایل‌های سرور", en: "Hardening: optional write key, form rate limit, server files not served" }
];

const MISSING = [
  { fa: "ورود کاربران، نقش‌ها و سطح دسترسی", en: "Sign-in, roles and access levels" },
  { fa: "عامل‌های کشف تأمین‌کننده و خریدار (جست‌وجو، استخراج، اعتبارسنجی)", en: "Supplier and buyer discovery agents (search, extract, verify)" },
  { fa: "اتصال تلگرام، واتساپ، اینستاگرام و ارسال ایمیل واقعی", en: "Telegram, WhatsApp, Instagram and live email sending" },
  { fa: "موتور تطبیق با امتیازدهی و مقایسه پیشنهادها", en: "Matching engine with scoring and quote comparison" },
  { fa: "پرونده اسناد، بازرسی، لجستیک و قرارداد", en: "Documents, inspection, logistics and contract files" }
];

const ACCESS = [
  { fa: "رشته اتصال Postgres در DATABASE_URL", en: "Postgres connection string in DATABASE_URL" },
  { fa: "توکن ربات تلگرام و ادمین بودن در کانال‌ها", en: "Telegram bot token and channel admin rights" },
  { fa: "حساب WhatsApp Business و توکن Meta", en: "WhatsApp Business account and Meta token" },
  { fa: "صفحه تجاری اینستاگرام با دسترسی پیام", en: "Instagram business account with messaging access" },
  { fa: "کلید سرویس ایمیل و مدل زبانی", en: "Email service and language-model API keys" }
];

function groupHTML(title, items) {
  return '<article class="panel">' +
    '<div class="panel-head"><h2>' + title + '</h2><span class="muted">' + nf(items.length) + "</span></div>" +
    '<ul class="bullets">' + items.map(function (item) {
      return "<li>" + esc(L(item)) + "</li>";
    }).join("") + "</ul>" +
    "</article>";
}

function systemHTML() {
  const head = pageHead(t("navSystem"), t("systemSub"), '<button class="btn btn-quiet" data-action="system-refresh">' + t("refresh") + "</button>");

  let services = '<section class="panel"><p class="muted">' + t("systemLoading") + "</p></section>";

  if (systemInfo) {
    const items = (systemInfo.integrations || []).map(function (item) {
      const on = Boolean(item.status);
      return '<li class="integration">' +
        '<div class="integration-top">' +
        "<strong>" + esc(item.name) + "</strong>" +
        '<span class="tag tag-' + (on ? "ok" : "warn") + '">' + (on ? t("connected") : t("notConfigured")) + "</span>" +
        "</div>" +
        '<p class="muted">' + esc(L({ fa: item.needsFa, en: item.needsEn })) + "</p>" +
        '<p class="card-note mono">' + esc((item.vars || []).join(", ")) + " · " +
        '<a href="' + esc(item.link) + '" target="_blank" rel="noreferrer">' + esc(item.link) + "</a></p>" +
        "</li>";
    }).join("");

    services = '<section class="panel">' +
      '<div class="panel-head"><h2>' + t("integrationsTitle") + "</h2>" +
      '<span class="muted">' + esc(systemInfo.storage || "") + " · v" + nf(systemInfo.version || 0) + "</span></div>" +
      '<ul class="integrations">' + items + "</ul>" +
      "</section>";
  }

  return head +
    services +
    '<section class="panels">' +
    groupHTML(t("builtTitle"), BUILT) +
    groupHTML(t("missingTitle"), MISSING) +
    groupHTML(t("accessTitle"), ACCESS) +
    "</section>";
}

/* ---------------- render ---------------- */

const TABS = [
  ["dashboard", "tabDash", "grid"],
  ["inbox", "tabRfqs", "doc"],
  ["command", "navCommand", "terminal"],
  ["buyers", "tabBuyers", "users"],
  ["more", "tabMore", "more"]
];

const SHEET_VIEWS = ["overview", "rfqs", "suppliers", "carriers", "units", "deals", "alerts", "finance", "audit", "org", "system"];

function tabbarHTML() {
  const badges = {
    inbox: inbox.filter(function (message) { return message.dir === "in" && !message.read; }).length
  };

  return TABS.map(function (item) {
    if (item[0] === "more") {
      const active = SHEET_VIEWS.indexOf(ui.view) !== -1 ? " is-active" : "";
      return '<button class="tab' + active + '" data-action="more">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICON[item[2]] + "</svg>" +
        "<span>" + t(item[1]) + "</span></button>";
    }

    const active = ui.view === item[0] ? " is-active" : "";
    const badge = badges[item[0]] ? '<span class="tab-badge">' + nf(badges[item[0]]) + "</span>" : "";

    return '<button class="tab' + active + '" data-action="nav" data-view="' + item[0] + '">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICON[item[2]] + "</svg>" +
      "<span>" + t(item[1]) + "</span>" + badge + "</button>";
  }).join("");
}

function sheetHTML() {
  const rows = NAV.filter(function (item) {
    return SHEET_VIEWS.indexOf(item[0]) !== -1;
  }).map(function (item) {
    const active = ui.view === item[0] ? " is-active" : "";
    return '<button class="sheet-row' + active + '" data-action="nav" data-view="' + item[0] + '">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICON[item[2]] + "</svg>" +
      t(item[1]) +
      "</button>";
  }).join("");

  return '<div class="sheet-backdrop" data-action="sheet-close"></div>' +
    '<div class="sheet-panel" role="dialog" aria-modal="true" aria-label="' + esc(t("moreTitle")) + '">' +
    '<div class="sheet-grip"></div>' +
    '<h2 class="sheet-title">' + t("moreTitle") + "</h2>" +
    '<div class="sheet-list">' + rows + "</div>" +
    '<div class="sheet-list">' +
    '<button class="sheet-row" data-action="toggle-lang">' + t("language") +
    "<span>" + (ui.lang === "fa" ? "فارسی" : "English") + "</span></button>" +
    '<button class="sheet-row" data-action="toggle-theme">' + t("appearance") +
    "<span>" + t(ui.theme) + "</span></button>" +
    "</div>" +
    '<button class="btn btn-quiet sheet-done" data-action="sheet-close">' + t("close") + "</button>" +
    "</div>";
}

function applyI18n() {
  document.querySelectorAll("[data-i18n]").forEach(function (node) {
    node.textContent = t(node.getAttribute("data-i18n"));
  });
  document.querySelectorAll("[data-i18n-ph]").forEach(function (node) {
    node.setAttribute("placeholder", t(node.getAttribute("data-i18n-ph")));
  });
}

function renderView() {
  const map = {
    dashboard: todayHTML,
    buyer: buyerHTML,
    overview: dashboardHTML,
    units: unitsHTML,
    buyers: buyersHTML,
    suppliers: suppliersHTML,
    rfqs: rfqsHTML,
    deals: dealsHTML,
    alerts: alertsHTML,
    finance: financeHTML,
    audit: auditHTML,
    org: orgHTML,
    carriers: carriersHTML,
    system: systemHTML,
    command: secretaryHTML
  };
  const build = map[ui.view] || dashboardHTML;
  byId("view").innerHTML = build();
}

function render() {
  const root = document.documentElement;
  root.lang = ui.lang;
  root.dir = ui.lang === "fa" ? "rtl" : "ltr";
  root.setAttribute("data-theme", ui.theme);

  applyI18n();
  byId("langBtn").textContent = ui.lang === "fa" ? "EN" : "FA";
  byId("themeBtn").textContent = t(ui.theme === "dark" ? "light" : "dark");
  const tabbar = byId("tabbar");
  if (tabbar) tabbar.innerHTML = tabbarHTML();

  const sheet = byId("sheet");
  if (sheet) sheet.innerHTML = sheetHTML();

  const storage = byId("storage");
  if (storage) {
    storage.textContent = serverMode
      ? (ui.lang === "fa" ? "بانک: " : "DB: ") + serverStorage
      : (ui.lang === "fa" ? "محلی" : "Local");
  }

  renderView();

  if (ui.view === "command") scrollChat();
}

let toastTimer = null;

function toast(message) {
  const node = byId("toast");
  if (!node) return;
  node.textContent = message;
  node.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () {
    node.hidden = true;
  }, 2400);
}

/* ---------------- commands ---------------- */

function routeCommand(text) {
  const value = String(text).toLowerCase();
  if (/قیمت|quote|پیشنهاد|price/.test(value)) return "u11";
  if (/خریدار|buyer|import/.test(value)) return "u03";
  if (/تأمین|تامین|supplier|factory|کارخانه/.test(value)) return "u04";
  if (/تلگرام|telegram|واتساپ|whatsapp|اینستاگرام|instagram/.test(value)) return "u14";
  if (/حمل|لجستیک|logistic|freight|shipping/.test(value)) return "u23";
  if (/هشدار|ریسک|risk|alert|تحریم/.test(value)) return "u27";
  if (/ترجمه|translate|مکاتبه|email/.test(value)) return "u13";
  return "u01";
}

function runCommand(text) {
  const clean = String(text || "").trim();
  if (!clean) {
    toast(t("toastEmpty"));
    return;
  }

  const unitId = ui.unit || routeCommand(clean);
  const unit = state.units.find(function (item) { return item.id === unitId; }) || state.units[0];
  const id = nextId("task", "TASK");

  state.tasks.unshift({ id: id, title: clean, owner: unit.id, dueInDays: 0, status: "open" });
  unit.task = { fa: clean, en: clean };
  unit.outputs += 1;
  unit.last = 0;
  ui.draft = "";

  pushLog("فرمان مرکزی: «" + clean + "» به " + unit.name.fa + " سپرده شد", "Command center: “" + clean + "” routed to " + unit.name.en);

  saveState();
  render();
  toast(t("toastCommand") + " " + id);
}

/* ---------------- actions ---------------- */

const BUYER_FLOW = ["lead", "verified", "quoted", "negotiation", "deal"];

function onAction(event) {
  const node = event.target.closest("[data-action]");
  if (!node) return;

  const action = node.getAttribute("data-action");
  const id = node.getAttribute("data-id");

  if (action === "more") {
    const sheet = byId("sheet");
    if (sheet) sheet.hidden = false;
    return;
  }

  if (action === "sheet-close") {
    const sheet = byId("sheet");
    if (sheet) sheet.hidden = true;
    return;
  }

  if (action === "system-refresh") {
    loadSystem().then(function () {
      render();
    });
    return;
  }

  if (action === "open-buyer") {
    ui.buyerId = id;
    ui.view = "buyer";
    writeJSON(UI_KEY, { view: ui.view, lang: ui.lang, theme: ui.theme });
    render();
    window.scrollTo(0, 0);
    return;
  }

  if (action === "buyer-back") {
    ui.view = "dashboard";
    writeJSON(UI_KEY, { view: ui.view, lang: ui.lang, theme: ui.theme });
    render();
    window.scrollTo(0, 0);
    return;
  }

  if (action === "copy-message") {
    const field = byId("outreach");
    if (field) {
      const text = field.value || "";
      field.select();
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () {
          toast(t("outreachCopy") + " ✓");
        }).catch(function () {
          toast(t("outreachCopy"));
        });
      } else {
        toast(t("outreachCopy"));
      }
    }
    return;
  }

  if (action === "inbox-translate") {
    const field = byId("inboxFa");
    if (field) compose.fa = field.value;
    if (!compose.fa.trim()) return;

    if (isRisky(compose.fa)) {
      ui.risk = compose.fa;
      compose = { buyer: compose.buyer, fa: compose.fa, en: "", preview: false };
      pushLog("پیام مشکوک رد شد: " + compose.fa.slice(0, 80), "Suspicious request blocked: " + compose.fa.slice(0, 80));
      render();
      toast(t("riskToast"));
      return;
    }

    ui.risk = "";
    compose.en = toEnglish(compose.fa);
    compose.preview = true;
    render();

    if (serverMode) {
      postAction("/api/translate", { text: compose.fa }).then(function (payload) {
        if (payload && payload.en) {
          compose.en = payload.en;
          render();
        }
      }).catch(function (err) {
        console.error("translation:", err.message);
      });
    }
    return;
  }

  if (action === "inbox-send") {
    const faField = byId("inboxFa");
    const enField = byId("inboxEn");
    if (faField) compose.fa = faField.value;
    if (enField && enField.value.trim()) compose.en = enField.value;
    if (!has(compose.en)) compose.en = toEnglish(compose.fa);
    if (!compose.fa.trim() && !compose.en.trim()) return;

    const combined = compose.fa + " " + compose.en;
    if (isRisky(combined)) {
      ui.risk = combined;
      render();
      toast(t("riskToast"));
      return;
    }

    const to = compose.buyer ? (compose.buyer.name || compose.buyer.company || "IRX") : "IRX";
    const english = compose.en;
    const persian = compose.fa;

    postAction("/api/message", {
      fa: persian,
      en: english,
      buyer: to
    }).then(function () {
      openTelegram(english);
      toast(t("inboxSend"));
    }).catch(function () {
      pushInbox(persian, english, to, "out");
      openTelegram(english);
      toast(t("inboxSend"));
    });

    compose = { buyer: null, fa: "", en: "", preview: false };
    render();
    return;
  }

  if (action === "inbox-tab") {
    ui.inbox = node.getAttribute("data-value") || "in";
    renderView();
    return;
  }

  if (action === "inbox-mark") {
    const message = inbox.find(function (item) { return item.id === id; });
    if (!message || message.read) return;
    message.read = true;
    writeJSON(INBOX_KEY, inbox);
    render();
    return;
  }

  if (action === "inbox-clear") {
    compose = { buyer: null, fa: "", en: "", preview: false };
    render();
    return;
  }

  if (action === "supplier-compose" || action === "supplier-price") {
    const supplier = (state.suppliers || []).concat(state.carriers || []).find(function (item) { return item.id === id; });
    if (!supplier) return;
    ui.view = "inbox";
    ui.inbox = "out";
    compose = {
      buyer: supplier,
      fa: node.getAttribute("data-action") === "supplier-price"
        ? "سلام، " + supplier.product + " را با چه قیمتی و در چه مقدار می‌فروشید؟"
        : "سلام، در مورد " + supplier.product + " می‌خواهم در تلگرام صحبت کنیم.",
      en: "",
      preview: false
    };
    writeJSON(UI_KEY, { view: ui.view, lang: ui.lang, theme: ui.theme });
    render();
    return;
  }

  if (action === "secretary-chip") {
    runSecretary(node.getAttribute("data-text") || "");
    return;
  }

  const MUTATIONS = {
    "unit-toggle": "toastUnit",
    "buyer-advance": "toastStage",
    "task-create": "toastTask",
    "supplier-verify": "toastVerify",
    "supplier-quote": "toastTask",
    "rfq-match": "toastMatch",
    "rfq-quote": "toastQuote",
    "deal-advance": "toastAdvance",
    "alert-resolve": "toastResolved",
    "task-done": "toastDone"
  };

  if (serverMode && MUTATIONS[action]) {
    const key = MUTATIONS[action];
    serverAct(action, id).then(function () {
      toast(t(key));
    }).catch(function (err) {
      toast(t("toastOffline") + " " + err.message);
    });
    return;
  }

  if (serverMode && action === "reset") {
    postAction("/api/reset", {}).then(function (payload) {
      state = payload.data;
      serverVersion = payload.version || 0;
      render();
      toast(t("toastReset"));
    }).catch(function (err) {
      toast(t("toastOffline") + " " + err.message);
    });
    return;
  }

  if (action === "nav") {
    ui.view = node.getAttribute("data-view") || "dashboard";
    ui.draft = "";
    writeJSON(UI_KEY, { view: ui.view, lang: ui.lang, theme: ui.theme });
    document.body.classList.remove("nav-open");
    const sheet = byId("sheet");
    if (sheet) sheet.hidden = true;
    render();
    window.scrollTo(0, 0);
    return;
  }

  if (action === "sidebar") {
    document.body.classList.toggle("nav-open");
    return;
  }

  if (action === "toggle-lang") {
    ui.lang = ui.lang === "fa" ? "en" : "fa";
    writeJSON(UI_KEY, { view: ui.view, lang: ui.lang, theme: ui.theme });
    render();
    return;
  }

  if (action === "toggle-theme") {
    ui.theme = ui.theme === "dark" ? "light" : "dark";
    writeJSON(UI_KEY, { view: ui.view, lang: ui.lang, theme: ui.theme });
    render();
    return;
  }

  if (action === "reset") {
    state = irxSeedState();
    saveState();
    render();
    toast(t("toastReset"));
    return;
  }

  if (action === "unit-filter") {
    ui.unitFilter = node.getAttribute("data-value") || "all";
    renderView();
    return;
  }

  if (action === "unit-toggle") {
    const unit = state.units.find(function (item) { return item.id === id; });
    if (!unit) return;
    unit.status = unit.status === "active" || unit.status === "waiting" ? "paused" : "active";
    unit.last = 0;
    pushLog("وضعیت واحد " + unit.name.fa + " به " + unit.status + " تغییر کرد", "Unit " + unit.name.en + " set to " + unit.status);
    saveState();
    render();
    toast(t("toastUnit"));
    return;
  }

  if (action === "unit-focus") {
    const unit = state.units.find(function (item) { return item.id === id; });
    if (!unit) return;
    ui.view = "command";
    ui.unit = unit.id;
    ui.draft = L(unit.name) + ": ";
    writeJSON(UI_KEY, { view: ui.view, lang: ui.lang, theme: ui.theme });
    render();
    const textarea = byId("secretaryInput");
    if (textarea) {
      textarea.focus();
      textarea.setSelectionRange(textarea.value.length, textarea.value.length);
    }
    return;
  }

  if (action === "unit-clear") {
    ui.unit = null;
    render();
    return;
  }

  if (action === "org-report") {
    const unit = state.units.find(function (item) { return item.id === id; });
    if (!unit) return;
    ui.view = "command";
    ui.unit = unit.id;
    writeJSON(UI_KEY, { view: ui.view, lang: ui.lang, theme: ui.theme });
    render();
    runSecretary((ui.lang === "fa" ? "گزارش " : "report ") + L(unit.name));
    return;
  }

  if (action === "command-chip") {
    const text = node.getAttribute("data-text") || "";
    const textarea = byId("commandText");
    if (textarea) textarea.value = text;
    if (serverMode) {
      ui.draft = "";
      serverAct("command", null, text).then(function () {
        render();
        toast(t("toastCommand"));
      }).catch(function (err) {
        toast(t("toastOffline") + " " + err.message);
      });
      return;
    }
    runCommand(text);
    return;
  }

  if (action === "buyer-advance") {
    const buyer = state.buyers.find(function (item) { return item.id === id; });
    if (!buyer) return;
    const index = BUYER_FLOW.indexOf(buyer.stage);
    if (index === -1 || index === BUYER_FLOW.length - 1) {
      toast(t("toastAdvance"));
      return;
    }
    buyer.stage = BUYER_FLOW[index + 1];
    buyer.last = 0;
    if (buyer.stage === "verified") buyer.verified = true;
    pushLog("خریدار " + buyer.company + " به مرحله " + L(STAGE[buyer.stage]) + " رفت", "Buyer " + buyer.company + " moved to " + STAGE[buyer.stage].en);
    saveState();
    render();
    toast(t("toastStage"));
    return;
  }

  if (action === "task-create") {
    const buyer = state.buyers.find(function (item) { return item.id === id; });
    if (!buyer) return;
    const taskId = nextId("task", "TASK");
    state.tasks.unshift({
      id: taskId,
      title: (ui.lang === "fa" ? "پیگیری با " : "Follow up with ") + buyer.company,
      owner: "u03",
      dueInDays: 1,
      status: "open"
    });
    buyer.last = 0;
    pushLog("وظیفه پیگیری برای " + buyer.company + " ساخته شد", "Follow-up task created for " + buyer.company);
    saveState();
    render();
    toast(t("toastTask") + " " + taskId);
    return;
  }

  if (action === "supplier-verify") {
    const supplier = state.suppliers.find(function (item) { return item.id === id; });
    if (!supplier || supplier.level >= 3) return;
    supplier.level += 1;
    pushLog("سطح ارزیابی " + supplier.name + " به " + L(LEVEL[supplier.level]) + " رسید", "Supplier " + supplier.name + " raised to " + LEVEL[supplier.level].en);
    saveState();
    render();
    toast(t("toastVerify"));
    return;
  }

  if (action === "supplier-quote") {
    const supplier = state.suppliers.find(function (item) { return item.id === id; });
    if (!supplier) return;
    const taskId = nextId("task", "TASK");
    state.tasks.unshift({
      id: taskId,
      title: (ui.lang === "fa" ? "دریافت قیمت از " : "Request a quote from ") + supplier.name,
      owner: "u11",
      dueInDays: 2,
      status: "open"
    });
    pushLog("درخواست قیمت از " + supplier.name + " آماده شد", "Quote request prepared for " + supplier.name);
    saveState();
    render();
    toast(t("toastTask") + " " + taskId);
    return;
  }

  if (action === "rfq-match") {
    const rfq = state.rfqs.find(function (item) { return item.id === id; });
    if (!rfq) return;
    rfq.matched += 1;
    if (rfq.stage === "new") rfq.stage = "matching";
    pushLog("یک تأمین‌کننده جدید برای " + rfq.id + " تطبیق داده شد", "One more supplier matched to " + rfq.id);
    saveState();
    render();
    toast(t("toastMatch"));
    return;
  }

  if (action === "rfq-quote") {
    const rfq = state.rfqs.find(function (item) { return item.id === id; });
    if (!rfq) return;
    rfq.quotes += 1;
    if (rfq.stage === "new" || rfq.stage === "matching") rfq.stage = "quoted";
    pushLog("پیشنهاد قیمت برای " + rfq.id + " ثبت شد", "Quote logged for " + rfq.id);
    saveState();
    render();
    toast(t("toastQuote"));
    return;
  }

  if (action === "deal-advance") {
    const deal = state.deals.find(function (item) { return item.id === id; });
    if (!deal) return;
    /* The twenty stages are shared/p1.js's, the same rule the server applies to
       the same record: this page keeps no stage list of its own. Without the
       engine nothing is moved, rather than a second list deciding it. */
    if (!window.IRX_P1) {
      toast(t("toastAdvance"));
      return;
    }
    const moved = IRX_P1.advance(deal, "");
    if (!moved.ok) {
      if (moved.error) toast(moved.error);
      return;
    }
    pushLog("معامله " + deal.id + " به مرحله " + IRX_P1.label(moved.stage, true) + " رفت",
      "Deal " + deal.id + " moved to " + IRX_P1.label(moved.stage, false));
    saveState();
    render();
    toast(t("toastAdvance"));
    return;
  }

  if (action === "alert-resolve") {
    const alert = state.alerts.find(function (item) { return item.id === id; });
    if (!alert) return;
    alert.done = true;
    pushLog("هشدار رسیدگی شد: " + alert.fa, "Alert resolved: " + alert.en);
    saveState();
    render();
    toast(t("toastResolved"));
    return;
  }

  if (action === "task-done") {
    const task = state.tasks.find(function (item) { return item.id === id; });
    if (!task) return;
    task.status = "done";
    pushLog("وظیفه انجام شد: " + task.title, "Task completed: " + task.title);
    saveState();
    render();
    toast(t("toastDone"));
  }
}

/* ---------------- today: the work report ---------------- */

function todayHTML() {
  const fa = ui.lang === "fa";
  const buyers = state.buyers;
  const ready = buyers.filter(function (buyer) { return buyer.email && buyer.email.length > 3; });
  const waiting = buyers.filter(function (buyer) { return buyer.stage === "quoted" || buyer.stage === "negotiation"; });
  const mail = (typeof SITE !== "undefined" && SITE.email) ? SITE.email : "";
  const site = siteLink();

  const stats = [
    { label: t("todayBuyers"), value: nf(buyers.length), note: nf(buyers.filter(function (b) { return b.verified; }).length) + " " + t("verified") },
    { label: t("todayReady"), value: nf(ready.length), note: mail ? mail : t("notConfigured") },
    { label: t("todayWaiting"), value: nf(waiting.length), note: nf(state.deals.filter(function (d) { return d.stage !== "closed"; }).length) + " " + t("dealsInMotion") }
  ].map(function (stat) {
    return '<article class="today-stat">' +
      '<p class="kpi-label">' + stat.label + "</p>" +
      '<p class="today-value">' + stat.value + "</p>" +
      '<p class="kpi-sub">' + esc(stat.note) + "</p>" +
      "</article>";
  }).join("");

  const feed = state.log.slice(0, 8).map(function (item) {
    return '<li class="today-line"><span class="feed-dot"></span><p>' + esc(L(item)) + "</p><time>" + ago(item.at) + "</time></li>";
  }).join("");

  const agents = state.units.filter(function (unit) {
    return ["u03", "u04", "u08", "u19"].indexOf(unit.id) !== -1;
  }).map(function (unit) {
    const on = unit.status === "active";
    return '<li class="today-agent">' +
      "<div><strong>" + esc(L(unit.name)) + "</strong>" +
      '<span class="mono">' + nf(unit.outputs) + " " + t("outputs") + " · " + ago(Date.now() - unit.last * 60000) + "</span></div>" +
      '<button class="btn btn-mini" data-action="unit-toggle" data-id="' + unit.id + '">' +
      (on ? t("pause") : t("resume")) + "</button>" +
      "</li>";
  }).join("");

  return pageHead(t("navDash"), t("todaySub")) +
    '<section class="today-stats">' + stats + "</section>" +
    '<section class="panel">' +
    '<div class="panel-head"><h2>' + t("todaySender") + "</h2></div>" +
    '<p class="today-mail">' + (mail ? '<a href="mailto:' + esc(mail) + '">' + esc(mail) + "</a>" : t("notConfigured")) + "</p>" +
    '<p class="muted">' + esc(fa ? "لینک معرفی در پیام: " : "The link used in the message: ") + esc(site) + "</p>" +
    "</section>" +
    '<section class="panel">' +
    '<div class="panel-head"><h2>' + t("todayWork") + '</h2><button class="btn btn-quiet" data-action="nav" data-view="dashboard">' + t("todayOpen") + "</button></div>" +
    '<ul class="today-feed">' + (feed || '<li class="muted">' + t("empty") + "</li>") + "</ul>" +
    "</section>" +
    '<section class="panel">' +
    '<div class="panel-head"><h2>' + (fa ? "عامل‌های هوش مصنوعی" : "The AI agents") + "</h2></div>" +
    '<ul class="today-agents">' + agents + "</ul>" +
    "</section>";
}

/* ---------------- messages: inbox and sent ---------------- */

const INBOX_KEY = "irx.inbox.v1";
let inbox = readJSON(INBOX_KEY) || [];
if (!Array.isArray(inbox)) inbox = [];
let compose = { buyer: null, fa: "", en: "", preview: false };

const TRADE_WORDS = {
  "سلام": "hello", "قیمت": "price", "استعلام": "price", "پسته": "pistachios",
  "زعفران": "saffron", "خرما": "dates", "فرش": "rugs", "گلیم": "kilim",
  "پلیمر": "polymers", "قیر": "bitumen", "متانول": "methanol", "کود": "fertiliser",
  "مس": "copper", "سفال": "ceramics", "نمونه": "sample", "عکس": "photograph",
  "کاتالوگ": "catalogue", "همکاری": "cooperation", "محموله": "shipment",
  "کیفیت": "quality", "تن": "ton", "کیلو": "kg", "مذاکره": "negotiation",
  "تلگرام": "Telegram", "ارسال": "delivery", "پیش‌فاکتور": "proforma invoice",
  "بسته‌بندی": "packing", "بندر": "port", "تأمین": "supply", "کارخانه": "factory"
};

/* The hard rule: in wartime nothing about weapons or other dangerous goods is
   sent, and the file only waits for the manager to decide. */
const RISK = /(اسلحه|سلاح|جنگ‌افزار|مهمات|فشنگ|پوکه|منفجره|تی‌ان‌تی|آردی‌ایکس|موشک|راکت|پهپاد|بمب|مین|نارنجک|مسلسل|کلاش|کلت|تفنگ|گلوله|خمپاره|رادیواکتیو|اورانیوم|پلوتونیوم|هسته‌ای|شیمیایی|پیش‌ساز|پیش ساز|مخدر|تریاک|هروئین|شیشه|کوکائین|قاچاق|weapon|ammunition|explosive|missile|drone|rocket|rifle|pistol|tnt|rdx|cbrn|radioactive|uranium|plutonium|nerve agent|chemical weapon|narcotic|opium|heroin|methamphetamine|trafficking)/i;

function isRisky(text) {
  return RISK.test(String(text || ""));
}

function riskHTML(text) {
  return '<section class="panel risk" role="alert">' +
    '<div class="panel-head"><h2>' + t("riskTitle") + '</h2><span class="tag tag-bad">!</span></div>' +
    '<p>' + t("riskNote") + '</p>' +
    '<p class="risk-text">' + esc(String(text || "").slice(0, 180)) + "</p>" +
    "</section>";
}

const PRODUCT_WORDS = [
  ["پسته", "pistachios"], ["زعفران", "saffron"], ["خرما", "dates"],
  ["فرش", "rugs"], ["گلیم", "kilim"], ["قیر", "bitumen"],
  ["پلیمر", "polymers"], ["متانول", "methanol"], ["کود", "fertiliser"],
  ["مس", "copper"], ["سفال", "ceramics"], ["سنگ آهن", "iron ore"]
];

function siteLink() {
  return "https://raw.githack.com/behzadnikmanesh5-lgtm/irx/main/index.html";
}

function toEnglish(fa) {
  const text = String(fa || "");
  let product = "";
  PRODUCT_WORDS.forEach(function (pair) {
    if (text.indexOf(pair[0]) !== -1) product = pair[1];
  });

  const head = "Dear Sir or Madam,\n\n";
  const sign = "\n\nKind regards,\nBehzad Nikmanesh — IRX\nYour Trade Partner in Iran\n" + siteLink();

  if (/قیمت|استعلام|نرخ/.test(text)) {
    return head +
      "We are IRX, an independent sourcing and trade house in Iran. Please send us your best price and terms for " +
      (product || "the goods you sell") +
      ", with the quantity, packing and the destination port. We reply with a proforma within two working days." + sign;
  }

  if (/همکاری|نمایندگی|تأمین/.test(text)) {
    return head +
      "We are IRX, an independent sourcing and trade representation house in Iran, working with producers and suppliers across the country. " +
      "We would like to work with you as our supplier for " + (product || "the goods you make") +
      ". Could you send your product list, capacity, packing and the FOB price?" + sign;
  }

  if (/نمونه|عکس|کاتالوگ/.test(text)) {
    return head +
      "Could you send a sample, photographs and the specification sheet for " + (product || "the goods") +
      ", together with the minimum order and the lead time?" + sign;
  }

  return head + cleanSentence(text) + sign;
}

function cleanSentence(fa) {
  const words = String(fa || "").split(/\s+/).map(function (word) {
    const clean = word.replace(/[.,!?؛،«»"]/g, "");
    const mapped = TRADE_WORDS[clean] || (PRODUCT_WORDS.filter(function (pair) {
      return pair[0] === clean;
    })[0] || [null, clean])[1];
    if (!mapped) return clean;
    return word.replace(clean, mapped);
  });
  return words.join(" ");
}

function pushInbox(fa, en, buyer, dir) {
  inbox.unshift({
    id: "MSG-" + Date.now(),
    dir: dir,
    at: Date.now(),
    fa: fa,
    en: en,
    buyer: buyer || null,
    read: dir === "out"
  });
  writeJSON(INBOX_KEY, inbox.slice(0, 80));
  inbox = inbox.slice(0, 80);
}

function openTelegram(text) {
  const url = "https://t.me/share/url?url=" + encodeURIComponent(siteLink()) +
    "&text=" + encodeURIComponent(text);
  window.open(url, "_blank");
}

function unreadCount() {
  return inbox.filter(function (message) { return message.dir === "in" && !message.read; }).length;
}

function inboxMessage(message) {
  const unread = message.dir === "in" && !message.read;
  return '<button class="msg' + (unread ? " unread" : "") + '" data-action="inbox-mark" data-id="' + message.id + '">' +
    '<span class="msg-side">' + (message.dir === "in" ? "در" : "به") + "</span>" +
    '<div class="msg-body">' +
    "<strong>" + esc(message.buyer || "IRX") + "</strong>" +
    '<p dir="rtl" lang="fa">' + esc(message.fa) + "</p>" +
    '<p class="msg-en" dir="ltr" lang="en">' + esc(message.en) + "</p>" +
    "</div>" +
    '<div class="msg-meta">' +
    (unread ? '<span class="tick" aria-label="' + t("inboxUnread") + '"></span>' : "") +
    "<time>" + stamp(message.at) + "</time>" +
    "</div>" +
    "</button>";
}

function inboxHTML() {
  const fa = ui.lang === "fa";
  const tab = ui.inbox === "out" ? "out" : "in";
  const list = inbox.filter(function (message) {
    return tab === "out" ? message.dir === "out" : message.dir === "in";
  });

  const tabs = [
    ["in", t("inboxIn")],
    ["out", t("inboxOut")]
  ].map(function (item) {
    return '<button class="chip' + (tab === item[0] ? " is-active" : "") + '" data-action="inbox-tab" data-value="' + item[0] + '">' +
      item[1] + (item[0] === "in" && unreadCount() ? " (" + nf(unreadCount()) + ")" : "") + "</button>";
  }).join("");

  const target = compose.buyer
    ? '<div class="target">' + t("inboxTo") + " <strong>" + esc(compose.buyer.name || compose.buyer.company || "") +
      '</strong><button type="button" data-action="inbox-clear">×</button></div>'
    : "";

  return pageHead(t("tabRfqs"), t("inboxSub"), '<button class="btn btn-gold" data-action="nav" data-view="suppliers">' + t("navSuppliers") + "</button>") +
    (ui.risk ? riskHTML(ui.risk) : "") +
    '<section class="panel">' +
    '<div class="panel-head"><h2>' + t("inboxCompose") + "</h2></div>" +
    '<form id="inboxForm" class="compose">' +
    target +
    '<textarea id="inboxFa" rows="4" dir="rtl" lang="fa" placeholder="' + esc(fa ? "فارسی بنویسید؛ خودم انگلیسی‌اش را می‌سازم…" : "Write in Persian; the English is written for you…") + '">' + esc(compose.fa) + "</textarea>" +
    (compose.preview
      ? '<label class="compose-label" for="inboxEn">English before sending</label>' +
        '<textarea id="inboxEn" rows="6" dir="ltr" lang="en">' + esc(compose.en) + "</textarea>"
      : "") +
    '<div class="command-actions">' +
    '<button type="button" class="btn btn-quiet" data-action="inbox-translate">' + t("inboxTranslate") + "</button>" +
    '<button type="button" class="btn btn-gold" data-action="inbox-send">' + t("inboxSend") + "</button>" +
    "</div>" +
    "</form>" +
    "</section>" +
    '<section class="panel">' +
    '<div class="panel-head"><div class="chips">' + tabs + '</div><span class="muted">' + nf(list.length) + "</span></div>" +
    '<div class="messages">' + (list.map(inboxMessage).join("") || '<p class="muted">' + t("inboxEmpty") + "</p>") + "</div>" +
    "</section>";
}

/* ---------------- the wholesalers directory ---------------- */

function supplierRow(supplier) {
  const fa = ui.lang === "fa";
  return '<article class="supplier-row">' +
    "<div>" +
    "<strong>" + esc(supplier.name) + "</strong>" +
    '<span class="mono">' + esc(L(supplier.city)) + " · " + esc(supplier.product) + " · " + esc(supplier.capacity) + "</span>" +
    "</div>" +
    '<span class="tag tag-' + (supplier.level >= 3 ? "ok" : supplier.level >= 2 ? "gold" : "info") + '">' + esc(L(LEVEL[supplier.level])) + "</span>" +
    '<p class="supplier-phone">' + (supplier.phone ? '<a href="tel:' + esc(supplier.phone) + '">' + esc(supplier.phone) + "</a>" : t("supplierPhone")) + "</p>" +
    '<div class="card-actions">' +
    '<button class="btn btn-mini" data-action="supplier-compose" data-id="' + supplier.id + '">' + t("supplierTg") + "</button>" +
    '<button class="btn btn-mini" data-action="supplier-price" data-id="' + supplier.id + '">' + t("supplierPrice") + "</button>" +
    "</div></article>";
}

function directoryHTML() {
  const fa = ui.lang === "fa";
  const list = state.suppliers.filter(matchesQuery);

  return pageHead(t("navSuppliers"), t("suppliersSub")) +
    '<div class="search-row">' +
    '<input id="supplierSearch" type="search" autocomplete="off" class="supplier-search" placeholder="' + esc(t("supplierSearch")) + '" value="' + esc(ui.q) + '" />' +
    "</div>" +
    '<section class="panel">' +
    '<div class="panel-head"><h2>' + (fa ? "عمده‌فروشان ایران" : "Wholesalers in Iran") + '</h2><span class="muted">' + nf(list.length) + "</span></div>" +
    '<div class="suppliers">' + (list.map(supplierRow).join("") || '<p class="muted">' + t("empty") + "</p>") + "</div>" +
    "</section>";
}

function carrierRow(carrier) {
  const fa = ui.lang === "fa";
  return '<article class="supplier-row">' +
    "<div>" +
    "<strong>" + esc(carrier.name) + "</strong>" +
    '<span class="mono">' + esc(L(carrier.city)) + " · " + esc(carrier.service) + " · " + esc(carrier.capacity) + "</span>" +
    "</div>" +
    '<span class="tag tag-' + (carrier.level >= 3 ? "ok" : carrier.level >= 2 ? "gold" : "info") + '">' + esc(L(LEVEL[carrier.level])) + "</span>" +
    '<p class="supplier-phone">' + (carrier.phone ? '<a href="tel:' + esc(carrier.phone) + '">' + esc(carrier.phone) + "</a>" : t("supplierPhone")) + "</p>" +
    '<div class="card-actions">' +
    '<button class="btn btn-mini" data-action="supplier-compose" data-id="' + carrier.id + '">' + t("supplierTg") + "</button>" +
    '<button class="btn btn-mini" data-action="supplier-price" data-id="' + carrier.id + '">' + t("supplierPrice") + "</button>" +
    "</div></article>";
}

function carriersHTML() {
  const fa = ui.lang === "fa";
  const list = (state.carriers || []).filter(matchesQuery);

  return pageHead(t("navCarriers"), t("carriersSub")) +
    '<div class="search-row">' +
    '<input id="supplierSearch" type="search" autocomplete="off" class="supplier-search" placeholder="' + esc(t("supplierSearch")) + '" value="' + esc(ui.q) + '" />' +
    "</div>" +
    '<section class="panel">' +
    '<div class="panel-head"><h2>' + (fa ? "حمل، بیمه و ترخیص" : "Freight, insurance & customs") + '</h2><span class="muted">' + nf(list.length) + "</span></div>" +
    '<div class="suppliers">' + (list.map(carrierRow).join("") || '<p class="muted">' + t("empty") + "</p>") + "</div>" +
    "</section>";
}

/* ---------------- the buyers desk ---------------- */

function siteLink() {
  if (typeof SITE !== "undefined" && SITE.link) return SITE.link;
  return "https://raw.githack.com/behzadnikmanesh5-lgtm/irx/main/index.html";
}

function telegramLink() {
  if (typeof SITE !== "undefined" && SITE.telegram) return SITE.telegram;
  return "";
}

function buyerMessage(buyer) {
  const fa = ui.lang === "fa";
  const product = buyer.product || (fa ? "محصول مورد نیاز شما" : "the product you need");
  const telegram = telegramLink();
  const site = siteLink();

  if (fa) {
    return "با سلام و احترام،\n\n" +
      "ما IRX هستیم، نماینده تأمین و تجارت بینالملل در ایران. با شمار زیادی تولیدکننده و تأمینکننده ایرانی در ارتباط هستیم و با آنها کار میکنیم؛ " +
      "میتوانیم " + product + " را با کیفیت بررسیشده، اسناد کامل و قیمت رقابتی برای شما تأمین کنیم.\n\n" +
      "اگر مایل باشید، عکس و نمونه میفرستیم و پیشفاکتور را آماده میکنیم. برای مذاکره سریعتر در تلگرام در دسترس هستیم" +
      (telegram ? ": " + telegram : " (نشانی تلگرام را همینجا برایتان میفرستم).") + "\n\n" +
      "کاتالوگ ما: " + site + "\n\n" +
      "با احترام\nIRX — Your Trade Partner in Iran";
  }

  return "Dear " + (buyer.company || "Sir or Madam") + ",\n\n" +
    "We are IRX, an independent sourcing and trade representation house in Iran. We work with a wide network of Iranian producers and suppliers, " +
    "and we can source " + product + " for you with checked quality, complete documents and a competitive price.\n\n" +
    "On request we send photographs and samples, and prepare a proforma invoice. For a faster conversation we are on Telegram" +
    (telegram ? ": " + telegram : " (we will send the address with the first reply).") + "\n\n" +
    "Our catalogue: " + site + "\n\n" +
    "Kind regards,\nIRX — Your Trade Partner in Iran";
}

function leadCard(buyer) {
  const fa = ui.lang === "fa";
  return '<button class="lead" data-action="open-buyer" data-id="' + buyer.id + '">' +
    '<div class="lead-top">' +
    "<strong>" + esc(buyer.company) + "</strong>" +
    '<span class="tag tag-' + toneOf(buyer.stage) + '">' + esc(L(STAGE[buyer.stage])) + "</span>" +
    "</div>" +
    '<p class="lead-line">' + esc(L(buyer.country)) + " · " + esc(buyer.city) + " · " + esc(L(buyer.industry)) + "</p>" +
    '<p class="lead-want">' + (fa ? "میخواهد: " : "Wants: ") + esc(buyer.product) + "</p>" +
    '<div class="lead-meta"><span>' + t("score") + " " + nf(buyer.score) + "/100</span><span>" + ago(Date.now() - buyer.last * 60000) + "</span></div>" +
    "</button>";
}

function deskHTML() {
  const k = kpis();
  const fa = ui.lang === "fa";
  const list = state.buyers.filter(matchesQuery);

  const strip = '<section class="kpi-grid small">' +
    '<article class="kpi"><p class="kpi-label">' + t("kBuyers") + '</p><p class="kpi-value">' + nf(k.buyers) + "</p></article>" +
    '<article class="kpi"><p class="kpi-label">' + t("kNewRfq") + '</p><p class="kpi-value">' + nf(k.newRfq) + "</p></article>" +
    '<article class="kpi"><p class="kpi-label">' + t("kActiveDeals") + '</p><p class="kpi-value">' + nf(k.activeDeals) + "</p></article>" +
    '<article class="kpi"><p class="kpi-label">' + t("kOverdue") + '</p><p class="kpi-value">' + nf(k.overdue) + "</p></article>" +
    "</section>";

  return pageHead(t("deskTitle"), t("deskSub"), '<button class="btn btn-gold" data-action="nav" data-view="command">' + t("navCommand") + "</button>") +
    strip +
    '<section class="panel">' +
    '<div class="panel-head"><h2>' + (fa ? "برای تماس" : "To contact") + '</h2><span class="muted">' + nf(list.length) + "</span></div>" +
    '<div class="leads">' + (list.map(leadCard).join("") || emptyHTML()) + "</div>" +
    "</section>";
}

function buyerHTML() {
  const buyer = state.buyers.find(function (item) { return item.id === ui.buyerId; });
  if (!buyer) {
    ui.view = "dashboard";
    return deskHTML();
  }

  const fa = ui.lang === "fa";
  const telegram = telegramLink();
  const mail = (typeof SITE !== "undefined" && SITE.email) ? SITE.email : "";
  const report = state.log.filter(function (item) {
    return (item.fa + " " + item.en).indexOf(buyer.company) !== -1;
  }).slice(0, 5);
  const tasks = state.tasks.filter(function (task) {
    return task.title.indexOf(buyer.company) !== -1;
  });

  const specs = [
    [fa ? "شرکت" : "Company", buyer.company],
    [fa ? "کشور" : "Country", L(buyer.country) + " · " + buyer.city],
    [fa ? "زمینه فعالیت" : "Industry", L(buyer.industry)],
    [fa ? "میخواهد" : "Wants", buyer.product],
    [fa ? "مرحله" : "Stage", L(STAGE[buyer.stage])],
    [fa ? "امتیاز" : "Score", nf(buyer.score) + "/100"],
    [fa ? "آخرین تماس" : "Last contact", ago(Date.now() - buyer.last * 60000)],
    [fa ? "ایمیل" : "Email", buyer.email || "—"]
  ].map(function (row) {
    return "<div><dt>" + esc(row[0]) + "</dt><dd>" + esc(row[1]) + "</dd></div>";
  }).join("");

  const reportList = (report.length ? report : tasks.map(function (task) {
    return { fa: "وظیفه: " + task.title, en: "Task: " + task.title };
  })).map(function (item) {
    return '<li class="feed-line"><span class="feed-dot"></span>' + esc(L(item)) + "</li>";
  }).join("");

  return '<section class="page-head">' +
    '<div><p class="eyebrow">' + esc(buyer.id) + "</p><h1>" + esc(buyer.company) + "</h1>" +
    '<p class="sub">' + esc(L(buyer.country)) + " · " + esc(L(buyer.industry)) + "</p></div>" +
    '<div class="head-actions"><button class="btn btn-quiet" data-action="buyer-back">' + t("deskBack") + "</button></div>" +
    "</section>" +

    '<section class="panel"><dl class="facts wide">' + specs + "</dl>" +
    '<div class="card-actions">' +
    '<button class="btn btn-mini" data-action="task-create" data-id="' + buyer.id + '">' + t("followUp") + "</button>" +
    '<button class="btn btn-mini" data-action="buyer-advance" data-id="' + buyer.id + '">' + t("advance") + "</button>" +
    "</div></section>" +

    '<section class="panel"><div class="panel-head"><h2>' + t("outreachTitle") + "</h2></div>" +
    '<textarea id="outreach" class="outreach" rows="10">' + esc(buyerMessage(buyer)) + "</textarea>" +
    '<div class="card-actions">' +
    '<button class="btn btn-mini" data-action="copy-message">' + t("outreachCopy") + "</button>" +
    (mail ? '<a class="btn btn-mini" href="mailto:' + esc(mail) + "?subject=" + encodeURIComponent((fa ? "همکاری با IRX — " : "IRX — ") + buyer.company) + "&body=" + encodeURIComponent(buyerMessage(buyer)) + '">' + t("outreachMail") + "</a>" : "") +
    (telegram ? '<a class="btn btn-mini" href="' + esc(telegram) + '" target="_blank" rel="noreferrer">' + t("outreachTelegram") + "</a>" : "") +
    "</div></section>" +

    '<section class="panel"><div class="panel-head"><h2>' + t("reportTitle") + "</h2></div>" +
    '<ul class="feed">' + (reportList || '<li class="muted">' + t("empty") + "</li>") + "</ul></section>" +

    '<section class="panel"><div class="panel-head"><h2>' + t("orderTitle") + "</h2></div>" +
    '<form id="buyerOrder" class="command-form">' +
    '<textarea id="buyerOrderText" rows="2" placeholder="' + esc(t("secPlaceholder")) + '">' + "</textarea>" +
    '<div class="command-actions"><button class="btn btn-gold" type="submit" data-id="' + buyer.id + '">' + t("orderSend") + "</button></div>" +
    "</form></section>";
}

/* ---------------- the organisation ---------------- */

const ORG = [
  { fa: "ریاست و مدیریت", en: "Leadership & management", units: ["u01"] },
  { fa: "حراست، امنیت و حقوقی", en: "Security, safety & legal", units: ["u26", "u27", "u28"] },
  { fa: "هوش بازار و کشف فرصت", en: "Market intelligence & discovery", units: ["u02", "u07", "u08", "u09", "u20"] },
  { fa: "خریداران، قیمت و مذاکره", en: "Buyers, pricing & negotiation", units: ["u03", "u05", "u10", "u11", "u21"] },
  { fa: "تأمین، تولید و بازرسی", en: "Supply, production & inspection", units: ["u04", "u06", "u22"] },
  { fa: "ارتباطات، ترجمه و بازاریابی", en: "Communication, translation & marketing", units: ["u12", "u13", "u14", "u15", "u16", "u17", "u18", "u19"] },
  { fa: "عملیات، اسناد و لجستیک", en: "Operations, documents & logistics", units: ["u23", "u24"] },
  { fa: "مالی، نظارت و تداوم", en: "Finance, audit & continuity", units: ["u25", "u29", "u30"] }
];

function orgTone(status) {
  return status === "active" ? "ok" : status === "waiting" ? "info" : status === "paused" ? "mute" : "bad";
}

function orgRow(unit) {
  const fa = ui.lang === "fa";
  const rate = Math.max(4, Math.min(100, Number(unit.rate) || 0));

  return '<li class="org-row">' +
    '<div class="org-name">' +
    "<strong>" + esc(L(unit.name)) + "</strong>" +
    '<span class="mono">' + unit.id.toUpperCase() + " · " + t("outputs") + " " + nf(unit.outputs) + "</span>" +
    "</div>" +
    '<div class="org-task">' +
    "<p>" + esc(L(unit.task)) + "</p>" +
    '<span class="meter"><span style="width:' + rate + '%"></span></span>' +
    "</div>" +
    '<span class="tag tag-' + orgTone(unit.status) + '">' + t("status_" + unit.status) + "</span>" +
    '<div class="org-actions">' +
    '<button class="btn btn-mini" data-action="unit-focus" data-id="' + unit.id + '">' + t("orgAssign") + "</button>" +
    '<button class="btn btn-mini" data-action="org-report" data-id="' + unit.id + '">' + t("orgReport") + "</button>" +
    "</div>" +
    "</li>";
}

function orgHTML() {
  return pageHead(t("navOrg"), t("orgSub"), '<button class="btn btn-gold" data-action="nav" data-view="command">' + t("navCommand") + "</button>") +
    ORG.map(function (group) {
      const list = state.units.filter(function (unit) {
        return group.units.indexOf(unit.id) !== -1;
      });
      const active = list.filter(function (unit) { return unit.status === "active"; }).length;

      return '<section class="panel org">' +
        '<div class="panel-head">' +
        "<h2>" + esc(L(group)) + "</h2>" +
        '<span class="muted">' + nf(active) + "/" + nf(list.length) + " " + t("status_active") + "</span>" +
        "</div>" +
        '<ul class="org-list">' + list.map(orgRow).join("") + "</ul>" +
        "</section>";
    }).join("");
}

/* ---------------- the secretary ---------------- */

function pushChat(role, text, card) {
  chat.push({ role: role, at: Date.now(), text: text, card: card || null });
  chat = chat.slice(-40);
  writeJSON(CHAT_KEY, chat);
}

function stamp(at) {
  const date = new Date(Number(at) || Date.now());
  const locale = ui.lang === "fa" ? "fa-IR" : "en-GB";
  try {
    const day = date.toLocaleDateString(locale, { day: "2-digit", month: "short", year: "numeric" });
    const time = date.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
    return day + " · " + time;
  } catch (err) {
    return date.toISOString().slice(0, 16).replace("T", " · ");
  }
}

function messageHTML(message) {
  const mine = message.role === "user";
  return '<div class="bubble ' + (mine ? "me" : "sec") + '">' +
    "<p>" + esc(message.text) + "</p>" +
    (message.card
      ? '<div class="bubble-card"><span>' + esc(message.card.label) + "</span><strong>" + esc(message.card.value) + "</strong></div>"
      : "") +
    "<time>" + stamp(message.at) + "</time>" +
    "</div>";
}

function typingHTML() {
  return '<div class="bubble sec typing" aria-label="…"><span></span><span></span><span></span></div>';
}

function scrollChat() {
  const thread = byId("chatThread");
  if (thread) thread.scrollTop = thread.scrollHeight;
}

function unitFromText(text) {
  const value = String(text).toLowerCase();
  let found = null;
  state.units.forEach(function (unit) {
    if (found) return;
    const words = (L(unit.name) + " " + unit.name.fa + " " + unit.name.en)
      .toLowerCase()
      .split(/[\s،,·—\/]+/);
    const hit = words.some(function (word) {
      return word.length > 3 && value.indexOf(word) !== -1;
    });
    if (hit) found = unit;
  });
  return found;
}

function secretaryAnswer(text) {
  const value = String(text).toLowerCase();
  const fa = ui.lang === "fa";
  const k = kpis();

  if (/^(سلام|درود|hi|hello|hey|salam)/.test(value.trim())) {
    return {
      text: fa
        ? "سلام. من منشی IRX هستم: درخواستها را ثبت میکنم، تأمینکننده و خریدار را پیدا میکنم، قیمت میگیرم و پرونده را تا معامله دنبال میکنم. بپرسید: «وضعیت»، «خریداران»، «تأمینکنندگان»، «معاملات»، «هشدارها»، «مالی»."
        : "Hello. I am the IRX secretary: I file requests, find suppliers and buyers, collect prices and follow a file to the deal. Try “status”, “buyers”, “suppliers”, “deals”, “alerts” or “finance”."
    };
  }

  if (/چه کار|کمک|help|what can you|abilities/.test(value)) {
    return {
      text: fa
        ? "اینها را میتوانم: ۱) ثبت دستور و سپردن آن به واحد مربوطه ۲) گزارش وضعیت، خریداران، تأمینکنندگان، درخواستها و معاملات ۳) نشان دادن هشدارها و وظایف ۴) خلاصه مالی ۵) توقف یا ادامهی یک واحد. هر کدام را بنویسید."
        : "I can: 1) file an order and hand it to the right unit; 2) report status, buyers, suppliers, requests and deals; 3) show alerts and tasks; 4) summarise the money; 5) pause or resume a unit. Ask for any of them."
    };
  }

  if (/وضعیت|خلاصه|گزارش|status|overview|summary|how are/.test(value)) {
    return {
      text: fa
        ? "الان " + nf(k.buyers) + " خریدار (" + nf(k.verifiedBuyers) + " معتبر)، " + nf(k.suppliers) + " تأمینکننده (" + nf(k.evaluated) + " ارزیابی‌شده)، " + nf(k.newRfq) + " درخواست جدید، " + nf(k.activeDeals) + " معامله در جریان و " + nf(k.openAlerts) + " هشدار باز. کدام را باز کنم؟"
        : "Right now: " + nf(k.buyers) + " buyers (" + nf(k.verifiedBuyers) + " verified), " + nf(k.suppliers) + " suppliers (" + nf(k.evaluated) + " evaluated), " + nf(k.newRfq) + " new requests, " + nf(k.activeDeals) + " deals in motion and " + nf(k.openAlerts) + " open alerts. Which should I open?"
    };
  }

  if (/خریدار|buyer|importer/.test(value) && !/قیمت|quote|price/.test(value)) {
    const list = state.buyers.slice(0, 4);
    return {
      text: fa
        ? "خریداران در پرونده: " + list.map(function (buyer) {
            return buyer.company + " (" + L(buyer.country) + "، " + t("stage") + " " + L(STAGE[buyer.stage]) + ")";
          }).join(" · ") + ". یکی را بگویید تا پروندهاش را باز کنم."
        : "Buyers on file: " + list.map(function (buyer) {
            return buyer.company + " (" + L(buyer.country) + ", " + L(STAGE[buyer.stage]) + ")";
          }).join(" · ") + ". Name one and I open the file."
    };
  }

  if (/تأمین|تامین|supplier|factory|کارخانه/.test(value) && !/قیمت|quote|price/.test(value)) {
    const list = state.suppliers.slice(0, 4);
    return {
      text: fa
        ? "تأمین‌کنندگان: " + list.map(function (supplier) {
            return supplier.name + " (" + L(supplier.city) + "، " + L(LEVEL[supplier.level]) + ")";
          }).join(" · ") + ". اطلاعات تماس محرمانه است؛ با دستور شما درخواست قیمت می‌فرستم."
        : "Suppliers: " + list.map(function (supplier) {
            return supplier.name + " (" + L(supplier.city) + ", " + L(LEVEL[supplier.level]) + ")";
          }).join(" · ") + ". Contacts stay confidential; on your order I request a price."
    };
  }

  if (/معامله|deal|contract/.test(value)) {
    const list = state.deals.filter(function (deal) { return deal.stage !== "closed"; }).slice(0, 4);
    return {
      text: fa
        ? "در جریان: " + list.map(function (deal) {
            return deal.id + " " + deal.product + " (" + L(STAGE[deal.stage]) + "، " + money(deal.value) + ")";
          }).join(" · ")
        : "In motion: " + list.map(function (deal) {
            return deal.id + " " + deal.product + " (" + L(STAGE[deal.stage]) + ", " + money(deal.value) + ")";
          }).join(" · ")
    };
  }

  if (/درخواست|rfq|request|tender/.test(value)) {
    const list = state.rfqs.filter(function (rfq) { return rfq.stage === "new" || rfq.stage === "matching"; }).slice(0, 4);
    return {
      text: fa
        ? "درخواست‌های باز: " + list.map(function (rfq) {
            return rfq.id + " " + rfq.product + " (" + rfq.qty + "، " + esc(L(rfq.dest)) + ")";
          }).join(" · ")
        : "Open requests: " + list.map(function (rfq) {
            return rfq.id + " " + rfq.product + " (" + rfq.qty + ", " + L(rfq.dest) + ")";
          }).join(" · ")
    };
  }

  if (/مالی|درآمد|هزینه|سود|finance|money|revenue|profit|cost/.test(value)) {
    return {
      text: fa
        ? "درآمد خدماتی " + money(k.revenue) + "، هزینه‌های ماه " + money(k.costs) + " و سود " + money(k.profit) + ". کمیسیون معاملات بسته‌شده " + money(k.commission) + " و در انتظار " + money(k.expected) + "."
        : "Service revenue " + money(k.revenue) + ", monthly costs " + money(k.costs) + ", profit " + money(k.profit) + ". Commission closed " + money(k.commission) + ", pending " + money(k.expected) + "."
    };
  }

  if (/محصول|کالا|product|catalog|صنعت/.test(value)) {
    const groups = state.products.slice(0, 6).map(function (product) { return L(product); });
    return {
      text: fa
        ? "گروه‌های فعال: " + groups.join(" · ") + ". برای هر کدام تأمین‌کننده و درخواست واقعی داریم."
        : "Live groups: " + groups.join(" · ") + ". We have suppliers and real requests behind each one."
    };
  }

  if (/گزارش|report/.test(value)) {
    const unit = unitFromText(value) || state.units.find(function (item) { return item.id === ui.unit; });
    if (unit) {
      const open = state.tasks.filter(function (task) {
        return task.owner === unit.id && task.status !== "done";
      });
      return {
        text: fa
          ? L(unit.name) + ": " + t("status_" + unit.status) + "، " + t("outputs") + " " + nf(unit.outputs) + "، " + t("successRate") + " " + nf(unit.rate) + "٪، " + t("costMonth") + " " + money(unit.monthCost) + "، " + nf(open.length) + " وظیفه باز. کار جاری: " + L(unit.task)
          : L(unit.name) + ": " + t("status_" + unit.status) + ", outputs " + nf(unit.outputs) + ", success " + nf(unit.rate) + "%, month cost " + money(unit.monthCost) + ", " + nf(open.length) + " open tasks. Current task: " + L(unit.task)
      };
    }
  }

  if (/هشدار|alert/.test(value)) {
    const list = state.alerts.filter(function (alert) { return !alert.done; }).slice(0, 3);
    if (!list.length) {
      return { text: fa ? "هشدار بازی نمانده؛ همه رسیدگی شده‌اند." : "No open alerts: all resolved." };
    }
    return { text: (fa ? "مهم‌ترین‌ها: " : "The most important: ") + list.map(function (alert) { return L(alert); }).join(" · ") };
  }

  if (/وظیفه|کارها|کارهای|task|files/.test(value)) {
    const open = state.tasks.filter(function (task) { return task.status !== "done"; });
    return {
      text: fa
        ? nf(open.length) + " وظیفه باز دارید و " + nf(k.overdue) + " تا عقب‌افتاده است."
        : nf(open.length) + " open tasks, " + nf(k.overdue) + " of them overdue."
    };
  }

  if (/متوقف|توقف|ادامه|pause|resume/.test(value)) {
    const unit = unitFromText(value);
    if (!unit) {
      return { text: fa ? "کدام واحد را متوقف یا ادامه کنم؟ نامش را بنویسید." : "Which unit should I pause or resume? Name it." };
    }
    return { pauseUnit: unit.id };
  }

  if (/برو|باز کن|show|open |go to|take me/.test(value)) {
    const map = [
      [/تعامل|deal/, "deals"],
      [/خریدار|buyer/, "buyers"],
      [/تأمین|تامین|supplier/, "suppliers"],
      [/هشدار|alert/, "alerts"],
      [/مالی|finance/, "finance"],
      [/واحد|unit/, "units"],
      [/اتصال|integration|status/, "system"]
    ];
    let view = null;
    map.forEach(function (pair) {
      if (!view && pair[0].test(value)) view = pair[1];
    });
    if (view) return { view: view };
  }

  if (/قیمت|quote|price/.test(value)) {
    return { order: text, quote: true };
  }

  return { order: text };
}

async function runSecretary(text) {
  const clean = String(text || "").trim();
  if (!clean) return;

  pushChat("user", clean);
  thinking = true;
  render();

  const answer = secretaryAnswer(clean);
  const fa = ui.lang === "fa";
  let replyText = answer.text || "";
  let card = null;

  if (answer.order) {
    const forced = ui.unit ? state.units.find(function (item) { return item.id === ui.unit; }) : null;
    const unitId = forced ? forced.id : routeCommand(answer.order);
    const unit = state.units.find(function (item) { return item.id === unitId; }) || state.units[0];

    if (serverMode) {
      try {
        await serverAct("command", null, answer.order, forced ? forced.id : null);
      } catch (err) {
        toast(t("toastOffline") + " " + err.message);
      }
    } else {
      runCommand(answer.order);
    }

    const task = state.tasks[0];
    card = { label: fa ? "وظیفه" : "Task", value: task ? task.id : "—" };
    replyText = fa
      ? "ثبت شد و به «" + L(unit.name) + "» سپرده شد. امروز پیگیری می‌شود و نتیجه را همین‌جا گزارش می‌دهم."
      : "Filed and handed to " + L(unit.name) + ". It is followed up today, and I report the result here.";
    ui.unit = null;
  }

  if (answer.pauseUnit) {
    const unit = state.units.find(function (item) { return item.id === answer.pauseUnit; });
    if (serverMode) {
      try {
        await serverAct("unit-toggle", unit.id);
      } catch (err) {
        toast(t("toastOffline") + " " + err.message);
      }
    } else {
      unit.status = unit.status === "active" || unit.status === "waiting" ? "paused" : "active";
      unit.last = 0;
      pushLog("وضعیت واحد " + unit.name.fa + " به " + unit.status + " تغییر کرد", "Unit " + unit.name.en + " set to " + unit.status);
      saveState();
    }
    replyText = fa
      ? "وضعیت «" + L(unit.name) + "» به " + t("status_" + unit.status) + " تغییر کرد."
      : "Unit " + L(unit.name) + " is now " + t("status_" + unit.status) + ".";
  }

  if (answer.view) {
    ui.view = answer.view;
    writeJSON(UI_KEY, { view: ui.view, lang: ui.lang, theme: ui.theme });
    replyText = fa ? "باز شد؛ بالای صفحه." : "Opened, at the top.";
  }

  if (answer.quote && replyText) {
    replyText += fa
      ? " قیمت هر محصول روی درخواست است؛ پیش‌فاکتور را برایتان آماده می‌کنم."
      : " Every price is quoted on request; I prepare a proforma for you.";
  }

  thinking = false;
  pushChat("sec", replyText, card);
  render();
}

function secretaryHTML() {
  const fa = ui.lang === "fa";
  const greeting = chat.length
    ? ""
    : '<div class="bubble sec"><p>' + t("secHello") + "</p></div>";
  const messages = chat.map(messageHTML).join("");
  const suggestions = [t("chip2"), t("chip1"), t("chip3")].map(function (chip) {
    return '<button class="chip" data-action="secretary-chip" data-text="' + esc(chip) + '">' + esc(chip) + "</button>";
  }).join("");

  const open = state.tasks.filter(function (task) { return task.status !== "done"; }).slice(0, 4);

  return pageHead(t("navCommand"), t("commandSub")) +
    '<section class="chat">' +
    '<div class="chat-head">' +
    '<span class="chat-avatar" aria-hidden="true">' +
    '<svg viewBox="0 0 32 32" width="22" height="22"><path d="M16 2 30 10v12L16 30 2 22V10z" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M16 9 22 13v6l-6 4-6-4v-6z" fill="currentColor"/></svg>' +
    "</span>" +
    '<div class="chat-id"><strong>' + (fa ? "منشی IRX" : "IRX Secretary") + "</strong><span>" + t("secOnline") + "</span></div>" +
    "</div>" +
    '<div class="chat-thread" id="chatThread">' + greeting + messages + (thinking ? typingHTML() : "") + "</div>" +
    '<div class="chips">' + suggestions + "</div>" +
    '<form id="secretaryForm" class="composer">' +
    (ui.unit
      ? '<div class="target">' + t("orgTarget") + " <strong>" +
        esc(L(state.units.find(function (item) { return item.id === ui.unit; }) || { fa: "", en: "" })) +
        '</strong><button type="button" data-action="unit-clear">' + t("orgClear") + "</button></div>"
      : "") +
    '<textarea id="secretaryInput" rows="1" placeholder="' + esc(t("secPlaceholder")) + '"></textarea>' +
    '<button class="composer-send" type="submit" aria-label="' + t("secSend") + '">↑</button>' +
    "</form>" +
    "</section>" +
    (open.length
      ? '<section class="panel"><div class="panel-head"><h2>' + t("secOrders") + '</h2><span class="muted">' + nf(open.length) + "</span></div>" + tasksMiniHTML() + "</section>"
      : "");
}

function onSubmit(event) {
  if (event.target && event.target.id === "inboxForm") {
    event.preventDefault();
    const button = document.querySelector('[data-action="inbox-send"]');
    if (button) onAction({ target: button });
    return;
  }

  if (event.target && event.target.id === "buyerOrder") {
    event.preventDefault();
    const input = byId("buyerOrderText");
    const text = input ? input.value.trim() : "";
    if (input) input.value = "";
    if (!text) return;

    const buyer = state.buyers.find(function (item) { return item.id === ui.buyerId; });
    const order = (buyer ? buyer.company + " — " : "") + text;

    if (serverMode) {
      serverAct("command", null, order).then(function () {
        render();
        toast(t("toastCommand"));
      }).catch(function (err) {
        toast(t("toastOffline") + " " + err.message);
      });
    } else {
      runCommand(order);
    }
    return;
  }

  if (event.target && event.target.id === "secretaryForm") {
    event.preventDefault();
    const input = byId("secretaryInput");
    const text = input ? input.value : "";
    if (input) input.value = "";
    runSecretary(text);
  }
}

function init() {
  const search = byId("search");
  if (search) {
    search.addEventListener("input", function (event) {
      ui.q = event.target.value;
      renderView();
    });
  }

  document.addEventListener("click", onAction);
  document.addEventListener("submit", onSubmit);
  document.addEventListener("input", function (event) {
    if (event.target && event.target.id === "supplierSearch") {
      ui.q = event.target.value;
      renderView();
      const again = byId("supplierSearch");
      if (again) {
        again.focus();
        again.setSelectionRange(again.value.length, again.value.length);
      }
    }
  });

  Promise.all([loadServer(), loadSystem()]).then(function () {
    render();
  });
}

document.addEventListener("DOMContentLoaded", init);
