# Device session host

This document describes how the mouse panel owns device sessions. The code is in
`lib/device-app/session-host.ts` and `lib/device-app/unload-guard.ts`.

## Purpose

Before this change, `components/hardware-session.tsx` owned the `MouseSession`.
When the view unmounted, it cancelled the session. These actions unmounted the view:

- Switching to another tab (device catalog, guide, Cmd+K search).
- Connecting from the catalog.
- Selecting another interface or another device.

A write in flight was then cancelled, and its result was lost.

Now one host owns the session of each selected device. Views only subscribe to it.
A view that unmounts does not change the session.

## What the host does

- It keeps one `MouseSession` for one browser `HidDevice` object.
- It runs one operation at a time. This is a single-flight lock, not a queue.
  An overlapping request is refused. `write()` then returns `null`.
- It accepts a write only in the `ready` phase, after a successful read.
- It keeps the last 20 write records of the device in page memory.
- It never changes what a protocol session sends. Device I/O stays inside the
  session.

## Deferred session factories

`deviceHostFor()` still returns a host synchronously. Its source is either a
synchronous `SessionFactory` or `{ load(device): Promise<SessionFactory> }`.
The browser uses `loadMouseSessionFactory` through `lib/hid-client.ts`; the
legacy `lib/hid.ts` entry retains synchronous factories for tooling.

The host takes the physical-device claim and closes retained handles before
loading. Loading returns a synchronous constructor, not an opened session.
After the await, the host checks its generation and pending release before it
constructs a session. Close, unplug or a newer connection invalidates an old
load's success or failure. A released deferred load creates no session; reclaim
before completion can preserve the intended connection. Loading uses the
single-flight lock but is not a write, so it creates no write unload guard.

The UI passes `{ confirmRead: true }` explicitly to the loader. A pre-existing
host integration omission of this option was exposed during A5 acceptance;
a strict fake factory reproduced the failure, and the production browser
subsequently exercised the actual Rival 5
session against synthetic HID: 22 read reports, no writes, 800 DPI and 1000 Hz.
This checks consent propagation and the loaded path, not physical hardware.

## Phases

| Phase | Meaning |
|---|---|
| `idle` | No session yet. |
| `busy` | A `connect`, `read`, `write` or `close` runs. A write also reports its step (`checking`, `sending`, `verifying`). |
| `ready` | The last read or write succeeded. |
| `needs-read` | The last read or write failed, but the session is still open. Read again before you write. |
| `closed` | No session. The reason is `user`, `failure`, `session-ended`, `unplugged` or `released`. |

## Recovery rule

A protocol session that ends itself dispatches a `disconnect` event before it
rejects. All 58 registered session modules do this. The host uses only this
event to decide that a failure is terminal.

- The session dispatched `disconnect`: the host closes. The write is recorded as
  `uncertain` and `terminal`.
- The session did not dispatch `disconnect`: the host keeps the session and the
  drafts, and goes to `needs-read`.
- Only `DpiOperationConflict` is recorded as `conflict` ("not written"). Other
  conflict classes, for example `PwnageConflict` or Incott `StaleSettings`, can
  occur after a frame was sent. They are recorded as `uncertain`.

A module-load failure occurs before session construction or HID I/O. The host
publishes the existing failed-connect state and releases an unused claim.
The loader drops its rejected application promise, but browsers can retain a
failed ES module fetch: an actual first-fetch 503 case still failed on explicit
retry with zero device I/O. The host does not automatically retry or reload.

`MouseDriverLoadError.code` is `MOUSE_DRIVER_LOAD_FAILED`. The UI offers an
explicit **Reload page** action for it, rather than promising Read again can
clear the browser cache. It warns that reloading clears this page's drafts and
asks the user to record needed changes first. This is not an export-all-drafts
feature. Other recoverable errors keep the existing Read again action.
The final production browser check verified zero I/O on the failed load, then
22 Rival 5 GETs and no writes after the user explicitly reloaded the page.

## Write records

Each write gives one `OperationRecord`. A record is JSON-safe:
`JSON.parse(JSON.stringify(record))` is deep-equal to the record.

