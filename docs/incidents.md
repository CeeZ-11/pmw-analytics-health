# Incidents

Real failures, newest first: what broke, why, what fixed it, and what now stops it from coming back. One entry per
incident. Keep it to facts that help the next build (no client data, logins or tokens). The lesson also goes in
`CLAUDE.md` › Gotchas when it should change how the code is written.

## 2026-11-19: Daily monitor crashed, out of memory

- **What happened:** the 6 AM (Pacific) Daily monitor (`eyzNzwXy9ViUHJPp`) ran about 24 minutes, then n8n stopped it
  on the 235th site, inside Check one site (`LncFLoKDaiYVsMyS`) at "Fetch GTM container": "Node crashed, possible
  out-of-memory issue" (runs 27877 and 28143). No results were saved for that day, so the dashboard kept showing the
  day before. The "If this run fails" alert posted to #pmw-analytics-health.
- **Root cause:** memory grew with every site, not one bad site. "Check each site" calls Check one site once per site
  and waits for it, and n8n keeps every sub-workflow's output in the parent run until the end. Each output was a full
  site result (with 90 days of GA4 history), and the monitor only saved them all at the end ("Read previous results",
  "Carry forward", "Save results"). As the inventory grew, the run finally passed what the n8n cloud worker can hold.
  The site it stopped on is just where the limit was reached.
- **Fix (published 2026-11-19, 14:35 UTC):** each site now saves its own result inside Check one site (read its
  previous row, carry forward first-seen dates, upsert into `pmw_health_sites`) and returns only a small Slack summary
  (id, name, status, issue titles). The monitor's save nodes were removed; "Build Slack messages" builds from the
  summaries. Code: `n8n/site-result.js` (new) and `n8n/slack-messages.js`, with tests in `test/n8n-analyse.test.ts`.
  The memory the monitor holds now grows by a few hundred bytes per site instead of a full result.
- **Check that it holds:** the manual "re-check all sites (no Slack)" run started 14:36 UTC (run 28148) must finish
  past the 235th site; then the next 6 AM run must succeed. Not yet confirmed when this entry was written.
- **Lesson:** a loop that calls a sub-workflow per item and waits for it keeps every output in memory. For long or
  growing lists, let the sub-workflow save its own result and hand back only what the caller needs.
