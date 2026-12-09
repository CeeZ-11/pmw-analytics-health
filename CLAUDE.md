# PMW Analytics Health

Answers one question for the PMW team: which PMW sites are healthy, which have tracking or GA4 data problems, and which
need attention. n8n does all the checking (every active site each morning: GTM and GA4 tags on the homepage, 90 days
of GA4 data, week-over-week changes) and posts to Slack; this repo is the static dashboard on GitHub Pages that shows
the results, plus the analysis code n8n runs.

Status: live. Dashboard https://ceez-11.github.io/pmw-analytics-health/ (data behind a team access key). Monitor runs
daily at 6:00 AM Pacific.

## How to work here

- One step at a time with a clear "done when". Explain the why in plain language; the team includes non-developers.
- **This repo is public.** Never commit client data (site lists, CSV or XLSX exports, GA4 numbers), login emails,
  keys or tokens. `private/` holds client data and is ignored; keep it that way. n8n exports go through
  `npm run n8n:export`, which removes emails, client site-ID lists and pinned data. To export: open the workflow in n8n, ⋯ menu › Download, then `npm run n8n:export -- ~/Downloads/<file>.json`.
- Ask before changing anything live: the n8n workflows below, the data tables, Slack posts. Edit the n8n draft, test
  with Slack posting switched off, then publish on Seamor's word.
- Run `npm run check` before calling a step done, committing or pushing (pushing to `main` deploys).

## Where things are

| Path                       | What                                                                                                                                                                               |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/`                     | The dashboard (Vite + TypeScript, no framework). `src/types/health.ts` is the data contract with n8n.                                                                              |
| `n8n/*.js`                 | The code n8n's Code nodes run: `analyse-site.js` (the health rules), `site-result.js` (each site saves its own result), `slack-messages.js`. Edit here first, then paste into n8n. |
| `n8n/workflows/*.json`     | Cleaned exports of the n8n workflows (no emails, no site-ID lists, no pinned data). Export again after every n8n change.                                                           |
| `scripts/export-n8n.mjs`   | Cleans an n8n export (download or MCP output) into `n8n/workflows/`.                                                                                                               |
| `test/`                    | Vitest. `n8n-analyse.test.ts` runs the `n8n/*.js` rules and checks the exports' Code nodes still match them.                                                                       |
| `docs/n8n-api-contract.md` | Endpoint shapes, security, the n8n setup.                                                                                                                                          |
| `docs/incidents.md`        | Real failures: cause, fix, lesson. Read it before changing the monitor.                                                                                                            |
| `private/`                 | Client data, never committed.                                                                                                                                                      |

## Commands

- `npm run dev`: local dashboard on sample data (`VITE_DATA_SOURCE=mock`, the default)
- `npm run check`: typecheck + tests + format check (the deploy runs it too)
- `npm run n8n:export -- <file.json>...`: clean n8n exports into `n8n/workflows/`
- `npm run build:demo`: public portfolio demo in `dist-demo/` (sample data only, restyled, no n8n code; for
  Website-Portfolio). Demo-only code sits behind `__DEMO__`; `test/demo-build.test.ts` searches the build for leaks.
- Deploy: push to `main`; `.github/workflows/deploy.yml` runs `check`, builds and publishes to Pages.

## Outside systems

n8n instance `https://rentvine.app.n8n.cloud`, folder PMW Analytics Health.

| Thing                                                     | ID                                                                               | Read or write                                  |
| --------------------------------------------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------- |
| Daily monitor                                             | `eyzNzwXy9ViUHJPp`                                                               | writes Slack (#pmw-analytics-health)           |
| Check one site (sub-workflow)                             | `LncFLoKDaiYVsMyS`                                                               | reads sites and GA4, writes `pmw_health_sites` |
| Dashboard API (5 GET webhooks, header `X-PMW-Access-Key`) | `lGH9gLbQOrz3AlqB`                                                               | read-only                                      |
| Re-check all sites (no Slack), manual                     | `YK0p0J0ZWSAnMGa2`                                                               | writes `pmw_health_sites`                      |
| Switch GA4 login, manual                                  | `Hlpvg2HKefGqsxNG`                                                               | writes `pmw_health_inventory`                  |
| GA4 discovery, manual                                     | `S9Q3cIoMzA2NXCZY`                                                               | writes `pmw_health_inventory`                  |
| monday Elite sync, daily 5:30 AM (reads monday only)      | `LOr9h3HUAbeuSchG`                                                               | writes `pmw_health_inventory` sync columns     |
| Data tables                                               | `pmw_health_inventory` `s3TomuBMaI9qZvC0`, `pmw_health_sites` `MYeFzTg03hLu9UpY` |                                                |

Command Center reads the inventory's sync columns (`syncFlag`, `syncNote`; plan: `docs/plan-monday-elite-sync.md`).
Command Center's Sync and Watchdog read `pmw_health_sites` (Elite site health, "30+ hours stale" alert), so changing
its columns affects them too.

## Business rules

- Site status (healthy, warning, critical) and every issue come from `n8n/analyse-site.js` only; the dashboard never
  judges health itself. The rule lives once in the repo and once pasted in n8n's "Analyse site" node; the test fails
  when the export and the file differ.
- GA4 is read through the site's `ga4Login` (blank = the default PMW login; `tag-only` = tag checks only, no GA4
  issues).

## Gotchas learned

- Nov 19, 2026: the Daily monitor ran out of memory on site 235. A sub-workflow called once per item keeps every
  output in the parent run until the loop ends, so each site now saves its own result and returns a small summary.
  Never return full site results (90 days of history) to the monitor. Detail: `docs/incidents.md`.
- Dec 6, 2026: n8n's Code node has no `URL` class ("URL is not defined"), so code in `n8n/*.js` parses links with
  regexes. The monday tests run the code with `URL` hidden; do the same for new n8n code.
- `VITE_*` values are compiled into the public bundle. Never put a credential there; the access key is typed in per
  device and kept in that browser only.

## Next steps

1. Confirm the Nov 19 fix holds: the manual re-check finishes, then the next 6 AM run succeeds.
