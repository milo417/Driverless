# Browser tests

These tests open the real `/mouse` page in headless Chrome and drive it
against a virtual HID mouse. Every scenario checks two things: what the user
sees on the page, and what the virtual device received.

- `mouse-page.test.mjs`: reading, saving, which controls write on click and
  which wait for their Save button (the rule the guide states), failed
  writes, and unplugging or losing the connection during a write.
- `connect-flow.test.mjs`: what a first-time user sees between Connect mouse
  and the settings or the result card: the chooser filters, Show all HID
  devices, the result card and its actions, where keyboard focus lands,
  Chinese text, the no-WebHID notice, and horizontal overflow at 1280 and 390
  pixels wide.

## Run

```sh
npm run test:e2e
```

To run only some tests, give part of their name. It is read as a regular
expression and matched against the test names:

```sh
npm run test:e2e -- unplugging
npm run test:e2e -- "while a write is in flight"
```

- `npm run test:e2e` runs `run.mjs`. It empties `outputs/e2e/`, then runs
  `node --test --test-concurrency=1` on every `tests/e2e/*.test.mjs` file, one
  file at a time. Each argument becomes `--test-name-pattern=<argument>`, and
  with several a test runs if it matches any of them. An argument that starts
  with `--` goes to `node --test` unchanged, for example
  `--test-reporter=spec`.
- A pattern that matches nothing is not an error. The run passes and lists
  only the file names, so check the test count.
- Without the runner: `node --test --test-name-pattern=unplugging
tests/e2e/mouse-page.test.mjs`. The options must come before the file
  names, and `outputs/e2e/` is not emptied.
- Needs Chrome or Chromium. The usual install paths and `PATH` are searched;
  set `CHROME_BIN` to use another one.
- Each test has a 15 second limit, the overflow sweep 30. The setup hook
  builds and starts the production SSR runtime before these scenario deadlines;
  the total duration depends on build speed.
- A failed test saves a screenshot and the page text to
  `outputs/e2e/<test name>.png` and `.txt`. Every run starts by emptying that
  folder, so what is in it comes from the last run. In CI the files are kept
  as a build artifact.
- CI runs the same command in the `e2e` job of `.github/workflows/ci.yml`, on
  ubuntu-24.04 with the runner's Chrome.

## What happens in a run

1. `startAppAndBrowser()`, called once at the top of a test file, adds a
   `before` hook that does steps 2 and 3 and an `after` hook that stops both.
   The `after` hook waits for the `before` hook to finish: when a name pattern
   leaves no test to run in a file, node runs `after` straight away, and a
   Chrome started later would keep the run from ever ending.
2. `startApp()` builds `vite.ssr.config.ts`, then starts the existing
   `server/website.mjs` production runtime behind the existing page proxy.
   Both bind random loopback ports. A fresh private origin token stays between
   those servers; no database or real backend is inherited. This serves the
   same App Router shell, hydration payload and bundled client as a release,
   without development HMR or on-demand module compilation. Catalog browser
   requests are answered by the test (see `catalog` below). A scenario that
   needs support lookup or report submission needs `npm run dev` instead.
3. `startBrowser()` starts headless Chrome through `tests/helpers/chrome.mjs`,
   a small DevTools Protocol helper.
4. `openMousePage()` opens `/mouse` in a new browser context for each test, so
   no storage or permission carries over. It sets the app to English and
   numbers to en-US ("1,000 Hz") whatever the machine's locale, and installs
   the virtual device before the page loads. `connectScyrox()` does that with
   the virtual Scyrox mouse, clicks Connect mouse and waits until the page
   shows "Settings ready".

`openMousePage(t, { ...setup, ... })` also takes:

| Option         | What it does                                                                                               |
| -------------- | ---------------------------------------------------------------------------------------------------------- |
| `deviceScript` | the virtual device, usually `virtualScyroxScript()`                                                        |
| `scripts`      | more scripts to install after it, such as `extraInterfaceScript`                                           |
| `locale`       | `'zh'` for the Chinese page and zh-CN numbers; `'en'` by default                                           |
| `catalog`      | answers every `/api/v1/compatibility` request with this response; build one with `catalogFixture(records)` |
| `viewport`     | `{ width, height }`, for example `{ width: 390, height: 844 }`                                             |
| `ready`        | a page expression to wait for instead of an enabled Connect mouse button                                   |

`connectScyrox()` passes the same options on. Every page also records the
options of each `navigator.hid.requestDevice()` call (`requestDeviceCalls`)
and every network request (`page.requests()`).

Scripts for `scripts`:

- `extraInterfaceScript` adds a second, input-only interface of the same
  device, listed first, as receivers do. No driver accepts it. It is
  `window.DriverlessExtraInterface` in the page.
- `noWebHidScript` takes `navigator.hid` away, as on a phone. Pass
  `deviceScript: null` with it.

The helpers live in `helpers/mouse-page.mjs`.

## Page helpers are JavaScript source

`button()`, `input()` and `section()`, and the constants `status`, `device`,
`activeStage`, `pressedPollingRate`, `requestDeviceCalls` and `mainText`, do
not return elements or values. They
return JavaScript source as a string. A test puts that source into a larger
expression with a template literal and hands it to `page.evaluate()`,
`page.waitFor()` or `page.click()`, which evaluate it inside the page:

```js
input('Stage 2 DPI');                                  // "[...(document?.querySelectorAll('input') ?? [])].find(...)"
await page.evaluate(`${input('Stage 2 DPI')}.value`);  // '800', read in the page
await page.evaluate(`${device}.writes.length`);        // 0
```

`page.evaluate()` sends the result back as JSON, which an element does not
survive: for this page's elements the call fails with "Object reference chain
is too long". Read what you need from the element instead, such as `.value`,
`.textContent` or `.disabled`. `page.waitFor()` turns an element into `true`.

