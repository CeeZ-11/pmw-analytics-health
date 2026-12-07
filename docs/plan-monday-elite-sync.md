# Plan: keep the Elite list in step with monday

Status: **live since 2026-12-06.** Workflow `LOr9h3HUAbeuSchG` runs daily at 5:30 AM Pacific. Approved by Seamor on
2026-12-06: flag cancelled clients only, add new clients as inactive rows, read monday with the existing "monday API
token" credential. Slack (question 3) decided 2026-12-07: see "Slack" below.

- Dry run (n8n run 41387, 14 s, nothing written): 51 matched, 4 matched after redirect (including one client whose monday
  link now redirects), 5 needs setup, 5 cancelled on monday, 0 not on monday.
- First write (run 41908): 65 rows synced (60 Elite + 5 new, inactive), 10 flagged, no other column changed.
- The schedule reads the time zone from the workflow's settings; an import does not carry it over, so set it again
  after any re-import.

## Why

`pmw_health_inventory` is the list of sites every Elite check reads (Site Up, QA, Analytics, Speed, Command Center's
Status grid). Today it is kept up to date by hand, so it drifts: clients who went live are missing, and cancelled
clients are still checked (and still raise alerts). Seamor confirmed that monday's **MAIN - Elite Client Board, group
"Live"** is the source of truth for live Elite clients. This job compares the two every day and **flags** the
differences. It never deletes anything and never writes to monday.

## What it does, in plain words

Every morning, before the 6:00 AM monitor:

1. Read the Live group of the Elite board on monday (client name, item ID, Website link). Read the Cancelled group the
   same way. Nothing else on monday is read, and nothing is written there.
2. Clean up each link into a bare domain: drop the `URL - ` prefix, `https://`, `www.` and any path.
3. Open each link and follow redirects, so an old domain that forwards to the client's current site still counts as
   the same site. A link that does not load is noted, not guessed.
4. Compare with the Elite rows in `pmw_health_inventory` and act:

| What it finds                                                         | What it does                                                                                               |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Client on Live, site already in the inventory (same domain)           | Marks the row as matched. No other change.                                                                 |
| Same, but only after following redirects                              | Marks it matched and notes "monday link redirects". Domain is **not** changed.                             |
| Client on Live, not in the inventory                                  | Adds a row with `active = false` and flag **needs setup**. Not checked until set up.                       |
| Client on Live whose link does not load, but the inventory site works | Flags **monday link broken**. Keeps the inventory domain.                                                  |
| Elite site whose client is in monday's Cancelled group                | Flags **cancelled on monday**. Stays active until Seamor says otherwise. PMI and PMW sites are left alone. |
| Inventory Elite site found nowhere on monday                          | Flags **not on monday**. No other change.                                                                  |
| Item in "Elites - Website Onboarding"                                 | Ignored until it moves to Live.                                                                            |

Matching order: the stored monday item ID first (once a row has one), then the cleaned domain, then the domain after
redirects. Names are never used to match on their own (too easy to get wrong), with one exception: when a Live
client's monday link does not load, a site in the inventory with a lookalike name gets the **monday link broken** flag
(instead of the client being added again as needs setup). The monday item ID is only stored on a domain or ID match,
never on a name lookalike.

Time limit: n8n stops a Code step after 60 seconds. Links whose domain is already in the inventory are not visited,
the rest are visited together (8 seconds each), and any link still unfinished after 45 seconds is reported as **not
checked** and tried again the next day. A not-checked client is never added.

## Changes to the data table

New columns on `pmw_health_inventory` (all text, blank by default, so every existing reader keeps working):

| Column         | Holds                                                                                                                 |
| -------------- | --------------------------------------------------------------------------------------------------------------------- |
| `mondayItemId` | The monday item this site belongs to, once matched. Makes future matching exact.                                      |
| `syncFlag`     | Blank when all is well, otherwise one of `needs_setup`, `cancelled_on_monday`, `not_on_monday`, `monday_link_broken`. |
| `syncNote`     | One short human line, e.g. "monday link redirects here" or which monday domain differs.                               |
| `syncedAt`     | When the job last looked at this row (ISO time).                                                                      |

`pmw_health_sites` is **not** changed, so Command Center's Sync and Watchdog keep working as they are.

## How Command Center and Watchdog see it

- Command Center reads `syncFlag` and `syncNote` from `pmw_health_inventory` and shows rows with a flag in a small
  "needs attention" list (needs setup / cancelled on monday / not on monday / monday link broken). This is a small
  follow-up in the command-center project; the field names above are the contract.
- Watchdog: no change. It keeps reading `pmw_health_sites`. New rows start inactive, so they cannot trigger the "30+
  hours stale" alert before they are set up.

## Where the code lives

- `n8n/monday-links.js`: the monday query (board, Live and Cancelled group IDs, Website column), reading monday's
  answer, and following each link's redirects ("Follow each link" node). Any answer counts as loading (even 403 or
  500); only no answer, or a redirect loop, counts as broken.
- `n8n/monday-sync.js`: the comparison only (cleaning domains, matching, deciding each row's flag; "Compare with
  monday" node). Both files are tested with Vitest, and the export test checks n8n runs the same code.
- n8n workflow **PMW Analytics Health — monday Elite sync**: Run now (test) / Every day 5:30 AM → Read monday (HTTP,
  credential "monday API token") → Follow each link → Read inventory → Compare with monday. The first version is a
  **dry run only**: it has no write nodes at all. The write nodes (update rows by `siteId`, insert new rows) are added
  after the dry run is right and the columns exist.
- `n8n/workflows/monday-elite-sync.json` is the importable draft, built from the two files. After import, export it
  again with `npm run n8n:export` so the file matches n8n. No client names, domains or monday item IDs are committed:
  tests use made-up sites.

## Test before it goes live (the "done when")

Seamor imports the draft (n8n › PMW Analytics Health folder › Create workflow › ⋯ › Import from file), leaves it
unpublished, and clicks **Run now (test)**. The "Compare with monday" output shows, and nothing is written:

- the 5 Live clients missing from the inventory as **needs setup**,
- the 5 inventory sites in monday's Cancelled group as **cancelled on monday**,
- the 3 clients whose monday link redirects to the inventory domain as **matched**,
- the one client with an old monday link as **monday link broken** if its monday link still does not load; on 2026-12-06 it redirected to the
  inventory domain, so it matched after redirect (4 redirect matches in all),
- every other Live client as matched.

Then, on Seamor's yes: add the columns, add the write nodes, publish, and tell the command-center session the columns
exist.

## Slack

- One message in #pmw-analytics-health, from the PMW Analytics Health bot, **only when something is new since the
  last run**: a new client (needs setup), a client newly in Cancelled, a site newly missing from monday, or a monday
  link that newly stopped loading. Quiet days post nothing; flags that stay open are not reposted (Command Center
  shows them every day). Text: `syncSlackText` in `n8n/monday-sync.js`.
- The post goes out after both write steps, so it never announces a change that was not saved.
- If the sync itself fails, "Alert: sync failed" posts the error and a link to the run, like the daily monitor does.
  Without it a broken sync would leave the Elite list quietly out of date.

## Questions for Seamor

1. **monday access for n8n.** Answered: use the existing n8n credential "monday API token".
2. **Cancelled clients.** Flag only (this plan), or also switch them to inactive after you confirm each one?
3. **Slack.** Decided 2026-12-07 (Seamor left it to Claude): post only what is new, see "Slack" below.
4. **New clients.** Add them as inactive rows (this plan), or only list them in the report and add them by hand?
