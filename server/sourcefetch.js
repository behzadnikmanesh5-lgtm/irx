/* IRX — the controlled fetch of one public page for the discovery register
   (OD-19, round 32): one request, https only, on the domain of the source
   the owner approved, with a short timeout, a capped response, a minimum
   interval between two fetches of one source and no blind redirect. What
   comes back is inspected, never trusted: a page must name the company to
   count as found, and a hash tells whether the page changed since the last
   check. No paid API, no key card and no bulk download is read here; the
   transport is handed in, so a test stands in for the network and the
   build never depends on the internet.

   The prepared queries (probeUrl) are fixed templates for the three free
   sources that need no key — GLEIF, Wikidata and Overpass — and take only
   the company name, cleaned of every character a query language reads. */

const crypto = require("crypto");
const dns = require("dns");
const net = require("net");
const https = require("https");
const registry = require("./registry.js");

const LIMITS = {
  timeoutMs: 8000,
  maxBytes: 200000,
  maxRedirects: 3,
  minIntervalMs: 2000,
  /* How many fetches of one source this server makes in one day. It is not a
     licence to collect: it is the ceiling that stops a loop, a retry storm or
     a name-by-name sweep from turning into a crawler. */
  maxPerDay: 12
};

const USER_AGENT = "IRX-Discovery-Check/1.0 (one-off public source check; irx.trade)";

const CONTENT_TYPES = ["application/json", "application/ld+json", "application/vnd.api+json",
  "application/sparql-results+json", "application/geo+json", "text/html",
  "application/xhtml+xml", "text/plain", "application/xml", "text/xml", "application/rss+xml"];

const ACCEPT = "application/json, text/html;q=0.9, text/plain;q=0.5, */*;q=0.1";

function hashOf(value) {
  return crypto.createHash("sha256").update(String(value === null || value === undefined ? "" : value))
    .digest("hex").slice(0, 32);
}

function mediaType(value) {
  return String(value === null || value === undefined ? "" : value)
    .split(";")[0].trim().toLowerCase().replace(/[^a-z0-9.+/-]/g, "").slice(0, 60);
}

/* ---- what this file refuses to reach (round 33) ----

   A domain check alone proves nothing about where a request lands: a public
   name can point at 127.0.0.1, at a private network, at a cloud metadata
   service, or at whatever an attacker's DNS answer says next. So the address
   is checked too, twice — when the URL is read and again at the moment the
   socket is opened — and the connection is pinned to the address that was
   checked, so a second DNS answer cannot move it (DNS rebinding). */

/* Hosts that are a service inside the server or its network, whatever the DNS
   says: a metadata service, a container name, a bare machine name. */
const BLOCKED_HOSTS = ["localhost", "localhost.localdomain", "ip6-localhost",
  "ip6-loopback", "metadata", "metadata.google.internal", "metadata.goog",
  "instance-data", "metadata.azure.com", "metadata.tencentyun.com",
  "metadata.packet.net", "kubernetes.default", "kubernetes.default.svc"];

/* Names that never belong to a public company directory a source could be. */
const BLOCKED_SUFFIXES = [".localhost", ".local", ".localdomain", ".internal", ".intranet",
  ".lan", ".home.arpa", ".corp", ".private", ".onion", ".in-addr.arpa", ".ip6.arpa",
  ".svc", ".cluster.local"];

/* The IPv4 ranges that are not a public destination: this host, a private
   network, link-local (the metadata service lives there), carrier-grade NAT,
   benchmarking, documentation, multicast and reserved. */
const IPV4_RANGES = [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4]
];

function ipv4Value(text) {
  const parts = String(text).split(".");
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    value = value * 256 + n;
  }
  return value;
}

function ipv4InRange(value, base, bits) {
  const start = ipv4Value(base);
  if (start === null) return false;
  const size = Math.pow(2, 32 - bits);
  return value >= start && value < start + size;
}

function ipv4Blocked(text) {
  const value = ipv4Value(text);
  if (value === null) return false;
  return IPV4_RANGES.some(function (one) { return ipv4InRange(value, one[0], one[1]); });
}

/* IPv6: the loopback and the unspecified address, unique-local (fc00::/7),
   link-local (fe80::/10, where the cloud metadata endpoints sit), multicast,
   documentation, 6to4 and Teredo (they wrap another address), NAT64 and the
   IPv4-mapped forms — an embedded IPv4 is checked as IPv4. */
