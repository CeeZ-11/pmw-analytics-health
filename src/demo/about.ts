/* "About this demo" — replaces the data-source / n8n page in the portfolio
 * demo build. Describes what the real tool does in general terms only. */

import { card, pageHead } from '../components/ui';
import { ICONS } from '../lib/dom';
import { href } from '../lib/router';
import type { ViewContext } from '../views/context';

export function renderAbout({ main }: ViewContext): void {
  main.innerHTML = `<div class="view">
    ${pageHead('About this demo', 'A working copy of an internal monitoring dashboard, running on made-up data.')}
    ${card(
      'What the real tool does',
      `<div class="prose">
        <p>An automation visits every website each morning and checks that its analytics and tag-manager tags are on the page, that data is still arriving, and that traffic, events and conversions haven’t dropped compared with the week before.</p>
        <p>This dashboard shows the result: which sites are healthy, which need a look, and why. It never judges health itself; every status comes from the morning check.</p>
      </div>`,
      { icon: ICONS.pulse },
    )}
    ${card(
      'What’s different in this demo',
      `<div class="prose"><ul>
        <li>All sites, domains, tag IDs and numbers are invented. The <code>.example</code> domains can never belong to a real website.</li>
        <li>Nothing is fetched: the sample data is built into the page, and there are no trackers or cookies.</li>
        <li>The look and some labels differ from the internal version.</li>
      </ul>
      <p><a class="btn btn-ghost" href="${href.dashboard()}">${ICONS.back}Back to the sites</a></p></div>`,
      { icon: ICONS.info },
    )}
  </div>`;
}
