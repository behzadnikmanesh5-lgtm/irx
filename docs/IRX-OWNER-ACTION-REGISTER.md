# IRX — OWNER ACTION REGISTER

Companion to `docs/IRX-MASTER-BUSINESS-TECHNICAL-GAP-REGISTER.md` (the authority).

Everything in this file needs **you**, and nothing in it is a programming decision. Each item is
something only you can give: a secret, a database, a legal answer, a commercial value, or a choice
between two defensible paths. The eighty-three engineering tasks in
`docs/IRX-FINAL-IMPLEMENTATION-ROADMAP.md` are not listed here; only the ones that stop at your desk.

---

## 1. The list

### OA-1 · Commit the working tree — P0, do this first

| | |
|---|---|
| **Decision required** | Approve the branch name and commit the 34 modified and 70 untracked files, then push. |
| **Why** | The entire security layer (`scope.js`, `rbac.js`, `mfa.js`, `accounts.js`), the pricing engine (`costing.js`, `costs.js`), the representative registry, the service-request pipeline and eleven tools exist **only on this device's working tree**. `origin/main` does not contain them. One lost device, one failed disk, one careless `git checkout .` and they are gone with no rollback point. |
| **If not approved** | Every other item on this list becomes pointless. The project has no recoverable source. |
| **Can development continue without it?** | Technically yes, and it should not. Each new change increases what can be lost. |
| **Involves** | Security (of the work itself), production integrity |
| **Cost of deciding** | One word: yes. |

---

### OA-2 · A separate development database for the restore proof — P1

| | |
|---|---|
| **Decision required** | Create a second Neon branch (or any Postgres database that is provably not the live one) and set `DATABASE_URL_DEV`. |
| **Why** | `server/backup.js` refuses every restore unless the live and development connections are proven **apart** by asking each one which database it is. Without a dev database, `separate()` returns `false` and no restore can ever be attempted. Recovery is therefore designed, signed and untested — a runbook for an event that has never happened. |
| **If not approved** | IRX operates with no proven recovery path. A corrupted record set cannot be repaired from a backup, because no restore has ever been demonstrated to work. |
| **Can development continue without it?** | Yes. Every task except the backup/restore proof can proceed. |
| **Involves** | Production infrastructure, secrets, money (a small Neon cost, or free) |
| **What to give** | The connection string, entered in the app's keys. Never in chat. |

---

### OA-3 · `BACKUP_SIGNING_KEY` — P1

| | |
|---|---|
| **Decision required** | Generate a random string of 32 or more characters and set it as `BACKUP_SIGNING_KEY`. |
| **Why** | `/api/backup` is closed by design until this key exists, because a backup nobody can prove is a backup nobody should restore. As of this audit the install **has no recoverable copy of anything**. |
| **If not approved** | No backup can be produced. Combined with OA-2, there is no recovery at all. |
| **Can development continue without it?** | Yes. |
| **Involves** | Security, secrets |
| **What to give** | A random string in the app's keys. Generate it on your device; nobody needs to see it. |

---

### OA-4 · Apply migration 005, or accept the payload approach — P1

| | |
|---|---|
| **Decision required** | Either (a) approve running `docs/migrations/005-row-owner.sql` — five additive `add column if not exists` and five indexes on the preview database — or (b) approve carrying the owner id inside the existing JSON payload instead, which needs no DDL. |
| **Why** | Record-level access (`server/scope.js`) depends on knowing whose row it is. The column exists only if migration 005 ran. On any database without it, the owner id is lost on restart, and a `sales` account then reads an empty company rather than its own book. Fail-closed and safe, but the product does not work. |
| **If not approved** | Scoped roles (supplier, sales, representative) cannot use the platform at all. Only the owner-level roles work. |
| **Can development continue without it?** | Yes — the payload option is engineering-only and needs no decision. If you prefer (b), say so and nothing further is needed from you. |
| **Involves** | Production infrastructure (DDL), the preview database |
| **What to give** | One word: "005" or "payload". |

