# Architecture

Driverless is a browser app. All device I/O happens in the user's browser through WebHID; the servers only serve pages, the device catalog and opt-in reports. This page describes how the code is layered. Support counts are generated in the [README](README.md#支持范围); production setup is in [DEPLOY.md](DEPLOY.md).

## Mouse path: from a USB device to a readback

```text
components/device-panel.tsx      requestDevice(), descriptor snapshot
        │
lib/protocols/registry.ts        MOUSE_DRIVERS: first driver whose matcher accepts the device
        │
<family>-session.ts              MouseSession: connect, read, set*(value, {confirm:true})
        │
<family>-codec.ts                pure byte encoding and decoding, no I/O
        │
WebHID                           sendReport / sendFeatureReport / receiveFeatureReport / inputreport
```

**Choosing a device.** [components/device-panel.tsx](components/device-panel.tsx) asks the browser for a device. Connect mouse passes the filters from [lib/chooser-filters.ts](lib/chooser-filters.ts): every USB product in `ADAPTER_CANDIDATES` plus the descriptor rules of the drivers that match by descriptor (HID++, MCHOSE), so the chooser lists discovery candidates. The session establishes available settings after checking the selected interface and reading the device; Show all HID devices passes no filters. The panel walks the user through three steps, modelled in [lib/connect-flow.ts](lib/connect-flow.ts): choose, recognize, then the settings or, when no driver takes the interface, a result card ([components/panel/device-result.tsx](components/panel/device-result.tsx)) with the USB ID, the catalog status and the next actions. It passes the chooser result through `prepareMouseChooserSelection` (which groups the Glorious and G-Wolves HTM interfaces that must be opened together) and takes a descriptor snapshot with `snapshotDevice` from [lib/hid.ts](lib/hid.ts). The UI reaches the registry only through `lib/hid.ts`, which re-exports `matchRuntimeAdapter` and `createMouseSession`; no component imports a mouse protocol family directly.

**Matching.** [lib/protocols/registry.ts](lib/protocols/registry.ts) holds `MOUSE_DRIVERS`, an ordered list of drivers. Each driver has an id, the adapter ids it serves, a `match` function and a `create` function. `resolveMouseDriver` walks the list and the first match wins, so narrower drivers (KO-ONE before the generic CompX path) come first. Matchers look only at the VID/PID and the HID descriptor; they never open the device or send a report. A match returns a `RuntimeAdapterMatch` with the adapter id, model, connection and `writeMode`.

**USB candidates.** Each family keeps its USB identities in a candidate table (for example [rapoo-candidates.ts](lib/protocols/rapoo-candidates.ts)) that its matcher reads. [lib/protocols/adapter-metadata.ts](lib/protocols/adapter-metadata.ts) collects those tables into `ADAPTER_CANDIDATES`, with each identity's adapter, `writeMode` and feature policy, and the `/support` catalog reads that list ([lib/catalog-view.ts](lib/catalog-view.ts) calls `catalogSupport`), so the catalog and the runtime share one source. A USB identity alone never enables a control; the session still checks the descriptor, protocol replies and internal model identity.

**Sessions and codecs.** Each protocol family has a session that implements `MouseSession` from [lib/protocols/runtime.ts](lib/protocols/runtime.ts), for example [rapoo-session.ts](lib/protocols/rapoo-session.ts) with [rapoo-codec.ts](lib/protocols/rapoo-codec.ts). The session owns the `HIDDevice`: it opens it, serializes commands, correlates replies, enforces timeouts and applies the model and firmware gates. The codec only turns settings into bytes and bytes into settings, which is what the synthetic-device tests exercise. Every session closes through [hid-close.ts](lib/protocols/hid-close.ts), which keeps ownership of a device until a close is confirmed, and sessions that failed to close are retained and finished by [session-cleanup.ts](lib/protocols/session-cleanup.ts) before a new one opens.

## The capability model: `DeviceRuntimeState`

`DeviceRuntimeState` in [lib/protocols/runtime.ts](lib/protocols/runtime.ts) is the contract between drivers and the UI. Apart from the identity fields (`adapterId`, `model`, `protocolVersion`, `hardwareVerified`, `writeMode`) every field is optional, and a session sets one only after the device returned a value the driver can interpret: `dpi`, `dpiStageControls`, `dpiTable`, `pollingRate`, `activeDpiStage`, `liftOffDistance`, `debounce`, `motionSync`, `angleSnapping`, `sleepTimeout`, `settingGroups`, `buttonActions`, `macros`, read-only `telemetry` and so on. Ranges and option lists come from the device or the model table, not from the UI. `featureIssues` records known read failures or implementation limits, so a missing field means "not established", never "the hardware cannot do it".

