/* IRX — what every provider adapter shares: a typed failure, the mapping from
   an HTTP answer to it, and one POST with a hard timeout.

   A failure is typed so the gateway can decide honestly: `auth` is not retried,
   `rate` and `timeout` and `server` may fall to another model, `empty` is a
   failure of the provider, and `no-key` means no request was made at all. */

const CODES = ["no-key", "auth", "rate", "timeout", "server", "empty", "bad-request", "off"];

function fail(code, message) {
  const error = new Error(String(message || code));
  error.code = CODES.indexOf(code) >= 0 ? code : "server";
  return error;
}

/* An HTTP answer is not an answer: a 401 is an auth problem, 429 a rate
   problem, 5xx the provider's own trouble, and anything else a refusal. */
function classify(status) {
  if (status === 401 || status === 403) return "auth";
  if (status === 429) return "rate";
  if (status >= 500) return "server";
  if (status >= 400) return "bad-request";
  return "";
}

function retryable(code) {
  return code === "timeout" || code === "rate" || code === "server";
}

/* One POST, with the timeout the gateway asked for. The body never carries a
   key: the key travels in a header, so it cannot end up in an error message
   that echoes the body. */
async function postJSON(url, headers, body, timeoutMs) {
  const control = new AbortController();
  const watch = setTimeout(function () { control.abort(); },
    Number(timeoutMs) > 0 ? Number(timeoutMs) : 8000);
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: headers,
      body: JSON.stringify(body),
      signal: control.signal
    });
    if (!response.ok) {
      const code = classify(response.status);
      throw fail(code || "server", "the provider refused the request (HTTP " + response.status + ")");
    }
    return await response.json();
  } catch (err) {
    if (err && err.code) throw err;
    const text = String((err && err.message) || "");
    if (/abort|timed out|timeout/i.test(text)) {
      throw fail("timeout", "the provider did not answer in time");
    }
    throw fail("server", "the provider could not be reached");
  } finally {
    clearTimeout(watch);
  }
}

module.exports = { CODES: CODES, fail: fail, classify: classify, retryable: retryable, postJSON: postJSON };
