# K-snake X11 browser adapter — 2026-09-09

The shared mouse runtime now includes `ksnake-x11-config` for X11 USB (`a8a4:2255`) and 2.4 GHz receiver (`a8a5:2255`). It uses the vendor configuration collection `ff01:0010`, output report 0 with a 64-byte body, and input report 0. Matching requires one such collection, a 64-byte output declaration, and a 56–64-byte input declaration. The adapter exposes the existing controls for DPI stages, active stage, polling, LOD, and button actions; battery and firmware are optional telemetry. No firmware-version allowlist is imposed.

The later [complete-table extension](ksnake-fixed-table-20261021.md) adds linked table editing at the observed fixed enabled count, preserving all six stored words. It does not add stage-count mutation.

## Source record

The official scripts were downloaded as inert text and inspected without executing the vendor application or opening HID hardware.

| Source | SHA-256 / pinned reference | Use |
| --- | --- | --- |
| [Official main page chunk](https://x1a11.yjx2012.com/_next/static/chunks/app/page-8b304dfc1e30859a.js) | `a89666eef4b6376c9fee27abf3adbc3743efc2c2b34416da7cea80592ffafaf1` | VID/PID, commands, field offsets, UI DPI bounds, button actions |
| [Official lazy configuration chunk](https://x1a11.yjx2012.com/_next/static/chunks/968.d6459d3fc8827d54.js) | `86a515523b02f9d76ad79f5dfde4b2b627188409730a3bae3ae3865dc2a9d410` | USB `[1000]` and 2.4G `[125,250,500,1000]` polling choices |
| [OpenMouse protocol module](https://github.com/OpenMouse-Project/mouse-protocol/blob/afe443cbdd1f85fc629b998a4b06141078b91077/src/ksnake/index.ts) | commit `afe443cbdd1f85fc629b998a4b06141078b91077`; SHA-256 `40fe75025e00c8b5d549ae869abcb1b06afe0e6e79a38e8cfd804d7e766a9f72` | Cross-check of vendor-derived fields |
| [OpenMouse hardware follow-up #67](https://github.com/OpenMouse-Project/mouse-protocol/pull/67) | Retail receiver `a8a5:2255`, firmware `2.1.7` | Reported read status, DPI and polling write/readback, 250 ms flash settle time, sleeping receiver retry motivation |

The local implementation is independent TypeScript; it does not import or execute vendor or upstream driver code. The source snapshots are under `.mouselab-local/ksnake-adapter-20260909/` and `.mouselab-local/official-web-full-20260909/expanded/ksnake/`.

## Implemented wire behavior

Offsets below refer to the WebHID body after the vendor helper removes its initial report-ID byte. Reports are zero padded to 64 bytes.

| Operation | Command/body fields |
| --- | --- |
| GET configuration | `55 0e a5 0b 2f 01 01`; reply: light mode 9, one-based polling code 10, stage count 11, one-based active stage 12, six little-endian DPI values 13–24, scroll/LOD/sensor/debounce/sleep/high-speed 48–53, lighting flags 55 |
| SET configuration | `55 0f ae 0a 2f 01 01`; same named fields, with lighting flags at 54 |
| GET battery | `55 30 a5 0b 2e 01 01`; percentage 8, charging 9 |
| GET firmware | `55 03`; three ASCII digits at 23–25 |
| GET buttons | `55 08 a5 0b 20`; seven four-byte bindings at 8–35 |
| SET buttons | `55 09 a5 22 20`; six four-byte bindings at 8–31, fixed scroll-up/down suffix at 32–39 |

DPI edits accept 200–12000 in steps of 100, matching the vendor slider. All six stored values are retained even when fewer stages are enabled. USB offers 1000 Hz; the receiver offers 125/250/500/1000 Hz. Both paths encode the global one-based polling code, so USB 1000 Hz is wire code 4. The reported rate describes the setting read from the device, not a measurement of USB traffic.

The main settings write begins with a fresh configuration read and preserves every decoded field other than the requested edit. Unknown reply bytes are retained for inspection but are not copied into a SET packet; the vendor writes zero into those SET positions. Button edits preserve untouched raw bindings, including opaque macro references. The left-button slot is fixed, and edits must retain an actual left-click binding among the six physical button slots. If a previously configured map has none, the editor allows restoring Left on an editable slot. Button editing is available only when the seventh GET entry agrees with the vendor's fixed scroll-up suffix; an unsupported button map does not prevent ordinary DPI controls.

The official `getMouseKeys` function decodes exactly seven entries with `slice(8)` and a loop bounded by `<7`. Its `setMouseKeys` function copies exactly six configurable entries and writes a fixed scroll-up/down suffix. After the transport strips the report-ID prefix, that suffix occupies SET bytes 32–39. The source does not define GET bytes 36–39 as an eighth mutable binding. [Upstream #68](https://github.com/OpenMouse-Project/mouse-protocol/pull/68) reports retail button-remapping validation but supplies no contrary tail layout. This implementation follows the demonstrated six-button SET contract.

## Readback and limits

The source does not establish a reliable response-header echo or nonce. Input is restricted to the selected device, report ID, and descriptor length; known asynchronous notifications (`aa fa`, `aa ed`, `13 e2`) and invalid bodies are ignored. Two agreeing valid GET results are required before settings are published. Retries repeat reads only. Raw input headers are retained, without requiring invented zero or echoed headers. This consistency check reduces stale or unrelated replies but cannot establish a correlation property absent from the protocol evidence.

Every actual SET is sent once, waits 250 ms, and is followed by separate agreeing GETs that must match the expected known configuration or button map. A silent or mismatched write fails instead of publishing the requested value. Edits based on stale displayed settings require a refresh. Session ownership, cancellation, disconnect, hung sends, and late OS opens use the shared cleanup contract.

The official source decodes wake/move-light from the low/high nibble at GET byte 55, but encodes wake/move-light into the high/low nibble at SET byte 54. This asymmetry is deliberately preserved. Upstream #67 explicitly reports only symmetric `(0,0)` hardware flags, so non-symmetric physical behavior remains unverified. The fixture covers the source mapping; it is not a hardware capture.

This adapter remains `hardwareVerified: false` locally. No physical mouse was opened or written during this work. Macro creation, stage-count changes, firmware flashing, and Bluetooth access are not implemented.

## Validation

`node --test tests/hid-ksnake.test.mjs` passes 12 tests covering explicit wire fixtures, registry/metadata, USB/receiver choices, all exposed setting writes, button offsets and preservation, last-left-click protection and repair, dropped/stray replies, arbitrary firmware versions, missing optional metadata, stale edits, ignored writes, ownership, cancellation, send failure, and delayed open cleanup. Targeted ESLint and `npm run check:types` pass.