## How the virtual device is injected

`openMousePage()` hands the device script to
`Page.addScriptToEvaluateOnNewDocument`, so it runs before any page script. It
replaces `navigator.hid` with a virtual WebHID API holding one device. When
the page clicks Connect mouse, `requestDevice()` returns that device, and every
report the page sends is answered by the device model.

The script is rendered by `renderScyroxVirtualHook()` from
`scripts/research/build-virtual-hid-hook.mjs`, the same function
`npm run virtual:build` uses. It is built from
`scripts/research/virtual-hid/scyrox-buttons-device.mjs` with the seed in
`research/artifacts/scyrox-virtual-seed-20260909.json`. That model imports no
Driverless code.

Why not `public/research/scyrox-virtual-hid.js`: it is built from the older
`scyrox-device.mjs`, which rejects the button, shortcut and macro reads the
current Scyrox session makes, so connecting stops with "Virtual read range is
not modeled for this sensor." `public/research/scyrox-buttons-virtual-hid.js`
is a copy of the module, not a script that can be injected.

Inside the page, `window.DriverlessVirtualHid` gives the test the device:

| Expression                                      | What it gives                                                           |
| ----------------------------------------------- | ----------------------------------------------------------------------- |
| `device.writes`                                 | every SET frame (opcode 7) received, 16 bytes each                      |
| `device.trace`                                  | every open, close, frame sent, reply and injected fault, in order       |
| `snapshot()`                                    | the device identity and the first 256 bytes of its configuration memory |
| `inject({ kind, opcode, address, afterWrite })` | makes the next matching request misbehave                               |
| `close()`                                       | unplugs the device: fires the WebHID `disconnect` event                 |

The model accepts SET frames only at the addresses it models (the scalar
settings in `scalarAddresses`, the DPI stages, buttons, shortcuts and macros in
`scyrox-buttons-device.mjs`). Any other SET frame, such as the stage count at
address 2, throws "Virtual write range is not modeled." before it is recorded,
so it never shows up in `device.writes` or `device.trace`. To see such a
frame, wrap `device.sendReport`, as the Enabled DPI stages test in
`mouse-page.test.mjs` does.

Fault kinds for `inject()`: `echo-without-store` (acknowledge a SET but keep
the old value), `drop-response`, `bad-checksum`, `truncate-response`,
`wrong-report-id`, `transport-error`, `disconnect-after-write`,
`identity-after-write`, `unrelated-byte-after-write`, and `delay-response`
with `delayMs`.

`virtualScyroxScript(seedChanges, { productName })` changes the seed, for
example `{ vendorId: 0x1209, productId: 0x0001 }` for a device no adapter
knows.

## Add a scenario

Add a test to `mouse-page.test.mjs`. For example, choosing a polling rate:

```js
test('choosing 500 Hz sends one SET frame and shows the rate read back', { timeout: 15000 }, async t => {
  const page = await connectScyrox(t, setup);
  await page.click(button('500 Hz'));
  await page.waitFor(`${device}.writes.length === 1 && ${status} === 'Settings ready'`, 'the write to finish');

  // What the device received.
  assert.deepEqual(await page.evaluate(`${device}.writes`), [[7, 0, 0, 0, 2, 2, 83, 0, 0, 0, 0, 0, 0, 0, 0, 239]]);
  // What the user sees.
  assert.deepEqual(await page.evaluate(pressedPollingRate), ['500 Hz']);
  assert.deepEqual(page.exceptions(), []);
});
```

- Wait with `page.waitFor(condition, description)`. Never sleep for a fixed
  time. While the page is not there yet the condition must return a falsy
  value, so use `?.` on an element that may not exist yet, as in
  `${input('Stage 2 DPI')}?.value === '1200'`. A finder scoped to a section,
  such as `button('Save', section('DPI'))`, returns undefined while that
  section is missing, so it waits the same way. A condition that throws fails
  the wait at once with the page's error, so a typo is not reported as a
  timeout.
- Find things the way a user does: `button(label)`, `input(label)` and
  `section(heading)` match visible text or `aria-label`. `page.click()` is a
  real mouse click and fails if the element is disabled or covered.
- Assert both sides: what the page shows, and what `device.writes`,
  `device.trace` or `snapshot()` say.
- End with `assert.deepEqual(page.exceptions(), [])`, so an uncaught error in
  the page fails the test.
- A new file in `tests/e2e/` runs too. Start it with
  `const setup = startAppAndBrowser();`, as `mouse-page.test.mjs` does, and
  import what it needs from `helpers/mouse-page.mjs`: `connectScyrox()`, the
  page expressions `status`, `device`, `activeStage` and
  `pressedPollingRate`, and the finders.
- Besides `page.evaluate()`, `page.waitFor()`, `page.click()` and
  `page.fill()`, a page has `setViewport({ width, height })`, `overflow()`
  (how many pixels the page is wider than the window, 0 when nothing
  overflows), `screenshot(path)`, `requests()` and `statusHistory()`.

## Screenshots for review

```sh
node tests/e2e/screenshots.mjs /tmp/connect-flow
```

Saves every connect-flow state (first visit, settings, not in the list,
result card, unplugged during a write, the guide's answer on when changes are
written, no WebHID) in Chinese and English, at 1280x800 and 390x844, as
`<locale>-<size>-<state>.png`. Each is a full-page capture taken from the
top of the page: captured while scrolled, fixed elements such as the skip
link would be drawn at their scrolled position. It uses this harness
and the same fixture catalog, prints each file with its horizontal overflow,
and exits with an error when anything overflows. Without a folder it writes
to `outputs/screenshots/`.