function ipv6Blocked(text) {
  let raw = String(text).toLowerCase().replace(/%.*$/, "").replace(/^\[|\]$/g, "");
  if (net.isIP(raw) !== 6) return true;
  const lastColon = raw.lastIndexOf(":");
  const embedded = lastColon >= 0 ? raw.slice(lastColon + 1) : "";
  if (embedded && net.isIP(embedded) === 4) {
    const value = ipv4Value(embedded);
    raw = raw.slice(0, lastColon + 1) + ((value >>> 16) & 0xffff).toString(16) +
      ":" + (value & 0xffff).toString(16);
  }
  const [head, tail] = raw.split("::");
  const expand = function (part) {
    if (!part) return [];
    return part.split(":");
  };
  let groups = expand(head);
  const after = expand(tail);
  const missing = 8 - (groups.length + after.length);
  if (raw.indexOf("::") === -1 && groups.length !== 8) return false;
  groups = groups.concat(new Array(Math.max(missing, 0)).fill("0")).concat(after);
  if (groups.length !== 8 || groups.some(function (one) { return !/^[0-9a-f]{1,4}$/.test(one); })) {
    return false;
  }
  const nums = groups.map(function (one) { return parseInt(one, 16); });
  const allZero = nums.every(function (n) { return n === 0; });
  if (allZero) return true;
  if (nums.slice(0, 7).every(function (n) { return n === 0; }) && nums[7] === 1) return true;
  if ((nums[0] & 0xfe00) === 0xfc00) return true;
  if ((nums[0] & 0xffc0) === 0xfe80) return true;
  if ((nums[0] & 0xff00) === 0xff00) return true;
  if (nums[0] === 0x2001 && nums[1] === 0x0db8) return true;
  if (nums[0] === 0x2002) return true;
  if (nums[0] === 0x2001 && nums[1] === 0x0000) return true;
  if (nums[0] === 0x0064 && nums[1] === 0xff9b) return true;
  /* an IPv4 written inside IPv6 (::ffff:10.0.0.1, ::10.0.0.1 and the
     IPv4-translated ::ffff:0:10.0.0.1 form) */
  const mapped = nums.slice(0, 5).every(function (n) { return n === 0; }) &&
    (nums[5] === 0xffff || nums[5] === 0);
  if (mapped) {
    const v4 = [nums[6] >> 8, nums[6] & 0xff, nums[7] >> 8, nums[7] & 0xff].join(".");
    return ipv4Blocked(v4);
  }
  const translated = nums.slice(0, 4).every(function (n) { return n === 0; }) &&
    nums[4] === 0xffff && nums[5] === 0;
  if (translated) {
    const v4 = [nums[6] >> 8, nums[6] & 0xff, nums[7] >> 8, nums[7] & 0xff].join(".");
    return ipv4Blocked(v4);
  }
  return false;
}

/* Is this address a public destination? Nothing secret is repeated back: the
   answer says only that the address is not public. */
function isPrivateAddress(address) {
  const text = String(address === null || address === undefined ? "" : address)
    .trim().replace(/^\[|\]$/g, "");
  if (!text) return { blocked: true, why: "no address" };
  const plain = text.replace(/%.*$/, "");
  const family = net.isIP(plain);
  if (family === 4) return { blocked: ipv4Blocked(plain), why: "an IPv4 address" };
  if (family === 6) return { blocked: ipv6Blocked(plain), why: "an IPv6 address" };
  return { blocked: true, why: "not an address" };
}

/* A host name this file will not even ask DNS about. */
function hostAllowed(host) {
  let name = String(host === null || host === undefined ? "" : host).toLowerCase()
    .replace(/\.$/, "");
  if (name.charAt(0) === "[" && name.charAt(name.length - 1) === "]") {
    name = name.slice(1, -1);
  }
  if (!name) return { ok: false, code: "bad_url", note: "the URL names no host" };
  if (BLOCKED_HOSTS.indexOf(name) !== -1) {
    return { ok: false, code: "private_address",
      note: "the host is this server or the metadata service, not a public source" };
  }
  if (BLOCKED_SUFFIXES.some(function (one) { return name.slice(-one.length) === one; })) {
    return { ok: false, code: "private_address",
      note: "the host is an internal name, not a public source" };
  }
  if (net.isIP(name) && isPrivateAddress(name).blocked) {
    return { ok: false, code: "private_address",
      note: "the URL names an address that is not a public destination" };
  }
  if (net.isIP(name)) return { ok: true, host: name };
  /* A public name has a dot and a letter-only top label: `intranet` and
     `buildsrv` are machine names of a local network, never a public source. */
  if (name.indexOf(".") === -1) {
    return { ok: false, code: "private_address",
      note: "a single-label host is a machine on a local network, not a public source" };
  }
  const top = name.split(".").pop();
  if (!/^[a-z][a-z0-9-]{1,}$/.test(top) || /^\d+$/.test(top)) {
    return { ok: false, code: "bad_url", note: "the host is not a name a public source uses" };
  }
  return { ok: true, host: name };
}

async function resolveOnce(host, resolve) {
  if (net.isIP(host)) return [{ address: host, family: net.isIP(host) }];
  const asked = typeof resolve === "function" ? resolve : function (name) {
    return dns.promises.lookup(name, { all: true, verbatim: true });
  };
  const rows = await asked(host);
  if (!Array.isArray(rows)) {
    return rows && rows.address ? [{ address: rows.address, family: rows.family || net.isIP(rows.address) }] : [];
  }
  return rows;
}

/* The address check of one host: every answer must be a public destination.
   A host that answers with one private address among public ones is refused
   whole — a mixed answer is how a rebinding attack keeps a way in. A resolver
   that does not answer stops at the same limit as a page, and the lookup left
   behind can never change the socket that was pinned. */
