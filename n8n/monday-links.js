/* PMW Analytics Health — monday Elite sync ("Read monday items" and
 * "Follow each link" Code nodes). Turns the monday API answer into plain
 * items and finds where each Website link really ends up, so an old domain
 * that redirects to the client's current site still matches. The comparison
 * itself is in monday-sync.js. Plan: docs/plan-monday-elite-sync.md. */

const MONDAY_BOARD_ID = 8751575558; // MAIN - Elite Client Board
const MONDAY_GROUPS = { live: 'new_group', cancelled: 'new_group23098' };
const MONDAY_LINK_COLUMN = 'link';

/** The GraphQL query for the Live and Cancelled groups (read-only). */
function mondayQuery() {
  const groups = Object.values(MONDAY_GROUPS)
    .map((g) => JSON.stringify(g))
    .join(', ');
  return `query { boards(ids: [${MONDAY_BOARD_ID}]) { groups(ids: [${groups}]) { id items_page(limit: 500) { cursor items { id name column_values(ids: ["${MONDAY_LINK_COLUMN}"]) { text value } } } } } }`;
}

/** monday API answer → {live: [...], cancelled: [...]} of {id, name, link}. Throws on an API error or a missing group. */
function parseMondayItems(answer) {
  if (!answer || answer.errors || answer.error_message)
    throw new Error(
      'monday API error: ' + JSON.stringify(answer && (answer.errors || answer.error_message)),
    );
  const board = answer.data && answer.data.boards && answer.data.boards[0];
  if (!board) throw new Error('monday board not found');
  const out = {};
  for (const [key, groupId] of Object.entries(MONDAY_GROUPS)) {
    const group = (board.groups || []).find((g) => g.id === groupId);
    if (!group) throw new Error(`monday group ${groupId} (${key}) not found`);
    if (group.items_page.cursor) throw new Error(`monday group ${groupId} has more than 500 items`);
    out[key] = group.items_page.items.map((item) => {
      const col = (item.column_values || [])[0] || {};
      let url = null;
      try {
        url = col.value ? JSON.parse(col.value).url || null : null;
      } catch (e) {
        url = null;
      }
      return { id: String(item.id), name: item.name, link: url || col.text || null };
    });
  }
  return out;
}

/**
 * Where a link ends up after redirects, as a bare host ("x.com"), or null when it does not load
 * (no answer at all: unknown domain, refused, timed out, or a redirect loop). undefined when the
 * deadline (a Date.now() value) passed before it could finish: "not checked", never a guess.
 * `request(url)` resolves to {statusCode, headers} without following redirects itself.
 */
async function finalHost(link, request, deadline = Infinity, maxHops = 6) {
  let url = linkUrl(link);
  if (!url) return null;
  for (let hop = 0; hop <= maxHops; hop++) {
    if (Date.now() > deadline) return undefined;
    let res;
    try {
      res = await request(url);
    } catch (e) {
      return Date.now() > deadline ? undefined : null;
    }
    const code = Number(res && res.statusCode);
    const location = res && res.headers && (res.headers.location || res.headers.Location);
    if (code >= 300 && code < 400 && location) {
      url = resolveLink(String(location), url);
      continue;
    }
    // Any answer (even 403 from a bot blocker, or 500) means the domain is there; only no answer is "does not load".
    if (code >= 100) return hostOf(url);
    return null;
  }
  return null;
}

/** A monday link ("URL - https://x.com/", "x.com") as a full http(s) link; null when blank. */
function linkUrl(link) {
  if (!link) return null;
  let url = String(link).trim();
  const at = url.search(/https?:\/\//i);
  if (at > 0) url = url.slice(at);
  else url = url.replace(/^url\s*-\s*/i, '');
  if (!url) return null;
  return /^https?:\/\//i.test(url) ? url : 'https://' + url;
}

// No URL class below: n8n's Code node sandbox does not have one.

/** "https://www.x.com:443/a?b" → "x.com"; null when it is not an http(s) link. */
function hostOf(url) {
  const m = String(url).match(/^https?:\/\/(?:[^@/?#]*@)?([^/?#:\s]+)/i);
  return m
    ? m[1]
        .toLowerCase()
        .replace(/^www\./, '')
        .replace(/\.$/, '')
    : null;
}

/** A redirect's Location, made absolute against the page that sent it. */
function resolveLink(location, base) {
  const loc = location.trim();
  if (/^https?:\/\//i.test(loc)) return loc;
  const origin = (String(base).match(/^https?:\/\/[^/?#]+/i) || [''])[0];
  if (loc.startsWith('//')) return (origin.match(/^https?:/i) || ['https:'])[0] + loc;
  if (loc.startsWith('/')) return origin + loc;
  const dir = String(base)
    .replace(/[?#].*$/, '')
    .replace(/[^/]*$/, '');
  return (dir.length > origin.length ? dir : origin + '/') + loc;
}

/**
 * Adds `finalDomain` to every item. A link whose own domain is already in `known` (the inventory's domains) needs no
 * visit: it matches as it is. The rest are visited together, a few at a time, and anything still unfinished at
 * `deadline` is left undefined ("not checked"). n8n stops a Code node after 60 seconds, so the deadline stays under that.
 */
async function withFinalDomains(
  items,
  request,
  { known = new Set(), deadline = Infinity, parallel = 20 } = {},
) {
  const out = items.map((x) => ({ ...x }));
  const todo = [];
  for (const x of out) {
    const host = hostOf(linkUrl(x.link) || '');
    if (host && known.has(host)) x.finalDomain = host;
    else todo.push(x);
  }
  let next = 0;
  async function worker() {
    while (next < todo.length) {
      const x = todo[next++];
      x.finalDomain = await finalHost(x.link, request, deadline);
    }
  }
  await Promise.all(Array.from({ length: Math.min(parallel, todo.length) }, worker));
  return out;
}

// ---- n8n glue (below this line is replaced in the Code node) ----
if (typeof module !== 'undefined')
  module.exports = { mondayQuery, parseMondayItems, finalHost, withFinalDomains, MONDAY_GROUPS };
