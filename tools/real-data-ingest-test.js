/* IRX — bounded real-data ingestion demonstration on a disposable PostgreSQL.

   The two fixtures under tools/fixtures/ are unmodified public API responses
   captured on 2026-12-30: GLEIF LEI records for the legal-name query
   "MAERSK A/S" and Wikidata entity search for "Maersk" (both `free_open`, CC0,
   no key). They are replayed through the same controlled fetch, extractor,
   discovery register, validation, duplicate review, recheck and audit paths
   the acquisition desk uses, without network access.

   What this proves: the bounded pipeline runs on real public-source responses
   and persists the resulting discovered leads in a disposable PostgreSQL with
   provenance, retrieval date, licence, flags and confidence preserved; the
   duplicate, ambiguous-review, recheck, change-detection, failure and recovery
   paths all behave as coded. What it does not prove: a populated production
   market database. Production is not opened, no source is approved there, no
   live channel or message is used, and the records are legal-entity records
   whose trade role is not established (lead only, never verified companies,
   suppliers or offers).

   Runs only when IRX_PG_TEST_URL is set, only on a local or test database,
   and drops that database's public schema. It never opens DATABASE_URL and
   never touches the live database. The source approvals it makes live in the
   disposable test database only; production source approval stays the
   owner's decision. */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const URL_ = String(process.env.IRX_PG_TEST_URL || "").trim();
const FIXTURES = path.join(__dirname, "fixtures");
const CAPTURED_AT = "2026-12-30";
const OWNER = { role: "owner", id: "REAL-DATA-DEMO-OWNER" };
const MANAGER = { role: "manager", id: "REAL-DATA-DEMO-MANAGER" };
const SIGNING_KEY = "real-data-demo-signing-key-0000000000";
const failures = [];
let passed = 0;

const FIXTURE_SPECS = [
  { sourceId: "gleif", file: "gleif-maersk-as.json", query: "MAERSK A/S",
    url: "https://api.gleif.org/api/v1/lei-records?filter%5Bentity.legalName%5D=MAERSK%20A%2FS&page%5Bsize%5D=2",
    license: "GLEIF open data (CC0)" },
  { sourceId: "wikidata", file: "wikidata-maersk.json", query: "Maersk",
    url: "https://www.wikidata.org/w/api.php?action=wbsearchentities&search=Maersk&language=en&format=json&limit=2&type=item",
    license: "CC0" }
];

function ok(name, condition, detail) {
  if (condition) { passed += 1; return; }
  failures.push(name + (detail ? " (" + String(detail).slice(0, 220) + ")" : ""));
}

function wait(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }

