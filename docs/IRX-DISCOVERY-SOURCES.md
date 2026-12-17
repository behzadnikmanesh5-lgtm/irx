# IRX — DISCOVERY SOURCES: GLEIF, WIKIDATA, OVERPASS, NOMINATIM

The preparation of the real discovery with the free public sources (OD-19, rounds 32–33):
what each of the `free_open` sources is for, what it limits, what its licence and its
quality are, which categories and countries it can identify, which fields can be taken
from it, how the controlled fetch is guarded, and how a limited, controlled test is run
through the register. Nothing here collects at scale, buys an API or uses a key: the
sources need no key, and no collection starts before the owner approves the source in the
Discovery panel of the command center. Round 33 adds the address and DNS guard of the
fetch (§9), the free alternative for Overpass (Nominatim, §4.1), the candidate fields the
manager is shown with the duplicate check before any registration (§10), and the
prepared first real discovery test (§11).

## 1. Where the sources sit in the register

`server/registry.js` `SOURCES` lists 31 built-in sources: 4 `free_open` (no key, no account),
2 `free_key`, 23 `terms_review`, 2 `paid`. Only an **approved** source can be used by a
record (`discover` with a `sourceId`) or fetched (`recheck`, `probe`), and only a `free_open`
source can be fetched at all. Every source starts `proposed`; only the owner approves or
rejects one, and the owner or the manager pauses and resumes one.

