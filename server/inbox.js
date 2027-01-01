/* IRX — the one inbox: the account's tickets, messages and negotiation threads
   in one list, on the channel each one moved on and with its own status.

   What is enforced here, and what is not:
   - this file reads no record of its own: the store hands it the rows each
     family has already scoped (the account's tickets, the messages of its book,
     the threads it sees), so the inbox can never show a row its own module
     would refuse;
   - every line names one of the five allowed channels and one status of its
     family: a ticket is open, answered or closed; a negotiation thread is open
     or closed; a message is unread, read or held for review;
   - the filter is the server's: a channel or a status outside the lists is
     refused, never silently ignored, and a filter that names none returns
     every line;
   - the list is newest first by the time of the family's own last change. */

const outbox = require("./outbox.js");

const CHANNELS = outbox.CHANNELS;
/* The status of a line is the one its own family gives it: a ticket's status,
   the read flag of a message (held while the bypass scan waits for review), and
   the open or closed state of a negotiation thread. */
const STATUSES = ["open", "answered", "closed", "unread", "read", "held"];
/* Conversation records carry their own four management states; the legacy
   families keep their own list above so old filters and answers do not change. */
const CONVERSATION_STATUSES = ["open", "pending", "replied", "closed"];

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 200);
}

function knownChannel(value) {
  const key = text(value, 20).toLowerCase();
  return CHANNELS.indexOf(key) === -1 ? "" : key;
}

function ticketItem(record) {
  if (!record || !record.id) return null;
  const thread = Array.isArray(record.messages) ? record.messages : [];
  const last = thread[0] || {};
  return {
    kind: "ticket",
    id: record.id,
    title: text(record.subject, 160),
    channel: knownChannel(record.channel) || "internal",
    status: text(record.status, 20) || "open",
    at: Number(record.updated || record.opened) || 0,
    preview: text(last.text, 200),
    by: text(record.by, 80),
    priority: text(record.priority, 20),
    dealId: text(record.dealId, 80),
    ref: text(record.dealId, 80)
  };
}

function messageItem(record, channelsByMessage) {
  if (!record || !record.id) return null;
  /* A message written before its row carried a channel is read on the channel
     of its outbox row; a row with neither stays internal. */
  const fromOutbox = channelsByMessage ? channelsByMessage[record.id] : "";
  const channel = knownChannel(record.channel) || knownChannel(fromOutbox) || "internal";
  const status = record.held ? "held" : (record.read ? "read" : "unread");
  return {
    kind: "message",
    id: record.id,
    title: text(record.fa || record.en, 200),
    channel: channel,
    status: status,
    at: Number(record.at) || 0,
    dir: text(record.dir, 4) || "out",
    read: Boolean(record.read),
    held: Boolean(record.held),
    buyer: text(record.buyer, 160),
    to: text(record.to, 120),
    ref: text(record.id, 80)
  };
}

function negotiationItem(record) {
  if (!record || !record.id) return null;
  const events = Array.isArray(record.events) ? record.events : [];
  const last = events[0] || {};
  const named = text(record.requestId, 80) + " · " + text(record.supplierId, 80);
  return {
    kind: "negotiation",
    id: record.id,
    title: text(last.text, 200) || named,
    channel: knownChannel(last.channel) || "internal",
    status: text(record.status, 20) || "open",
    at: Number(record.updated || record.created) || 0,
    ref: text(record.requestId, 80),
    supplierId: text(record.supplierId, 80),
    events: events.length
  };
}

function conversationItem(record) {
  if (!record || !record.id) return null;
  return {
    kind: "conversation",
    id: record.id,
    title: text(record.subject, 200),
    channel: knownChannel(record.channel) || "internal",
    status: text(record.status, 20) || "open",
    at: Number(record.updated || record.lastAt) || 0,
    memberId: text(record.memberId, 80),
    partyId: text(record.partyId, 80),
    assignee: record.assignee ? text(record.assignee.name || record.assignee.id, 120)
      : text(record.assignee, 120),
    followUp: record.followUp && typeof record.followUp === "object" ? Object.assign({}, record.followUp) : null,
    unanswered: record.unanswered === true,
    ref: text(record.id, 80)
  };
}

function read(input) {
  const body = input && typeof input === "object" ? input : {};
  const channel = text(body.channel, 20).toLowerCase();
  if (channel && CHANNELS.indexOf(channel) === -1) {
    return { ok: false, status: 400,
      error: "the channel is one of: " + CHANNELS.join(", ") };
  }
  const status = text(body.status, 20).toLowerCase();
  if (status && STATUSES.indexOf(status) === -1 && CONVERSATION_STATUSES.indexOf(status) === -1) {
    return { ok: false, status: 400,
      error: "the status is one of: " + STATUSES.concat(CONVERSATION_STATUSES)
        .filter(function (one, at, all) { return all.indexOf(one) === at; }).join(", ") };
  }
  const channelsByMessage = {};
  (Array.isArray(body.outbox) ? body.outbox : []).forEach(function (row) {
    if (!row || !row.messageId) return;
    const on = knownChannel(row.channel);
    if (on) channelsByMessage[String(row.messageId)] = on;
  });
  const items = [];
  (Array.isArray(body.tickets) ? body.tickets : []).forEach(function (one) {
    const item = ticketItem(one);
    if (item) items.push(item);
  });
  (Array.isArray(body.messages) ? body.messages : []).forEach(function (one) {
    const item = messageItem(one, channelsByMessage);
    if (item) items.push(item);
  });
  (Array.isArray(body.negotiations) ? body.negotiations : []).forEach(function (one) {
    const item = negotiationItem(one);
    if (item) items.push(item);
  });
  (Array.isArray(body.conversations) ? body.conversations : []).forEach(function (one) {
    const item = conversationItem(one);
    if (item) items.push(item);
  });
  const filtered = items.filter(function (item) {
    if (channel && item.channel !== channel) return false;
    if (status && item.status !== status) return false;
    return true;
  }).sort(function (left, right) {
    return Number(right.at || 0) - Number(left.at || 0);
  });
  const counts = { total: filtered.length, tickets: 0, messages: 0, negotiations: 0,
    conversations: 0 };
  filtered.forEach(function (item) { counts[item.kind + "s"] += 1; });
  return { ok: true, storage: text(body.storage, 20),
    channels: CHANNELS.slice(), statuses: STATUSES.slice(),
    conversationStatuses: CONVERSATION_STATUSES.slice(),
    filters: { channel: channel, status: status },
    counts: counts, items: filtered };
}

module.exports = {
  CHANNELS: CHANNELS,
  STATUSES: STATUSES,
  CONVERSATION_STATUSES: CONVERSATION_STATUSES,
  read: read,
  ticketItem: ticketItem,
  messageItem: messageItem,
  negotiationItem: negotiationItem,
  conversationItem: conversationItem
};
