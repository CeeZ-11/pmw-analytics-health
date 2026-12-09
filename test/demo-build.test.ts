// @vitest-environment node
/* The public portfolio demo (npm run build:demo) must never carry anything
 * from the internal tool: no n8n, no PMW/PMI/Rentvine names, no portfolio
 * groups, no env values, no real-looking tag IDs, no outside URLs. This
 * builds it for real into a temp folder and searches the output. */
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { build } from 'vite';
import { demoSafe, maskIds } from '../src/demo/demoProvider';

describe('maskIds / demoSafe', () => {
  it('swaps tag IDs for stable obvious fakes', () => {
    const a = maskIds('Found G-7Q2LMX91KD and GTM-ABC1234');
    expect(a).toMatch(/^Found G-DEMO\d{4} and GTM-DEMO\d{3}$/);
    expect(maskIds('G-7Q2LMX91KD')).toBe(maskIds('G-7Q2LMX91KD'));
    expect(maskIds('G-DEMO0001')).toBe('G-DEMO0001');
  });

  it('drops groups and GA4 property IDs, masks nested IDs', () => {
    const out = demoSafe({
      id: 'x',
      group: 'elite',
      groups: ['elite', 'pmi'],
      ga4PropertyId: '400001373',
      checks: [{ detail: 'G-ABCDEF1234 missing' }],
    });
    expect(out).toEqual({
      id: 'x',
      ga4PropertyId: null,
      checks: [{ detail: expect.stringMatching(/^G-DEMO\d{4} missing$/) }],
    });
  });
});

describe('the demo build', () => {
  let dir = '';
  let files: Record<string, string> = {};

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'demo-build-'));
    await build({ mode: 'demo', logLevel: 'silent', build: { outDir: dir, emptyOutDir: true } });
    const walk = (d: string): string[] =>
      readdirSync(d, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)],
      );
    files = Object.fromEntries(
      walk(dir).map((f) => [f.slice(dir.length + 1), readFileSync(f, 'utf8')]),
    );
  }, 60_000);
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('is just the page, one script and one stylesheet (no source maps)', () => {
    const names = Object.keys(files).map((f) => f.replace(/\\/g, '/'));
    expect(names.filter((f) => f.endsWith('.map'))).toEqual([]);
    expect(names.filter((f) => f.endsWith('.js'))).toHaveLength(1);
    expect(names).toContain('index.html');
  });

  it.each([
    ['n8n', /n8n/i],
    ['company names', /\bPMW\b|\bPMI\b|rentvine|propertymanagerwebsites/i],
    ['portfolio groups', /\belite\b/i],
    ['env values', /VITE_/],
    ['the access key', /access[- ]?key|localStorage/i],
    ['network calls', /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket/],
    ['real-looking measurement IDs', /\bG-(?!DEMO|SAMPLE)[A-Z0-9]{6,}/],
    ['real-looking GTM IDs', /\bGTM-(?!DEMO)[A-Z0-9]{4,}/],
    ['outside URLs', /https?:\/\/(?!www\.w3\.org\/2000\/svg)[a-z0-9.-]+\.[a-z]/i],
    ['email addresses', /[a-z0-9._-]+@[a-z0-9-]+\.[a-z]/i],
  ])('contains no %s', (_what, pattern) => {
    for (const [name, text] of Object.entries(files)) expect(text.match(pattern), name).toBeNull();
  });

  it('carries the demo badge and a CSP that allows no outside requests', () => {
    const html = files['index.html'] ?? '';
    expect(html).toContain("connect-src 'self';");
    expect(html).toContain('Tagwatch');
    expect(Object.values(files).join('\n')).toContain('Demo · sample data');
  });
});

describe('the demo theme on phones', () => {
  // Dec 2026: demo.css set the desktop grid for every width and squeezed the
  // page to ~130px on phones, because it loads after app.css's phone layout.
  it('keeps its desktop shell sizes inside a desktop-only media query', () => {
    const css = readFileSync('src/styles/demo.css', 'utf8');
    const desktop = css.indexOf('@media (min-width: 761px)');
    expect(desktop).toBeGreaterThan(-1);
    for (const rule of ['grid-template-columns: 56px', 'margin-left: -56px'])
      expect(css.indexOf(rule), rule).toBeGreaterThan(desktop);
    const end = css.indexOf('\n}\n', desktop);
    for (const rule of ['grid-template-columns: 56px', 'margin-left: -56px'])
      expect(css.indexOf(rule), rule).toBeLessThan(end);
  });
});