| id | name | domain | groups | access | licence | needs the owner's approval |
|---|---|---|---|---|---|---|
| `gleif` | GLEIF LEI records | `gleif.org` | trade | `free_open` | GLEIF open data (CC0) | no (`why` empty; the owner's go-ahead still starts the source, which is `proposed`) |
| `wikidata` | Wikidata | `wikidata.org` | trade, transport, service | `free_open` | CC0 | as above |
| `overpass` | OpenStreetMap Overpass API | `overpass-api.de` | transport | `free_open` | ODbL (data © OpenStreetMap contributors) | as above (fair use; see §4) |
| `nominatim` | OpenStreetMap Nominatim | `nominatim.openstreetmap.org` | trade, transport, service | `free_open` | ODbL (data © OpenStreetMap contributors) | as above (the alternative when Overpass is at capacity; see §4.1) |

The other 27 built-ins need the owner's approval of the source itself (`why` says why) and
are not fetched: `free_key` needs the owner's account or key, `terms_review` is restricted
by the site's terms, and `paid` has no free API. They stay `proposed`.

## 2. GLEIF — LEI records

- **Use.** The Global Legal Entity Identifier Foundation publishes the LEI records: the
  legal name of a legal entity, its legal address, its legal form, its registration status
  and the managing LOU. It is the register of identifiers, not a trade directory.
- **Endpoint (fixed template, round 33).**
  `https://api.gleif.org/api/v1/lei-records?filter%5Bentity.legalName%5D=<name>&page%5Bsize%5D=5`
  — the public LEI records of that legal name, one request, returned as JSON:API
  (`data[].attributes.lei`, `attributes.entity.legalName.name`,
  `entity.legalAddress.country` / `.city`, `entity.legalForm.id`,
  `entity.registeredAs`, `registration.status`, `entity.status`). The earlier prepared
  query `https://api.gleif.org/api/v1/fuzzycompletions?field=entity.legalName&q=<name>&page[size]=5`
  (`data[].attributes.value`, `data[].relationships["lei-records"].data.id`) is still read
  by the extractor when a completion comes back. A single record is
  `https://api.gleif.org/api/v1/lei-records/<lei>` (the candidate's page).
- **Limit and etiquette.** Free and open, no key and no account; the API is offered for
  fair use, with rate limiting of the service; our register fetches at most one page per
  source in the minimum interval (2 s), a capped answer (200 KB) and one query per action.
- **Licence.** GLEIF's open data, CC0 — reusable with attribution to GLEIF as courtesy.
- **Quality.** High for what it holds: the legal name, the country and the legal form come
  from the entity's own registration; a lapsed or retired LEI is marked as such in
  `registration.status` / `entity.status`. It says nothing about the company's trade: a LEI
  is an identifier, not a verification of activity.
- **Categories identifiable (registry mapping).** `trade` actors: `manufacturer`,
  `supplier`, `trader`, `buyer` (only as an entity name; GLEIF has no buyer/supplier kind);
  `raw_material` is not given. No transport or service category is given.
- **Countries.** Worldwide: the legal address country of every entity with an LEI (ISO2).
  Coverage of small and medium companies is thin, and a company with no LEI is not found.
- **Fields extractable.** `name` (`legalName.name`), `lei`, `legalAddress.country`,
  `legalAddress.city`, `legalForm.id`, `registration.status`, `entity.status`,
  `entity.legalAddress` — the prepared probe takes `name` and `lei` only; the full record
  is the page a `discover` names as `sourceUrl` with its evidence.
- **Limitations.** Only entities that chose to take a LEI; no products, no services, no
  contact, no phone or email; no website; fuzzy completion returns lookalike names (for
  "Maersk": "MARSK ApS", "Maersk A/S", "MAERSK CHILE SPA"…), so a candidate is a lead for
  review, never a record; a name match alone is not a duplicate (the central registry
  still checks the name, domain, ids and country).

## 3. Wikidata

- **Use.** A free collaborative knowledge base of items with labels, aliases, descriptions
  and statements (instance of, country, headquarters, official website, industry, inception,
  employees). Companies and organisations are items, often with several languages.
- **Endpoint (fixed template).**
  `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=<name>&language=en&format=json&limit=5&type=item`
  — the entity search of the MediaWiki API: `search[].id` (Q…), `label`, `description`.
  The item page is `https://www.wikidata.org/wiki/<Q…>`. (The SPARQL endpoint
  `https://query.wikidata.org/sparql` is free too, but a name search through
  `wbsearchentities` is one small request and needs no query of its own.)
- **Limit and etiquette.** Free, no key, no account; the API asks for an identifying
  User-Agent and fair use (no high-speed mass queries); our fetch sends one query, five
  candidates at most, one page per source in the minimum interval, 200 KB cap.
- **Licence.** CC0 (the main namespace and the properties).
- **Quality.** Uneven: large and public companies are well covered; small and medium
  companies are often absent; statements are sourced but may be old; a label search can
  return a family name, a person, a place or a ship as well as a company (for "Maersk":
  `Q18224` "Maersk — Global logistics company" and `Q47482981` "Mærsk — family name").
- **Categories identifiable (registry mapping).** Trade actors (`manufacturer`, `supplier`,
  `trader`, `buyer` by the statements `instance of` business/enterprise, `industry`),
  transport (`ship_line`, `airline`, `forwarder`, `port_terminal` where the item says so),
  services (a logistics company, an inspection or certification body). The group is not
  given by the search answer; the manager names the category when a record is entered.
- **Countries.** Worldwide through `country` (P17) and `headquarters location` (P159);
  coverage is uneven by country and by language of the label.
- **Fields extractable.** `id` (Q…), `name` (label), `description`, and — from the item
  page or a SPARQL query — `country`, `website`, `industry`, `inception`. The prepared
  probe takes `id`, `name`, `description` and the item page only.
- **Limitations.** Crowdsourced, so incomplete and occasionally wrong or out of date; no
  contact (email, phone); ambiguous names; a family name matches as readily as a company;
  an item may have no statement for the field wanted; the entry is no verification.

## 4. Overpass API (OpenStreetMap)

- **Use.** A read-only query over OpenStreetMap data: places and offices tagged in OSM
  (`office=company`, `shop=…`, `office=logistics`, `office=customs`, …), with their
  `name`, `website`, `phone`, `addr:city` and the coordinates. It finds the places that
  are mapped; it is not a company register.
- **Endpoint (fixed template).** `https://overpass-api.de/api/interpreter?data=<Overpass QL>`
  with the fixed query
  `[out:json][timeout:10];(nwr["name"="<name>"]["office"];nwr["name"="<name>"]["shop"];nwr["name"="<name>"]["company"];);out tags;`
  — one exact name, three tag keys, tags only (no geometry), a small `maxsize`
  (`[maxsize:1000000]` is kept out of the template; the response cap of 200 KB stops a
  large answer anyway).
- **Limit and etiquette.** Free, no key; the main instance (`overpass-api.de`, operated by
  FOSSGIS) is for the OSM community: its usage policy allows **one-off manual queries and
  scripts that help OSM QA**, and forbids commercial or heavy automated use. Our register
  keeps the source `free_open` with the note "fair use", sends an identifying User-Agent
  (`IRX-Discovery-Check/1.0 …`), one query at a time, one page per source in the minimum
  interval, one exact name only — no bounding-box sweeps, no bulk extraction, no loop over
  names. If the owner ever wants a heavier use, another public instance or a paid one would
  need the owner's decision (the paid ones are not used here).
- **Licence.** OpenStreetMap data is ODbL (© OpenStreetMap contributors); attribution
  stays with any record or candidate it gives.
- **Quality.** Good for mapped places with a name; coverage and freshness vary by country
  (a logistics office in a city may be mapped, a factory in a smaller city may not);
  `office=company` does not say whether the company buys or sells; a name may be in the
  local language or in English; the data can be months old.
- **Categories identifiable (registry mapping).** Transport: `forwarder` (`office=logistics`,
  `office=freight_forwarding`), `shipping_line` (`office=shipping_line`), `port_terminal`,
  `warehousing` (`shop=storage_rental`/`office=logistics`), `sea_transport`, `road_transport`
  (`office=transport`), `airline`; trade actors: `supplier`/`manufacturer`/`trader`
  (`office=company` with the industry tag); services: `customs_broker`
  (`office=customs_broker`/`office=customs_clearance`), `insurance` (`office=insurance`),
  `inspection` (`office=inspection`). The candidate's `kind` is the tag found
  (`office`/`shop`/`company`), not a registry category: the manager names it.
- **Countries.** Worldwide in principle; the place is in the OSM data of its country;
  `addr:city` and the coordinates are given with the element; `addr:country` is rarely set.
- **Fields extractable.** `type` (node/way/relation), `id`, `name`, `kind`
  (`office`/`shop`/`company`), `website` (`website`/`contact:website`), `city`
  (`addr:city`), the element page `https://www.openstreetmap.org/<type>/<id>`, and from the
  element the coordinates and `phone`.
- **Limitations.** Only mapped places; no registry id, no email, no trade kind; an exact
  name in a query language (case sensitive in OSM): a name written another way finds
  nothing; coverage is sparse in some countries; a POI may have moved or closed; the page
  of a node or way is no verification of the company.

- **Observed on 2026-12-17 (a single manual query, nothing collected).** The main
  instance answered the prepared query with **HTTP 502**, `text/plain` — "This Overpass
  API server is currently at capacity. All query workers are busy…" — twice in a row.
  That is the capacity problem the wiki warns about, and the register records it as it is:
  the fetch fails, `sourcefetch` reads a 5xx as `unavailable`, the source's `lastError`
  and `errorCount` move, the record's `lastCheckedAt` does not, and no record is called
  checked. It is never retried in a loop.

## 4.1 The free alternative for Overpass: Nominatim

- **Why.** The main Overpass instance answered **502 "at capacity"** twice by hand on
  2026-12-17 (§4 above). Overpass is the source that fails most, so a second free route
  to the same OpenStreetMap data is needed, and no query is repeated against the main
  instance.
- **Use.** The Nominatim search returns OSM places and offices by name: `category` and
  `type` (where `office` and `shop` map to the registry categories), the address (`city`,
  `country_code`), `extratags` (a website when tagged) and the OSM element to open. It is
  OSM data, with the same limits as Overpass.
- **Endpoint (fixed template).**
  `https://nominatim.openstreetmap.org/search?q=<name>&format=jsonv2&limit=5&addressdetails=1&extratags=1`
  — the answer is a JSON list (`osm_type`, `osm_id`, `category`, `type`, `name`,
  `address.*`, `extratags`, `licence`). No key and no cost.
- **Limit and etiquette.** The OSM Foundation's Nominatim usage policy asks for an
  identifiable User-Agent and an email, **at most one request per second**, and **no bulk
  or systematic queries**; this register's minimum interval (2 s per source) and day's
  ceiling (12 fetches per day) are stricter than that. Only one query per action, with a
  cleaned name; no bounding-box sweep and no loop over names.
- **Licence.** ODbL, © OpenStreetMap contributors (the answer carries its own licence
  line).
- **Quality and relation to companies.** Weaker than a register: a name search returned
  two **industrial landuse areas** named "Maersk" (Peru, India), not the shipping company
  (§8). So a Nominatim candidate is a **place**, never a company: its category is
  `landuse:industrial` (or `office:…`, `shop:…` when the tag is one), the manager reads
  it, and it is never registered as a trade actor by this file alone. `office:*` and
  `shop:*` answers are the ones a company lead can rest on.
- **Categories identifiable (registry mapping).** `office:company`, `office:logistics`,
  `office:shipping_line`, `office:customs_broker`, `office:insurance`, `office:*`
  (trade, transport, service); `shop:*` (trade); `landuse:industrial`, `building:*` and
  any other OSM class are a place, not a company (no registry category).
- **Countries.** Worldwide by OSM coverage; the answer gives `country_code` (ISO2, upper).
- **Fields extractable.** `name`, `country`, `city`, `category` (as `category:type`),
  `kind` (`type`), `website` (`extratags.website`), the OSM element page
  `https://www.openstreetmap.org/<osm_type>/<osm_id>`.
- **Limitations.** Only mapped places; coverage uneven; a name can be a harbour, a road or
  an area; no registry id, no email; the same limits on freshness as Overpass.

## 5. The limited, controlled test (prepared)

`server/sourcefetch.js` holds the one controlled fetch and the prepared queries;
`server/acquisition.js` `probe` is the one action that runs them. It is a **test**, not a
collection: it writes no lead, no party and no record; it returns at most five candidates.

- **Gate.** Owner or manager only (`party:write`); the source must be **approved by the
  owner** and be `free_open` (`source:approved`, `source:access`); a source that is not
  `gleif`, `wikidata`, `overpass` or `nominatim` has no prepared query (`no prepared
  query for the source …`).
- **Controls (one fetch, the same as `recheck`).** https only; the host must be the
  source's domain or a subdomain of it; the standard port only; no sign-in in the URL; at
  most 3 redirects, each re-checked against the domain and refused off it
  (`redirect_off_domain`, before it is followed); a timeout of 8 s (`timeout`); a response
  cap of 200 KB read in chunks and stopped at the cap (`too_large`); an allow-list of
  content types (`content_type`); an empty page is `empty`; HTTP 404/410 → `gone`,
  401/403 → `blocked`, 429 → `remote_rate_limit`, 5xx → `unavailable`, another status →
  `http_<n>`; a network error is `network`. A minimum interval of 2 s per source
  (`minIntervalMs`), kept in the source's own `lastAutomaticAt` state in `meta` (a restart
  does not reset it) → **429** with `retryAfterMs`.
- **The query is a template, the name is a name.** `cleanQuery` takes out quotes,
  backslashes, brackets, braces, semicolons and the bar, collapses spaces and caps the name
  at 80 characters before `encodeURIComponent` puts it in the template; no URL and no query
  is taken from the caller.
- **What comes back (round 33: the fields the manager sees).** At most five candidates,
  each with:
  - `name`, `country`, `city`, `category` (or `kind`), the page `sourceUrl`, the registry
    id (`lei` for GLEIF, `id` for Wikidata, `type`/`id` for OSM);
  - `confidence`: a hint of the answer's name against the name that was asked, 0 to 100
    (`confidenceOf`: 100 an exact folded name, 80 one name inside the other, a shared
    word lower) — never a stored confidence of a record, which stays what the manager
    enters;
  - `duplicate` and `duplicateReasons`: the duplicate check of the central registry
    (leads and parties) **before** anything is registered — `definite`, `probable` or
    `new`. It is shown to the manager; nothing is written by it.
  GLEIF: `{name, lei, country, city, legalForm, registeredAs, legalStatus, sourceUrl}`
  (both the LEI record and the completion shapes); Wikidata: `{id, name, description,
  sourceUrl}`; Overpass: `{type, id, name, kind, category, website, city, country,
  sourceUrl}`; Nominatim: `{type, id, name, kind, category, website, city, country,
  sourceUrl}`. The test is recorded on the source (its last fetch, its counts, its
  error and one history line; audited `lead.source.probe`) and the source's status is
  not changed.
- **`recheck` and `probe` each move the source's `fetchDay` / `fetchCount`**: the count
  of fetches made here, kept in the source's state in `meta` (a restart does not reset
  it) and stopped at the day's ceiling `LIMITS.maxPerDay = 12` (`daily_cap`). A report of
  a fetch by a person (`sourceReport`) does not count toward it.
