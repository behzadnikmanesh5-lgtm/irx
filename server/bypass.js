/* IRX — the one anti-bypass scan: a way to reach someone round IRX, found in
   a text, a file name, the text metadata of a file or the body of an image.

   Where it is asked: every record that can carry words or a file — a message
   of the command center (server/actions.js), a negotiation message
   (server/negotiations.js), a contract version (server/contracts.js), a
   document and its image (server/documents.js) and a disclosure
   (server/disclosure.js). One table, so no module looks for a different set
   of signs, and one answer shape: what was found (`flags`), where it was
   found (`sources`) and whether the record is held for review (`held`).

   Signs: email, phone, link, handle, qr, logo and price. A price is recorded
   and does not hold a record; the others do. A QR code or a logo named in a
   text, a file name or the metadata of a file holds the record for review,
   because a picture can carry a way to reach someone that no text search
   sees. */

const SIGNS = ["email", "phone", "link", "handle", "qr", "logo", "price"];
/* The signs that hold a record for the owner, the manager or compliance. */
const HOLD = ["email", "phone", "link", "handle", "qr", "logo"];
/* The parts a record is scanned in: its words, its file name, the text its
   file carries as metadata, and the words inside the file body — the hidden
   or appended text of an image, or the words of a text file. */
const SOURCES = ["text", "fileName", "metadata", "body"];

function clean(value) {
  return String(value === null || value === undefined ? "" : value);
}

/* A text is checked for the ways to reach someone round IRX: an email, a phone
   number, a link, a messenger handle, a QR code, a logo or a price. Nothing is
   refused for it here: this answer names the sign, and the caller holds or
   flags the record. */
function signs(value) {
  const text = clean(value);
  /* A date is not a phone number: the ISO dates are taken out before the phone
     is looked for, and a phone has at least seven digits (with spaces, dashes or
     brackets between them). */
  const plain = text.replace(/\b\d{4}-\d{2}-\d{2}\b/g, " ");
  return {
    email: /[\w.+-]+@[\w-]+\.[\w.-]+/.test(text),
    phone: /\d(?:[\s()\-]*\d){6,}/.test(plain),
    link: /(https?:\/\/|www\.)\S+/i.test(text),
    handle: /(?:@|t\.me\/|wa\.me\/|instagram\.com\/)\S+/i.test(text),
    qr: /\bqr\b|کیو\u200c?آر|بارکد|barcode/i.test(text),
    logo: /\blogo\b|لوگو/i.test(text),
    price: /(?:€|\$|usd|eur|یورو|دلار)\s?\d|\d\s?(?:€|\$|usd|eur)/i.test(text)
  };
}

/* The printable words of a buffer: every run of four or more printable ASCII
   bytes is one word. An image keeps its text metadata (EXIF, XMP, tEXt, GIF
   comment) and any words appended after its end marker as such runs, so the
   same scan reads them. Nothing is changed and nothing leaves the buffer. */
function strings(buffer) {
  const out = [];
  if (!Buffer.isBuffer(buffer)) return out;
  let run = "";
  for (let i = 0; i < buffer.length; i += 1) {
    const byte = buffer[i];
    if (byte >= 0x20 && byte <= 0x7e) {
      run += String.fromCharCode(byte);
      continue;
    }
    if (run.length >= 4) out.push(run);
    run = "";
  }
  if (run.length >= 4) out.push(run);
  return out;
}

function rowsOf(value) {
  if (value === null || value === undefined || value === "") return [];
  const list = Array.isArray(value) ? value : [value];
  return list.map(clean).filter(function (one) { return one !== ""; });
}

/* One scan over the parts handed in: `{ text, fileName, metadata, body }`, each
   a string or a list of strings. `flags` is the union of the signs found,
   `sources` names the signs found in each part, and `held` says whether the
   record must wait for review. */
function scan(parts) {
  const input = parts && typeof parts === "object" ? parts : {};
  const flags = {};
  SIGNS.forEach(function (key) { flags[key] = false; });
  const sources = {};
  SOURCES.forEach(function (source) {
    const joined = rowsOf(input[source]).join("\n");
    if (!joined) return;
    const found = signs(joined);
    const hits = SIGNS.filter(function (key) { return found[key]; });
    if (!hits.length) return;
    sources[source] = hits;
    hits.forEach(function (key) { flags[key] = true; });
  });
  const held = HOLD.some(function (key) { return flags[key] === true; });
  return { held: held, flags: flags, sources: sources };
}

module.exports = { SIGNS: SIGNS, HOLD: HOLD, SOURCES: SOURCES,
  signs: signs, strings: strings, scan: scan };
