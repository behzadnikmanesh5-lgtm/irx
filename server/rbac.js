/* IRX — who may do what, in one table, checked in the server and not in a page.

   The eight roles are the ones the proposed migration 001 already writes into its
   `roles` table, with the same names: owner, manager, trade, sales, supplier,
   compliance, finance, auditor. `service` is the write key's own role below: it is
   not one of the eight person roles and cannot be invited. The owner's own
   identity is the active USR-OWNER account; other owner-role accounts are
   secondary owners and require their own active account session.

   The permissions are the server's own routes, so a permission that is not a
   route cannot be granted by mistake.

   What is true today, and what is not:
   - identities reaching this table are account sessions, the read key
     `IRX_READ_KEY` (role `auditor`, reads only) and the write key `IRX_API_KEY`
     (role `service`, only `/api/action`). Both keys are enforced on the server;
   - the other roles have their rights written down and are enforced on routes
     against real accounts;

   The rules of the table:
   - `*` is the owner role only, and the owner role is every permission;
   - a role that is not in the table has nothing, rather than everything;
   - a permission that is not in PERMISSIONS fails the test in tools/selftest.js,
     so a route cannot be granted a right that no longer exists. */

const PERMISSIONS = [
  "page:owner",       // the owner's screens: they write, so an auditor does not open them
  "state:read",       // /api/state — the whole document
  "records:write",    // /api/action — a change to a record
  "report:read",      // /api/report
  "audit:read",       // /api/audit
  "docs:read",        // the reports in docs/ through their /api routes
  "intake:read",      // /api/intake — supplier files, with their private fields
  "message:read",     // /api/messages
  "message:write",    // /api/message
  "system:read",      // /api/system, /api/net
  "backup:read",      // /api/backup, /api/backup/status
  "backup:write",     // /api/backup/selftest
  "restore:write",    // /api/restore — replaces a database's records
  "migration:read",   // /api/migration-status
  /* Turning the controlled migration on is not a role's right: it is the key card
     `IRX_MIGRATE` (with the approved fingerprint and the target database of the
     chosen IRX_ENV — preview or production), which no role can grant itself, so
     it is not in this table. */
  "outbox:read",      // /api/outbox
  "outbox:relay",     // /api/outbox/relay — tries to deliver what is waiting
  "quote:read",       // /api/quote-compare
  "reset:write",      // /api/reset — the seed reset
  "account:write",    // an account, a password, the database string
  "account:read",     // who has access, and which sessions are open
  "cost:read",        // the cost file of a deal, and its totals
  "cost:write",       // a cost line, and the commission
  "cost:verify",      // a cost line confirmed against its document
  "cost:final",       // the final commercial offer of a deal
  "margin:read",      // what the offer brings above the cost
  "rate:read",        // the currency rates
  "rate:write",       // a rate record
  "records:all",      // every row of every list, whatever person it belongs to
  "records:own",      // only the rows whose supplier is the one this account is for
  "rep:read",         // the representatives: one's own record, or all of the network
  "rep:write",        // creating one, its status, its assignments and its commission
  "service:read",     // the service requests: one's own, or the company's
  "service:write",    // opening a request, and asking for its approval
  "service:approve",  // approving a request before anything is sent
  "service:award",    // choosing a provider's answer, with its reason
  "party:read",        // /api/parties — the buyer and supplier companies
  "party:write",       // creating one, its status, and verifying one product
  "doc:read",          // /api/documents — the Document Center metadata and its raw file
  "doc:write",         // attaching a document and uploading a new version
  "doc:verify",        // marking a document verified or rejected, with its reason
  "held:read",         // /api/held — the held evidence of the bypass scan and its review
  "assistant:use",    // /api/assistant, /api/translate — the owner's model key
  "action:write"      // /api/action — the explicit, limited right of the write key
];

