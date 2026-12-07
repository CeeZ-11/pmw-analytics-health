/* Tests for n8n/monday-links.js — reading monday's answer and following each
 * link's redirects. Made-up items only; no network (the request is faked). */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = readFileSync(resolve(process.cwd(), 'n8n/monday-links.js'), 'utf8').split(
  '// ---- n8n glue',
)[0];
type Res = { statusCode: number; headers: Record<string, string> };
type Req = (url: string) => Promise<Res>;
const lib = new Function(
  // n8n's Code node has no URL class: run the code without one, as n8n does.
  'URL',
  `${src}\nreturn { mondayQuery, parseMondayItems, finalHost, withFinalDomains };`,
)(undefined) as {
  mondayQuery: () => string;
  parseMondayItems: (
    a: unknown,
  ) => Record<string, { id: string; name: string; link: string | null }[]>;
  finalHost: (link: string | null, req: Req) => Promise<string | null>;
  withFinalDomains: (
    items: { link: string | null }[],
    req: Req,
    options?: { known?: Set<string>; deadline?: number },
  ) => Promise<{ link: string | null; finalDomain?: string | null }[]>;
};

const group = (id: string, items: unknown[], cursor: string | null = null) => ({
  id,
  items_page: { cursor, items },
});
const item = (id: number, name: string, value: string | null, text = '') => ({
  id: String(id),
  name,
  column_values: [{ text, value }],
});

describe('mondayQuery', () => {
  it('asks only for the Live and Cancelled groups and the Website column', () => {
    const q = lib.mondayQuery();
    expect(q).toContain('boards(ids: [8751575558])');
    expect(q).toContain('groups(ids: ["new_group", "new_group23098"])');
    expect(q).toContain('column_values(ids: ["link"])');
    expect(q).not.toMatch(/mutation/i);
  });
});

describe('the n8n export', () => {
  it('"Read monday" sends exactly this query, with the monday credential', () => {
    const wf = JSON.parse(
      readFileSync(resolve(process.cwd(), 'n8n/workflows/monday-elite-sync.json'), 'utf8'),
    ) as { nodes: { name: string; parameters: { jsonBody?: string }; credentials?: object }[] };
    const n = wf.nodes.find((x) => x.name === 'Read monday');
    expect(JSON.parse(n?.parameters.jsonBody ?? '{}')).toEqual({ query: lib.mondayQuery() });
    expect(JSON.stringify(n?.credentials)).toContain('monday API token');
  });
});

describe('the n8n export writes only what the plan allows', () => {
  type N = { name: string; type: string; parameters: Record<string, any> };
  const nodes = (
    JSON.parse(
      readFileSync(resolve(process.cwd(), 'n8n/workflows/monday-elite-sync.json'), 'utf8'),
    ) as { nodes: N[] }
  ).nodes;

  it('updates only the four sync columns, matched by siteId', () => {
    const n = nodes.find((x) => x.name === 'Save sync flags');
    expect(n?.parameters.operation).toBe('update');
    expect(Object.keys(n?.parameters.columns.value).sort()).toEqual(
      ['mondayItemId', 'syncFlag', 'syncNote', 'syncedAt'].sort(),
    );
    expect(n?.parameters.filters.conditions).toEqual([
      { keyName: 'siteId', keyValue: '={{ $json.siteId }}' },
    ]);
  });

  it('posts to Slack only after both write steps (n8n runs branches top to bottom)', () => {
    const y = (name: string) =>
      (nodes.find((x) => x.name === name) as unknown as { position: [number, number] }).position[1];
    expect(y('Only if something is new')).toBeGreaterThan(y('Rows to update'));
    expect(y('Only if something is new')).toBeGreaterThan(y('New clients'));
  });

  it('never deletes rows or writes to monday', () => {
    for (const n of nodes) {
      expect(String(n.parameters.operation ?? ''), n.name).not.toMatch(/delete/i);
      if (n.type.endsWith('httpRequest')) expect(n.parameters.jsonBody).not.toMatch(/mutation/i);
    }
  });
});

