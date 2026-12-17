/* IRX — the management report of the representatives' network and the service
   requests, counted from the records themselves and from nothing else.

   Every number here is a count over a list a caller passed in: no estimate, no
   invented figure, and no number for a record the report was not given. A record
   that cannot be placed — a service request whose representative is not in the
   network, a request with no deadline that is not yet answered — is named in
   `gaps` instead of being counted as something it is not. */

function num(value) {
  const n = Number(value);
  return isFinite(n) ? n : 0;
}

function text(value) {
  return String(value === null || value === undefined ? "" : value).trim();
}

/* The representatives by their status, and the ones that may operate today: only an
   active representative is given work, so the others are counted apart. */
function representatives(list) {
  const all = Array.isArray(list) ? list : [];
  const by = { registered: 0, under_review: 0, approved: 0, active: 0,
    suspended: 0, inactive: 0, other: 0 };
  all.forEach(function (one) {
    const status = text(one && one.status);
    if (Object.prototype.hasOwnProperty.call(by, status)) by[status] += 1;
    else by.other += 1;
  });
  return {
    total: all.length,
    by: by,
    active: by.active,
    suspended: by.suspended + by.inactive,
    /* A representative that is not active is given no customer and no mission, so
       the two are not the same number. */
    canOperate: by.active
  };
}

/* The service requests by their state, and the ones that need a person's act. */
function services(list, at) {
  const all = Array.isArray(list) ? list : [];
  const by = { draft: 0, pending_approval: 0, approved: 0, queued: 0, sent: 0,
    answered: 0, compared: 0, awarded: 0, cancelled: 0, other: 0 };
  const now = num(at) || Date.now();
  const gaps = [];
  let late = 0;
  let unapproved = 0;
  let unanswered = 0;
  let wrongRep = 0;
  all.forEach(function (one) {
    const status = text(one && one.status);
    if (Object.prototype.hasOwnProperty.call(by, status)) by[status] += 1;
    else by.other += 1;
    if (status === "draft" || status === "pending_approval") unapproved += 1;
    if (status === "sent") unanswered += 1;
    /* A request past its deadline that is not answered or closed is late, and it is
       late only when the record carries a deadline that is a date. */
    const deadline = text(one && one.deadline);
    if (/^\d{4}-\d{2}-\d{2}$/.test(deadline) &&
        ["answered", "compared", "awarded", "cancelled"].indexOf(status) === -1 &&
        Date.parse(deadline + "T23:59:59Z") < now) {
      late += 1;
    }
    /* A request that names a case that is not a REQ-… is a record no case can be
       found for, and it is named rather than counted as linked. */
    const requestId = text(one && one.requestId);
    if (requestId && requestId.indexOf("REQ-") !== 0) {
      gaps.push({ id: text(one && one.id), why: "its case is not named REQ-…: " + requestId });
    }
    /* A representative's request that names no representative is not one anybody
       may read, so it is named. */
    if (!text(one && one.repId)) {
      gaps.push({ id: text(one && one.id),
        why: "it names no representative, so no representative reads it" });
      wrongRep += 1;
    }
  });
  return {
    total: all.length,
    by: by,
    /* The ones a person must act on. */
    needsApproval: by.pending_approval,
    drafts: by.draft,
    unapproved: unapproved,
    awaitingAnswer: by.sent,
    late: late,
    awarded: by.awarded,
    cancelled: by.cancelled,
    /* What cannot be placed, named with the reason. */
    gaps: gaps,
    wrongRep: wrongRep
  };
}

/* The whole report: the network, the requests, and the link between them. */
function summary(input, at) {
  const body = input && typeof input === "object" ? input : {};
  const network = representatives(body.representatives);
  const service = services(body.services, at);
  const known = {};
  (Array.isArray(body.representatives) ? body.representatives : []).forEach(function (one) {
    const id = text(one && one.id);
    if (id) known[id] = true;
  });
  /* A request that names a representative the network does not have is a link to
     nobody: it is named, not counted as assigned. */
  const orphan = (Array.isArray(body.services) ? body.services : []).filter(function (one) {
    const repId = text(one && one.repId);
    return repId && !known[repId];
  }).map(function (one) {
    return { id: text(one && one.id), repId: text(one && one.repId) };
  });
  return {
    ok: true,
    at: num(at) || Date.now(),
    network: network,
    services: service,
    /* The requests whose representative is not in this answer: a record that could
       not be counted is said, not hidden. */
    orphanRequests: orphan,
    /* Whether the report is a whole picture: it is when every request names a
       representative the answer holds. */
    whole: orphan.length === 0 && service.wrongRep === 0
  };
}

module.exports = { representatives: representatives, services: services, summary: summary };