The UI renders this state generically. [components/mouse-controls/hardware-controls.tsx](components/mouse-controls/hardware-controls.tsx) shows a control when its field is present and makes it editable when `writeMode` is not `read-only`; the components in `components/mouse-controls/` never branch on a brand or adapter id. Adding a device family therefore does not touch the UI.

The `MouseSession` setters (`setDpi`, `setPollingRate`, `setSettingGroup`, `setMacro`, ...) all take an explicit `{confirm:true}` and resolve with the state read back from the device after the write.

## Write and readback flow

[components/hardware-session.tsx](components/hardware-session.tsx) runs one session per selected interface:

1. The device panel mounts it only for an interface a driver matched, and passes that adapter in. It calls `createMouseSession(device)` and `connect()`, and shows the returned state.
2. A user action produces a write request. [control-actions.ts](lib/protocols/control-actions.ts), [dpi-operations.ts](lib/protocols/dpi-operations.ts) and [hardware-commands.ts](lib/protocols/hardware-commands.ts) check it against the current state before anything is dispatched: the value must differ from the current one, fit the range or options the device published, and the session must implement that setter.
3. `run('write', ...)` takes the single operation lock and a generation token, then calls the session setter. Sessions that report progress emit `checking`, `sending` and `verifying` through [write-progress.ts](lib/protocols/write-progress.ts); these are labels only and never confirm a write.
4. The session writes, reads the setting back independently and resolves with the new state, or rejects. Only a resolved readback replaces the state on screen.
5. On any failure (mismatch, timeout, cancellation, unplug, malformed reply) the session is closed and the last values stay on screen marked unconfirmed until the user reads again. There is no automatic retry or rollback. A DPI edit that finds the device changed underneath it is rejected before writing and keeps the session open.

Unsaved edits are kept per granted HID device object in draft stores ([dpi-drafts.ts](lib/protocols/dpi-drafts.ts), [setting-drafts.ts](lib/protocols/setting-drafts.ts), [button-drafts.ts](lib/protocols/button-drafts.ts), [macro-drafts.ts](lib/protocols/macro-drafts.ts)) together with the baseline they were edited against, so an edit survives a reconnect of the same device and is compared with the newly read value before it can be applied.

## VIA keyboard path

Keyboards do not go through the mouse registry. [app/keyboard/page.tsx](app/keyboard/page.tsx) renders [components/keyboard-workbench.tsx](components/keyboard-workbench.tsx), which requests a Raw HID interface (usage page `0xff60`) and uses [lib/protocols/via-session.ts](lib/protocols/via-session.ts). `matchViaDevice` requires the Raw HID interface plus the exact VID/PID of an imported VIA definition; `createVialSession` instead reads the definition from Vial firmware. Bytes are handled by [via-codec.ts](lib/protocols/via-codec.ts), [vial-codec.ts](lib/protocols/vial-codec.ts) and [vial-definition.ts](lib/protocols/vial-definition.ts); [lib/keyboard-layout.ts](lib/keyboard-layout.ts) turns the definition into a drawable layout. A key change is one key at a time and persistent on the keyboard: the session re-reads the key and refuses if it no longer shows the value the user confirmed, writes, and reads it back before the draft is cleared. Keyboard sessions have their own cleanup in [keyboard-session-cleanup.ts](lib/protocols/keyboard-session-cleanup.ts).

For keyboard protocol refactors, record the existing session fixtures twice with `node scripts/io-trace-record.mjs <out-dir> --family via`, then compare with `node scripts/io-trace-diff.mjs <base-dir> <head-dir> --family via`. VIA and Vial share the `via` trace family because both factories live in `via-session.ts`. The default recording and coverage check include this keyboard family alongside the registered mouse families; the mouse registry itself still contains only mouse drivers. The current keyboard fixtures cover actual session I/O and lifecycle behavior; UI tests that render helpers or use stub sessions do not establish device I/O coverage.

## Backend topology

```text
browser ──HTTPS──> Cloudflare Worker (worker/edge.ts)
                     ├─ static client assets
                     ├─ FILES binding ──> private R2 bucket (files, database backups)
                     └─ BACKEND VPC binding ──> cloudflared tunnel ──> VPS
                                                   server/vps.mjs  127.0.0.1:3000
                                                     ├─ /api/*  → server/api.mjs → PostgreSQL
                                                     └─ pages   → server/website.mjs (SSR) 127.0.0.1:3001
```

