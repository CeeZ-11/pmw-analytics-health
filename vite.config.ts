import { defineConfig } from 'vitest/config';
import { loadEnv, type Plugin } from 'vite';

/** Adds a Content-Security-Policy to the production build: scripts only from
 *  this site, network requests only to this site and the configured n8n
 *  origin, no plugins/frames/forms. Limits what an injected script could do
 *  (e.g. read the saved access key and send it elsewhere). Build-only — Vite's
 *  dev server needs inline scripts and websockets for hot reload. */
function contentSecurityPolicy(apiBaseUrl: string): Plugin {
  let apiOrigin = '';
  try {
    apiOrigin = apiBaseUrl ? new URL(apiBaseUrl).origin : '';
  } catch {
    apiOrigin = '';
  }
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    `connect-src 'self'${apiOrigin ? ` ${apiOrigin}` : ''}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
  ].join('; ');
  return {
    name: 'pmw-csp',
    apply: 'build',
    transformIndexHtml: (html) =>
      html.replace(
        '<meta charset="utf-8" />',
        `<meta charset="utf-8" />\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />\n    <meta name="referrer" content="no-referrer" />`,
      ),
  };
}

/** The portfolio demo's page: neutral name and icon, its own entry (adds the
 *  demo theme), and the n8n page relabelled. Fails the build if index.html
 *  changed so that a swap no longer applies, instead of shipping half of it. */
function demoPage(): Plugin {
  const swaps: Array<[string | RegExp, string]> = [
    [/<title>[^<]*<\/title>/, '<title>Tagwatch · demo</title>'],
    [
      /<link\s+rel="icon"[^>]*\/>/,
      `<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Ccircle cx='16' cy='16' r='15' fill='%23ff8a3d'/%3E%3Cpath d='M8 17l5 5 11-12' fill='none' stroke='%230f0f10' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E" />`,
    ],
    [
      '<span class="brand-mark">PMW</span>Analytics Health',
      '<span class="brand-mark">TW</span>Tagwatch<span class="brand-demo">demo</span>',
    ],
    ['title="Data source &amp; n8n integration"', 'title="About this demo"'],
    ['aria-label="Data source and n8n integration"', 'aria-label="About this demo"'],
    ['src="/src/main.ts"', 'src="/src/demo/entry.ts"'],
  ];
  return {
    name: 'demo-page',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        for (const [from, to] of swaps) {
          const next = html.replace(from, to);
          if (next === html)
            throw new Error(`demo build: index.html no longer contains ${String(from)}`);
          html = next;
        }
        return html;
      },
    },
  };
}

// `base: './'` makes every built asset URL relative, so the same build works
// at a GitHub Pages project path (https://<org>.github.io/pmw-analytics-health/),
// a custom domain root, or a local `vite preview` — no rebuild per host.
// Routing is hash-based (#/sites/:id), so Pages never has to resolve a deep
// link on the server and no 404.html redirect hack is needed.
//
// `vite build --mode demo` (npm run build:demo) makes the public portfolio demo
// in dist-demo/: sample data only (__DEMO__ removes the API provider and the
// access-key form), no VITE_* values compiled in, no source maps (they would
// carry the source comments), and a CSP that allows no outside requests.
export default defineConfig(({ mode }) => {
  const demo = mode === 'demo';
  const env = demo ? {} : { ...loadEnv(mode, process.cwd(), 'VITE_'), ...process.env };
  return {
    base: './',
    define: { __DEMO__: JSON.stringify(demo) },
    // In the demo no env variable can reach the bundle (an n8n URL in .env would otherwise be inlined).
    ...(demo ? { envPrefix: 'DEMO_BUILD_NO_ENV_' } : {}),
    plugins: [
      ...(demo ? [demoPage()] : []),
      contentSecurityPolicy((env as Record<string, string | undefined>).VITE_API_BASE_URL || ''),
    ],
    build: {
      outDir: demo ? 'dist-demo' : 'dist',
      sourcemap: !demo,
      // The demo is one script: no preload helper (it would fetch the page's own files).
      ...(demo ? { modulePreload: { polyfill: false } } : {}),
    },
    test: {
      environment: 'jsdom',
      include: ['test/**/*.test.ts'],
    },
  };
});