---

### OA-5 · Second real account — P1

| | |
|---|---|
| **Decision required** | Approve creating one real invitation for a `sales` or `supplier` account, bound to a supplier id, on the preview. |
| **Why** | No cross-account isolation claim has ever been tested. There is one account in the install: the owner. Every "a supplier sees only its own offers" statement in every existing report is a code reading, not an observation. |
| **If not approved** | IRX proceeds to a pilot with its central confidentiality promise untested. |
| **Can development continue without it?** | Yes. But the audit cannot discharge D2-08, and no pilot should be approved without it. |
| **Involves** | Security, one real e-mail address |
| **What to give** | A name and an e-mail you control. The audit records only the observed HTTP statuses. |

---

### OA-6 · `OWNER_MFA_SECRET` — P1

| | |
|---|---|
| **Decision required** | Enrol an authenticator and set `OWNER_MFA_SECRET`. |
| **Why** | Without it the owner signs in with one password, and the routes that cannot be undone (a full backup, a restore, the database string, the seed reset) are protected by that password alone. `docs/OWNER-MFA-RUNBOOK.md` is already written. |
| **If not approved** | One stolen password reaches everything, including a restore. |
| **Can development continue without it?** | Yes. |
| **Involves** | Security |
| **What to give** | Enrolment is done by the app; nothing to give me. |

---

### OA-7 · The minimum IRX margin — P2, commercial value

| | |
|---|---|
| **Decision required** | A number: the minimum margin IRX will accept on a final offer. |
| **Why** | Today the engine refuses only a price below cost plus commission, so any margin above zero passes. A broker deciding case by case is how a thin deal gets accepted at 2% and someone works for free. |
| **If not approved** | Every offer above cost is accepted. The owner remains the only control. |
| **Can development continue without it?** | Yes. The setting can be built and left empty (no minimum). |
| **Involves** | Money |
| **What to give** | A percentage or a fixed amount per deal, or "none for now". |

---

### OA-8 · A communication channel — P2

| | |
|---|---|
| **Decision required** | Which channel first: Telegram (a module exists, a token is all that is missing), e-mail (no module, a service is needed), or WhatsApp (listed, not built). |
| **Why** | Nothing has ever been delivered by IRX. Every message sits in the outbox as "waiting". Invitations are passed by hand. A platform that cannot send a message cannot introduce anyone. |
| **If not approved** | Every message stays internal. The representative network cannot be operated at a distance. |
| **Can development continue without it?** | Yes, for every phase except G. |
| **Involves** | External services |
| **What to give** | One word: "Telegram", "email" or "WhatsApp". Then the token (for Telegram) or the SMTP string (for e-mail) goes in the app's keys only. |

---

### OA-9 · A document storage destination — P2

| | |
|---|---|
| **Decision required** | Where uploaded files live: a storage bucket (S3-compatible), the database, or somewhere else. |
| **Why** | The Document Center does not exist at all — no upload, no storage. The first choice to make is where a byte goes, because it decides the access-control design. |
| **If not approved** | No invoice, certificate, bill of lading or contract can be held by IRX. A trade broker that cannot hold a document is not a broker. |
| **Can development continue without it?** | Yes, until Phase E. |
| **Involves** | External services, money (small), confidentiality |
| **What to give** | One word naming the destination, or "decide for me" and I will pick a free-tier option. |

---

### OA-10 · The two repositories — P2

| | |
|---|---|
| **Decision required** | Keep one repository and archive the other, or keep both with one generated from the other. |
| **Why** | `.` and `../irx` have diverged badly: `server/index.js` is 2 385 lines against 611, the command center 4 700 against 2 432, and `../irx` has **no test tools at all**. Two truths, one stale, both published. |
| **If not approved** | Confusion and a real risk of publishing the weaker copy. |
| **Can development continue without it?** | Yes. |
| **Involves** | Process |
| **What to give** | One word: "archive ../irx" or "keep both". |

