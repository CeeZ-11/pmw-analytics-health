// Cleans n8n workflow exports for this public repo and writes them to n8n/workflows/<name>.json.
//
//   npm run n8n:export -- ~/Downloads/"PMW Analytics Health — Daily monitor.json" ...
//
// Takes a file from n8n (workflow menu › Download) or the n8n MCP's get_workflow_details output. Keeps what describes
// the workflow (nodes, connections, settings) and drops run data and bookkeeping. Every email address becomes
// "<login email>" (the PMW Google logins appear in switch rules, sticky notes and code), lists of client site IDs in
// code become a count ("122 site IDs, kept in n8n only"), and the export is refused
// if anything that looks like a key or token is left. Credentials appear by name and id only; n8n never exports
// their values.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'n8n', 'workflows');
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const SECRETS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bxox[abpr]-[A-Za-z0-9-]{10,}/,
  /\bAIza[0-9A-Za-z_-]{30,}/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}/,
  /"private_key"\s*:/,
];
/** A code array of 5+ quoted lowercase-dash names, like ["pmi-austin", "pmi-baltimore", ...]. */
export const SITE_LIST =
  /\[\s*(?:["'][a-z0-9]+(?:-[a-z0-9]+)*["']\s*,\s*){4,}["'][a-z0-9]+(?:-[a-z0-9]+)*["']\s*,?\s*\]/g;
const KEEP = [
  'id',
  'name',
  'versionId',
  'active',
  'settings',
  'nodes',
  'connections',
  'nodeGroups',
  'tags',
];

export function slug(name) {
  return String(name)
    .replace(/^.*?—\s*/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** The cleaned workflow, or throws with the reason it cannot be published. */
export function clean(raw) {
  const w = raw && raw.workflow ? raw.workflow : raw;
  if (!w || !Array.isArray(w.nodes) || !w.connections)
    throw new Error('not an n8n workflow export');
  const out = {};
  for (const k of KEEP) if (w[k] !== undefined) out[k] = w[k];
  if (out.settings) delete out.settings.availableInMCP;
  if (Array.isArray(out.tags)) out.tags = out.tags.map((t) => (typeof t === 'string' ? t : t.name));
  // Lists of site IDs in code (e.g. "Sites to switch") name PMW clients: keep the count, drop the names.
  for (const n of out.nodes) {
    if (n.parameters && typeof n.parameters.jsCode === 'string')
      n.parameters.jsCode = n.parameters.jsCode.replace(SITE_LIST, (m) => {
        const count = (m.match(/["'][^"']+["']/g) || []).length;
        return '[/* ' + count + ' site IDs, kept in n8n only */]';
      });
  }
  const text = JSON.stringify(out, null, 2).replace(EMAIL, '<login email>') + '\n';
  const hit = SECRETS.find((re) => re.test(text));
  if (hit) throw new Error('looks like it contains a secret (' + hit + '); fix it in n8n first');
  return { name: out.name, file: slug(out.name) + '.json', text };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = process.argv.slice(2);
  if (!files.length) {
    console.error('Usage: npm run n8n:export -- <export.json> [...]');
    process.exit(1);
  }
  mkdirSync(OUT, { recursive: true });
  let failed = 0;
  for (const f of files) {
    try {
      const c = clean(JSON.parse(readFileSync(f, 'utf8')));
      writeFileSync(join(OUT, c.file), c.text);
      console.log('ok   ' + c.name + ' → n8n/workflows/' + c.file);
    } catch (e) {
      failed++;
      console.error('FAIL ' + f + ': ' + e.message);
    }
  }
  process.exit(failed ? 1 : 0);
}
