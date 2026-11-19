/* PMW Analytics Health — saving one site's result inside the n8n
 * "Check one site" sub-workflow ("Carry forward first-seen dates" and
 * "Return Slack summary" Code nodes). Each site saves its own row, so the
 * daily monitor never holds every site's full result (90 days of history
 * each) in memory at once; it only gets back the small summary the Slack
 * messages need. */

function parsePrevious(previousRow) {
  if (!previousRow || previousRow.isSample || !previousRow.detailJson) return null;
  try {
    return JSON.parse(previousRow.detailJson);
  } catch (e) {
    return null;
  }
}

/** The row to save: today's result, with each issue keeping the date it was first seen. */
function carryForward(row, previousRow) {
  const prev = parsePrevious(previousRow);
  if (!prev || !row.detailJson) return row;
  const seen = {};
  for (const x of prev.issues || []) seen[x.id] = x.detectedAt;
  const d = JSON.parse(row.detailJson);
  d.issues.forEach((x) => {
    if (seen[x.id]) x.detectedAt = seen[x.id];
  });
  return { ...row, detailJson: JSON.stringify(d) };
}

/** What the daily monitor gets back: enough for buildSlackMessages, nothing more.
 *  previousIssueIds is null when the site has no previous result. */
function slackSummary(row, previousRow) {
  const d = JSON.parse(row.detailJson);
  const prev = parsePrevious(previousRow);
  return {
    siteId: row.siteId,
    name: row.name,
    status: row.status,
    slackJson: JSON.stringify({
      domain: d.domain,
      group: d.group,
      groups: d.groups,
      tagChecksOnly: d.tagChecksOnly,
      issues: (d.issues || []).map((x) => ({
        id: x.id,
        severity: x.severity,
        title: x.title,
        detail: x.detail,
      })),
    }),
    previousIssueIds: prev ? (prev.issues || []).map((x) => x.id) : null,
  };
}

/** Turns the summaries back into the (current, previous) rows buildSlackMessages takes. */
function slackInputs(summaries) {
  const ok = summaries.filter((s) => s && s.siteId && s.slackJson);
  return {
    current: ok.map((s) => ({
      siteId: s.siteId,
      name: s.name,
      status: s.status,
      detailJson: s.slackJson,
    })),
    previous: ok
      .filter((s) => Array.isArray(s.previousIssueIds))
      .map((s) => ({
        siteId: s.siteId,
        detailJson: JSON.stringify({ issues: s.previousIssueIds.map((id) => ({ id })) }),
      })),
  };
}

// ---- n8n glue (below this line is replaced in the Code node) ----
if (typeof module !== 'undefined') module.exports = { carryForward, slackSummary, slackInputs };
