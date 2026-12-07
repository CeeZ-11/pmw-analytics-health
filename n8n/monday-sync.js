/* PMW Analytics Health — monday Elite sync ("Compare with monday" Code node).
 * Compares monday's MAIN - Elite Client Board (groups Live and Cancelled)
 * with pmw_health_inventory and decides each row's sync flag. Plan and the
 * meaning of every flag: docs/plan-monday-elite-sync.md.
 *
 * No network calls here: n8n reads monday and follows each link's redirects
 * first, then passes every item with `finalDomain` (the host the link ends up
 * on; null when the link did not load; undefined when it was not checked).
 * This never deletes a row, never switches a row off and never changes a
 * row's domain: it only fills mondayItemId / syncFlag / syncNote / syncedAt
 * and proposes new inactive rows for Live clients missing from the list. */

const FLAGS = {
  needsSetup: 'needs_setup',
  cancelled: 'cancelled_on_monday',
  notOnMonday: 'not_on_monday',
  linkBroken: 'monday_link_broken',
};

/** "URL - https://www.x.com/path" or "x.com" → "x.com"; null when there is no host. */
function normalizeDomain(text) {
  if (!text) return null;
  let s = String(text).trim();
  const at = s.search(/https?:\/\//i);
  if (at > 0) s = s.slice(at);
  else s = s.replace(/^url\s*-\s*/i, '');
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  // No URL class here: n8n's Code node sandbox does not have one.
  const m = s.match(/^https?:\/\/(?:[^@/?#]*@)?([^/?#:\s]+)/i);
  if (!m) return null;
  const host = m[1]
    .toLowerCase()
    .replace(/^www\./, '')
    .replace(/\.$/, '');
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) ? host : null;
}

const NAME_FILLER = new Set(
  'the and of property properties management mgmt pm pms llc inc co group realty real estate rental rentals home homes'.split(
    ' ',
  ),
);

/** Client name reduced to its distinctive words, for the broken-link lookalike only. */
function nameKey(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !NAME_FILLER.has(w))
    .join(' ');
}

function namesLookAlike(a, b) {
  const x = nameKey(a);
  const y = nameKey(b);
  if (!x || !y) return false;
  return x === y || x.startsWith(y + ' ') || y.startsWith(x + ' ');
}

function isElite(row) {
  return String(row.siteGroup || '')
    .toLowerCase()
    .split(',')
    .some((g) => g.trim() === 'elite');
}

function rowDomain(row) {
  return normalizeDomain(row.domain) || normalizeDomain(row.url);
}

/** A siteId for a new row, built from its domain and unique in the inventory. */
function newSiteId(domain, taken) {
  const base =
    domain
      .replace(/\.[a-z]+$/, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'site';
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  taken.add(id);
  return id;
}

/**
 * @param {{live: object[], cancelled: object[], inventory: object[], now: string}} input
 *   live / cancelled: monday items {id, name, link, finalDomain}
 *   inventory: every pmw_health_inventory row (Elite and others)
 * @returns {{updates: object[], inserts: object[], report: object[], counts: object}}
 */
function syncElite({ live, cancelled, inventory, now }) {
  const rows = inventory.map((row) => ({ row, domain: rowDomain(row), claim: null }));
  const byItem = new Map();
  const byDomain = new Map();
  for (const r of rows) {
    if (r.row.mondayItemId) byItem.set(String(r.row.mondayItemId), r);
    if (r.domain && !byDomain.has(r.domain)) byDomain.set(r.domain, r);
  }
  const report = [];
  const inserts = [];
  const newFlags = [];
  const taken = new Set(inventory.map((row) => String(row.siteId)));

  /** Finds an unclaimed row for a monday item: by item ID, then domain, then domain after redirects. */
  function find(item) {
    const raw = normalizeDomain(item.link);
    const final = item.finalDomain ? normalizeDomain(item.finalDomain) : item.finalDomain;
    const tries = [
      ['id', byItem.get(String(item.id))],
      ['domain', raw && byDomain.get(raw)],
      ['redirect', final && byDomain.get(final)],
    ];
    for (const [how, r] of tries) if (r && !r.claim) return { r, how, raw, final };
    return { r: null, how: null, raw, final };
  }

  for (const item of live) {
    const { r, how, raw, final } = find(item);
    if (r) {
      const notes = [];
      if (how === 'redirect') notes.push(`monday link ${raw} redirects here`);
      if (how === 'id' && raw && raw !== r.domain && final !== r.domain)
        notes.push(`monday link points to ${final || raw}`);
      if (final === null) notes.push('monday link did not load');
      if (!isElite(r.row)) notes.push('on Live but not in the elite group');
      const stillNew = r.row.active === false && r.row.syncFlag === FLAGS.needsSetup;
      r.claim = { itemId: item.id, flag: stillNew ? FLAGS.needsSetup : '', note: notes.join('; ') };
      report.push({
        kind: how === 'redirect' ? 'matched_after_redirect' : 'matched',
        name: item.name,
      });
      continue;
    }
    if (!raw) {
      report.push({ kind: 'no_link_on_monday', name: item.name });
      continue;
    }
    if (final === undefined) {
      // The link was not visited in time: never add a client on a guess. Tomorrow's run tries again.
      report.push({ kind: 'link_not_checked', name: item.name });
      continue;
    }
    if (final === null) {
      const look = rows.find(
        (x) => !x.claim && isElite(x.row) && namesLookAlike(x.row.name, item.name),
      );
      if (look) {
        look.claim = {
          itemId: null,
          flag: FLAGS.linkBroken,
          note: `monday item "${item.name}" links to ${raw}, which does not load`,
        };
        report.push({ kind: 'link_broken', name: item.name });
      } else report.push({ kind: 'link_broken_no_site', name: item.name });
      continue;
    }
    const domain = final || raw;
    if (byDomain.has(domain) || inserts.some((x) => x.domain === domain)) {
      report.push({ kind: 'duplicate_on_monday', name: item.name });
      continue;
    }
    inserts.push({
      siteId: newSiteId(domain, taken),
      name: item.name,
      domain,
      url: `https://${domain}/`,
      siteGroup: 'elite',
      active: false,
      mondayItemId: String(item.id),
      syncFlag: FLAGS.needsSetup,
      syncNote: final && final !== raw ? `monday link ${raw} redirects to ${final}` : '',
      syncedAt: now,
    });
    report.push({ kind: 'needs_setup', name: item.name });
  }

  for (const item of cancelled) {
    const { r } = find(item);
    // Only Elite rows: a PMI or PMW site whose Elite service was cancelled is still checked for its own group.
    if (!r || !isElite(r.row)) continue;
    r.claim = {
      itemId: item.id,
      flag: FLAGS.cancelled,
      note: 'client is in the Cancelled group on monday',
    };
    report.push({ kind: 'cancelled_on_monday', name: r.row.name });
  }

  const updates = [];
  for (const r of rows) {
    if (!r.claim && !isElite(r.row)) continue;
    const c = r.claim || {
      itemId: null,
      flag: FLAGS.notOnMonday,
      note: 'not in Live or Cancelled on monday',
    };
    if (!r.claim) report.push({ kind: 'not_on_monday', name: r.row.name });
    updates.push({
      siteId: r.row.siteId,
      mondayItemId: c.itemId != null ? String(c.itemId) : r.row.mondayItemId || '',
      syncFlag: c.flag,
      syncNote: c.note,
      syncedAt: now,
    });
    // New since the last run: only these go to Slack (open flags are shown by Command Center, not reposted daily).
    if (c.flag && c.flag !== (r.row.syncFlag || ''))
      newFlags.push({ flag: c.flag, name: r.row.name, domain: r.domain, note: c.note });
  }
  for (const x of inserts)
    newFlags.push({ flag: x.syncFlag, name: x.name, domain: x.domain, note: x.syncNote });

  const counts = {};
  for (const x of report) counts[x.kind] = (counts[x.kind] || 0) + 1;
  return { updates, inserts, report, counts, newFlags };
}

const SLACK_HEADINGS = [
  [FLAGS.needsSetup, 'New on monday, added switched off (needs setup)'],
  [FLAGS.cancelled, 'Cancelled on monday, still being checked'],
  [FLAGS.notOnMonday, 'No longer on monday Live or Cancelled'],
  [FLAGS.linkBroken, "monday's website link does not load"],
];
const SLACK_MAX_LISTED = 15;

/** The Slack post for flags that are new since the last run, or null on a quiet day (nothing is posted). */
function syncSlackText(newFlags) {
  if (!newFlags || !newFlags.length) return null;
  const lines = [
    `:clipboard: *Elite list, monday sync:* ${newFlags.length} new ${newFlags.length === 1 ? 'change' : 'changes'} to look at`,
  ];
  for (const [flag, heading] of SLACK_HEADINGS) {
    const list = newFlags.filter((x) => x.flag === flag);
    if (!list.length) continue;
    lines.push(`*${heading}:*`);
    for (const x of list.slice(0, SLACK_MAX_LISTED))
      lines.push(
        `• ${x.name}${x.domain ? ` (${x.domain})` : ''}${flag === FLAGS.linkBroken && x.note ? `: ${x.note}` : ''}`,
      );
    if (list.length > SLACK_MAX_LISTED) lines.push(`• …and ${list.length - SLACK_MAX_LISTED} more`);
  }
  lines.push('Nothing was deleted or switched off. Command Center lists every open flag.');
  return lines.join('\n');
}

// ---- n8n glue (below this line is replaced in the Code node) ----
if (typeof module !== 'undefined')
  module.exports = { normalizeDomain, nameKey, syncElite, syncSlackText, FLAGS };