const ROLES = {
  /* The owner of the install: everything, and the only role that may replace
     records, restore a database or hand out an account. */
  owner: { fa: "مدیر", en: "Owner", permissions: "*" },

  /* The operations head: everything the work needs, but not the three acts that
     are the owner's own — a restore, turning the migration on, an account. */
  manager: { fa: "مدیر عملیات", en: "Manager", permissions: [
    "page:owner", "state:read", "records:write", "action:write", "report:read", "audit:read",
    "docs:read", "intake:read", "message:read", "message:write", "system:read",
    "backup:read", "backup:write", "migration:read", "outbox:read", "outbox:relay",
    "quote:read", "assistant:use", "account:read", "records:all",
    "cost:read", "cost:write", "cost:verify", "cost:final", "margin:read",
    "rate:read", "rate:write", "rep:read", "rep:write", "party:read", "party:write",
    "doc:read", "doc:write", "doc:verify", "held:read",
    "service:read", "service:write", "service:approve", "service:award"
  ] },

  /* Trade operations: the case, the offers, the auction, the deal, and the cost
     lines a deal needs. It writes a cost but does not verify it (the one who wrote
     a line is not the one who confirms it), and it never sees the margin. */
  trade: { fa: "عملیات تجاری", en: "Trade operations", permissions: [
    "page:owner", "state:read", "records:write", "action:write", "report:read", "docs:read",
    "intake:read", "message:read", "message:write", "outbox:read", "quote:read",
    "cost:read", "cost:write", "rate:read", "records:all",
    "service:read", "service:write", "party:read", "doc:read", "doc:write"
  ] },

  /* Sales: the buyer, the conversation, the report — and one representative's own
     record, customers and missions when the account was invited for that repId. It is
     given no other representative's record, whatever id it sends. */
  sales: { fa: "فروش و ارتباط با خریدار", en: "Sales", permissions: [
    "page:owner", "state:read", "records:write", "action:write", "report:read", "docs:read",
    "message:read", "message:write", "quote:read", "records:own", "rep:read",
    "service:read", "service:write", "party:read", "party:write"
  ] },

  /* A supplier's own account: correspondence, and only its own offers — the rows
     whose supplier is the one this account was invited for. It may ask for the
     document (`state:read`); the scope decides which rows it is given. */
  supplier: { fa: "ارتباط با تأمین‌کننده", en: "Supplier relations", permissions: [
    "state:read", "message:read", "message:write", "records:own"
  ] },

  /* Compliance: reads the trail and the files, changes nothing — a compliance
     officer who can edit the record he audits is not a control. */
  compliance: { fa: "انطباق و ریسک", en: "Compliance", permissions: [
    "state:read", "audit:read", "report:read", "docs:read", "intake:read",
    "backup:read", "quote:read", "outbox:read", "account:read",
    "cost:read", "rate:read", "records:all", "party:read", "doc:read", "doc:verify",
    "held:read"
  ] },

  /* Finance: the cost file, its verification and the final offer, the commission
     and the rates — and the margin, because it reconciles it. No restore, no
     account, no reset. It reads every row: the money of a deal is the company's. */
  finance: { fa: "مالی و کمیسیون", en: "Finance", permissions: [
    "page:owner", "state:read", "records:write", "action:write", "report:read", "audit:read",
    "docs:read", "quote:read", "outbox:read", "backup:read",
    "cost:read", "cost:write", "cost:verify", "cost:final", "margin:read",
    "rate:read", "rate:write", "records:all", "service:read", "party:read", "doc:read"
  ] },

  /* The auditor: everything readable, nothing writable, and never the owner's
     screens — those pages write on load. It reads every row and every margin,
     because reconciling the numbers is the audit. */
  auditor: { fa: "بازرس فقط‌خواندنی", en: "Auditor", permissions: [
    "state:read", "report:read", "audit:read", "docs:read", "intake:read",
    "message:read", "system:read", "backup:read", "migration:read", "outbox:read",
    "quote:read", "cost:read", "margin:read", "rate:read", "records:all",
    "service:read", "party:read", "doc:read"
  ] },

  /* The write key is a service credential, not an owner identity: it holds one
     explicit right, the single record action route, and none of the owner's
     exclusive acts (account management, backup, restore, reset, database setup). */
  service: { fa: "سرویس", en: "Service", permissions: ["action:write"] }
};

/* The eight account roles a person can be given; `service` is the write key's
   own identity and is never stored on an account or offered on the invite form. */
const NAMES = Object.keys(ROLES).filter(function (name) { return name !== "service"; });

/* The one answer to "may this role do this", so a route cannot check it its own
   way and a test can read the same answer. An unknown role, an unknown
   permission and an empty role all answer no. */