- **How the owner runs it.** Approve `gleif`, `nominatim`, `wikidata` or `overpass` in
  the Discovery panel of `/irx-command.html` (`source-approve`), then use the "Prepared
  test of a free source" panel (or
  `POST /api/acquisition {action: "probe", sourceId: "gleif", name: "<company>"}`) with
  the owner's or the manager's session (prepared in `docs/IRX-HANDOVER.md` §6). The
  panel shows the candidates with their duplicate check. Nothing is fetched before that
  approval; in the build the transport is a stand-in, and the preview was not run
  against the live services (no source is approved there).

## 6. What a real check does (`recheck`) and does not do

`recheck` is now a real fetch of the record's page (never only a line in the history):
only a record from an **approved `free_open`** source (`source:approved`,
`source:access`); a manual record has no source to fetch (400); a `sourceId` that is not
the record's own is refused (400); the page must be https on the source's domain; the
same controls as the probe (timeout, cap, redirects, content types, 2 s). The answer is
inspected: the page is hashed (`sourceHash`) and folded for the company's name, an alias,
a registry id or its domain (`matched`, `matchedBy`); the result is one of `fetched`
(the first hash), `same` (the same hash), `changed` (another hash, `changed: true`),
`not_found` (the page fetched but it does not name the company), `invalid`
(`content_type`, `too_large`, `empty`), `gone`, `blocked`, `timeout` or `unavailable`.

