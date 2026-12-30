/* IRX — a limited, read-only public-source probe.

   One free, no-key, read-only lookup against GLEIF (legal entities) and one
   against Wikidata (entity search) through the same controlled fetch and
   extractor the acquisition desk uses. No registry write, no message, no
   channel, no account and no paid service is involved. The check proves that
   the public sources are reachable and that their real responses are parsed
   into candidates; it does not populate the market database and must not be
   read as market data. */
const sourcefetch = require("../server/sourcefetch.js");

const CASES = [
  { id: "gleif", domain: "api.gleif.org", query: "MAERSK A/S" },
  { id: "wikidata", domain: "www.wikidata.org", query: "Maersk" }
];

function pause(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

async function probeOne(item) {
  const url = sourcefetch.probeUrl(item.id, item.query);
  if (!url) return { id: item.id, ok: false, error: "the prepared query is empty" };
  let last = null;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    last = await sourcefetch.fetchControlled({
      url: url, domain: item.domain,
      limits: { timeoutMs: 12000, maxBytes: 220000 }
    });
    if (last && last.ok) break;
    if (attempt === 1) await pause(1200);
  }
  if (!last || !last.ok) {
    return { id: item.id, ok: false, code: last && last.code || "fetch_failed",
      http: last && last.http || 0, note: last && last.note || "the public answer was not read" };
  }
  const parsed = sourcefetch.extract(item.id, last.text);
  if (!parsed.ok) return { id: item.id, ok: false, error: parsed.error };
  const candidates = Array.isArray(parsed.candidates) ? parsed.candidates : [];
  const first = candidates[0] || null;
  return { id: item.id, ok: candidates.length > 0, candidates: candidates.length,
    sample: first ? { name: first.name || "", country: first.country || "",
      legalForm: first.legalForm || "", identityHint: first.identityHint || "",
      registryId: first.lei || first.id || (first.registryIds && first.registryIds[0]) || "" } : null,
    confidence: first ? sourcefetch.confidenceOf(first.name || "", item.query) : 0,
    bytes: last.bytes || last.size || 0 };
}

async function main() {
  const results = [];
  for (const item of CASES) results.push(await probeOne(item));
  console.log("[irx] limited public-source probe (read-only, no message, no cost):");
  results.forEach(function (one) { console.log("  " + JSON.stringify(one)); });
  if (results.some(function (one) { return !one.ok; })) {
    console.error("[irx] public-source probe did not return a parsed candidate from every source");
    process.exit(1);
  }
}

main().catch(function (err) {
  console.error("[irx] public-source probe crashed: " + (err && err.stack || err));
  process.exit(1);
});
