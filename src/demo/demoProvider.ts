/* Data for the public portfolio demo (`npm run build:demo`). The same sample
 * sites as mock mode, with everything that could look like a real account
 * taken out on the way to the page:
 *   - measurement and GTM IDs become obvious fakes (G-DEMO…, GTM-DEMO…),
 *   - GA4 property IDs and portfolio groups are dropped,
 *   - there is no "every GA4 property" inventory.
 * It never makes a network request. */

import { mockHealthSummary, mockHistory, mockSiteDetails, toSummary } from '../mock/generate';
import type { HealthDataProvider } from '../services/provider';

/** A short stable number for an ID, so the same real-looking ID always gets the same fake. */
function code(id: string, digits: number): string {
  let h = 7;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return String(h % 10 ** digits).padStart(digits, '0');
}

/** Swaps every measurement / GTM ID in a text for a fake that cannot be mistaken for a real one. */
export function maskIds(text: string): string {
  return text
    .replace(/\bGTM-[A-Z0-9]{4,}\b/g, (id) =>
      id.startsWith('GTM-DEMO') ? id : `GTM-DEMO${code(id, 3)}`,
    )
    .replace(/\bG-[A-Z0-9]{6,}\b/g, (id) =>
      id.startsWith('G-DEMO') ? id : `G-DEMO${code(id, 4)}`,
    );
}

/** Deep copy with IDs masked and groups / property IDs removed. */
export function demoSafe<T>(value: T): T {
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return maskIds(v);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v)) {
        if (k === 'group' || k === 'groups') continue;
        out[k] = k === 'ga4PropertyId' ? null : walk(x);
      }
      return out;
    }
    return v;
  };
  return walk(value) as T;
}

export function createDemoProvider({
  latencyMs = 180,
  now = () => new Date(),
} = {}): HealthDataProvider {
  const wait = <T>(v: T): Promise<T> => {
    const safe = demoSafe(v);
    return latencyMs > 0
      ? new Promise((r) => setTimeout(() => r(safe), latencyMs))
      : Promise.resolve(safe);
  };
  const clamp = (days: number) => Math.max(1, Math.min(90, Math.round(days) || 7));
  return {
    kind: 'mock',
    getHealthSummary: () => wait(mockHealthSummary(now())),
    getSites: () => wait(mockSiteDetails(now()).map(toSummary)),
    getSite: (id) => wait(mockSiteDetails(now()).find((s) => s.id === id) ?? null),
    getSiteHistory: (id, days) => wait(mockHistory(id, clamp(days), now())),
    getAllProperties: () =>
      wait({
        generatedAt: now().toISOString(),
        runAt: null,
        months: [],
        logins: [],
        properties: [],
      }),
  };
}