describe('parseMondayItems', () => {
  it('takes the link URL, falling back to the column text', () => {
    const out = lib.parseMondayItems({
      data: {
        boards: [
          {
            groups: [
              group('new_group', [
                item(
                  1,
                  'Alpha',
                  JSON.stringify({ url: 'https://alpha.example/', text: 'Alpha' }),
                  'URL - https://alpha.example/',
                ),
                item(2, 'Beta', null, 'beta.example'),
                item(3, 'Gamma', null, ''),
              ]),
              group('new_group23098', [item(4, 'Gone', '{"url":"https://gone.example"}')]),
            ],
          },
        ],
      },
    });
    expect(out.live).toEqual([
      { id: '1', name: 'Alpha', link: 'https://alpha.example/' },
      { id: '2', name: 'Beta', link: 'beta.example' },
      { id: '3', name: 'Gamma', link: null },
    ]);
    expect(out.cancelled).toEqual([{ id: '4', name: 'Gone', link: 'https://gone.example' }]);
  });

  it('stops loudly instead of syncing from a partial answer', () => {
    expect(() => lib.parseMondayItems({ errors: [{ message: 'bad token' }] })).toThrow(
      /monday API error/,
    );
    expect(() => lib.parseMondayItems({ data: { boards: [] } })).toThrow(/board not found/);
    expect(() =>
      lib.parseMondayItems({ data: { boards: [{ groups: [group('new_group', [])] }] } }),
    ).toThrow(/new_group23098/);
    expect(() =>
      lib.parseMondayItems({
        data: {
          boards: [{ groups: [group('new_group', [], 'more'), group('new_group23098', [])] }],
        },
      }),
    ).toThrow(/more than 500/);
  });
});

/** A fake web: url → response, anything else has no answer. */
const web =
  (pages: Record<string, Res>): Req =>
  async (url) => {
    const r = pages[url];
    if (!r) throw new Error('ENOTFOUND');
    return r;
  };
const moved = (to: string): Res => ({ statusCode: 301, headers: { location: to } });
const ok: Res = { statusCode: 200, headers: {} };

describe('finalHost', () => {
  it('follows redirects, including relative ones', async () => {
    const req = web({
      'https://old.example/': moved('https://www.new.example/'),
      'https://www.new.example/': moved('/home'),
      'https://www.new.example/home': ok,
    });
    expect(await lib.finalHost('URL - https://old.example/', req)).toBe('new.example');
  });

  it('handles protocol-relative and page-relative redirects, ports and logins', async () => {
    const req = web({
      'https://a.example/x/page': moved('next'),
      'https://a.example/x/next': moved('//b.example:8443/'),
      'https://b.example:8443/': moved('http://user@www.C.example:80/end?q=1'),
      'http://user@www.C.example:80/end?q=1': ok,
    });
    expect(await lib.finalHost('https://a.example/x/page', req)).toBe('c.example');
  });

  it('counts any answer as loading, and only no answer as broken', async () => {
    expect(
      await lib.finalHost(
        'blocked.example',
        web({ 'https://blocked.example': { statusCode: 403, headers: {} } }),
      ),
    ).toBe('blocked.example');
    expect(await lib.finalHost('https://dead.example', web({}))).toBeNull();
    expect(await lib.finalHost(null, web({}))).toBeNull();
  });

  it('gives up on a redirect loop', async () => {
    const req = web({
      'https://a.example/': moved('https://b.example/'),
      'https://b.example/': moved('https://a.example/'),
    });
    expect(await lib.finalHost('https://a.example/', req)).toBeNull();
  });

  it('adds finalDomain to every item', async () => {
    const out = await lib.withFinalDomains(
      [{ link: 'https://a.example/' }, { link: 'https://dead.example/' }],
      web({ 'https://a.example/': ok }),
    );
    expect(out.map((x) => x.finalDomain)).toEqual(['a.example', null]);
  });

  it('does not visit links already in the inventory', async () => {
    const visited: string[] = [];
    const req: Req = async (url) => {
      visited.push(url);
      return ok;
    };
    const out = await lib.withFinalDomains(
      [{ link: 'URL - https://www.known.example/' }, { link: 'https://other.example/' }],
      req,
      { known: new Set(['known.example']) },
    );
    expect(out.map((x) => x.finalDomain)).toEqual(['known.example', 'other.example']);
    expect(visited).toEqual(['https://other.example/']);
  });

  it('leaves links unfinished at the deadline as not checked (undefined), never broken', async () => {
    const slow: Req = (url) =>
      new Promise((done) =>
        setTimeout(() => done(url.includes('fast') ? ok : moved('https://x.example/')), 30),
      );
    const out = await lib.withFinalDomains(
      [{ link: 'https://fast.example/' }, { link: 'https://loop.example/' }],
      slow,
      { deadline: Date.now() + 50 },
    );
    expect(out.map((x) => x.finalDomain)).toEqual(['fast.example', undefined]);
  });
});