function allows(role, permission) {
  if (!role || !permission) return false;
  if (PERMISSIONS.indexOf(permission) === -1) return false;
  const found = ROLES[role];
  if (!found) return false;
  if (found.permissions === "*") return true;
  return found.permissions.indexOf(permission) !== -1;
}

function rights(role) {
  const found = ROLES[role];
  if (!found) return [];
  return found.permissions === "*" ? PERMISSIONS.slice() : found.permissions.slice();
}

function label(role, fa) {
  const found = ROLES[role];
  if (!found) return "";
  return fa ? found.fa : found.en;
}

/* Which roles may not sign in with a password alone, once they have an account of
   their own. The test is what the role can reach: a role that may hand out an
   account, replace records, turn on the migration, read or move money, or sign off
   compliance can take the whole company with one stolen password, so its account is
   not activated until its owner has proved an authenticator. The trade desk holds
   `records:all` and `records:write` — every row of the company, and the right to
   replace it — so it is on the list with the manager, the finance and the
   compliance roles (round 50; the roadmap's A14). The other roles may sign in
   with one factor and enrol a second one later. */
const SECOND_FACTOR = ["owner", "manager", "finance", "compliance", "trade"];

function needsSecondFactor(role) {
  return SECOND_FACTOR.indexOf(String(role || "")) !== -1;
}

/* The permission a route stands for, or "" when the route is answered by its own
   guard (the public form, the sign-in, the health line). One table, so a new route
   has to be given a right on purpose instead of being open by accident. */