- **Worker.** [worker/edge.ts](worker/edge.ts), configured by [wrangler.jsonc](wrangler.jsonc), is the only public entry. It serves the built client assets, forwards pages and `/api/*` over the private `BACKEND` VPC service binding with a shared origin secret, bounds request bodies, and accepts authenticated backup uploads into R2 under `/internal/backups/`.
- **VPS.** [server/vps.mjs](server/vps.mjs) listens on `127.0.0.1:3000` in production (`HOST` and `PORT` come from the service environment). It handles the API through [server/api.mjs](server/api.mjs) (support matching in [server/support.mjs](server/support.mjs), the public catalog in [server/compatibility.mjs](server/compatibility.mjs)) and proxies page requests through [server/website-proxy.mjs](server/website-proxy.mjs) to the SSR renderer [server/website.mjs](server/website.mjs).
- **Database.** PostgreSQL is reached only by the API through [server/postgres.mjs](server/postgres.mjs); migrations live in [server/migrations/postgres/](server/migrations/postgres/). They are applied only by [server/migrate.mjs](server/migrate.mjs) (`npm run db:migrate`), in one transaction under an advisory lock, as an explicit deploy step before a release starts. At startup the API only checks that every migration is applied and refuses to serve otherwise.
- **Backups.** A systemd timer ([deployment/mouselab-backup.timer](deployment/mouselab-backup.timer)) runs [scripts/backup-database.mjs](scripts/backup-database.mjs), which takes a `pg_dump` and uploads it to the Worker's backup endpoint, which stores it in R2. Restore drills are described in [docs/backups.md](docs/backups.md).

Reading and writing settings never involves a server. Device data leaves the browser only with the user's explicit consent: the support lookup sends a descriptor summary, a report is previewed in full before it is submitted, and the protocol capture panel ([components/protocol-capture.tsx](components/protocol-capture.tsx)) records vendor-defined reports only and uploads a capture only after the user agrees. Mouse movement and key input are never recorded.

## Product and research boundary

The product is `app/`, `components/`, `lib/`, `server/`, `shared/` and `worker/`. Research lives under [research/](research/): source snapshots, generated coverage, evidence ledgers and protocol extraction facts, plus tooling in [scripts/research/](scripts/research/). Product code never imports from either research directory; tests may read research files as fixtures. The old `scripts/research-core.mjs`, `scripts/research-run.mjs`, `scripts/research-collect.mjs`, `scripts/research-tests.mjs` and `scripts/research-harness.mjs` paths remain compatibility entries for the implementations in `scripts/research/`. The same applies to `scripts/driver-coverage.mjs`, `scripts/driver-inspect.mjs` and `scripts/driver-pipeline.mjs`; their implementations also live in `scripts/research/`. The catalog import commands live there too, with `scripts/import-openmouse-catalog.mjs` and `scripts/import-vendor-catalog.mjs` kept as compatibility entries.

A protocol module counts as product code only when a driver in `registry.ts` (or the VIA session) reaches it. Codecs kept for evidence or offline study, which no registered driver imports, are research code and belong under `research/`, so a file existing is never enough to make a device connectable. Protocol evidence that explains shipped behavior stays in [docs/reverse-engineering/](docs/reverse-engineering/); working notes, handoffs and audit records from earlier rounds are in [research/notes/](research/notes/).

## Where to change what

| Change                                           | Files                                                                                                                                                                                                                                 |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Support a new USB identity of an existing family | the family's `*-candidates.ts`, then `node scripts/product-facts.mjs` and `npm run driver:coverage`                                                                                                                                   |
| Add a protocol family                            | `*-candidates.ts`, `*-codec.ts`, `*-session.ts`, an entry in `registry.ts`, the candidates and feature policy in `adapter-metadata.ts`, the descriptor scope in `scripts/research/driver-coverage.mjs`, tests with a synthetic device |
| Add a new kind of control                        | a field in `DeviceRuntimeState`, a setter in `MouseSession`, a validator in `control-actions.ts` or `hardware-commands.ts`, and one generic component in `components/mouse-controls/`                                                 |
| API or storage                                   | `server/api.mjs`, `server/postgres.mjs`, a new file in `server/migrations/postgres/` (add-only, so the previous release keeps working), then `npm run db:migrate` locally                                                             |
| Edge routing, R2                                 | `worker/edge.ts`, `wrangler.jsonc`                                                                                                                                                                                                    |

## Refactoring rules

- Validate untrusted data at the boundary where it enters the system, then rely on established types and invariants inside. Any public or direct-call boundary still validates its own input.
- Give each invariant one owner: the UI checks input shape and range, the write gate checks capability and setter availability, the session checks fresh device state before a write, and the codec checks whether values can be encoded as bytes.
- Remove unreachable and provably redundant code. A single caller alone does not make an abstraction unnecessary; inline code only when the abstraction adds no useful contract, and preserve contracts callers rely on.
- Before a protocol refactor, capture and compare traces for complete family coverage. Require zero unexplained differences in bytes, report IDs, call order, delays, retry counts and session lifetimes. Add flags, fallbacks or `keepSession` markers only for a concrete caller and document why they need them.
- Preserve MCHOSE `dpiOperations` checks that reject stale session or revision offers before any GET, and preserve the live descriptor validity checks in grouped HID wrappers.
