# IRX AI Core — Architecture Decision & Validation (review only)

Scenario C accepted as target. **No code changed in this step, no migration, no deployment.**
`main` stays `e57fe8a`; `ba155ec` is not merged. Everything below is either a file reading
(with line references) or a build test that already ran; a model call has never been made from
this repository, so no key is proven to work.

## 1. What `server/ai.js` really implements (175 lines)

| Capability | Implemented | Tested (build) |
|---|---|---|
| Provider registry (`claude`, `gpt`, `fast`, `embedded`) with the key each needs and a price per 1k tokens | yes (`MODELS`) | 1 test reads the registry |
| Task → kind routing (`translate`, `draft`, `classify` = fast; `analyse`, `negotiate`, `risk`, `report` = primary; `search` = embedding) | yes (`TASK_KIND`) | yes |
| No key → refused with a reason (`no model key is set`) | yes | yes |
| Budget ceiling (`spent >= budget` → refused) | yes | yes |
| Health: 3 failures in 5 minutes → `down`, skipped by routing | yes (`health`) | yes |
| Cost from tokens (`cost(modelId, in, out)`) | yes | yes |
| Per-task/per-agent *selection* by name | **missing** — only a default kind per task | — |
| Timeout of a gateway call | **missing** in `ai.js` (the assistant has its own 8 s) | — |
| Retry / backoff | **missing** | — |
| Rate limit of model calls | **missing** | — |
| Audit of a model call (model, tokens, cost, actor) | **missing** | — |
| Actual HTTP call to a provider | **missing by design** — the gateway decides, the caller calls | — |

## 2. `AI_API_KEY`: what it is and what it is not

Read from `server/assistant.js` (line 4–5, 32–33, 70–79): `AI_API_KEY` is used with
`https://api.openai.com/v1/chat/completions` and `authorization: Bearer <key>`, model
`gpt-4o-mini` (overridable by `AI_MODEL`). **So the card is an OpenAI API key**, not a
generic one: an Anthropic key pasted there would fail with `HTTP 401`.

`ANTHROPIC_API_KEY` is read with `https://api.anthropic.com/v1/messages`,
`x-api-key` and `anthropic-version: 2023-06-01`, model `claude-3-5-haiku-latest`
(overridable by `ANTHROPIC_MODEL`), and is asked first.

An 8 s `AbortController` exists in the assistant only; an HTTP failure surfaces as an error
sentence, never as a made-up answer. **The key's value is registered but not proven**: no call
has been made from this environment, and the 502 seen from the preview earlier means the model
was not reachable from there.

## 3. Real duplication found (report only, not changed)

Two model-call paths exist: `server/assistant.js` (direct provider call) and `server/ai.js`
(routing, budget, health, no call). The assistant ignores `ai.js` completely: no budget
check, no health, no cost record, no audit. **After approval**, `assistant.js` should ask
`ai.route()` and call through one adapter, so the budget and the health it already has apply to
the operator too.

## 4. Provider adapter interface (design)

```
adapter = {
  id: "anthropic" | "openai" | "deepseek" | …,
  keyName: "ANTHROPIC_API_KEY",
  supports: ["primary", "fast"],          // task kinds it can serve
  pricePer1k: 0.003,
  chat({ system, messages, maxTokens, timeoutMs }) -> { text, tokensIn, tokensOut }
  // throws a typed error: "no-key" | "auth" | "rate" | "timeout" | "server" | "empty"
}
```

- The IRX application never imports a vendor SDK; it asks the registry for an adapter by id.
- One file per provider (`server/provider-anthropic.js`, `server/provider-openai.js`), each
  reading its key from `process.env` only.
- A typed error is what makes fallback honest: `auth` is not retried, `rate`/`timeout`/`server`
  may fall to the next adapter, `empty` is a failure.

## 5. Model selection at two levels (design)

| Level | Where it lives | Example |
|---|---|---|
| Global default | `IRX_AI_DEFAULT` (env or a settings row) | `claude` for analysis, `fast` for drafting |
| Per task | `TASK_KIND` (already implemented) | `translate` → fast |
| Per agent | an `agents` row: `{id, role, model, tools, budgetUsd, enabled}` | `negotiator` → `claude` |
| Explicit override | the request body `model`, allowed only for the owner | a comparison run |

Precedence: explicit (owner) → agent → task → global default → first healthy provider of that
kind. A model not in the registry is refused, never guessed.

## 6. Context and memory (design)

Switching model must not lose the case. Memory belongs to IRX, not to a provider:

1. **Conversation** — `messages` (001) + `negotiations`/`negotiation_events`; the adapter gets
   the last N turns, and nothing is stored at the provider.
