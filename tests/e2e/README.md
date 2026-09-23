# Browser tests

These tests open the real `/mouse` page in Chrome and drive it against a
virtual Scyrox mouse. Each test checks what the page shows and what the
virtual device received and stored.

## Run

```sh
npm run test:e2e
```

You need Google Chrome installed. Playwright (`playwright-core`) drives it and
never downloads a browser. To use another Chrome or Chromium, set `CHROME_BIN`
to its executable.

`tests/e2e/run.mjs` does the whole run, in about 17 s:

1. Builds the website the way a release does (`vite build --config vite.ssr.config.ts`
   into `dist-website/`, about 3 s).
2. Starts the production page renderer, `server/website.mjs`, on a free
   loopback port. It serves `app/mouse/page.tsx` without a database or API:
   the device tab only calls the API when the user asks for a lookup or sends
   a report. The renderer only answers requests carrying the
   `x-mouselab-origin-token` header, which the Cloudflare Worker adds in
   production; the runner makes a random token and the tests send it.
3. Runs every `tests/e2e/*.test.mjs` file with `node --test`, one file at a
   time, then stops the server. If the tests have not finished after 120 s,
   it stops them and fails.

```sh
npm run test:e2e -- tests/e2e/unplug.test.mjs      # one file
npm run test:e2e -- --test-name-pattern=unplugging # matching tests
npm run test:e2e -- --test-concurrency=4           # files in parallel
```

A failed test saves a full-page screenshot to `outputs/e2e/`. In CI the
`Browser tests` job keeps that folder as an artifact. Running a test file
directly with `node --test` fails on purpose: there is no server.

## How the virtual device is injected

`scyroxHook()` in `helpers.mjs` returns a script that Playwright runs before
any page script (`context.addInitScript`). The script:

- contains the device model `public/research/scyrox-buttons-virtual-hid.js`
  (a copy of `scripts/research/virtual-hid/scyrox-buttons-device.mjs`), which
  imports no Driverless code;
- starts it with the memory in `research/artifacts/scyrox-virtual-seed-20260909.json`;
- replaces `navigator.hid` with a stand-in whose `requestDevice` returns this
  one device, so "Connect mouse" selects it without a chooser;
- exposes the device as `window.DriverlessVirtualHid`.

`renderScyroxVirtualHook` from `scripts/research/build-virtual-hid-hook.mjs`
does the wrapping; it also builds the checked-in
`public/research/scyrox-virtual-hid.js`. That older hook is not used: its
model covers fewer memory ranges than the Scyrox session now reads, so
connecting fails with "Virtual read range is not modeled".
`scyroxHook({ vendorId, productId })` gives the same model other USB IDs.

In a test:

| Call | Effect |
| --- | --- |
| `readVirtualDevice(page)` | `writes` (every SET frame received), `config` (first 256 bytes of memory), `trace` (every open, report and close), `opens`, `connected` |
| `page.evaluate(() => window.DriverlessVirtualHid.inject({ kind, opcode }))` | Arms a fault for the next matching frame, such as `echo-without-store` (acknowledge a SET without storing it) or `disconnect-after-write`. The full list is `faultNames` in the device model. |
| `page.evaluate(() => window.DriverlessVirtualHid.close())` | Unplugs the device. |

Expected values come from `research/artifacts/vendor-virtual-hid-scyrox-20260909.json`
(`officialScyrox` in the helpers): what the official Scyrox web app showed
and sent when it ran against the same virtual device, not what Driverless
code computes.

## Add a scenario

Add `tests/e2e/<name>.test.mjs`; the runner picks it up.

```js
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openMousePage, readVirtualDevice, scyroxHook, waitForStatus } from './helpers.mjs';

test('what the user does and sees', { timeout: 15_000 }, async t => {
  const { page, pageErrors } = await openMousePage(t, scyroxHook());
  await page.getByRole('button', { name: 'Connect mouse' }).click();
  await waitForStatus(page, 'Settings ready');

  // Act on the page, then check the page and the device.
  assert.deepEqual((await readVirtualDevice(page)).writes, []);
  assert.deepEqual(pageErrors, []);
});
```

`openMousePage` starts a Chrome for the test and closes it when the test
ends. It returns once React has hydrated the page (the page switches from
the server's Chinese to the browser's English), so the first click is not
lost. Keep the suite deterministic:

- Never wait for a fixed time. Wait for a condition: `locator.waitFor()`,
  `waitForText`, `waitForStatus`, `waitForStatusHistory`.
- After an action, wait for the text you expect rather than reading it once:
  the page renders some values a moment after the status changes.
- To check the steps an action goes through, call `recordStatusHistory(page)`
  before it and `waitForStatusHistory(page, [...])` after it. A step that
  React replaces before rendering never reaches the page, so only assert
  steps that last at least one device reply.
- The page runs in English (`en-US`); match English text.
- Requests to other origins are blocked, so the tests stay offline. (The
  page links its favicon at `https://driverless.click`.)
- A test takes 1 to 4 s. Keep `{ timeout: 15_000 }`.