function safe(raw) {
  let parsed = null;
  try { parsed = new URL(raw); } catch (err) { return { ok: false, why: "not a URL" }; }
  if (!/^postgres(ql)?:$/.test(parsed.protocol)) return { ok: false, why: "not a postgres URL" };
  const host = parsed.hostname || "";
  const database = (parsed.pathname || "").replace(/^\//, "");
  if (!database) return { ok: false, why: "no database name" };
  const local = host === "localhost" || host === "127.0.0.1" || host === "::1" ||
    host === "[::1]";
  if (!local && !/test/i.test(database)) {
    return { ok: false, why: "not localhost and the database name has no 'test': refusing" };
  }
  if (String(process.env.DATABASE_URL || "").trim() === raw) {
    return { ok: false, why: "it is the same string as DATABASE_URL: refusing the live one" };
  }
  return { ok: true, database: database };
}

/* The transport and resolver of the replay: the real fetch controller checks
   the URL, domain, scheme and a public resolution answer, then calls this
   transport, which returns the captured fixture text (or a chosen status). */
function replay(spec, bodyText, status, seen) {
  return async function (url, options) {
    if (seen) seen.push(String(url));
    return {
      status: status || 200,
      headers: { get: function (name) {
        const key = String(name).toLowerCase();
        if (key === "content-type") return "application/json";
        if (key === "content-length") return String(Buffer.byteLength(bodyText));
        return "";
      } },
      text: async function () { return bodyText; }
    };
  };
}

async function publicResolve(host) {
  return [{ address: "93.184.216.34", family: 4 }];
}

/* The normalization of one extracted GLEIF candidate: fields from the
   extractor only, nothing invented, provenance and flags kept in evidence. */
function normalizeGleif(candidate, spec) {
  const flags = Array.isArray(candidate.reviewFlags) ? candidate.reviewFlags.slice() : [];
  const confidence = sourcefetch.confidenceOf(candidate.name, spec.query);
  const evidence = [
    "GLEIF LEI record",
    "legal form " + (candidate.legalForm || "n/a"),
    "registration " + (candidate.legalStatus || "n/a"),
    "entity " + (candidate.entityStatus || "n/a"),
    "flags " + flags.join(","),
    "license " + spec.license,
    "fixture sha256 " + spec.sha256.slice(0, 16),
    "captured " + CAPTURED_AT,
    "trade role not established",
    "isolated test database, not production"
  ].join("; ").slice(0, 390);
  return {
    kind: "supplier",
    company: String(candidate.name || "").trim(),
    officialName: String(candidate.name || "").trim(),
    country: String(candidate.country || "").toUpperCase(),
    city: candidate.city || "",
    registryIds: (candidate.registryIds || []).slice(0, 5),
    sourceId: spec.sourceId,
    sourceUrl: candidate.sourceUrl || "",
    evidence: evidence,
    note: "real public GLEIF fixture; trade role not established; isolated demo record",
    confidence: confidence,
    flags: flags,
    complete: Boolean(candidate.name) && /^[A-Z]{2}$/.test(String(candidate.country || "").toUpperCase()) &&
      Array.isArray(candidate.registryIds) && candidate.registryIds.length > 0 &&
      Boolean(sourcefetch.safeUrl(candidate.sourceUrl))
  };
}

function classifySources(registry) {
  const out = { free_open: 0, free_key: 0, terms_review: 0, paid: 0, total: 0 };
  registry.SOURCES.forEach(function (one) {
    out.total += 1;
    if (out[one.access] !== undefined) out[one.access] += 1;
  });
  return out;
}

let sourcefetch = null;

async function main() {
  if (!URL_) {
    console.log("[irx] real-data-ingest: skipped (IRX_PG_TEST_URL is not set)");
    return;
  }
  const checked = safe(URL_);
  if (!checked.ok) {
    console.error("[irx] real-data-ingest: " + checked.why + "; nothing ran");
    process.exit(1);
  }
  sourcefetch = require("../server/sourcefetch.js");
  const registry = require("../server/registry.js");
  const acquisition = require("../server/acquisition.js");
  const parties = require("../server/parties.js");
  const { Client, Pool } = require("pg");
  let pool = new Pool({ connectionString: URL_, ssl: false, max: 2 });
  let pool2 = null;

  const stats = {
    environment: { database: "disposable PostgreSQL (IRX_PG_TEST_URL)", productionAccessed: false },
    registryClassification: null,
    fixtures: [],
    real: {
      sourceResponsesParsed: 0, candidatesAcquired: 0, acceptedForPersistence: 0,
      rejectedAtNormalization: 0, leadsPersistedInTestDb: 0, leadsValidated: 0,
      confirmed: 0, flagged: 0, directDuplicatesRefused: 0,
      rechecks: { fetched: 0, changed: 0, failed: 0, recoveredSame: 0 },
      persistedInProduction: 0
    },
    synthetic: {
      demoSeedRowsInTestDb: 0, testCandidatesEvaluated: 0, testCandidatesPersistedAsLeads: 0,
      reviewProbeRecords: 0, validationErrorProbes: 0
    },
    reviews: { opened: 0, approved: 0, rejected: 0, pending: 0 },
    errorsHandled: 0,
    sourcesTested: [],
    countriesRepresented: [],
    categoriesRepresented: [],
    sourcesApprovedInTestDbOnly: [],
    sourcesLeftProposed: []
  };

  try {
    /* ---- 1. Fresh disposable schema, then migrations 001 to 005 by the real run ---- */
    const client = new Client({ connectionString: URL_, ssl: false });
    await client.connect();
    try {
      await client.query("drop schema public cascade");
      await client.query("create schema public");
    } finally {
      await client.end();
    }
    const db = require("../server/db.js");
    await db.ensure(pool);
    const migrate = require("./migrate.js");
    const savedEnv = {
      IRX_ENV: process.env.IRX_ENV,
      DATABASE_URL_DEV: process.env.DATABASE_URL_DEV,
      IRX_MIGRATE: process.env.IRX_MIGRATE,
      IRX_DEV_DB_FINGERPRINT: process.env.IRX_DEV_DB_FINGERPRINT,
      BACKUP_SIGNING_KEY: process.env.BACKUP_SIGNING_KEY,
      IRX_MIGRATE_COLUMNS: process.env.IRX_MIGRATE_COLUMNS
    };
    process.env.IRX_ENV = "preview";
    process.env.IRX_MIGRATE = "1";
    process.env.DATABASE_URL_DEV = URL_;
    process.env.IRX_DEV_DB_FINGERPRINT = migrate.fingerprint(URL_);
    process.env.BACKUP_SIGNING_KEY = SIGNING_KEY;
    process.env.IRX_MIGRATE_COLUMNS = "1";
    let migrated = "";
    try { await migrate.run(); }
    catch (err) { migrated = String((err && err.message) || err); }
    function restoreEnv(key, value) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    restoreEnv("IRX_ENV", savedEnv.IRX_ENV);
    restoreEnv("DATABASE_URL_DEV", savedEnv.DATABASE_URL_DEV);
    restoreEnv("IRX_MIGRATE", savedEnv.IRX_MIGRATE);
    restoreEnv("IRX_DEV_DB_FINGERPRINT", savedEnv.IRX_DEV_DB_FINGERPRINT);
    restoreEnv("BACKUP_SIGNING_KEY", savedEnv.BACKUP_SIGNING_KEY);
    restoreEnv("IRX_MIGRATE_COLUMNS", savedEnv.IRX_MIGRATE_COLUMNS);
    ok("real-data-ingest: migrations 001 to 005 run on the disposable database",
      migrated === "", migrated);
    await db.ensure(pool);

    await parties.attach(pool);
    await acquisition.attach(pool);

    /* ---- 2. Source registry classification (31 built-in sources) ---- */
    const classification = classifySources(registry);
    stats.registryClassification = classification;
    ok("real-data-ingest: the 31 built-in sources are classified 4/2/23/2 by access",
      classification.total === 31 && classification.free_open === 4 &&
      classification.free_key === 2 && classification.terms_review === 23 &&
      classification.paid === 2, JSON.stringify(classification));

    /* ---- 3. Approve the two free_open sources in the disposable test database only ---- */
    for (const spec of FIXTURE_SPECS) {
      const approved = await acquisition.sourceApprove({ id: spec.sourceId,
        decision: "approved", by: "real-data-demo-owner",
        reason: "isolated real-data demonstration: free_open, CC0, no key; test database only" }, OWNER);
      ok("real-data-ingest: source " + spec.sourceId + " approved in the test database only",
        approved.ok === true && approved.source && approved.source.status === "approved" &&
        approved.source.access === "free_open", JSON.stringify(approved).slice(0, 200));
      stats.sourcesApprovedInTestDbOnly.push(spec.sourceId);
    }

    /* ---- 4. Parse, normalize and replay the controlled fetch of each fixture ---- */
    for (const spec of FIXTURE_SPECS) {
      const raw = fs.readFileSync(path.join(FIXTURES, spec.file), "utf8");
      spec.raw = raw;
      spec.bytes = Buffer.byteLength(raw);
      spec.sha256 = crypto.createHash("sha256").update(raw).digest("hex");
      const parsed = sourcefetch.extract(spec.sourceId, raw);
      const candidates = parsed.ok && Array.isArray(parsed.candidates) ? parsed.candidates : [];
      ok("real-data-ingest: fixture " + spec.file + " parses through the source extractor",
        parsed.ok === true && candidates.length > 0,
        JSON.stringify(parsed).slice(0, 200));
      spec.candidates = candidates;
      stats.real.sourceResponsesParsed += 1;
      stats.real.candidatesAcquired += candidates.length;
      if (stats.sourcesTested.indexOf(spec.sourceId) === -1) stats.sourcesTested.push(spec.sourceId);
      stats.fixtures.push({ sourceId: spec.sourceId, file: spec.file, bytes: spec.bytes,
        sha256: spec.sha256, capturedAt: CAPTURED_AT, license: spec.license,
        query: spec.query, url: spec.url, candidates: candidates.length });

      /* The controlled fetch replay: URL/domain/scheme/public-address checks
         run for real; only the transport answer is the captured fixture. */
      const requested = [];
      const probe = await acquisition.probe({ sourceId: spec.sourceId, name: spec.query }, OWNER,
        { transport: replay(spec, raw, 200, requested), resolve: publicResolve });
      spec.probe = probe;
      spec.requested = requested;
      ok("real-data-ingest: controlled fetch probe of " + spec.sourceId +
        " uses the prepared query on the source domain and parses " + candidates.length + " candidates",
        probe.ok === true && probe.probed === true && probe.count === candidates.length &&
        requested.length === 1 && requested[0].indexOf("https://") === 0 &&
        requested[0].indexOf(spec.sourceId === "gleif" ? "api.gleif.org" : "www.wikidata.org") !== -1 &&
        Boolean(probe.source) && probe.source.id === spec.sourceId,
        JSON.stringify({ probe: probe.count, requested: requested, error: probe.error }).slice(0, 240));
    }

    /* A malformed answer is refused, not turned into a record. */
    const malformed = sourcefetch.extract("gleif", "{\"data\": [");
    ok("real-data-ingest: a malformed source answer is refused by the extractor",
      malformed.ok === false && /not JSON/.test(String(malformed.error)));
    stats.errorsHandled += 1;

    /* ---- 5. GLEIF real candidates: discover, validate, duplicate, recheck ---- */
    const gleifSpec = FIXTURE_SPECS[0];
    const gleifCandidates = gleifSpec.probe.candidates;
    ok("real-data-ingest: GLEIF fixture yields the two captured DK legal entities with flags",
      gleifCandidates.length === 2 &&
      gleifCandidates[0].name === "Maersk A/S" &&
      gleifCandidates[0].country === "DK" &&
      gleifCandidates[0].lei === "254900BLYIXBFFRLUJ90" &&
      gleifCandidates[0].legalStatus === "ISSUED" &&
      gleifCandidates[0].entityStatus === "ACTIVE" &&
      gleifCandidates[0].reviewFlags.indexOf("trade_role_not_established") !== -1 &&
      gleifCandidates[1].name === "Mærsk-Andersen A/S" &&
      gleifCandidates[1].country === "DK" &&
      gleifCandidates[1].reviewFlags.indexOf("registration_not_issued") !== -1,
      JSON.stringify(gleifCandidates.map(function (one) {
        return { name: one.name, country: one.country, flags: one.reviewFlags };
      })).slice(0, 240));

    const persisted = [];
    for (const candidate of gleifCandidates) {
      const lead = normalizeGleif(candidate, gleifSpec);
      if (!lead.complete) {
        stats.real.rejectedAtNormalization += 1;
        continue;
      }
      const body = { kind: lead.kind, company: lead.company, officialName: lead.officialName,
        country: lead.country, city: lead.city, registryIds: lead.registryIds,
        sourceId: lead.sourceId, sourceUrl: lead.sourceUrl, evidence: lead.evidence,
        note: lead.note, confidence: lead.confidence };
      const made = await acquisition.discover(body, OWNER);
      ok("real-data-ingest: discovered lead for " + lead.company,
        made.ok === true && made.lead && made.lead.id.indexOf("LEAD-") === 0 &&
        made.lead.origin === "source" && made.lead.sourceId === "gleif" &&
        made.lead.status === "discovered" && made.lead.partyId === "" &&
        made.lead.validation.status === "unverified" &&
        made.lead.registryIds.indexOf(lead.registryIds[0]) !== -1 &&
        made.lead.evidence.indexOf("fixture sha256") !== -1 &&
        made.lead.evidence.indexOf("captured " + CAPTURED_AT) !== -1 &&
        made.lead.evidence.indexOf("CC0") !== -1,
        JSON.stringify(made).slice(0, 260));
      if (!made.ok || !made.lead) { stats.real.rejectedAtNormalization += 1; continue; }
      stats.real.acceptedForPersistence += 1;
      persisted.push({ lead: made.lead, leadInput: lead, candidate: candidate });

      /* Validation is the manager's status on the lead's own source check,
         never a company verification and never a supplier claim. */
      const clean = candidate.reviewFlags.indexOf("registration_not_issued") === -1 &&
        candidate.reviewFlags.indexOf("entity_not_active") === -1 &&
        candidate.reviewFlags.indexOf("missing_name") === -1 &&
        candidate.reviewFlags.indexOf("missing_country") === -1 &&
        candidate.reviewFlags.indexOf("missing_source_id") === -1;
      const validationStatus = clean ? "confirmed" : "flagged";
      const validated = await acquisition.validate({
        id: made.lead.id, status: validationStatus, confidence: lead.confidence,
        note: clean
          ? "isolated demo review: GLEIF source fields checked (ACTIVE, ISSUED); trade role not established"
          : "isolated demo review: GLEIF registration is not ISSUED or an identifying field is missing; trade role not established"
      }, MANAGER);
      ok("real-data-ingest: validation of " + lead.company + " recorded as " + validationStatus,
        validated.ok === true && validated.lead.validation.status === validationStatus &&
        validated.lead.status === "discovered" && validated.lead.partyId === "" &&
        validated.lead.validation.confidence === lead.confidence,
        JSON.stringify(validated).slice(0, 220));
      stats.real.leadsValidated += 1;
      if (validationStatus === "confirmed") stats.real.confirmed += 1;
      else stats.real.flagged += 1;

      /* Discovering the same real record again is refused as a definite duplicate. */
      const again = await acquisition.discover(body, OWNER);
      ok("real-data-ingest: a second discovery of " + lead.company + " is refused as a definite duplicate",
        again.ok === false && again.duplicate === true && again.state === "definite",
        JSON.stringify(again).slice(0, 220));
      if (again.duplicate === true && again.state === "definite") stats.real.directDuplicatesRefused += 1;
    }
    stats.real.leadsPersistedInTestDb = persisted.length;
    ok("real-data-ingest: both GLEIF fixture records persisted as separate leads",
      persisted.length === 2 && persisted[0].lead.company === "Maersk A/S" &&
      persisted[1].lead.company === "Mærsk-Andersen A/S" &&
      persisted[0].lead.validation.confidence === 100 &&
      persisted[1].lead.validation.confidence === 60,
      JSON.stringify(persisted.map(function (one) {
        return { id: one.lead.id, company: one.lead.company, confidence: one.lead.validation.confidence };
      })).slice(0, 240));

    const countries = {};
    persisted.forEach(function (one) { countries[one.lead.country] = true; });
    stats.countriesRepresented = Object.keys(countries).sort();
    stats.categoriesRepresented = [];

    /* ---- 6. Wikidata real candidates: ambiguous/blocked at the normalization gate ---- */
    const wikidataSpec = FIXTURE_SPECS[1];
    const wikidataCandidates = wikidataSpec.probe.candidates;
    ok("real-data-ingest: Wikidata fixture yields the organisation and the family-name result with no country",
      wikidataCandidates.length === 2 &&
      wikidataCandidates[0].name === "Maersk" &&
      wikidataCandidates[0].identityHint === "organization_hint" &&
      wikidataCandidates[0].country === "" &&
      wikidataCandidates[0].reviewFlags.indexOf("type_unverified") !== -1 &&
      wikidataCandidates[1].name === "Mærsk" &&
      wikidataCandidates[1].identityHint === "person_or_family_hint" &&
      wikidataCandidates[1].reviewFlags.indexOf("possible_non_company") !== -1 &&
      wikidataCandidates[1].ambiguous === true,
      JSON.stringify(wikidataCandidates.map(function (one) {
        return { name: one.name, hint: one.identityHint, country: one.country, flags: one.reviewFlags };
      })).slice(0, 240));

    for (const candidate of wikidataCandidates) {
      const lacksCountry = !/^[A-Z]{2}$/.test(String(candidate.country || ""));
      if (lacksCountry) {
        stats.real.rejectedAtNormalization += 1;
        candidate.rejection = candidate.reviewFlags.indexOf("possible_non_company") !== -1
          ? "no country in the Wikidata search response and possible non-company (family name)"
          : "no country in the Wikidata search response; needs corroboration and human review";
      }
    }
    /* The discovery gate itself refuses a candidate with no two-letter country. */
    const noCountry = await acquisition.discover({
      kind: "supplier", company: wikidataCandidates[0].name, country: wikidataCandidates[0].country,
      sourceId: "wikidata", sourceUrl: wikidataCandidates[0].sourceUrl,
      evidence: "real Wikidata search fixture; no country in the response; isolated demo",
      note: "not persisted: country validation gate"
    }, OWNER);
    ok("real-data-ingest: a real Wikidata candidate with no country is refused by the discovery gate",
      noCountry.ok === false && /two letters/.test(String(noCountry.error)),
      JSON.stringify(noCountry).slice(0, 220));
    stats.errorsHandled += 1;

    /* ---- 7. Ambiguous-record review (synthetic probe candidate, labelled) ---- */
    const syntheticProbe = { kind: "supplier", company: "Maersk A/S", country: "SE" };
    const probeCheck = await acquisition.check(syntheticProbe, OWNER);
    ok("real-data-ingest: the synthetic review probe matches the real DK lead as a probable duplicate",
      probeCheck.ok === true && probeCheck.state === "probable" &&
      probeCheck.reasons.some(function (one) { return /another country/.test(one); }),
      JSON.stringify(probeCheck).slice(0, 240));
    stats.synthetic.testCandidatesEvaluated += 1;
    const reviewOpen = await acquisition.submitReview("lead", {
      kind: "supplier", company: "Maersk A/S", officialName: "Maersk A/S", country: "SE",
      city: "", category: "", group: "", aliases: [], website: "", registryIds: [],
      source: "synthetic dedupe probe", sourceUrl: "", sourceId: "", origin: "manual",
      registrant: OWNER.id, evidence: "SYNTHETIC test probe derived from the GLEIF fixture name; not a real record",
      note: "synthetic review probe; not a real company record", products: [], services: [],
      registeredBy: "owner"
    }, probeCheck, "real-data-demo-owner", OWNER);
    ok("real-data-ingest: the probable match opens one review for the manager",
      reviewOpen.review && reviewOpen.review.status === "pending" &&
      reviewOpen.review.state === "probable",
      JSON.stringify(reviewOpen).slice(0, 240));
    if (reviewOpen.review) {
      stats.synthetic.reviewProbeRecords += 1;
      stats.reviews.opened += 1;
      const decided = await acquisition.reviewDecide({
        id: reviewOpen.review.id, decision: "rejected",
        reason: "synthetic probe only: same real company name in a test country; no separate entity; not persisted"
      }, MANAGER);
      ok("real-data-ingest: the manager rejects the ambiguous review with a recorded reason",
        decided.ok === true && decided.review.status === "rejected" &&
        decided.review.reason.indexOf("synthetic probe only") === 0,
        JSON.stringify(decided).slice(0, 240));
      if (decided.ok) stats.reviews.rejected += 1;
      const decidedTwice = await acquisition.reviewDecide({
        id: reviewOpen.review.id, decision: "approved" }, MANAGER);
      ok("real-data-ingest: a second decision on the same review is refused",
        decidedTwice.ok === false && decidedTwice.duplicate === true,
        JSON.stringify(decidedTwice).slice(0, 200));
    }

    /* ---- 8. Update/recheck: fetched -> changed -> failed -> recovered ---- */
    const lead1 = persisted[0].lead;
    const recheckLead = async function (bodyText, status, note) {
      await wait(2200);
      return acquisition.recheck({ id: lead1.id, by: "real-data-demo-owner", note: note }, MANAGER,
        { transport: replay(gleifSpec, bodyText, status), resolve: publicResolve });
    };
    const r1 = await recheckLead(gleifSpec.raw, 200, "fixture replay: first captured check");
    ok("real-data-ingest: recheck 1 is a real inspected fetch of the captured GLEIF page",
      r1.ok === true && r1.checked === true && r1.result === "fetched" &&
      r1.check.matched === true && Boolean(r1.check.hash) &&
      r1.lead.lastCheckedAt > 0,
      JSON.stringify(r1).slice(0, 240));
    if (r1.ok && r1.checked) stats.real.rechecks.fetched += 1;

    const altered = gleifSpec.raw + "\n";
    const r2 = await recheckLead(altered, 200, "fixture replay: an altered snapshot");
    ok("real-data-ingest: recheck 2 detects a changed page hash and keeps the first source",
      r2.ok === true && r2.checked === true && r2.result === "changed" &&
      r2.check.changed === true && r2.lead.sourceHash === r2.check.hash &&
      r2.lead.sourceUrl === lead1.sourceUrl,
      JSON.stringify(r2).slice(0, 240));
    if (r2.ok && r2.result === "changed") stats.real.rechecks.changed += 1;

    const checkedBeforeFail = r2.lead.lastCheckedAt;
    const r3 = await recheckLead("{}", 503, "fixture replay: the site is unavailable");
    ok("real-data-ingest: recheck 3 records a failed fetch without moving the last real check",
      r3.ok === true && r3.checked === false && r3.check.ok === false &&
      r3.check.code === "unavailable" && r3.lead.lastCheckedAt === checkedBeforeFail &&
      r3.source.okCount >= 2 && r3.source.errorCount >= 1 && r3.source.lastError !== "" &&
      r3.source.status === "approved",
      JSON.stringify(r3).slice(0, 260));
    if (r3.ok && !r3.checked) stats.real.rechecks.failed += 1;
    stats.errorsHandled += 1;

    const r4 = await recheckLead(altered, 200, "fixture replay: the source answers again");
    ok("real-data-ingest: recheck 4 recovers, matches the stored hash and moves the last check",
      r4.ok === true && r4.checked === true && r4.result === "same" &&
      r4.lead.lastCheckedAt > checkedBeforeFail &&
      r4.source.errorCount >= 1 && r4.source.okCount >= 3,
      JSON.stringify(r4).slice(0, 260));
    if (r4.ok && r4.result === "same") stats.real.rechecks.recoveredSame += 1;

    /* ---- 9. Fail-closed gates: an unapproved source, an off-domain page, a bad country ---- */
    const unapprovedSource = await acquisition.discover({
      kind: "supplier", company: "Unapproved Source Co", country: "DK",
      sourceId: "overpass", sourceUrl: "https://overpass-api.de/api/interpreter",
      evidence: "synthetic validation probe, not a real record"
    }, OWNER);
    ok("real-data-ingest: a discovery from an unapproved source is refused",
      unapprovedSource.ok === false && unapprovedSource.status === 403,
      JSON.stringify(unapprovedSource).slice(0, 200));
    stats.errorsHandled += 1;
    stats.synthetic.validationErrorProbes += 1;
    stats.synthetic.testCandidatesEvaluated += 1;

    const offDomain = await acquisition.discover({
      kind: "supplier", company: "Off Domain Probe Co", country: "DK",
      sourceId: "gleif", sourceUrl: "https://example.org/lei/1",
      evidence: "synthetic validation probe, not a real record"
    }, OWNER);
    ok("real-data-ingest: a source page off the registered domain is refused",
      offDomain.ok === false && /permitted https page/.test(String(offDomain.error)),
      JSON.stringify(offDomain).slice(0, 200));
    stats.errorsHandled += 1;
    stats.synthetic.validationErrorProbes += 1;
    stats.synthetic.testCandidatesEvaluated += 1;

    const badCountry = await acquisition.discover({
      kind: "supplier", company: "Bad Country Probe Co", country: "D",
      sourceId: "gleif", sourceUrl: "https://api.gleif.org/api/v1/lei-records/254900BLYIXBFFRLUJ90",
      evidence: "synthetic validation probe, not a real record"
    }, OWNER);
    ok("real-data-ingest: a country that is not two letters is refused",
      badCountry.ok === false && /two letters/.test(String(badCountry.error)),
      JSON.stringify(badCountry).slice(0, 200));
    stats.errorsHandled += 1;
    stats.synthetic.validationErrorProbes += 1;
    stats.synthetic.testCandidatesEvaluated += 1;

    /* ---- 10. Persistence proof: forget, reconnect, read back, count in SQL ---- */
    await acquisition.forget();
    await parties.forget();
    await pool.end();
    pool = null;
    pool2 = new Pool({ connectionString: URL_, ssl: false, max: 2 });
    await parties.attach(pool2);
    await acquisition.attach(pool2);
    const listed = await acquisition.list({ who: OWNER });
    ok("real-data-ingest: the two real-source leads and the review read back after reconnect",
      listed.ok === true && listed.storage === "postgres" &&
      listed.leads.length === 2 &&
      listed.leads.every(function (one) {
        return one.sourceId === "gleif" && one.origin === "source" &&
          one.status === "discovered" && one.partyId === "" &&
          one.sourceUrl.indexOf("https://api.gleif.org/api/v1/lei-records/") === 0 &&
          one.registryIds.length === 1 &&
          one.sourceHistory.length >= 1 &&
          one.history.length >= 2;
      }) &&
      listed.reviews.length === 1 && listed.reviews[0].status === "rejected" &&
      listed.reviews[0].reason.indexOf("synthetic probe only") === 0 &&
      listed.sources.filter(function (one) { return one.status === "approved"; })
        .map(function (one) { return one.id; }).sort().join(",") === "gleif,wikidata" &&
      listed.sources.filter(function (one) {
        return ["comtrade", "companies_house", "google"].indexOf(one.id) !== -1;
      }).every(function (one) { return one.status === "proposed"; }),
      JSON.stringify({ leads: listed.leads.length, reviews: listed.reviews.length,
        approved: listed.sources.filter(function (one) { return one.status === "approved"; })
          .map(function (one) { return one.id; }) }).slice(0, 260));
    stats.sourcesLeftProposed = listed.sources.filter(function (one) {
      return one.status === "proposed";
    }).map(function (one) { return one.id; });
    ok("real-data-ingest: the rechecked lead keeps its provenance, hash and validation after reconnect",
      listed.leads.some(function (one) {
        return one.company === "Maersk A/S" &&
          one.validation.status === "confirmed" && one.validation.confidence === 100 &&
          Boolean(one.sourceHash) && one.checks[0].result === "same" &&
          one.lastCheckedAt > 0;
      }) && listed.leads.some(function (one) {
        return one.company === "Mærsk-Andersen A/S" &&
          one.validation.status === "flagged" && one.validation.confidence === 60;
      }));

    const leadRows = await pool2.query(
      "select count(*)::int as n from meta where key like 'irx:acq:LEAD-%'");
    const reviewRows = await pool2.query(
      "select count(*)::int as n from meta where key like 'irx:leadreview:REVIEW-%'");
    const sourceRows = await pool2.query(
      "select key from meta where key = any($1::text[])",
      [["irx:leadsource:gleif", "irx:leadsource:wikidata"]]);
    const auditActions = ["lead.source.approved", "lead.source.probe", "lead.source.fetch.reserve",
      "lead.source.fetch", "lead.discover", "lead.validate", "lead.review.open",
      "lead.review.rejected", "lead.recheck"];
    const auditRows = await pool2.query(
      "select distinct action from audit_event where action = any($1::text[])",
      [auditActions]);
    const foundActions = auditRows.rows.map(function (row) { return row.action; });
    const demoRows = await pool2.query(
      "select (select count(*)::int from buyers) as buyers, (select count(*)::int from suppliers) as suppliers");
    stats.synthetic.demoSeedRowsInTestDb = Number(demoRows.rows[0].buyers) +
      Number(demoRows.rows[0].suppliers);
    stats.synthetic.testCandidatesPersistedAsLeads = Math.max(0,
      Number(leadRows.rows[0].n) - stats.real.leadsPersistedInTestDb);
    const sourceValues = sourceRows.rows.map(function (row) {
      try { return JSON.parse(row.key); } catch (err) { return row.key; }
    });
    ok("real-data-ingest: PostgreSQL holds exactly the two real leads, one review, two source states and the audit trail",
      Number(leadRows.rows[0].n) === 2 &&
      Number(reviewRows.rows[0].n) === 1 &&
      sourceRows.rows.length === 2 &&
      auditActions.every(function (one) { return foundActions.indexOf(one) !== -1; }) &&
      stats.synthetic.demoSeedRowsInTestDb === 0,
      JSON.stringify({ leads: leadRows.rows[0].n, reviews: reviewRows.rows[0].n,
        sources: sourceValues, actions: foundActions,
        demoRows: demoRows.rows[0] }).slice(0, 280));

    stats.real.persistedInTestDb = Number(leadRows.rows[0].n);
    stats.reviews.pending = 0;
    stats.sourcesLeftProposed = listed.sources.filter(function (one) {
      return one.status === "proposed";
    }).map(function (one) { return one.id; });

    ok("real-data-ingest: the expected exact pipeline counts hold",
      stats.real.sourceResponsesParsed === 2 &&
      stats.real.candidatesAcquired === 4 &&
      stats.real.acceptedForPersistence === 2 &&
      stats.real.rejectedAtNormalization === 2 &&
      stats.real.leadsPersistedInTestDb === 2 &&
      stats.real.leadsValidated === 2 &&
      stats.real.confirmed === 1 && stats.real.flagged === 1 &&
      stats.real.directDuplicatesRefused === 2 &&
      stats.real.rechecks.fetched === 1 && stats.real.rechecks.changed === 1 &&
      stats.real.rechecks.failed === 1 && stats.real.rechecks.recoveredSame === 1 &&
      stats.reviews.opened === 1 && stats.reviews.rejected === 1 &&
      stats.reviews.pending === 0 &&
      stats.errorsHandled === 6 &&
      stats.synthetic.demoSeedRowsInTestDb === 0 &&
      stats.synthetic.testCandidatesPersistedAsLeads === 0 &&
      stats.countriesRepresented.join(",") === "DK" &&
      stats.categoriesRepresented.length === 0 &&
      stats.real.persistedInProduction === 0,
      JSON.stringify(stats).slice(0, 500));

    console.log("[irx] real-data-ingest summary (fixture replay, disposable PostgreSQL, no network, production not accessed):");
    console.log("  " + JSON.stringify(stats, null, 2).split("\n").join("\n  "));
  } finally {
    if (pool) { try { await pool.end(); } catch (err) {} }
    if (pool2) { try { await pool2.end(); } catch (err) {} }
  }
}

main().then(function () {
  if (failures.length) {
    console.error("[irx] real-data-ingest FAILED: " + failures.length + " failed, " +
      passed + " passed");
    failures.forEach(function (one) { console.error("  - " + one); });
    process.exit(1);
  }
  console.log("[irx] real-data-ingest passed: " + passed + " checks");
}).catch(function (err) {
  console.error("[irx] real-data-ingest crashed: " + (err && err.stack || err));
  process.exit(1);
});
