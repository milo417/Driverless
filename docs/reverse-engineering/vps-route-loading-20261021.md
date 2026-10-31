# VPS route loading audit — 2026-10-21

Actual production VPS build served on an isolated loopback server with temporary in-memory SQLite. Ego task space 6 used page-scoped cache disabling and an injected synthetic HID API (empty getDevices; requestDevice refuses). The task space has been finished and the server stopped. No real hardware I/O or deployment.

## Change

VPS entry previously eagerly imported all three workspaces and documentation. React lazy/Suspense now loads only the selected documentation, keyboard, or mouse workspace. Landing remains eager. A small localized fallback reports loading, and a boundary offers whole-page reload after a rejected chunk; entry-script download failures remain outside React's reach. Paths, initialTab, initialDemo and 200-character query cap are unchanged.

Documentation slugs moved into a small shared module and are re-exported at the old path. Common browser HID types/helpers moved byte-for-byte into hid-browser.ts, re-exported by hid.ts for compatibility. Keyboard now imports the browser helpers directly, so its import no longer initializes the mouse registry and all mouse drivers. Its existing test's synthetic boundary recognizes both old/new helper entry paths.

## Browser measurements

Uncompressed downloaded JavaScript body bytes from PerformanceResourceTiming (same loopback server, per-page caching disabled):

| Route | Before | After | Reduction |
|---|---:|---:|---:|
| Home | 1,917,365 | 244,393 | 87.25% |
| Docs | 1,917,365 | 326,425 | 82.98% |
| Keyboard | 1,917,365 | 337,776 | 82.38% |

The mouse workbench remains 1,783,212 bytes. This is a byte/dependency improvement, not a production timing, LCP, or Lighthouse claim. Files before/after-*.json retain the actual resource entries. Intermediate split still pulled the mouse registry into keyboard (1,125,261-byte hid chunk); final direct helper import removes it.

## Behavior and checks

Actual routes visited: home, docs, catalog with query=Prime, mouse and keyboard demo=1, admin, invalid docs fallback, privacy with trailing slash. Mock HID remained installed. The catalog input retained Prime; both demos and admin authentication field rendered. A blocked documentation JS chunk displayed the localized error; removing the block and clicking Reload loaded the privacy chapter. routes.json records rendered headings and bytes; its broad demo-text field is not used to prove demo state on non-demo routes.

VPS build, TypeScript pass. Targeted ESLint: zero errors, one existing keyboard effect-cleanup warning. 24 adjacent HID/UI/VPS tests, 54 keyboard tests and 167 HID public-export/registry/catalog tests pass. Independent review found no blocking loading regression: all eight original optimization files and the built JavaScript graph were fixed by hash. Static route dependency closures match browser byte totals; three independent React/SSR cases pass. The parent checked 21 artifact hashes and reproduced the graph and all three cases. These cover fallback language changes, rejected lazy imports/reload action, SSR and old HID-export identity.

Primary API references: https://react.dev/reference/react/lazy and https://react.dev/reference/react/Suspense .

## Subsequent explicit routing fix

A separate follow-up adds an explicit 404 page and safely decoded known page routes. The original optimization snapshot preserved the old URL behavior; its review did not endorse the old unknown-document fallback. With this follow-up the current build's static JavaScript closures are home245,398B, docs327,425B, keyboard338,778B and mouse1,784,217B. These later totals are build dependency-graph sums, not a second browser timing measurement. The first three still exclude mouse drivers. See [full measured evidence](../../research/artifacts/vps-route-loading-20261021.json).