- A failed fetch (or invalid content) is recorded on the record (`lastCheck`, `checks`)
  and on the source (`lastError`, `errorCount`, its last fetch), and the day of the last
  real check (`lastCheckedAt`) **does not move**: the record stays in `stale`.
- A real fetch whose content was inspected moves `lastCheckedAt` and stores the hash; it
  never changes the validation (`validation.status` stays `unverified` until the owner or
  the manager decides with `validate`) and never changes the status of the record.
- The first source, its page (`sourceUrl`) and its evidence are never written over: a new
  page is added to `sourceHistory` at the front, and the original stays last; the checks
  are kept in `checks` (last 10) and in `history`.

## 7. Not done, by policy

- No paid API, key, account, subscription or credit: the three sources above are free and
  need no key; `free_key`, `terms_review` and `paid` sources stay `proposed` until the
  owner decides.
- No mass collection, no bounding-box or country sweep, no loop over names, no download of
  a dataset, no scraping of a site whose terms restrict automated collection.
- No record is called verified by a fetch: `validation` stays the owner's or the manager's
  decision; a candidate from a probe is no lead and no record.

## 8. Read by hand once (not a collection)

While preparing the three templates, each endpoint was read **once** by hand to see that
the URL and the shape of the answer are right, and nothing was written into the register:

- **GLEIF** (`fuzzycompletions`, "Maersk") answered `200 application/json` with the
  JSON:API shape used in §2 (e.g. "Maersk A/S" with LEI `254900BLYIXBFFRLUJ90`, and
  lookalikes such as "MARSK ApS", "MAERSK CHILE SPA"): the name and the LEI are there, and
  the fuzzy answer really does return several candidates for one name.