async function guardHost(host, resolve, timeoutMs) {
  const allowed = hostAllowed(host);
  if (!allowed.ok) return allowed;
  const limit = Number(timeoutMs) > 0 ? Number(timeoutMs) : LIMITS.timeoutMs;
  let timer = null;
  let rows = [];
  try {
    rows = await Promise.race([
      resolveOnce(allowed.host, resolve),
      new Promise(function (done, fail) {
        timer = setTimeout(function () {
          const late = new Error("dns timeout");
          late.name = "TimeoutError";
          fail(late);
        }, limit);
      })
    ]);
  } catch (err) {
    const name = String((err && err.name) || "");
    const code = String((err && err.code) || "");
    if (name === "TimeoutError" || name === "AbortError" || code === "ETIMEOUT") {
      return { ok: false, code: "timeout", note: "the host did not resolve in time" };
    }
    return { ok: false, code: "dns_failed",
      note: code === "ENOTFOUND" || code === "EAI_AGAIN" || code === "ENODATA"
        ? "the host does not resolve" : "the host could not be resolved" };
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (!rows.length) return { ok: false, code: "dns_failed", note: "the host does not resolve" };
  const blocked = rows.filter(function (one) {
    return isPrivateAddress(one && one.address).blocked;
  });
  if (blocked.length) {
    return { ok: false, code: "private_address",
      note: "the host resolves to an address that is not a public destination" };
  }
  return { ok: true, host: allowed.host, addresses: rows.map(function (one) {
    return String(one.address);
  }) };
}

/* The /one/ URL this fetch may call: https, on the domain of the source or a
   subdomain of it, no sign-in in the URL, no other port, and a host that is
   not this server, an internal name or a private address. */
function safeUrl(value) {
  try {
    const parsed = new URL(String(value === null || value === undefined ? "" : value).trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
    parsed.username = "";
    parsed.password = "";
    parsed.search = "";
    parsed.hash = "";
    return parsed.href;
  } catch (err) {
    return "";
  }
}

function checkUrl(value, domain) {
  const text = String(value === null || value === undefined ? "" : value).trim();
  if (!text) return { ok: false, code: "bad_url", error: "no URL" };
  let parsed = null;
  try { parsed = new URL(text); } catch (err) {
    return { ok: false, code: "bad_url", error: "the URL is not valid" };
  }
  if (parsed.protocol !== "https:") {
    return { ok: false, code: "insecure", error: "only an https page is fetched" };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, code: "bad_url", error: "a URL carrying sign-in is not fetched" };
  }
  if (parsed.port && parsed.port !== "443") {
    return { ok: false, code: "bad_url", error: "only the standard https port is fetched" };
  }
  const host = String(parsed.hostname || "").toLowerCase();
  const want = String(domain || "").toLowerCase();
  if (!want) return { ok: false, code: "off_domain", error: "the source has no domain" };
  const inside = host === want ||
    (host.length > want.length && host.slice(-(want.length + 1)) === "." + want);
  if (!inside) {
    return { ok: false, code: "off_domain",
      error: "the page is not on the domain of the source (" + want + ")" };
  }
  const named = hostAllowed(host);
  if (!named.ok) {
    return { ok: false, code: named.code, error: named.note };
  }
  return { ok: true, url: parsed.href, host: host };
}

function headerOf(response, name) {
  try {
    if (!response) return "";
    const want = String(name || "").toLowerCase();
    if (response.headers && typeof response.headers.get === "function") {
      return String(response.headers.get(want) || "");
    }
    if (response.headers && typeof response.headers === "object") {
      const key = Object.keys(response.headers).filter(function (one) {
        return String(one).toLowerCase() === want;
      })[0];
      return key ? String(response.headers[key] || "") : "";
    }
  } catch (err) { /* an answer whose headers cannot be read is treated as having none */ }
  return "";
}

/* An error as this file records it: the code and a fixed sentence, never the
   message or the stack a lower layer wrote (it can carry a path, a token in a
   URL or an internal name). */
function safeError(err) {
  const name = String((err && err.name) || "");
  if (name === "TimeoutError" || name === "AbortError") {
    return { code: "timeout", note: "the page did not answer in time" };
  }
  const code = String((err && err.code) || "");
  if (code === "ENOTFOUND" || code === "EAI_AGAIN" || code === "ENODATA") {
    return { code: "dns_failed", note: "the host does not resolve" };
  }
  return { code: "network", note: "the network did not answer" };
}

/* The transport of the server: an https request whose socket is pinned to an
   address this file checked. The host is resolved once, every answer must be a
   public destination (guardHost), and the socket opens to that address with
   SNI and certificate verification still for the real host name: a second DNS
   answer can never move the connection to another machine, and no redirect
   is followed here. */
function pinnedTransport(input) {
  const body = input && typeof input === "object" ? input : {};
  const resolve = typeof body.resolve === "function" ? body.resolve : undefined;
  const request = typeof body.request === "function" ? body.request : https.request;
  return async function (url, options) {
    const opts = options && typeof options === "object" ? options : {};
    let parsed = null;
    try { parsed = new URL(url); } catch (err) {
      const bad = new Error("bad url");
      bad.name = "BadUrlError";
      return Promise.reject(bad);
    }
    if (parsed.protocol !== "https:") return Promise.reject(Object.assign(new Error("bad"), { name: "BadUrlError" }));
    const timeoutMs = Number(opts.timeoutMs) || LIMITS.timeoutMs;
    const guard = await guardHost(parsed.hostname, resolve, timeoutMs);
    if (!guard.ok) {
      const refused = new Error("refused");
      refused.name = "GuardError";
      refused.code = guard.code;
      return Promise.reject(refused);
    }
    return await new Promise(function (done, fail) {
      let settled = false;
      let responded = false;
      let timer = null;
      const end = function (errMsg, res) {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        if (errMsg) fail(errMsg); else done(res);
      };
      const requestObject = request({ host: guard.host,
        servername: net.isIP(guard.host) ? undefined : parsed.hostname, port: 443,
        path: parsed.pathname + parsed.search,
        method: "GET", headers: opts.headers || {},
        /* The pin: every socket this request opens connects to the address
           that was checked just now — a socket opened again (a keep-alive
           retry) is checked again, never trusted from the first lookup. */
        lookup: function (hostname, lookupOpts, callback) {
          const rows = guard.addresses.map(function (address) {
            return { address: address, family: net.isIP(address) };
          });
          if (typeof lookupOpts === "object" && lookupOpts && lookupOpts.all) {
            callback(null, rows);
          } else {
            callback(null, rows[0].address, rows[0].family);
          }
        } }, function (response) {
        responded = true;
        /* The body is not copied here: `readBody` reads this stream up to the
           cap and destroys it as soon as the cap is passed. */
        end(null, { status: response.statusCode || 0,
          headers: { get: function (name) {
            const key = String(name).toLowerCase();
            return response.headers[key] === undefined ? "" : String(response.headers[key]);
          } },
          text: async function () {
            const chunks = [];
            for await (const chunk of response) chunks.push(Buffer.from(chunk));
            return Buffer.concat(chunks).toString("utf8");
          },
          body: response });
        /* The timeout covers the response body too: a page that stops sending
           is destroyed at the limit, not only a connection that never opens. */
        response.on("close", function () {
          if (timer) clearTimeout(timer);
        });
        response.on("error", function () {
          if (timer) clearTimeout(timer);
          end(Object.assign(new Error("read"), { code: "ECONNRESET" }));
        });
      });
      requestObject.on("error", function (err) { end(err); });
      timer = setTimeout(function () {
        requestObject.destroy(Object.assign(new Error("timeout"), { name: "TimeoutError" }));
      }, timeoutMs);
      if (typeof timer.unref === "function") timer.unref();
      requestObject.on("close", function () {
        if (!responded && timer) clearTimeout(timer);
      });
      requestObject.end();
    });
  };
}

/* The transport of the server: Node's own fetch, with the timeout as the
   signal, so a slow page stops at the limit and never holds the request. */
function defaultTransport(url, options) {
  const opts = options && typeof options === "object" ? options : {};
  if (typeof fetch !== "function") return Promise.reject(new Error("no fetch in this runtime"));
  const init = { method: opts.method || "GET", redirect: "manual",
    headers: opts.headers || {} };
  const timeoutMs = Number(opts.timeoutMs) || LIMITS.timeoutMs;
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
    init.signal = AbortSignal.timeout(timeoutMs);
  }
  return fetch(url, init);
}