---

### OA-11 · Legal and compliance review — P1 before any real transaction

| | |
|---|---|
| **Decision required** | Engage a qualified lawyer for: terms of service, privacy and data processing, sanctions and restricted-party screening, export-control classification, KYC of both parties, and the cross-border money question (Iran-origin trade, settlement currency, permitted counterparties). |
| **Why** | IRX is not compliant, and no amount of software makes it so. The platform has a weapons keyword list that its own interface labels "not a legal screening", no KYC, no sanctions source, and no terms. Onboarding one real foreign buyer without these exposes you personally, not just the software. |
| **If not approved** | IRX can be developed and demonstrated, and must not take a real cross-border transaction. |
| **Can development continue without it?** | Yes — everything except Phase I. |
| **Involves** | Legal obligations, money, personal liability |
| **What to give** | Confirmation that a review is engaged (or deferred). Names of the six questions above can go to the lawyer as-is. |

---

### OA-12 · A sanctions screening source — P1 before a real introduction

| | |
|---|---|
| **Decision required** | Name a sanctioned-party source and its licence: an official consolidated list, a licensed API, or a documented manual check with a named reviewer. |
| **Why** | Screening is a legal obligation for a cross-border introducer, and there is none. The requirement cannot be satisfied by software alone, but the software must call *something* and record the answer. |
| **If not approved** | No introduction to a foreign party is defensible after a mistake. |
| **Can development continue without it?** | Yes — until Phase I. |
| **Involves** | Legal, external services |
| **What to give** | The source's name (or "decide for me" for a free official list, and I will wire it). |

---

### OA-13 · Confirm the approved commercial rules are still current — P2

| | |
|---|---|
| **Decision required** | Confirm the ten rules recorded at the top of this audit are the ones to build: buyer 15%, supplier 15%, combined cap 25% (one representative or two), service 10–15% of divisible net service income, payable only after collection, Owner final approval, no automatic split, 180-day attribution protection from IRX approval, no retroactive rate change, estimated ≠ confirmed ≠ payable. |
| **Why** | None of these is implemented. They are about to be built into an engine (Phase D). Changing them afterwards means re-computing every historical reward. |
| **If not approved** | Phase D builds the wrong arithmetic, and the correction is expensive. |
| **Can development continue without it?** | Everything except D5–D10. |
| **Involves** | Money, the representative network |
| **What to give** | "Confirmed" or the corrections, rule by rule. |

---

### OA-14 · A model key with a hard ceiling — P3, optional now

| | |
|---|---|
| **Decision required** | Whether to enable AI at all yet, and with which provider. |
| **Why** | The gateway is built and centralised and works with no key (it answers honestly that no model is configured). Nothing in Phase A–D needs a model. Enabling it now creates a cost with no consumer. |
| **If not approved** | Nothing is affected. The assistant keeps its prepared answers. |
| **Can development continue without it?** | Yes. |
| **Involves** | Money, external services |
| **What to give** | Nothing, unless you want AI on. |

---

## 2. What you do **not** need to decide

Listed so that it is clear what is not waiting on you:

- Which files to change, how to fix any of the 24 confirmed defects, or the design of any module.
- The five missing assertions, the CI workflow, or the removal of the startup DDL.
- Whether to build the buyer account, the supplier account, the collection record or the reward engine — these are required by the approved business model and are already in the roadmap.
- Any password, API key, database string or token value. Those go into the app's keys and are never seen by me.
- The order of the security fixes. The critical path is already determined by dependency.

---

## 3. If you only answer three things

**OA-1** (commit). Then **OA-3** (a backup key) and **OA-2** (a dev database). Those three turn an
unrecoverable project into a recoverable one, and nothing else in this audit matters until they exist.

If you answer five, add **OA-4** (005 or payload) and **OA-5** (a second account), and the security
phase can be finished and *proven* rather than merely read.

Everything else can wait for the engineering work to reach it.