- **Wikidata** (`wbsearchentities`, "Maersk") answered `200 application/json` with
  `search[].id` / `label` / `description` (e.g. `Q18224` "Maersk — Global logistics
  company", and `Q47482981` "Mærsk — family name"): the ambiguity described in §3 is real.
- **Overpass** answered **502 "at capacity"** twice (§4), so no candidate came back from
  it in that moment.

These reads confirm the templates, not the coverage of any market: the register itself has
still not been run against any of them (no source is approved by the owner), and no
company was taken from these answers into the register.

## 9. The guard of the controlled fetch (round 33)

HTTPS and a domain check alone prove nothing about where a request lands. `server/sourcefetch.js`
now checks the destination itself, twice:

- **Private, loopback, link-local and reserved addresses are refused** (`isPrivateAddress`):
  IPv4 `0.0.0.0/8`, `10.0.0.0/8`, `100.64.0.0/10`, `127.0.0.0/8`, `169.254.0.0/16` (the
  link-local range of the cloud metadata services), `172.16.0.0/12`, `192.0.0.0/24`,
  `192.0.2.0/24`, `192.168.0.0/16`, `198.18.0.0/15`, `198.51.100.0/24`,
  `203.0.113.0/24`, `224.0.0.0/4`, `240.0.0.0/4`; IPv6 `::`, `::1`, `fc00::/7`
  (unique-local), `fe80::/10` (link-local), `ff00::/8` (multicast), documentation,
  6to4/Teredo, NAT64 and the IPv4-mapped forms (`::ffff:10.0.0.1` is checked as IPv4).
  A mixed answer (one public and one private address) is refused whole — that is how a
  rebinding attack keeps a way in.
- **Internal names are refused before DNS is even asked** (`hostAllowed`):
  `localhost`, `localhost.localdomain`, `ip6-localhost`, `ip6-loopback`, `metadata`,
  `metadata.google.internal`, `metadata.goog`, `metadata.azure.com`,
  `metadata.tencentyun.com`, `metadata.packet.net`, `kubernetes.default*`,
  `*.localhost`, `*.local`, `*.localdomain`, `*.internal`, `*.intranet`, `*.lan`,
  `*.home.arpa`, `*.corp`, `*.private`, `*.onion`, `*.in-addr.arpa`, `*.cluster.local`,
  `*.svc`; a single-label host (`buildsrv`, `intranet`) is a machine of a local network,
  not a public source; an IP literal that is private is refused too.
- **DNS is resolved once per hop and every answer checked** (`guardHost`): a name that
  does not resolve is `dns_failed`; a name that resolves to a private or a mixed answer
  is `private_address` — no request is made.
- **The socket is pinned to the address that was checked** (`pinnedTransport`): the
  server's own transport is `https.request` with a `lookup` that returns the checked
  address only, and SNI and certificate verification stay for the real host name — a
  second DNS answer cannot move the connection, and `redirect` is `"manual"`, followed
  nowhere. The socket is refused again (`GuardError`) if it ever resolves to a private
  address.
- **Every redirect target is checked in full at every hop**, not only its domain: scheme,
  port, sign-in in the URL, the domain of the source, the host and every address it
  resolves to. A redirect to `https://sub.gleif.org:8443/…` → `bad_url`, to
  `http://…` → `insecure`, to `https://user:pass@…` → `bad_url`, off the domain →
  `redirect_off_domain`, and to a name of the source domain that resolves private →
  `private_address` before the second request is made.
- **Limits remain**: timeout 8 s, response cap 200 KB read in chunks and stopped at the
  cap, at most 3 redirects, an allow-list of content types, an empty page is `empty`, and
  a minimum interval of 2 s per source plus the day's ceiling of 12 fetches per source
  (`LIMITS.maxPerDay`, `daily_cap`).
- **Errors repeat nothing from a lower layer** (`safeError`): only a fixed code
  (`timeout`, `dns_failed`, `network`) and a fixed sentence; a token, a path or a message
  that a socket error carries is never written back (a test proves that a message with a
  `Bearer` token and a path is recorded as `network`, "the network did not answer").

All of the above is asserted in `tools/selftest.js` (round-33 block, with a stand-in
resolver and transport), and the server's own transport is exercised on the preview's
`/api/health` (no request leaves the server without an approved source).

## 10. The candidate the manager is shown; the duplicate check before anything is written

1. The manager (owner session) approves an open source (`source-approve`) — `gleif`,
   `nominatim`, `wikidata` or `overpass`.
2. The manager runs the prepared test (`probe`, from the Discovery panel): one query, at
   most 5 candidates.
3. For each candidate the manager sees: **name**, **country**, **category or kind**, the
   **page** (URL), the **source**, the **confidence** (a hint of the name against the
   name asked, 0–100) and the **duplicate check** of the central registry (`definite`,
   `probable` or `new`, with the reasons) — computed before anything could be written.
4. Nothing is registered by the test. The manager either:
   - lets the candidate go (no record), or
   - records it with `discover`: `sourceId`, `sourceUrl` (the candidate's page, on the
     source's domain), `evidence` (the page itself — the evidence the record rests on),
     `kind`, `country`, `confidence` (the manager's own number, not the hint) — and the
     server checks the central registry again: `definite` → 409, no record; `probable` →
     202, a review for the manager (`review` → `decide`); `new` → a lead with
     `origin: "source"`, `validation.status: "unverified"`.
5. The lead is never verified by the fetch: `validate` is the owner's or the manager's
   decision; promotion (`promote`) makes the party with the lead's own origin.

This is a test of the path, not a permission for bulk or continuous AI: the day's
ceiling, the minimum interval, the one query per action, the owner's approval of each
source and the manager's decision on each candidate all stay.

## 11. The first real discovery test (prepared, not run on the preview)

The rehearsal in `tools/selftest.js` (round 33, `first-discovery-rehearsal`) walks the
whole path with a stand-in resolver and transport; the same steps are prepared for the
owner on the preview (handover §6):

1. Owner: approve `gleif` (or `nominatim` if Overpass is at capacity).
2. Manager: `probe` "Caspian Freight Co" (GLEIF) → the candidate shows its name, its
   LEI `549300TESTLEI000001`, its page `https://api.gleif.org/api/v1/lei-records/…`,
   confidence 100, duplicate `new`.
3. Manager: `discover` the candidate with its `sourceId`, `sourceUrl` and the evidence
   "the GLEIF LEI record page of the candidate" → one lead, `origin: "source"`,
   `source: "GLEIF LEI records"`, `validation: unverified`, `registeredBy: "manager"`.
4. A repeat → `duplicate: true` (409 over HTTP); a company already in the registry
   (e.g. an AI-registered company) → `duplicate: true` and no second record.
5. The statistics count the new lead as an automatic discovery of an approved source
   (`automatic: 3`, `bySource.gleif: 1` in the rehearsal).

The rehearsal proves the path only with stand-ins: no real request was made, no source
is approved on the preview, and the owner's first real test on the preview is the
first real fetch (it is owed, §3 of the handover).

## 12. The health of the sources (access, rate, recent errors)

| source | access | licence | rate and limits | observed by hand (17 Dec 2026) | register state on the preview |
|---|---|---|---|---|---|
| `gleif` | `free_open`, no key | CC0 | fair use; one page per query; our 2 s and 12/day | `200 application/json`; 13 LEI records for "Maersk A/S" (e.g. `254900BLYIXBFFRLUJ90`, DK, ISSUED; one LAPSED) | `proposed`; fetch 0 / 12 today; no error |
| `wikidata` | `free_open`, no key | CC0 | an identifying User-Agent; fair use; 5 candidates per query | `200 application/json`; `Q18224` (company) and `Q47482981` (family name) | `proposed`; fetch 0 / 12; no error |
| `overpass` | `free_open`, fair use | ODbL | one-off manual queries of the OSM community; no heavy use; our 2 s and 12/day | **502 at capacity** twice (2026-12-17) | `proposed`; fetch 0 / 12; no error recorded (the refusals never reached it) |
| `nominatim` | `free_open`, no key | ODbL | at most 1 request per second; no bulk; an identifying User-Agent | `200 application/json`; two `landuse:industrial` areas (PE, IN) named Maersk — places, not companies | `proposed`; fetch 0 / 12; no error |

On the preview every source is still `proposed` and no fetch has been made (the test
account may not fetch: `probe` and `recheck` answer **403** `party:write`). The day's
counts (`fetchCount`, `dailyCap`, `dailyLeft`) and the recent errors (`lastError`,
`errorCount`, `lastOkAt`) are part of the source view of `GET /api/acquisition?sources=1`
and of the sources table of the Discovery panel; the health table above is the hand
reading, not a replacement for it.

## 13. Round 34 — atomic reservation, bounded streaming, candidate review id and evidence

**Code Inspected.** The five round-34 files were read and their changes checked:
`server/sourcefetch.js`, `server/acquisition.js`, `server/parties.js`,
`irx-command.html` and `tools/selftest.js`. The review found and fixed:

- a page URL was stripped of sign-in, query and fragment before `checkUrl` in
  `acquisition.discover`; it is now checked as written, so a URL carrying sign-in is
  refused instead of being quietly cleaned into a valid page; only the stored page is
  sanitized;
- `pinnedTransport` buffered the whole body without a cap; the response stream is now
  read by `readBody` up to `LIMITS.maxBytes` and destroyed at the cap, with a
  `content-length` check before reading; a body timeout is recorded as `timeout`, not
  `network`;
- DNS resolution had no time limit; `guardHost` now stops at the fetch timeout and
  returns `timeout` (`dns_failed` for a resolver refusal);
- IPv4-translated IPv6 forms (`::ffff:0:10.0.0.1`) are checked as IPv4; `safeUrl`
  shows only http/https URLs and strips sign-in, query and fragment;
- `activity` referred to an undefined `sourcePage`; it now stores a sanitized
  `sourceUrl` (the HTTP failure that exposed it is fixed);
- the one-company/one-fetch reservation is a `meta` key (no migration): the per-source
  hold is claimed with `db.claimMeta`, expires after the maximum fetch window, is
  removed only when the exact expired value is still present, and is released in
  `finally`; the day count and `lastAutomaticAt` are written before the request. A
  second request, another instance, or a restart therefore cannot pass the day's
  ceiling of 12 or the 2 s interval. A crash before the page is fetched can lose one
  day slot (conservative; never over quota);
- the approved-review id (`dcReview`) is now on the Discovery form and is sent to
  `discover`; a probable duplicate (`202`) refreshes the panel, so the manager's new
  review is visible immediately;
- Overpass answers without an `office`/`shop`/`company` tag are `place_only` (not a
  business location), with `non_business_place`; the Extra candidate identity flags
  stay review aids, never a company verification.

**Build Verified.** `publish_preview` built the Dockerfile and published the private
preview `https://bazaar-export-8a2u--preview.freemilk.app`. The Dockerfile's test
steps completed: `tools/pages.js`, `tools/selftest.js`, secret scan, site test,
publish allowlist, migration check, matrix count, environment inventory,
`tools/http-test.js`, offline scenario, store rules and outbox rules.

**Test Verified.** The run added synthetic checks in `tools/selftest.js` and
`tools/http-test.js` (and the existing suite ran in the same Docker build):

- private/public IPv4-in-IPv6 forms, URL sanitization, DNS timeout, streamed body cap
  and destroy, body timeout, malformed transport answer, candidate identity quality
  for GLEIF, Wikidata, Overpass and Nominatim, incomplete GLEIF status flags;
- a `meta`-backed, no-migration quota run: 12 fetches allowed, the 13th refused
  `daily_cap` with no request and no extra error, the count and last start read
  back after `attach` restart, the ceiling still refusing after restart;
- the 2 s interval surviving a restart; a second simulated instance refused
  `in_flight` while the first fetch is held, then the next fetch allowed after
  release with two total counts and no lost count;
- HTTP: a page URL carrying sign-in is refused 400; the existing owner/sales
  authorisation, probable-review, approval and one-use checks still pass.

**Runtime Verified.** On the preview, `GET /api/health` returned **200** with
`storage:"postgres"`, `owner:true`, `pool:true` and `version:31`;
`GET /api/acquisition?sources=1` without a session returned **401**
`{"ok":false,"error":"sign in first"}`. No source was approved, no fetch was made and
no record was written by this check.

**Browser Verified.** `/irx-command.html` loaded at 430×932 as
**IRX — sign in** (one password field and the owner sign-in button); the Discovery
panel itself is behind the owner's session and was not opened. The 1280 px command
panel and its candidate form remain unmeasured in a browser.

**Persistence Verified.** The restart and second-instance assertions use the
synthetic `meta` pool in `tools/selftest.js`; no real Postgres restart or real
two-instance fetches were run. A real Postgres restart/persistence proof remains
open (the preview health reports `postgres`, but this round wrote no record).

**Still open and not claimed.** Owner approval of one source (recommended first
trial: GLEIF), one bounded probe of at most five candidates, manager candidate
review and decision, owner-session Discovery UI at 430/1280 px, two-account
isolation/ID-access tests, finance/reward test-data paths, real restart persistence,
DNS-rebinding resistance in the real production runtime, proof that a real database
failure fails closed end to end, and any real source collection or company
registration. No migration, DDL, commit, push, deployment, secret change, paid call
or external communication was made. P5 remains closed; OD-18 through OD-21 decisions
are unchanged.



## Round 34 continuation — review fixes and synthetic checks

This continuation resumed from the Round 34 pause point. It did not restart OD-18
through OD-21, P5, the central registry, or the OD-19 source register. No source
was activated, no real fetch was made, no company was registered, and no external
message, paid call, secret change, migration, deployment, commit, push or merge
was made. Zero-cost policy remains in force.

**Code Inspected.** The five files of the pause point were reviewed:
`server/sourcefetch.js`, `server/acquisition.js`, `server/parties.js`,
`irx-command.html` and `tools/selftest.js`. `irx-command.html` needed no edit in
this continuation: the candidate review fields, the approved-review id field and
the probable-duplicate refresh were already present and read through
`/api/acquisition`, whose role checks refuse `sales` for `probe`, `recheck` and
the manager decisions.

- `server/acquisition.js`: a manager's edit of an approved custom source that
  changes its `domain` or `access` now puts the source back to `proposed` and
  clears `approvedBy`, `decidedBy`, `decidedAt` and `resumeStatus`; the day's
  count and last start stay, so an edit never resets the quota. An approved
  manager review is now claimed once in `meta`
  (`irx:leadreviewuse:<review id>`), so one review registers one lead even when
  two requests name it with different countries. A claim that cannot be kept
  fails closed; a failed write releases both claims.
- `server/parties.js`: the same one-use claim of an approved manager review
  before a party record is written, so one review registers one company; a
  failed write releases both the review claim and the company/promotion claim.
  A claim store failure returns 500 and writes nothing.
- `server/sourcefetch.js`: `mediaType` keeps only a bounded ASCII media type;
  `readBody` catches a response whose `body` getter throws and fails as
  `network`; `fetchControlled` catches a response whose `status` getter throws
  (HTTP 0) instead of rejecting; `pinnedTransport` accepts an injected request
  function for the synthetic pin proof (the server keeps `https.request`) and
  its `lookup` still returns only the addresses checked by `guardHost`.
- `tools/selftest.js`: the synthetic public resolver used by the round-34 tests
  is now explicitly callable both as `resolvePublic` and `resolvePublic.resolve`,
  so those tests no longer fall back to real DNS. New synthetic checks cover
  the source-edit approval loss, a concurrent second request (`in_flight`), one
  approved review used by two race requests, the pinned socket lookup and
  error text that leaks no internal path, token or message.
- `tools/http-test.js`: added a refusal check for a scoped account running the
  prepared candidate test over HTTP.

**Build Verified.** `publish_preview` rebuilt the Dockerfile and published the
private preview `https://bazaar-export-8a2u--preview.freemilk.app`. The build's
Dockerfile RUN steps completed, including `tools/pages.js`,
`tools/selftest.js`, `tools/secret-scan.js`, `tools/site-test.js`,
`tools/publish-site.js --check`, `tools/migration-check.js`,
`tools/matrix-count.js`, `tools/env-check.js`, `tools/http-test.js`,
`tools/offline-test.js`, `tools/store-test.js` and `tools/outbox-test.js`.

**Test Verified.** The synthetic checks in `tools/selftest.js` and
`tools/http-test.js` ran as part of that build. The new assertions cover:
changing an approved source's domain or access returns it to `proposed` and
blocks discovery until the owner approves again; two concurrent rechecks of one
source yield one success and one `429 in_flight` with one request; two
simultaneous registrations using one approved review yield one record and one
duplicate; the pinned transport lookup returns only the checked address while
the TLS host name stays the source host; an unexpected transport error, DNS
failure, timeout, throwing `body` or `status` getter, and unusual content type
fail closed without leaking internal text; `sales` is refused `probe` over HTTP.

**Runtime Verified.** Not run in this continuation (no browser or running
server was opened). The earlier Round 34 runtime reads remain historical
evidence only.

**Browser Verified.** Not run in this continuation. The earlier Round 34
sign-in-gate check remains historical evidence only; the Discovery panel behind
the owner session is still **Browser Not Verified**.

**Persistence Verified.** The restart and second-instance checks use the
synthetic `meta` pool and in-memory holds; no real Postgres restart was run.
Real database persistence remains **Not Verified**.

**Still open and not claimed.** Owner approval of exactly one free source
(recommended first trial: GLEIF), one bounded probe of at most five candidates,
manager candidate/incomplete/ambiguous review, the owner-session Discovery UI at
430 and 1280 px, two-account isolation and ID-access checks, finance/reward
test-data paths, real restart persistence, DNS-rebinding resistance in the
actual production runtime, end-to-end fail-closed proof on a real database read
failure, and any real source collection or company registration. P5 remains
closed; OD-18 through OD-21 decisions are unchanged.



## Round 34 continuation 2 — lifecycle locks, runtime reads and browser limit

Resumed from the continuation report. No source activation, GLEIF trial, real
fetch, real company registration, external contact, migration, secret change,
paid call, commit, push, merge or production publish was made. OD-18 through
OD-21, the central registry, the OD-19 source register and closed P5 remain
unchanged.

**Code Inspected.** Reviewed `server/sourcefetch.js`, `server/acquisition.js`,
`server/parties.js`, `tools/selftest.js`, `tools/http-test.js` and the Discovery
panel source in `irx-command.html`. Fixes in this continuation:
- `server/acquisition.js`: short timed review locks (`irx:leadreviewopen:<hash>`
  and `irx:leadreviewlock:<id>`, 30 s expiry, exact-value release) now serialize
  opening a probable review, deciding a review, and marking a review used.
  `submitReview` rechecks for a waiting review under the lock; `reviewDecide`
  reloads under the lock and decides once; `markReviewUsed` refuses a review that
  is no longer `approved` or already registered instead of changing it to
  `approved`; a lock-store failure returns 500 and writes nothing. Callers of
  `submitReview` handle the in-flight/storage answer without dereferencing a
  missing review.
- `server/sourcefetch.js`: `ipv6Blocked` fails closed on a malformed IPv6 input;
  the pinned transport timeout now covers the response body (cleared on response
  close/error, or when no response was received) instead of being cleared before
  the body is read.
- `tools/selftest.js`: new synthetic checks for one pending review under two
  simultaneous probable discoveries, one decision under two simultaneous
  decisions, a rejected review not being reborn as approved, and database read
  failures stopping discovery, company registration, the prepared test and the
  source register with no memory answer.
**Build Verified.** `publish_preview` rebuilt the Dockerfile and published the
private preview `https://bazaar-export-8a2u--preview.freemilk.app`; the Dockerfile
RUN checks completed, including `node tools/selftest.js` and
`node tools/http-test.js`.

**Test Verified.** Synthetic tests only: all new and existing assertions in
`tools/selftest.js` and `tools/http-test.js` passed in that Docker build. No
real source request was made by any test.

**Runtime Verified (safe reads only).** On the rebuilt preview, browser reads
returned `/api/health` **200** with `storage:"postgres"`, `version:31`,
`auth:true`, `pool:true`, `owner:true`, `trade:true`, `ownerIndexes 5/5`, and
signed-out `GET /api/acquisition?sources=1` **401** `sign in first`. Signed-out
`POST` probes to `/api/acquisition`, `/api/parties` and `/api/reset` returned
**401** and made no write (`writes:0`). No source was approved or fetched.

**Browser Verified (sign-in gate only).** `/irx-command.html` was opened at
430×932 and 1280×800 with no session: the owner sign-in gate showed one password
field and the sign-in button, with `scrollWidth` equal to the viewport (430 and
1280, no horizontal overflow). The Discovery panel itself was **not** opened;
it needs the owner session. Discovery panel at 430/1280 px remains **Browser Not
Verified**.

**Persistence Verified.** Not run in this continuation. Real Postgres write/restart
persistence needs an authenticated owner/test-account session, which is not
available; synthetic `meta` persistence assertions passed only in the build.

**Security Verified (limited).** Code review and synthetic tests cover lock
races, claim failure, fail-closed database read failures, body/status getter
errors, pinned-address lookup, and non-leaking error text. Real production DNS
rebinding, real DB disruption, real network timeout and real source-fetch SSRF
refusal remain **Not Verified** in Runtime because they need an activated source
or an operational fault injection that is not authorized here.

**Still open / Owner Required.** Owner sign-in for the Discovery panel browser
check at 430 and 1280 px; owner approval of exactly one free source (recommended
GLEIF); one bounded probe of at most five candidates; manager candidate review
and decision in the owner session; two-account isolation/ID-access checks;
finance/reward test-data paths; real Postgres restart persistence; and any real
source collection or company registration. This approval is not granted by this
work and does not authorize mass or continuous collection.



## Round 35 — Discovery panel and GLEIF preparation

**Completed (Code Inspected + Build/Test Verified).** `irx-command.html` Discovery
panel now has:
- summary chips for source count, approved sources and pending reviews;
- today's fetch count, daily cap and remaining quota for each source;
- a candidate "Use" button that fills the record-lead form with the candidate's
  name, country, category, website, registry IDs, source id, page URL and
  confidence, leaving evidence for the manager to enter;
- quick "Decide" buttons for pending reviews and "Check" buttons for leads,
  plus source quick-fill for the owner/manager source forms;
- a posting lock (`discLock` + `DISC.posting`/`DISC.loading` guards) that disables
  the Discovery forms while a request is in flight, preventing a second tap from
  sending the same operation twice.

**GLEIF readiness.** The fixed endpoint and the full/completion shapes remain;
`extractGleif` now also reads an array-shaped `relationships["lei-records"].data`
and still returns at most five candidates. No source was approved, no real fetch
was made and no company was registered. Synthetic tests cover the array shape
and the five-candidate limit.

**Verification status.** Code Inspected, Build Verified and synthetic Test
Verified only. Runtime safe reads were checked on the preview; the Discovery
panel behind the owner session remains **Browser Not Verified** and real
Postgres persistence/DNS-rebinding/fault proofs remain **Not Verified**.
No source activation, real fetch, real company registration or Git operation
was made.
