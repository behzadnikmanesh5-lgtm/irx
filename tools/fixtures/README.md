# Captured public-source fixtures

These two files are unmodified public API responses saved on 2026-12-30 with
`download_file` (byte for byte from the URLs below). They are used only by
`tools/real-data-ingest-test.js` to replay a bounded real-data ingestion run
through the project's own controlled fetch, extractor, acquisition register,
validation, duplicate review, recheck and audit paths without network access in
CI. They are **not** a populated market database and are not imported into
production.

| File | Source | Access / licence | Query URL |
|---|---|---|---|
| `gleif-maersk-as.json` | GLEIF LEI records (`server/registry.js` source `gleif`) | `free_open`, GLEIF open data (CC0), no key | `https://api.gleif.org/api/v1/lei-records?filter%5Bentity.legalName%5D=MAERSK%20A%2FS&page%5Bsize%5D=2` |
| `wikidata-maersk.json` | Wikidata entity search (`server/registry.js` source `wikidata`) | `free_open`, CC0, no key | `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=Maersk&language=en&format=json&limit=2&type=item` |

The GLEIF snapshot carries `meta.goldenCopy.publishDate` `2026-12-29T16:00:00Z`
(page 1 of 13 matching legal-name records, page size 2; first record Maersk A/S,
LEI `254900BLYIXBFFRLUJ90`, DK; second Mærsk-Andersen A/S, LEI
`549300EBMSWIOPLMY811`, DK, registration LAPSED). The Wikidata snapshot holds
two search results: Q18224 `Maersk` ("Global logistics company") and Q47482981
`Mærsk` ("family name").

The test script prints the SHA-256 of each fixture and records a short prefix
of it, with the capture date, licence and source URL, in every record's
evidence. Re-capturing a fixture requires re-running the test and updating the
`CAPTURED_AT` date in `tools/real-data-ingest-test.js`.
