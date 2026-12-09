/** True only in the public portfolio demo (`npm run build:demo`), false in the
 *  real dashboard. Set by vite.config.ts `define`, so code behind
 *  `if (__DEMO__)` / `if (!__DEMO__)` is removed from the other build. */
declare const __DEMO__: boolean;