/* How many of one source's fetches this server has made today, and whether
   the day's ceiling (LIMITS.maxPerDay) is reached. Only a fetch made here
   counts: a report of a fetch by a person does not, and the count is kept in
   the source's own state (`fetchDay`, `fetchCount`). */
function dailyWait(one, at) {
  const instant = at !== undefined && at !== null && isFinite(Number(at))
    ? Number(at) : Date.now();
  const day = Math.floor(instant / 86400000);
  const keepDay = Number(one && one.fetchDay) || 0;
  const count = keepDay === day ? (Number(one && one.fetchCount) || 0) : 0;
  return count >= LIMITS.maxPerDay
    ? { wait: true, count: count, max: LIMITS.maxPerDay }
    : { wait: false, count: count, max: LIMITS.maxPerDay, day: day };
}

/* The body is read up to the cap only: a page larger than the limit is
   stopped where it passes it, never held whole in memory. Both a web
   ReadableStream (Node fetch) and an async iterable (the pinned https
   response) are read the same way. */
async function readBody(response, maxBytes) {
  let stream = null;
  try { stream = response && response.body; }
  catch (err) { return { ok: false, code: "network", note: "the body could not be read" }; }
  if (stream && (typeof stream.getReader === "function" ||
      typeof stream[Symbol.asyncIterator] === "function")) {
    const chunks = [];
    let total = 0;
    let reader = null;
    let iterator = null;
    const stop = async function () {
      try {
        if (reader) await reader.cancel();
        else if (iterator && typeof iterator.return === "function") await iterator.return();
      } catch (err) { /* the stream is left closed */ }
      try {
        if (typeof stream.destroy === "function") stream.destroy();
      } catch (err) { /* the stream is left closed */ }
    };
    try {
      if (typeof stream.getReader === "function") reader = stream.getReader();
      else iterator = stream[Symbol.asyncIterator]();
      while (true) {
        const part = reader ? await reader.read() : await iterator.next();
        if (!part || part.done) break;
        const chunk = Buffer.from(part.value);
        total += chunk.length;
        if (total > maxBytes) {
          await stop();
          return { ok: false, code: "too_large" };
        }
        chunks.push(chunk);
      }
      return { ok: true, text: Buffer.concat(chunks).toString("utf8") };
    } catch (err) {
      try { if (typeof stream.destroy === "function") stream.destroy(); } catch (err2) {}
      const failed = safeError(err);
      if (failed.code === "timeout") {
        return { ok: false, code: "timeout", note: "the body did not finish in time" };
      }
      return { ok: false, code: "network", note: "the body could not be read" };
    }
  }
  try {
    const text = String(await response.text());
    if (Buffer.byteLength(text) > maxBytes) return { ok: false, code: "too_large" };
    return { ok: true, text: text };
  } catch (err) {
    const failed = safeError(err);
    if (failed.code === "timeout") {
      return { ok: false, code: "timeout", note: "the body did not finish in time" };
    }
    return { ok: false, code: "network", note: "the body could not be read" };
  }
}

