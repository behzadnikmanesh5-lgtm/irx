/* IRX — the second factor of the owner's sign-in: a six-digit code from an
   authenticator app, checked here by RFC 6238 (TOTP: HMAC-SHA1, 30 seconds, six
   digits, one step of drift either way). No dependency, no paid service, and the
   secret never leaves the key cards.

   Set in the app's keys, never here:
   - OWNER_MFA_SECRET   the base32 secret an authenticator app shows beside the QR
                        code, or the one this file prints with
                        `node server/mfa.js enrol`

   Without it the sign-in stays as it was: one password. With it, a password alone
   is not a sign-in, and the sensitive routes (a full backup, a restore, the
   database string, the seed reset) are refused to a session that was signed in
   without a code — see `strong()` in server/auth.js.

   What this file does NOT claim: without a database the step a code was used for
   is kept only in this process (`verify`), so a restart forgets it and the
   window is the one the code is valid in: thirty seconds plus the drift. With a
   database attached (`attach`, wired in server/store.js) the sign-in uses
   `verifyStored`, which reads `irx:totp:<scope>` from `meta` before checking
   and writes the accepted step after — so a restart or a second instance still
   refuses the code that was just used. On PostgreSQL that is proved by
   `tools/stage-b-pg-flow-test.js` across a real restart.

   Lost phone: the recovery path of a single-owner install is the key card itself —
   delete or replace OWNER_MFA_SECRET (which ends every session) and enrol again
   with `node server/mfa.js enrol`. */

const crypto = require("crypto");

const SECRET = String(process.env.OWNER_MFA_SECRET || "").trim();
const DIGITS = 6;
const STEP_SECONDS = 30;
const SKEW = 1;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
/* Ten bytes is the shortest secret an authenticator app accepts; shorter ones are
   read as "not configured" rather than as a weak second factor. */
const MIN_BYTES = 10;

/* A secret pasted from a QR screen arrives with spaces, dashes or `=` padding: the
   wrapper is taken off, never the letters. */
function normalise(text) {
  return String(text || "").toUpperCase().replace(/[\s_-]/g, "").replace(/=+$/, "");
}

/* Base32 (RFC 4648) to the bytes the HMAC needs; anything that is not base32 is
   null, so a mistyped secret is refused instead of turned into a shorter key. */
function bytesOf(secret) {
  const text = normalise(secret);
  if (!text) return null;
  let bits = 0;
  let value = 0;
  const out = [];
  for (let i = 0; i < text.length; i += 1) {
    const at = ALPHABET.indexOf(text[i]);
    if (at === -1) return null;
    value = (value << 5) | at;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
      value &= (1 << bits) - 1;
    }
  }
  return Buffer.from(out);
}

function keyOf(secret) {
  const key = bytesOf(secret === undefined ? SECRET : secret);
  if (!key || key.length < MIN_BYTES) return null;
  return key;
}

