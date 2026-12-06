/* The n8n exports in n8n/workflows/ against the repo:
 * - the code n8n runs is the code in n8n/*.js (the part before "// ---- n8n glue"), so a fix made only in n8n, or
 *   only here, fails this test until both agree (export again after changing n8n: npm run n8n:export);
 * - nothing private reaches this public repo: no email addresses, no pinned run data.
 * Emails are compared as "<login email>" on both sides, since the exports have them replaced. */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const DIR = resolve(process.cwd(), 'n8n/workflows');
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const lib = (file: string) =>
  readFileSync(resolve(process.cwd(), 'n8n', file), 'utf8')
    .split('// ---- n8n glue')[0]!
    .replace(EMAIL, '<login email>')
    .trim();

type Node = { name: string; type: string; parameters: { jsCode?: string } };
type Workflow = { name: string; nodes: Node[] };
const load = (file: string): Workflow =>
  JSON.parse(readFileSync(resolve(DIR, file), 'utf8')) as Workflow;

/** Export file → Code node → the repo files whose code it must contain. */
const SAME_CODE: Record<string, Record<string, string[]>> = {
  'check-one-site.json': {
    'Analyse site': ['analyse-site.js'],
    'Carry forward first-seen dates': ['site-result.js'],
    'Return Slack summary': ['site-result.js'],
  },
  'daily-monitor.json': {
    'Build Slack messages': ['slack-messages.js', 'site-result.js'],
  },
  'monday-elite-sync.json': {
    'Follow each link': ['monday-links.js'],
    'Compare with monday': ['monday-sync.js'],
  },
};
/** Exports that must exist (the ones that run repo code). */
const REQUIRED = ['check-one-site.json', 'daily-monitor.json'];
/** The same shape the export script removes: a code list of 5+ site IDs like "pmi-austin". */
const SITE_LIST =
  /\[\s*(?:["'][a-z0-9]+(?:-[a-z0-9]+)*["']\s*,\s*){4,}["'][a-z0-9]+(?:-[a-z0-9]+)*["']\s*,?\s*\]/;

describe('n8n exports', () => {
  const files = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith('.json')) : [];

  it('has the exports that run repo code', () => {
    for (const f of REQUIRED) expect(files, f).toContain(f);
  });

  for (const [file, nodes] of Object.entries(SAME_CODE)) {
    it.runIf(files.includes(file))(`${file}: Code nodes run the code in n8n/*.js`, () => {
      const wf = load(file);
      for (const [node, repoFiles] of Object.entries(nodes)) {
        const n = wf.nodes.find((x) => x.name === node);
        expect(n, `${file} has a node "${node}"`).toBeTruthy();
        const live = (n!.parameters.jsCode ?? '').replace(EMAIL, '<login email>');
        for (const rf of repoFiles) {
          const body = lib(rf);
          expect(body.length, `n8n/${rf} has code`).toBeGreaterThan(200);
          expect(live.includes(body), `"${node}" in ${file} matches n8n/${rf}`).toBe(true);
        }
      }
    });
  }

  it('exports hold no email addresses or pinned run data (public repo)', () => {
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const text = readFileSync(resolve(DIR, f), 'utf8');
      expect(text.match(EMAIL), `${f} has an email`).toBeNull();
      expect(text, f).not.toMatch(/"pinData"|"staticData"/);
    }
  });

  it('exports name no client sites in code (public repo)', () => {
    for (const f of files) {
      for (const n of load(f).nodes) {
        const code = n.parameters.jsCode ?? '';
        expect(code.match(SITE_LIST), `${f} › ${n.name} lists site IDs`).toBeNull();
      }
    }
  });
});