const ROUTES = [
  ["POST", "/api/action", "action:write"],
  ["POST", "/api/message", "message:write"],
  ["POST", "/api/reset", "reset:write"],
  ["POST", "/api/restore", "restore:write"],
  ["POST", "/api/backup/selftest", "backup:write"],
  ["GET", "/api/backup/selftest", "backup:write"],
  ["GET", "/api/backup", "backup:read"],
  ["GET", "/api/backup/status", "backup:read"],
  ["GET", "/api/outbox", "outbox:read"],
  ["POST", "/api/outbox/relay", "outbox:relay"],
  ["GET", "/api/state", "state:read"],
  ["GET", "/api/system", "system:read"],
  ["GET", "/api/net", "system:read"],
  ["GET", "/api/messages", "message:read"],
  ["GET", "/api/inbox", "message:read"],
  ["POST", "/api/inbox", "message:write"],
  ["GET", "/api/templates", "message:read"],
  ["POST", "/api/templates", "message:write"],
  ["GET", "/api/members", "party:read"],
  ["GET", "/api/profile", "state:read"],
  ["POST", "/api/profile", "state:read"],
  ["GET", "/api/report", "report:read"],
  ["GET", "/api/data-status", "report:read"],
  ["GET", "/api/demand", "state:read"],
  ["GET", "/api/audit", "audit:read"],
  ["GET", "/api/intake", "intake:read"],
  ["GET", "/api/quote-compare", "quote:read"],
  ["GET", "/api/migration-status", "migration:read"],
  ["POST", "/api/setup/database", "account:write"],
  ["GET", "/api/accounts", "account:read"],
  ["POST", "/api/accounts", "account:write"],
  ["PATCH", "/api/accounts", "account:write"],
  ["DELETE", "/api/accounts", "account:write"],
  ["GET", "/api/accounts/sessions", "account:read"],
  ["POST", "/api/accounts/revoke", "account:write"],
  ["GET", "/api/cost", "cost:read"],
  ["POST", "/api/cost", "cost:write"],
  ["GET", "/api/collections", "cost:read"],
  ["POST", "/api/collections", "cost:write"],
  /* The company's own operating costs and the profit statement over them: read
     with the money right, recorded with the cost writer's, approved with the
     verifier's (the module refuses an approval by the one who recorded it). */
  ["GET", "/api/expenses", "cost:read"],
  ["POST", "/api/expenses", "cost:write"],
  ["GET", "/api/pnl", "cost:read"],
  ["GET", "/api/liabilities", "cost:read"],
  ["GET", "/api/parties", "party:read"],
  ["POST", "/api/parties", "party:write"],
  ["GET", "/api/requests", "records:own"],
  ["POST", "/api/requests", "records:write"],
  ["GET", "/api/matching", "records:all"],
  /* The internal discovery engine: the companies and the open records one need
     fits, and the markets where demand has no verified supply. The internal
     decision logic, so the same right the matching engine asks. */
  ["GET", "/api/discovery", "records:all"],
  /* The saved discovery follow-ups: a suggestion the discovery engine shows,
     saved with a note and a day by the owner or a manager. The same right the
     discovery engine asks; the module lets only the owner or a manager save
     one or take one off. */
  ["GET", "/api/discovery-saves", "records:all"],
  ["POST", "/api/discovery-saves", "records:all"],
  /* The periodic discovery report: a reading of the discovery engine for a
     range of days, counted by country, product and trade path with no identity
     in the answer. The same right the discovery engine asks. */
  ["GET", "/api/discovery-report", "records:all"],
  /* The market gap alert for the local representative: a reading of the
     discovery engine's gaps, queued as an internal notification and an outbox
     row for the account of an active representative in the country of the gap.
     The same right the discovery engine asks. */
  ["GET", "/api/rep-gap-alerts", "records:all"],
  ["POST", "/api/rep-gap-alerts", "records:all"],
  /* The local market watch list: a country and a trade path the owner puts on
     the watch list, and, for each market, the discovery engine's gap and the
     demand that is new since the previous reading. Every signed-in account
     reads the list, and the module lets only the owner add, take a new
     reading or take a market off with its reason. */
  ["GET", "/api/watchlist", "state:read"],
  ["POST", "/api/watchlist", "state:read"],
  /* The periodic watch summary: a reading of every market on the watch list
     for a range of days, as numbers and as a CSV file. Any signed-in account
     with `state:read` reads it, and nothing is written or sent. */
  ["GET", "/api/watch-summary", "state:read"],
  /* The weekly watch digest: for each account with a watched market that has a
     new gap or new demand since its previous reading, one outbox row on the
     internal channel for that account once in each ISO week. The same right
     the discovery engine and its gap alert ask. */
  ["GET", "/api/watch-digest", "records:all"],
  ["POST", "/api/watch-digest", "records:all"],
  /* The daily watch digest: for each account with a watched market that has a
     new gap or new demand since its previous reading, one outbox row on the
     internal channel for that account once in each day. The same right the
     discovery engine and its gap alert ask. */
  ["GET", "/api/watch-daily", "records:all"],
  ["POST", "/api/watch-daily", "records:all"],
  /* The tools of one case: opening reads the case it names; a run asks the
     change right, and the module itself keeps the case's own account (and the
     draft contract's writer) as its own check. */
  ["GET", "/api/tools", "state:read"],
  ["POST", "/api/tools", "records:write"],
  /* The anonymous analytics of the catalogue and the cases: every signed-in
     account reads them, and the answer names no person or company. */
  ["GET", "/api/analytics", "state:read"],
  /* The status view of the representatives and their introductions: a
     representative reads its own row only, as the module keeps the Scope. */
  ["GET", "/api/rep-status", "rep:read"],
  ["GET", "/api/acquisition", "party:read"],
  ["POST", "/api/acquisition", "records:write"],
  /* The canonical product registry: every signed-in account reads the list it
     may see (a scoped account only its own offerings); the change route asks the
     change right, and the module keeps review decisions to the owner or manager. */
  ["GET", "/api/products", "state:read"],
  ["POST", "/api/products", "records:write"],
  /* The internal global demand desk: ranked public demand joined to the supply
     registry. Only roles that read every row see it; the module keeps writes to
     owner, manager or trade operations. */
  ["GET", "/api/demand-intel", "records:all"],
  ["POST", "/api/demand-intel", "records:write"],
  /* Partner acquisition and communication: one thread per partner and purpose.
     Read with the message right, write with its change right; the module keeps
     the writer roles and the owner of each record. */
  ["GET", "/api/outreach", "message:read"],
  ["POST", "/api/outreach", "message:write"],
  /* Logistics referral records and their commission receipts: the money right
     reads them and the change right writes them; the module keeps each act. */
  ["GET", "/api/referrals", "cost:read"],
  ["POST", "/api/referrals", "records:write"],
  /* The central opportunity view over the durable case, offers, negotiations,
     disclosures, services, referrals, deals and ledgers: company-wide rows. */
  ["GET", "/api/opportunity", "records:all"],
  ["GET", "/api/ai-usage", "cost:read"],
  ["GET", "/api/policy", "state:read"],
  ["POST", "/api/policy", "state:read"],
  /* The one disclosure ladder as a written policy: every signed-in account reads
     it, the module keeps who may, and nothing is stored. */
  ["GET", "/api/disclosure-policy", "state:read"],
  /* The market registry: every signed-in account reads the markets and the
     settings of each; the module itself lets only the owner write. */
  ["GET", "/api/markets", "state:read"],
  ["POST", "/api/markets", "state:read"],
  /* The banners of the site: every signed-in account reads the list; the
     module itself lets only the owner record a banner or take one off. The
     public list is a separate route without a session. */
  ["GET", "/api/banners", "state:read"],
  ["POST", "/api/banners", "state:read"],
  /* The country restrictions: every signed-in account reads the list; the
     module itself lets only the owner add or take a restriction off. */
  ["GET", "/api/restrictions", "state:read"],
  ["POST", "/api/restrictions", "state:read"],
  /* The brokerage boundary: the position and the data contract are read, and a
     payload is answered with the rule it breaks. A check writes nothing, so it is
     read with the same right as the policy. */
  ["GET", "/api/broker", "state:read"],
  ["POST", "/api/broker", "state:read"],
  ["GET", "/api/logistics", "service:read"],
  ["POST", "/api/logistics", "service:write"],
  ["GET", "/api/tickets", "message:read"],
  ["POST", "/api/tickets", "message:write"],
  ["GET", "/api/commission", "cost:read"],
  ["GET", "/api/invoices", "cost:read"],
  ["POST", "/api/invoices", "cost:write"],
  ["GET", "/api/documents", "doc:read"],
  ["POST", "/api/documents", "doc:write"],
  /* The held evidence of the bypass scan: only the owner, the manager and
     compliance read the queue and release or reject a held record. */
  ["GET", "/api/held", "held:read"],
  ["POST", "/api/held", "held:read"],
  ["GET", "/api/rates", "rate:read"],
  ["POST", "/api/rates", "rate:write"],
  ["GET", "/api/reps", "rep:read"],
  ["GET", "/api/rep-dashboard", "rep:read"],
  ["POST", "/api/reps", "rep:write"],
  /* The marketing of a representative: a representative reads its own and the
     owner reads all with `rep:read`; a campaign, a cost and an invitation are
     recorded with the change right, and the module keeps the Scope itself. */
  ["GET", "/api/rep-marketing", "rep:read"],
  ["POST", "/api/rep-marketing", "records:write"],
  ["GET", "/api/services", "service:read"],
  ["POST", "/api/services", "service:write"],
  /* A listing and a saved list reach the supplier account through records:own
     (its own rows, and the published catalogue) and the company roles through
     their own rights; the route asks both and names the right that is missing. */
  ["GET", "/api/listings", "records:own"],
  ["POST", "/api/listings", "records:own"],
  ["GET", "/api/supplier-file", "records:own"],
  ["POST", "/api/supplier-file", "records:own"],
  ["GET", "/api/providers", "service:read"],
  ["POST", "/api/providers", "service:write"],
  ["GET", "/api/company", "party:read"],
  ["GET", "/api/dedupe", "party:read"],
  ["POST", "/api/assistant", "assistant:use"],
  ["POST", "/api/translate", "assistant:use"]
];

function permissionFor(method, pathname) {
  const verb = String(method || "GET").toUpperCase();
  const way = verb === "HEAD" ? "GET" : verb;
  for (let i = 0; i < ROUTES.length; i += 1) {
    if (ROUTES[i][0] === way && ROUTES[i][1] === pathname) return ROUTES[i][2];
  }
  return "";
}

module.exports = {
  PERMISSIONS: PERMISSIONS,
  ROLES: ROLES,
  NAMES: NAMES,
  allows: allows,
  rights: rights,
  label: label,
  needsSecondFactor: needsSecondFactor,
  SECOND_FACTOR: SECOND_FACTOR,
  permissionFor: permissionFor,
  ROUTES: ROUTES
};
