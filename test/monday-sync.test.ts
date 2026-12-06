/* Tests for n8n/monday-sync.js — the monday Elite sync comparison. Made-up
 * sites only (this repo is public). The file is evaluated the way the n8n
 * Code node runs it. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = readFileSync(resolve(process.cwd(), 'n8n/monday-sync.js'), 'utf8').split(
  '// ---- n8n glue',
)[0];
type Row = Record<string, unknown>;
type Item = { id: string; name: string; link: string | null; finalDomain?: string | null };
type Result = {
  updates: Row[];
  inserts: Row[];
  report: { kind: string; name: string }[];
  counts: Record<string, number>;
};
const { normalizeDomain, syncElite } = new Function(
  // n8n's Code node has no URL class: run the code without one, as n8n does.
  'URL',
  `${src}\nreturn { normalizeDomain, syncElite };`,
)(undefined) as {
  normalizeDomain: (s: unknown) => string | null;
  syncElite: (i: { live: Item[]; cancelled: Item[]; inventory: Row[]; now: string }) => Result;
};

const NOW = '2026-12-07T13:30:00Z';
const inv = (siteId: string, domain: string, extra: Row = {}): Row => ({
  siteId,
  name: `${siteId} Property Management`,
  domain,
  url: `https://${domain}/`,
  siteGroup: 'elite',
  active: true,
  ...extra,
});
const upd = (r: Result, siteId: string) => r.updates.find((u) => u.siteId === siteId);

describe('normalizeDomain', () => {
  it.each([
    ['URL - https://www.alpha.example/', 'alpha.example'],
    ['https://Alpha.example/contact?x=1', 'alpha.example'],
    ['www.alpha.example', 'alpha.example'],
    ['alpha.example', 'alpha.example'],
    ['Alpha PM - https://alpha.example', 'alpha.example'],
    ['', null],
    [null, null],
    ['not a link', null],
  ])('%s → %s', (input, out) => expect(normalizeDomain(input)).toBe(out));
});

describe('syncElite', () => {
  it('reproduces the dry run the plan asks for, writing nothing itself', () => {
    const matched = Array.from({ length: 4 }, (_, i) => inv(`same${i}`, `same${i}.example`));
    const redirected = [
      inv('red0', 'new0.example'),
      inv('red1', 'new1.example'),
      inv('red2', 'new2.example'),
    ];
    const cancelledRows = Array.from({ length: 5 }, (_, i) => inv(`gone${i}`, `gone${i}.example`));
    const broken = inv('Lima Nine', 'limanine-working.example', {
      name: 'Lima Nine Property Management',
    });
    const pmiOnly = inv('pmi', 'pmi.example', { siteGroup: 'pmi' });
    const inventory = [...matched, ...redirected, ...cancelledRows, broken, pmiOnly];

    const live: Item[] = [
      ...matched.map((r, i) => ({
        id: `m${i}`,
        name: `Same ${i}`,
        link: `URL - https://www.${r.domain}/`,
        finalDomain: r.domain as string,
      })),
      ...[0, 1, 2].map((i) => ({
        id: `r${i}`,
        name: `Red ${i}`,
        link: `https://old${i}.example`,
        finalDomain: `www.new${i}.example`,
      })),
      ...[0, 1, 2, 3, 4].map((i) => ({
        id: `n${i}`,
        name: `New ${i}`,
        link: `https://fresh${i}.example/`,
        finalDomain: `fresh${i}.example`,
      })),
      { id: 't', name: 'Lima Nine', link: 'https://limanine-old.example', finalDomain: null },
    ];
    const cancelled: Item[] = cancelledRows.map((r, i) => ({
      id: `c${i}`,
      name: `Gone ${i}`,
      link: r.domain as string,
      finalDomain: r.domain as string,
    }));
    const before = JSON.stringify(inventory);

    const r = syncElite({ live, cancelled, inventory, now: NOW });

    expect(r.counts).toEqual({
      matched: 4,
      matched_after_redirect: 3,
      needs_setup: 5,
      link_broken: 1,
      cancelled_on_monday: 5,
    });
    expect(JSON.stringify(inventory)).toBe(before);
    expect(r.inserts.map((x) => x.domain)).toEqual([0, 1, 2, 3, 4].map((i) => `fresh${i}.example`));
    for (const x of r.inserts)
      expect(x).toMatchObject({ active: false, siteGroup: 'elite', syncFlag: 'needs_setup' });
    expect(upd(r, 'red1')).toMatchObject({
      syncFlag: '',
      mondayItemId: 'r1',
      syncNote: 'monday link old1.example redirects here',
    });
    expect(upd(r, 'gone3')).toMatchObject({ syncFlag: 'cancelled_on_monday', mondayItemId: 'c3' });
    expect(upd(r, 'Lima Nine')).toMatchObject({ syncFlag: 'monday_link_broken', mondayItemId: '' });
    expect(upd(r, 'same2')).toMatchObject({ syncFlag: '', mondayItemId: 'm2', syncedAt: NOW });
    expect(upd(r, 'pmi')).toBeUndefined();
    // Never a change to domain or active on an existing row.
    for (const u of r.updates)
      expect(Object.keys(u).sort()).toEqual([
        'mondayItemId',
        'siteId',
        'syncFlag',
        'syncNote',
        'syncedAt',
      ]);
  });

  it('flags Elite rows that are on neither Live nor Cancelled', () => {
    const r = syncElite({
      live: [],
      cancelled: [],
      inventory: [inv('lost', 'lost.example')],
      now: NOW,
    });
    expect(upd(r, 'lost')).toMatchObject({ syncFlag: 'not_on_monday' });
  });

  it('matches by stored monday item ID even after the link changed', () => {
    const r = syncElite({
      live: [
        { id: '42', name: 'A', link: 'https://renamed.example', finalDomain: 'renamed.example' },
      ],
      cancelled: [],
      inventory: [inv('a', 'a.example', { mondayItemId: '42' })],
      now: NOW,
    });
    expect(r.inserts).toEqual([]);
    expect(upd(r, 'a')).toMatchObject({
      syncFlag: '',
      syncNote: 'monday link points to renamed.example',
    });
  });

  it('keeps needs_setup until someone switches the new row on', () => {
    const live = [{ id: '7', name: 'N', link: 'n.example', finalDomain: 'n.example' }];
    const row = inv('n', 'n.example', {
      active: false,
      syncFlag: 'needs_setup',
      mondayItemId: '7',
    });
    expect(upd(syncElite({ live, cancelled: [], inventory: [row], now: NOW }), 'n')?.syncFlag).toBe(
      'needs_setup',
    );
    const on = { ...row, active: true };
    expect(upd(syncElite({ live, cancelled: [], inventory: [on], now: NOW }), 'n')?.syncFlag).toBe(
      '',
    );
  });

  it('Live wins over Cancelled, and a Live site in another group is not added again', () => {
    const r = syncElite({
      live: [
        { id: '1', name: 'Both', link: 'both.example', finalDomain: 'both.example' },
        { id: '2', name: 'Pmi', link: 'pmi.example', finalDomain: 'pmi.example' },
      ],
      cancelled: [{ id: '1', name: 'Both', link: 'both.example', finalDomain: 'both.example' }],
      inventory: [inv('both', 'both.example'), inv('pmi', 'pmi.example', { siteGroup: 'pmi' })],
      now: NOW,
    });
    expect(upd(r, 'both')?.syncFlag).toBe('');
    expect(r.inserts).toEqual([]);
    expect(upd(r, 'pmi')?.syncNote).toBe('on Live but not in the elite group');
  });

  it('does not add a broken-link client that has no lookalike, nor an item without a link', () => {
    const r = syncElite({
      live: [
        { id: '1', name: 'Nobody', link: 'dead.example', finalDomain: null },
        { id: '2', name: 'Blank', link: null },
      ],
      cancelled: [],
      inventory: [],
      now: NOW,
    });
    expect(r.inserts).toEqual([]);
    expect(r.counts).toEqual({ link_broken_no_site: 1, no_link_on_monday: 1 });
  });

  it('flags cancelled clients only on Elite rows, not on PMI or PMW sites', () => {
    const r = syncElite({
      live: [],
      cancelled: [
        { id: '1', name: 'P', link: 'pmi.example', finalDomain: 'pmi.example' },
        { id: '2', name: 'B', link: 'both.example', finalDomain: 'both.example' },
      ],
      inventory: [
        inv('pmi', 'pmi.example', { siteGroup: 'pmi' }),
        inv('both', 'both.example', { siteGroup: 'elite,pmi' }),
      ],
      now: NOW,
    });
    expect(upd(r, 'pmi')).toBeUndefined();
    expect(upd(r, 'both')?.syncFlag).toBe('cancelled_on_monday');
  });

  it('does not add a client whose link was not checked in time', () => {
    const r = syncElite({
      live: [{ id: '1', name: 'Slow', link: 'slow.example' }],
      cancelled: [],
      inventory: [],
      now: NOW,
    });
    expect(r.inserts).toEqual([]);
    expect(r.counts).toEqual({ link_not_checked: 1 });
  });

  it('gives new rows unique siteIds', () => {
    const r = syncElite({
      live: [{ id: '1', name: 'X', link: 'x.example', finalDomain: 'x.example' }],
      cancelled: [],
      inventory: [inv('x', 'other.example', { siteGroup: 'pmi' })],
      now: NOW,
    });
    expect(r.inserts[0]?.siteId).toBe('x-2');
  });
});
