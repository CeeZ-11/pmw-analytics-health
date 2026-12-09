import './styles/app.css';
import { analyticsHealth } from './services/analyticsHealth';
import { $, $$, ICONS } from './lib/dom';
import { parseHash, type Route } from './lib/router';
import { hideTip } from './lib/chart';
import { renderDashboard } from './views/dashboard';
import { renderSiteDetail } from './views/siteDetail';
import { renderIntegration } from './views/integration';
import { renderPageViews } from './views/pageViews';
import { renderAllSites } from './views/allSites';
import { notFound } from './components/ui';
import { setAccessKey } from './services/accessKey';
import { renderAbout } from './demo/about';
import { pageTitle } from './brand';

/** Each render gets a token; a slow response for a page the user already
 *  left is dropped instead of overwriting the page they're on now. */
let navToken = 0;

function renderChrome(route: Route) {
  const rail = {
    dashboard: ICONS.dashboard,
    'page-views': ICONS.chart,
    integration: ICONS.plug,
  } as const;
  const section =
    route.name === 'integration'
      ? 'integration'
      : route.name === 'page-views' || route.name === 'all-sites'
        ? 'page-views'
        : 'dashboard';
  $$<HTMLAnchorElement>('.rail-btn[data-nav]').forEach((a) => {
    const key = a.dataset.nav as keyof typeof rail;
    if (!a.innerHTML) a.innerHTML = rail[key];
    const active = key === section;
    a.classList.toggle('is-active', active);
    if (active) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  const pill = $('#source-pill');
  if (pill && !pill.innerHTML) {
    pill.innerHTML = __DEMO__
      ? '<span class="pill demo-badge" title="A portfolio demo: every site, ID and number is made up">Demo · sample data</span>'
      : analyticsHealth.source === 'mock'
        ? '<span class="pill warn" title="Bundled sample data — not real monitoring results">Sample data</span>'
        : '<span class="pill good" title="Results from the n8n monitoring automation">Live · n8n</span>';
  }
}

async function route() {
  const token = ++navToken;
  const r = parseHash(location.hash);
  const main = $('#main')!;
  hideTip();
  renderChrome(r);
  const ctx = { main, isCurrent: () => token === navToken };
  switch (r.name) {
    case 'dashboard':
      document.title = pageTitle();
      return renderDashboard(ctx, r.params);
    case 'site':
      return renderSiteDetail(ctx, r.id, r.params);
    case 'page-views':
      document.title = pageTitle('Monthly page views');
      return renderPageViews(ctx, r.params);
    case 'all-sites':
      // The demo has no "every GA4 property" inventory: show the monitored sites' page views instead.
      if (__DEMO__) {
        document.title = pageTitle('Monthly page views');
        return renderPageViews(ctx, r.params);
      }
      document.title = 'All PMW sites · PMW Analytics Health';
      return renderAllSites(ctx);
    case 'integration':
      if (__DEMO__) {
        document.title = pageTitle('About this demo');
        return renderAbout(ctx);
      }
      document.title = 'Data source · PMW Analytics Health';
      return renderIntegration(ctx);
    default:
      main.innerHTML = notFound('That page doesn’t exist.');
  }
}

// The access-key form (components/ui.ts accessForm) can appear on any page. Not in the demo: it has no API.
if (!__DEMO__)
  document.addEventListener('submit', (e) => {
    const form = e.target as HTMLFormElement;
    if (form.id !== 'access-form') return;
    e.preventDefault();
    const value = ($<HTMLInputElement>('#access-key', form)?.value || '').trim();
    if (!value) return;
    setAccessKey(value);
    location.reload();
  });

let lastPath = '';
window.addEventListener('hashchange', () => {
  // Only scroll to top when the page itself changes, not a filter.
  const path = location.hash.split('?')[0] ?? '';
  if (path !== lastPath) window.scrollTo(0, 0);
  lastPath = path;
  void route();
});
lastPath = location.hash.split('?')[0] ?? '';
void route();