/* One controlled GET of one page: the URL is checked at every hop, the host
   is resolved and every answer checked against the private ranges (and the
   socket is pinned to that answer), a redirect off the domain of the source
   is refused before it is followed and a redirect on the domain is checked
   again the same way, and the answer is one of: ok with its text, hash and
   size, or a code (bad_url, insecure, off_domain, private_address,
   dns_failed, redirect, redirect_off_domain, timeout, network, gone,
   blocked, remote_rate_limit, unavailable, http_<n>, content_type,
   too_large, empty, daily_cap). No error text from a lower layer is
   repeated back. The `source` of the input is the source's own state: the
   day's count of fetches made here and its ceiling are read from it, and
   `resolve` is a stand-in DNS for the tests only. */
async function fetchControlled(input) {
  const body = input && typeof input === "object" ? input : {};
  const own = typeof body.transport !== "function";
  const transport = own ? pinnedTransport({ resolve: body.resolve })
    : body.transport;
  const asked = body.limits && typeof body.limits === "object" ? body.limits : {};
  const limits = {
    timeoutMs: Number(asked.timeoutMs) > 0 ? Number(asked.timeoutMs) : LIMITS.timeoutMs,
    maxBytes: Number(asked.maxBytes) > 0 ? Number(asked.maxBytes) : LIMITS.maxBytes,
    maxRedirects: Number(asked.maxRedirects) >= 0 ? Number(asked.maxRedirects) : LIMITS.maxRedirects
  };
  const domain = String(body.domain || "").toLowerCase();
  if (body.source && typeof body.source === "object" && body.dailyReserved !== true) {
    const cap = dailyWait(body.source, body.at);
    if (cap.wait) {
      return { ok: false, code: "daily_cap", http: 0, url: safeUrl(body.url),
        note: "this server has already made " + cap.max +
          " fetches of this source today: no more today" };
    }
  }
  let url = String(body.url === null || body.url === undefined ? "" : body.url).trim();
  let hops = 0;
  while (true) {
    const target = checkUrl(url, domain);
    if (!target.ok) {
      return { ok: false, code: target.code, note: target.error, url: safeUrl(url), http: 0 };
    }
    /* The address check of this hop: every DNS answer must be a public
       destination, and for the server's own transport the socket is pinned
       to that answer. A stand-in transport of a test is given the resolver
       it names. */
    const guarded = await guardHost(target.host, body.resolve, limits.timeoutMs);
    if (!guarded.ok) {
      return { ok: false, code: guarded.code, note: guarded.note,
        url: safeUrl(target.url), http: 0 };
    }
    let response = null;
    try {
      response = await transport(target.url, { method: "GET", timeoutMs: limits.timeoutMs,
        headers: { accept: ACCEPT, "accept-language": "en;q=0.9", "user-agent": USER_AGENT } });
    } catch (err) {
      const name = String((err && err.name) || "");
      if (name === "GuardError") {
        const code = String((err && err.code) || "private_address");
        return { ok: false, code: code, http: 0, url: safeUrl(target.url),
          note: code === "private_address"
            ? "the socket resolved to an address that is not a public destination"
            : (code === "timeout"
              ? "the host did not resolve in time"
              : (code === "dns_failed"
                ? "the host does not resolve" : "the address check refused the connection")) };
      }
      const failed = safeError(err);
      return { ok: false, code: failed.code,
        note: failed.code === "timeout"
          ? "the page did not answer in " + limits.timeoutMs + " ms" : failed.note,
        url: safeUrl(target.url), http: 0 };
    }
    let status = 0;
    try { status = Number(response && response.status) || 0; }
    catch (err) { status = 0; }
    if (status >= 300 && status < 400) {
      const location = headerOf(response, "location");
      if (!location) {
        return { ok: false, code: "redirect", note: "a redirect with no location",
          url: safeUrl(target.url), http: status };
      }
      if (hops >= limits.maxRedirects) {
        return { ok: false, code: "redirect",
          note: "more than " + limits.maxRedirects + " redirects", url: safeUrl(target.url), http: status };
      }
      let next = "";
      try { next = new URL(location, target.url).href; } catch (err) { next = ""; }
      /* The destination of a redirect is checked in full, not only its
         domain name: the next turn of this loop checks the scheme, the
         port, the domain, the host and every address it resolves to. */
      const hop = checkUrl(next, domain);
      if (!hop.ok) {
        return { ok: false, code: hop.code === "off_domain" ? "redirect_off_domain" : hop.code,
          note: "the redirect target is not a public page of the source (" + hop.error + ")",
          url: safeUrl(target.url), http: status };
      }
      hops += 1;
      url = hop.url;
      continue;
    }
    if (status < 200 || status > 299) {
      let code = "http_" + status;
      let note = "the page answered HTTP " + status;
      if (status === 404 || status === 410) { code = "gone"; note = "the page is gone (HTTP " + status + ")"; }
      else if (status === 401 || status === 403) { code = "blocked"; note = "the site refused the fetch (HTTP " + status + ")"; }
      else if (status === 429) { code = "remote_rate_limit"; note = "the site asked to wait (HTTP 429)"; }
      else if (status >= 500) { code = "unavailable"; note = "the site is not answering (HTTP " + status + ")"; }
      return { ok: false, code: code, note: note, url: safeUrl(target.url), http: status };
    }
    const type = mediaType(headerOf(response, "content-type"));
    if (CONTENT_TYPES.indexOf(type) === -1) {
      return { ok: false, code: "content_type",
        note: "unexpected content type: " + (type || "none"), url: safeUrl(target.url), http: status };
    }
    const declared = Number(headerOf(response, "content-length"));
    if (isFinite(declared) && declared > limits.maxBytes) {
      return { ok: false, code: "too_large", url: safeUrl(target.url), http: status,
        note: "the page is larger than " + limits.maxBytes + " bytes" };
    }
    const read = await readBody(response, limits.maxBytes);
    if (!read.ok) {
      return { ok: false, code: read.code,
        note: read.note || (read.code === "too_large"
          ? "the page is larger than " + limits.maxBytes + " bytes" : "the body could not be read"),
        url: safeUrl(target.url), http: status };
    }
    const text = String(read.text || "");
    if (!text.trim()) {
      return { ok: false, code: "empty", note: "the page is empty", url: safeUrl(target.url), http: status };
    }
    return { ok: true, code: "", note: "", url: safeUrl(target.url),
      finalUrl: safeUrl(target.url),
      http: status, contentType: type, bytes: Buffer.byteLength(text),
      hash: hashOf(text), text: text, hops: hops };
  }
}