- The outcome is `confirmed`, `conflict` or `uncertain`.
- An error is stored as plain data (`ErrorSummary`), not as an error object.
- `settledWhileUnobserved` is true when no visible view observed the host at the
  end of the write. The panel then shows the result when the user returns.

`confirmed` means that the session write method returned without an error. Many
sessions read the value back and compare it, but this was not checked for every
driver. The panel text says "written", not "verified".

## Several devices

- The same `HidDevice` object always gives the same host (`deviceHostFor`).
- Two devices of the same model are two objects. They get two hosts, with
  separate sessions, drafts and results. Selecting one does not cancel the other.
- The panel shows a device switcher when the page has more than one device.
  Devices with the same name get a stable number (`#1`, `#2`).
- Two switcher entries are merged only for the same object or proven interfaces
  of one physical device (see the next section). An object chosen from a restored
  `getDevices()` list always keeps its own entry. The panel never merges by
  VID/PID or by name.

**Limitation:** in a restored list, two objects with the same VID/PID can be two
mice or two interfaces of one mouse. The browser does not tell which. The host
treats them as independent devices, so both can hold a session at the same time.
Connect through the chooser to get the interface grouping.

## Interfaces of one physical device

Two selections must not hold sessions at the same time when they share an
interface. This applies in two cases:

- A grouped wrapper and one of its member interfaces
  (`lib/protocols/hid-feature-group.ts`, `hidDevicesOverlap`).
- Two objects from one `requestDevice()` result (`markSamePhysicalDevice`).
  Do not register a `getDevices()` list. It contains all authorized devices.

The host uses a claim for each physical device:

1. A host takes the claim synchronously when it starts to connect. It does this
   before it notifies any subscriber.
2. A host without the claim waits for the holders to release. The holder lets its
   current operation settle, then closes.
3. A holder never waits for another host. Thus no wait cycle can occur, also when
   a subscriber starts a connect from a notification.
4. If the holder cannot close, the new connect fails with
   `OverlappingInterfaceOpen`. Read again to retry the close.

## Leaving the page

`installWriteUnloadGuard(window)` is installed in the workbench. It registers a
`beforeunload` listener only while at least one host writes. The listener calls
`preventDefault()`. It is removed when the last write settles.

The tests prove that the listener is registered and removed. They do not prove
that a browser shows a dialog. The browser decides that. Internal tabs (catalog,
guide, Cmd+K) do not unload the page, so the guard does not apply to them. A link
that leaves the application (for example `/docs`) unloads the page.

## Subscriber errors

If a subscriber throws, the host reports the error (`reportError` in a browser,
`console.error` in Node). The error does not change the lock, the phase or a
write outcome.

## Tests

| Test file | Evidence | What it proves |
|---|---|---|
| `tests/device-session-host.test.mjs` | Fake sessions | Phases, single-flight lock, recovery rule, records, claims, unload guard. |
| `tests/device-session-loader.test.mjs` | Deferred fake factories and sessions | Single-flight loading, release/reclaim, close/unplug with late fulfilment or rejection, distinct-device loading and overlapping claims. |
| `tests/workbench-device-continuity.test.mjs` | Real components in jsdom, fake sessions | Navigation, catalog connect, two devices, hidden unplug, two concurrent writes. |

These tests do not use a real browser or a real device. They do not prove how
firmware responds. Separate Ego Lite checks used the actual production output
and synthetic HID, including the load-cache recovery above. A5 host/loader/
discovery checks passed 45/45; A2 core and UI checks passed 175/175 and 19/19.
The final DOM checks observed 22 Rival 5 GETs, six Sony GETs and three be quiet
GETs, all without writes. The 740px battery view had no DOM horizontal overflow;
screenshots timed out, so this is not final pixel validation. Final types and
production build passed with 593 stable build inputs. The architecture record
keeps these results separate from wave19's earlier baseline and the completed wave21
ROOT full verification including A5/A2.

Wave20 stopped after the existing native-DPI isolation test exposed an unannotated legacy-field read in the explanatory formatter. Annotation presence is now checked before reading each field; 68 related checks and changed-file lint passed. Earlier browser/build evidence precedes this guard correction; wave21 passed for the final integrated sources; the guard-corrected production build and three-adapter browser DOM replay also passed.
