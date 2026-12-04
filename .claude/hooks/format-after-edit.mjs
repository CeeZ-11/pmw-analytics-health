#!/usr/bin/env node
// After Claude edits a file: format it with the project's own Prettier, so `npm run check`
// never fails on formatting. Plain Node (no jq, no bash) so it runs the same on Windows and macOS.
// Same pattern as pmw-speed-engine's .claude/hooks/post-edit.mjs, without the type-check.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(
  process.env.CLAUDE_PROJECT_DIR ||
    path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..'),
);

let file;
try {
  // Strip a byte-order mark: PowerShell adds one when piping text.
  const payload = JSON.parse(fs.readFileSync(0, 'utf-8').replace(/^﻿/, ''));
  file = payload?.tool_response?.filePath || payload?.tool_input?.file_path;
} catch {
  process.exit(0);
}
if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) process.exit(0);

const rel = path.relative(root, path.resolve(file));
// Outside the project, or in generated folders: leave it alone.
if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) process.exit(0);
if (['node_modules', 'dist', 'build', 'coverage'].includes(rel.split(path.sep)[0])) process.exit(0);

const prettier = path.join(root, 'node_modules', 'prettier', 'bin', 'prettier.cjs');
if (!fs.existsSync(prettier)) process.exit(0); // not installed yet: `npm ci` first

// --ignore-unknown skips file types Prettier can't format; .prettierignore is respected.
const r = spawnSync(
  process.execPath,
  [prettier, '--write', '--ignore-unknown', '--log-level', 'warn', file],
  {
    cwd: root,
    encoding: 'utf-8',
  },
);
// A syntax error stops Prettier: show it to Claude (exit 2) so the broken edit gets fixed now.
if (r.status !== 0) {
  process.stderr.write(
    `Prettier could not format ${rel}:\n${(r.stderr || r.stdout || '').slice(0, 2000)}`,
  );
  process.exit(2);
}