2. **Case context** — a compact record set (`request`, `offers`, `deal`, `documents`) built
   server-side, filtered by role, capped by tokens.
3. **Knowledge** — notes and templates in IRX storage; the model reads a selected slice.
4. **Usage** — `{provider, model, tokensIn, tokensOut, usd, actor, task, at}` into
   `audit_event` (migration).

No provider vector store is the source of truth; leaving a provider must not remove a memory.

## 7. Failure policies (design)

| Policy | Rule |
|---|---|
| Timeout | 8 s per call (existing assistant value); 20 s for a long analysis, never unbounded |
| Retry | once, only on `timeout`/`rate`/`server`; never on `auth`/`invalid` |
| Fallback | next healthy adapter of the same kind; if none → the honest answer "no model", never a fake one |
| Rate limit | existing `/api/assistant` per-address limit (10/hour) applies; the gateway adds a per-minute cap |
| Token budget | `max_tokens` per task; a request over the monthly budget is refused by `ai.route` |
| Cost | computed by `ai.cost`, recorded per call; a daily summary for the owner |
| Kill switch | `IRX_AI_OFF=1` → `ai.route` refuses everything (design) |

## 8. Permission boundaries (design)

| Action | AI may | Human required |
|---|---|---|
| Draft a message, translate, summarise | yes | send: owner |
| Suggest suppliers, rank offers | yes | award / choose: owner |
| Compute a landed cost | yes, from recorded rates | confirm a price: owner |
| Create or change a deal amount, contract term | **no** | owner |
| Award an auction, accept an offer, sign | **no** | owner |
| Read supplier private field | only through the owner's own request scope | — |
| Write to any table | **no direct access** — only via the API with role | as the API says |

The agent never holds a database credential; it holds a scoped token from the app.

## 9. FreeMilk hosting: development vs production

| Capability | Verified | Fit |
|---|---|---|
| Preview build from the Dockerfile (this session) | yes | development / staging |
| Publish to `slug.freemilk.app` | yes | a working demo for buyers |
| Key cards → `process.env` | yes | secrets for dev/staging |
| MCP / HTTP integration | yes (for the agent, not the server) | operator tooling |
| Container 512 MB, files lost on restart | documented limit | **not** a production database host |
| No SLA/uptime/backups of the container | documented limit | production needs the Neon DB (already) |

**Verdict:** FreeMilk is a good **development, preview and demo** host; production should stay
on the Postgres (Neon) for data and a stable host for the API (Cloud Run through the Dockerfile
if approved). Nothing here asks for a new paid service today.

## 10. Costs (no activation)

| Item | Today | If activated |
|---|---|---|
| `ai.js` routing/health/cost | zero | zero |
| One draft/translation (fast model) | zero | ~$0.001 per call |
| One analysis (primary model) | zero | ~$0.01 per call |
| Audit storage (audit_event) | zero | a few MB per month in Neon free tier |
| MCP server | zero | depends on the service (not chosen) |

No subscription, no paid plan and no new provider is activated by this review.

## 11. Phased roadmap (smallest justified plan)

| Phase | Work | Gate |
|---|---|---|
| A1 | One provider adapter (Anthropic), a typed error, an 8 s timeout | this report approved + key |
| A2 | `assistant.js` routed through `ai.route` (removes the duplicate path) | A1 |
| A3 | Usage/audit record per call (needs `audit_event`) | Migration 001 |
| A4 | Second adapter (OpenAI or DeepSeek) + fallback proven by a forced failure | A2 + key |
| A5 | Per-agent model/tools/budget + kill switch | Migration + RBAC |

## 12. Minimum real API tests (none run — all BLOCKED on keys)

| # | Test | Expected |
|---|---|---|
| 1 | A valid request to one provider | a text answer, with tokens and cost |
| 2 | A wrong key | typed `auth` error, no retry, no fake answer |
| 3 | A provider failure (forced 500) | typed `server`, fallback to the next adapter |
| 4 | Model switching by a request field | the other provider answers, same context |
| 5 | Fallback by forcing the first adapter `down` | the second answers, and the answer says which |
| 6 | Budget enforcement | over the cap → refused before any call |
| 7 | No key at all | `503` with the reason; the local templates answer |

**Status: 0 of 7 run.** They need a key and, for the audit part, the migration; they are
BLOCKED, not passed.

## 13. Recommendation

The accepted Scenario C is sound and the smallest path to it is A1 → A2 (one adapter, one path).
**The only change worth making before any new feature is A2**: the assistant bypassing the
gateway is a real defect (no budget, no health, no audit). Awaiting approval; nothing is
implemented, and no secret is requested in this report.