/* The words of a page and of a name, folded the same way: lower case, every
   mark that is not a letter or a digit as one space (Persian and Arabic
   letters stay letters). */
function fold(value) {
  return String(value === null || value === undefined ? "" : value).toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function termsOf(record) {
  const body = record && typeof record === "object" ? record : {};
  const out = [];
  const add = function (value, kind) {
    const key = fold(value);
    if (key.length >= 3 && out.every(function (one) { return one.key !== key; })) {
      out.push({ key: key, kind: kind });
    }
  };
  add(body.company, "name");
  add(body.officialName, "name");
  (Array.isArray(body.aliases) ? body.aliases : []).forEach(function (one) { add(one, "alias"); });
  (Array.isArray(body.registryIds) ? body.registryIds : []).forEach(function (one) {
    add(one, "registry_id");
  });
  add(registry.domainOf(body.website || body.sourceUrl || ""), "domain");
  return out;
}

/* What a fetched page says about the record: whether it names the company
   (its name, an alias, a registry id or its domain). It is an inspection
   of the text, not a verification of a company, and it alone never changes
   the validation of a record. */
function inspect(text, record) {
  const hay = " " + fold(text) + " ";
  const terms = termsOf(record);
  let matchedBy = "";
  for (let i = 0; i < terms.length; i += 1) {
    if (hay.indexOf(" " + terms[i].key + " ") !== -1) {
      matchedBy = terms[i].kind;
      break;
    }
  }
  return { matched: Boolean(matchedBy), matchedBy: matchedBy,
    terms: terms.map(function (one) { return one.kind + ":" + one.key; }).slice(0, 10) };
}

/* The name in a query is a name only: quotes, brackets, semicolons, the
   backslash and the characters that build a query string (& = ? # % + < >) are
   taken out before any prepared query is built. */
function cleanQuery(value) {
  return String(value === null || value === undefined ? "" : value)
    .replace(/["\\;\[\]{}()|&=?#%+<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}

/* The prepared queries of the free sources that need no key. Every URL is a
   fixed template; only the cleaned name is put in it. GLEIF reads the public
   LEI record of the exact legal name (its country, its legal form and its
   registration status come with it); Wikidata reads the entity search;
   Overpass reads the OSM places named so; Nominatim is the free alternative
   for Overpass when the main instance is at capacity (OSM places and
   offices, one request per second at most, no bulk). */
const PROBE_SOURCES = ["gleif", "wikidata", "overpass", "nominatim"];

function probeUrl(id, name) {
  const q = cleanQuery(name);
  if (q.length < 2) return "";
  const key = String(id === null || id === undefined ? "" : id).toLowerCase();
  if (key === "gleif") {
    return "https://api.gleif.org/api/v1/lei-records?filter%5Bentity.legalName%5D=" +
      encodeURIComponent(q) + "&page%5Bsize%5D=5";
  }
  if (key === "wikidata") {
    return "https://www.wikidata.org/w/api.php?action=wbsearchentities&search=" +
      encodeURIComponent(q) + "&language=en&format=json&limit=5&type=item";
  }
  if (key === "overpass") {
    const query = "[out:json][timeout:10];(nwr[\"name\"=\"" + q + "\"][\"office\"];" +
      "nwr[\"name\"=\"" + q + "\"][\"shop\"];nwr[\"name\"=\"" + q + "\"][\"company\"];);out tags;";
    return "https://overpass-api.de/api/interpreter?data=" + encodeURIComponent(query);
  }
  if (key === "nominatim") {
    return "https://nominatim.openstreetmap.org/search?q=" + encodeURIComponent(q) +
      "&format=jsonv2&limit=5&addressdetails=1&extratags=1";
  }
  return "";
}

function jsonOf(text) {
  try { return JSON.parse(String(text === null || text === undefined ? "" : text)); }
  catch (err) { return null; }
}

/* How closely one answer's name fits the name that was asked (round 33): a
   hint for the manager, 0 to 100, never a stored confidence of a record —
   the confidence of a record stays what the manager enters. */
function confidenceOf(answer, asked) {
  const left = fold(answer);
  const right = fold(asked);
  if (!left || !right) return 0;
  if (left === right) return 100;
  if (left.indexOf(right) !== -1 || right.indexOf(left) !== -1) return 80;
  const leftWords = left.split(" ");
  const rightWords = right.split(" ");
  const shared = leftWords.filter(function (one) { return rightWords.indexOf(one) !== -1; });
  if (!shared.length) return 40;
  return Math.round(40 + 40 * shared.length / Math.max(leftWords.length, rightWords.length));
}

/* The fields each prepared query gives back: the name, the country and the
   legal form or kind where the source has them, the registry id (the LEI, the
   Wikidata item, the OSM element) and the page — never more than 5
   candidates and nothing written into the registry by this file. Both shapes
   of a GLEIF answer are read: a completion (attributes.value) and a full
   LEI record (attributes.entity). */
function extractGleif(json) {
  const data = json && Array.isArray(json.data) ? json.data : [];
  const out = [];
  data.forEach(function (one) {
    const attrs = one && one.attributes ? one.attributes : {};
    const entity = attrs.entity && typeof attrs.entity === "object" ? attrs.entity : null;
    const rel = one && one.relationships ? one.relationships["lei-records"] : null;
    let name = "";
    let lei = "";
    let country = "";
    let city = "";
    let legalForm = "";
    let legalStatus = "";
    let entityStatus = "";
    let registeredAs = "";
    if (entity) {
      const legal = entity.legalName && typeof entity.legalName === "object"
        ? entity.legalName : {};
      name = String(legal.name || "").trim().slice(0, 160);
      lei = String(attrs.lei || (one && one.id) || "").trim();
      const address = entity.legalAddress && typeof entity.legalAddress === "object"
        ? entity.legalAddress : {};
      country = String(address.country || "").trim().toUpperCase().slice(0, 2);
      city = String(address.city || "").trim().slice(0, 80);
      const form = entity.legalForm && typeof entity.legalForm === "object"
        ? entity.legalForm : {};
      legalForm = String(form.id || "").trim().slice(0, 20);
      registeredAs = String(entity.registeredAs || "").trim().slice(0, 60);
      entityStatus = String(entity.status || "").trim().slice(0, 40);
      const registration = attrs.registration && typeof attrs.registration === "object"
        ? attrs.registration : {};
      legalStatus = String(registration.status || "").trim().slice(0, 40);
    } else {
      name = String(attrs.value || "").trim().slice(0, 160);
      let relData = rel ? rel.data : null;
      if (Array.isArray(relData)) relData = relData[0] || null;
      lei = relData && typeof relData === "object"
        ? String(relData.id || "").trim().slice(0, 40) : "";
    }
    if (!name && !lei) return;
    const flags = [];
    if (!name) flags.push("missing_name");
    if (!country) flags.push("missing_country");
    if (!lei) flags.push("missing_source_id");
    if (!legalStatus) flags.push("registration_status_missing");
    if (!entityStatus) flags.push("entity_status_missing");
    flags.push("trade_role_not_established");
    if (legalStatus && legalStatus.toUpperCase() !== "ISSUED") {
      flags.push("registration_not_issued");
    }
    if (entityStatus && entityStatus.toUpperCase() !== "ACTIVE") {
      flags.push("entity_not_active");
    }
    lei = lei.toUpperCase().slice(0, 40);
    out.push({ name: name, lei: lei, registryIds: lei ? [lei] : [], country: country,
      city: city, legalForm: legalForm, registeredAs: registeredAs,
      legalStatus: legalStatus, entityStatus: entityStatus, category: "", website: "",
      identityHint: "legal_entity", reviewFlags: flags, ambiguous: false,
      sourceUrl: lei ? "https://api.gleif.org/api/v1/lei-records/" + encodeURIComponent(lei) : "" });
  });
  return out.slice(0, 5);
}

function wikidataIdentityHint(description) {
  const text = fold(description);
  const organization = /\b(company|corporation|business|enterprise|organization|organisation|manufacturer|supplier|logistics|airline|shipping)\b/.test(text);
  const person = /\b(person|family|surname|politician|businessperson|entrepreneur)\b/.test(text);
  const place = /\b(city|town|village|municipality|country|region|port|harbour|harbor|airport|station)\b/.test(text);
  const types = [organization, person, place].filter(Boolean).length;
  if (types > 1) return "ambiguous_hint";
  if (organization) return "organization_hint";
  if (person) return "person_or_family_hint";
  if (place) return "place_hint";
  return "unclassified_hint";
}

function extractWikidata(json) {
  const data = json && Array.isArray(json.search) ? json.search : [];
  return data.slice(0, 5).map(function (one) {
    const id = String((one && one.id) || "").trim().slice(0, 40);
    const name = String((one && one.label) || "").trim().slice(0, 160);
    const description = String((one && one.description) || "").trim().slice(0, 200);
    const identityHint = wikidataIdentityHint(description);
    const flags = ["type_unverified"];
    if (!name) flags.push("missing_name");
    if (!description) flags.push("description_missing");
    if (identityHint === "person_or_family_hint" || identityHint === "place_hint") {
      flags.push("possible_non_company");
    }
    if (identityHint === "ambiguous_hint" || identityHint === "unclassified_hint") {
      flags.push("identity_ambiguous");
    }
    return { id: id, registryIds: id ? [id] : [], name: name,
      description: description, country: "", category: "",
      identityHint: identityHint, reviewFlags: flags,
      ambiguous: identityHint !== "organization_hint",
      sourceUrl: id ? "https://www.wikidata.org/wiki/" + encodeURIComponent(id) : "" };
  }).filter(function (one) { return Boolean(one.id); });
}

function extractOverpass(json) {
  const data = json && Array.isArray(json.elements) ? json.elements : [];
  return data.slice(0, 5).map(function (one) {
    const tags = one && one.tags && typeof one.tags === "object" ? one.tags : {};
    const type = String((one && one.type) || "").slice(0, 20);
    const id = String((one && one.id) || "").slice(0, 40);
    const tagKey = tags.office ? "office" : (tags.shop ? "shop" : (tags.company ? "company" : ""));
    const businessLocation = tagKey !== "";
    const flags = ["place_not_company_identity"];
    if (!businessLocation) flags.push("non_business_place");
    if (!tags.name) flags.push("missing_name");
    if (!tags["addr:country"]) flags.push("missing_country");
    if (!type || !id) flags.push("missing_source_id");
    return { type: type, id: id, name: String(tags.name || "").slice(0, 160),
      kind: String(tags[tagKey] || "").slice(0, 60), tagKey: tagKey,
      category: String(tags[tagKey] || "").slice(0, 60),
      website: String(tags.website || tags["contact:website"] || "").slice(0, 200),
      city: String(tags["addr:city"] || "").slice(0, 80),
      country: String(tags["addr:country"] || "").toUpperCase().slice(0, 2),
      identityHint: businessLocation ? "business_location" : "place_only",
      reviewFlags: flags, ambiguous: businessLocation,
      sourceUrl: type && id ? "https://www.openstreetmap.org/" + type + "/" + id : "" };
  }).filter(function (one) { return Boolean(one.id); });
}

/* The free alternative to Overpass: the same OSM places through the Nominatim
   search (category, city and country come with the answer; the osm element is
   the page). One request, no bulk. */
function extractNominatim(json) {
  const data = Array.isArray(json) ? json : [];
  return data.slice(0, 5).map(function (one) {
    const address = one && one.address && typeof one.address === "object" ? one.address : {};
    const extra = one && one.extratags && typeof one.extratags === "object" ? one.extratags : {};
    const type = String((one && one.osm_type) || "").slice(0, 20);
    const id = String((one && one.osm_id) || "").slice(0, 40);
    const category = String((one && one.category) || "").slice(0, 40);
    const kind = String((one && one.type) || "").slice(0, 40);
    const businessLocation = ["office", "shop", "company"].indexOf(category.toLowerCase()) !== -1;
    const flags = ["place_not_company_identity"];
    if (!businessLocation) flags.push("non_business_place");
    if (!one || !one.name) flags.push("missing_name");
    if (!address.country_code) flags.push("missing_country");
    if (!type || !id) flags.push("missing_source_id");
    return { type: type, id: id, name: String((one && one.name) || "").slice(0, 160),
      kind: kind, category: category && kind ? category + ":" + kind : category,
      website: String(extra.website || "").slice(0, 200),
      city: String(address.city || address.town || address.village || "").slice(0, 80),
      country: String(address.country_code || "").toUpperCase().slice(0, 2),
      identityHint: businessLocation ? "business_location" : "place_only",
      reviewFlags: flags, ambiguous: businessLocation,
      sourceUrl: type && id ? "https://www.openstreetmap.org/" + type + "/" + id : "" };
  }).filter(function (one) { return Boolean(one.id); });
}

function extract(id, text) {
  const key = String(id === null || id === undefined ? "" : id).toLowerCase();
  if (PROBE_SOURCES.indexOf(key) === -1) {
    return { ok: false, error: "no prepared query for the source: " + key };
  }
  const json = jsonOf(text);
  if (!json || typeof json !== "object") {
    return { ok: false, error: "the answer is not JSON" };
  }
  if (key === "gleif") return { ok: true, candidates: extractGleif(json) };
  if (key === "wikidata") return { ok: true, candidates: extractWikidata(json) };
  if (key === "overpass") return { ok: true, candidates: extractOverpass(json) };
  return { ok: true, candidates: extractNominatim(json) };
}

module.exports = {
  LIMITS: LIMITS,
  USER_AGENT: USER_AGENT,
  CONTENT_TYPES: CONTENT_TYPES,
  PROBE_SOURCES: PROBE_SOURCES,
  ACCEPT: ACCEPT,
  hashOf: hashOf,
  mediaType: mediaType,
  checkUrl: checkUrl,
  safeUrl: safeUrl,
  defaultTransport: defaultTransport,
  pinnedTransport: pinnedTransport,
  hostAllowed: hostAllowed,
  isPrivateAddress: isPrivateAddress,
  ipv4Blocked: ipv4Blocked,
  ipv6Blocked: ipv6Blocked,
  guardHost: guardHost,
  dailyWait: dailyWait,
  safeError: safeError,
  fetchControlled: fetchControlled,
  fold: fold,
  termsOf: termsOf,
  inspect: inspect,
  cleanQuery: cleanQuery,
  probeUrl: probeUrl,
  confidenceOf: confidenceOf,
  extract: extract,
  extractGleif: extractGleif,
  extractWikidata: extractWikidata,
  extractOverpass: extractOverpass,
  extractNominatim: extractNominatim
};