function same(left, right) {
  const a = Buffer.from(String(left || ""));
  const b = Buffer.from(String(right || ""));
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function stepAt(at) {
  return Math.floor((Number(at) || Date.now()) / 1000 / STEP_SECONDS);
}

/* The counter is eight bytes of the step, big-endian, and the code is the low six
   digits of the dynamic truncation of the HMAC — the one definition, used by the
   check below and by the test that compares it with the RFC's own vectors. */
function codeOfStep(key, counter) {
  const buffer = Buffer.alloc(8);
  let rest = counter;
  for (let i = 7; i >= 0; i -= 1) {
    buffer[i] = rest & 0xff;
    rest = Math.floor(rest / 256);
  }
  const hash = crypto.createHmac("sha1", key).update(buffer).digest();
  const offset = hash[hash.length - 1] & 0x0f;
  const number = ((hash[offset] & 0x7f) * 0x1000000) +
    ((hash[offset + 1] & 0xff) << 16) +
    ((hash[offset + 2] & 0xff) << 8) +
    (hash[offset + 3] & 0xff);
  return String(number % Math.pow(10, DIGITS)).padStart(DIGITS, "0");
}

function code(secret, at) {
  const key = keyOf(secret);
  if (!key) return "";
  return codeOfStep(key, stepAt(at));
}

/* The step a code was accepted for, so the same code is not a second sign-in. It is
   kept per scope: one process serves the owner and every account, and an account's
   code must not be refused because another account signed in during the same thirty
   seconds. The default scope is the owner's key-card secret. */
const used = new Map();

function forget(scope) {
  used.delete(String(scope || "owner"));
}

/* One answer shape, so a caller cannot read "wrong code" as "not configured":
   a mistyped code and a missing key are different problems with different fixes. */
function verify(secret, token, at, scope, storedLast) {
  const key = keyOf(secret);
  if (!key) {
    return { ok: false, configured: false,
      error: "OWNER_MFA_SECRET is not set, or is not a base32 secret of ten bytes or more" };
  }
  const value = String(token === undefined || token === null ? "" : token).replace(/[\s-]/g, "");
  if (!/^[0-9]{6}$/.test(value)) return { ok: false, configured: true, error: "a six-digit code is required" };
  const now = stepAt(at);
  const where = String(scope || "owner");
  const last = Math.max(Number(used.get(where) || 0), Number(storedLast) || 0);
  for (let drift = -SKEW; drift <= SKEW; drift += 1) {
    const step = now + drift;
    if (!same(codeOfStep(key, step), value)) continue;
    if (last && step <= last) {
      return { ok: false, configured: true, error: "this code was already used; wait for the next one" };
    }
    used.set(where, step);
    return { ok: true, configured: true, step: step };
  }
  return { ok: false, configured: true, error: "wrong code" };
}

function configured() {
  return Boolean(keyOf());
}

/* The same secret and the same code an authenticator app would accept, for the
   test: a code made here must pass verify() at the same moment, and one made for a
   neighbouring step must not pass twice. */
function label() {
  return configured() ? "authenticator" : "";
}

/* `node server/mfa.js enrol` prints a new secret and the URI an authenticator app
   reads from its QR code. It writes nothing: the owner copies the secret into the
   key card, which is the only place the secret lives. */
function enrol(name) {
  const raw = crypto.randomBytes(20);
  let text = "";
  let bits = 0;
  let value = 0;
  for (let i = 0; i < raw.length; i += 1) {
    value = (value << 8) | raw[i];
    bits += 8;
    while (bits >= 5) {
      text += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
    value &= (1 << bits) - 1;
  }
  const who = encodeURIComponent(String(name || "IRX owner"));
  const issuer = encodeURIComponent("IRX");
  return {
    secret: text,
    uri: "otpauth://totp/" + issuer + ":" + who + "?secret=" + text +
      "&issuer=" + issuer + "&algorithm=SHA1&digits=" + DIGITS + "&period=" + STEP_SECONDS
  };
}

/* The same check with the last accepted step kept in the database as well as in
   memory: a restart or a second instance still refuses the code that was just
   used. Without a database the in-memory rule of `verify` stands. */
async function verifyStored(secret, token, at, scope) {
  const where = String(scope || "owner");
  let last = 0;
  if (pool) {
    try {
      const rows = await db.readMeta(pool, LAST + where);
      const found = rows.filter(function (row) { return row.key === LAST + where; })[0];
      if (found) last = Number(found.value) || 0;
    } catch (err) {
      console.error("[irx] the TOTP step could not be read:", err.message);
    }
  }
  const checked = verify(secret, token, at, where, last);
  if (checked.ok && pool) {
    try {
      await db.writeMeta(pool, LAST + where, String(checked.step));
    } catch (err) {
      console.error("[irx] the TOTP step could not be saved:", err.message);
    }
  }
  return checked;
}

let pool = null;
const db = require("./db.js");
const LAST = "irx:totp:";

async function attach(connection) {
  pool = connection || null;
}

module.exports = {
  configured: configured,
  verify: verify,
  verifyStored: verifyStored,
  attach: attach,
  code: code,
  label: label,
  forget: forget,
  enrol: enrol,
  SECRET: SECRET,
  STEP: STEP_SECONDS,
  DIGITS: DIGITS
};

if (require.main === module) {
  const command = process.argv[2];
  if (command === "enrol") {
    const made = enrol(process.argv[3]);
    console.log("owner MFA secret (put it in OWNER_MFA_SECRET, and nowhere else):");
    console.log("  " + made.secret);
    console.log("the same secret as a QR code reads it (add it by hand if it is not scanned):");
    console.log("  " + made.uri);
    console.log("a code from the app is six digits and lasts thirty seconds.");
  } else {
    console.log("usage: node server/mfa.js enrol [name]");
  }
}
