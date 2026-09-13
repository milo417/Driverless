# VIA keyboard adapter

Driverless implements a small VIA Raw HID adapter for protocol versions 9 through 13. It reads the protocol version, real layer count and every matrix keycode. A single key can be changed after explicit confirmation, a fresh baseline read and a successful readback. The implementation is experimental and has not been tested on physical keyboard hardware.

## Primary sources and version scope

The [QMK Raw HID documentation](https://docs.qmk.fm/features/rawhid) specifies the default usage page `0xff60`, usage `0x0061` and 32-byte reports in both directions. The [official VIA WebHID bridge](https://github.com/the-via/app/blob/352aebd078ece03f3beb05276806aab52065bb47/src/shims/node-hid.ts) sends output reports with report ID zero and receives `inputreport` events. This adapter uses that transport and does not issue Feature Report requests.

The protocol constants and four implemented handlers were checked in each of these QMK revisions:

| VIA protocol | QMK revision | Header | Handler |
| --- | --- | --- | --- |
| 9 | `000eb14d789f84afc7dbd33955dbfb6481792f0b` (0.10.0) | [via.h](https://github.com/qmk/qmk_firmware/blob/000eb14d789f84afc7dbd33955dbfb6481792f0b/quantum/via.h) | [via.c](https://github.com/qmk/qmk_firmware/blob/000eb14d789f84afc7dbd33955dbfb6481792f0b/quantum/via.c) |
| 10 | `133fe1c013d712522fc8ae159567629ef7760ed6` (0.18.17) | [via.h](https://github.com/qmk/qmk_firmware/blob/133fe1c013d712522fc8ae159567629ef7760ed6/quantum/via.h) | [via.c](https://github.com/qmk/qmk_firmware/blob/133fe1c013d712522fc8ae159567629ef7760ed6/quantum/via.c) |
| 11 | `bc6f8dc8b0822e5e03893eacffa42a7badb4c2fa` | [via.h](https://github.com/qmk/qmk_firmware/blob/bc6f8dc8b0822e5e03893eacffa42a7badb4c2fa/quantum/via.h) | [via.c](https://github.com/qmk/qmk_firmware/blob/bc6f8dc8b0822e5e03893eacffa42a7badb4c2fa/quantum/via.c) |
| 12 | `1becbaefbea5cb48cda9d4ec7f0802c4052de893` (0.28.10) | [via.h](https://github.com/qmk/qmk_firmware/blob/1becbaefbea5cb48cda9d4ec7f0802c4052de893/quantum/via.h) | [via.c](https://github.com/qmk/qmk_firmware/blob/1becbaefbea5cb48cda9d4ec7f0802c4052de893/quantum/via.c) |
| 13 | `08c662f286ddfd12a985f57b584b02eca5af0ae6` | [via.h](https://github.com/qmk/qmk_firmware/blob/08c662f286ddfd12a985f57b584b02eca5af0ae6/quantum/via.h) | [via.c](https://github.com/qmk/qmk_firmware/blob/08c662f286ddfd12a985f57b584b02eca5af0ae6/quantum/via.c) |

The current QMK header declares protocol 13. The selected basic command layouts are unchanged across the five reviewed versions. A different version is rejected during the handshake. The [official VIA keyboard API](https://github.com/the-via/app/blob/352aebd078ece03f3beb05276806aab52065bb47/src/utils/keyboard-api.ts) independently confirms the keycode and layer-count fields.

The TypeScript codec and session are written independently from these protocol facts. No QMK or VIA application implementation is copied into the project.

## Transport and command fields

Each WebHID output payload contains exactly 32 bytes. Report ID zero is passed separately to `sendReport`. All unused payload bytes are zero. Replies arrive through the matching Raw HID input report.

| Operation | Payload bytes | Reply bytes |
| --- | --- | --- |
| Protocol version | `[0]=01` | Version is big-endian `[1..2]` |
| Layer count | `[0]=11` | Count at `[1]` |
| Read keycode | `[0]=04`, `[1]=layer`, `[2]=row`, `[3]=column` | Big-endian keycode at `[4..5]` |
| Set keycode | `[0]=05`, coordinates at `[1..3]`, big-endian keycode at `[4..5]` | Request fields echoed, then a separate read verifies the value |

The adapter checks reply length, command and echoed key coordinates. `0xff` is the unhandled-command reply. It serializes transfers because VIA has no request sequence number. A timeout terminates the session so a delayed reply cannot be reused by a later operation. Unrelated input reports are discarded.

Keymap reads inspect stored configuration. They do not request the switch-matrix state, record keypresses or execute macros. Reset, bootloader, firmware, lighting, encoder and macro commands are outside this adapter's API.

## Definitions and matching

The [VIA definition specification](https://www.caniusevia.com/docs/specification/) supplies the keyboard name, USB IDs, matrix dimensions and layout. `parseViaDefinition` validates a minimal subset and returns a new object:

```ts
{
  name: string,
  vendorId: number,
  productId: number,
  matrix: { rows: number, cols: number }
}
```

USB IDs may be unsigned 16-bit integers or `0x` hexadecimal strings in an imported definition. The current editor accepts a static name, rows and columns from 1 to 32, at most 256 matrix positions and a device-reported layer count from 1 to 16. Dynamic names and custom definition commands are not evaluated. Physical KLE layout parsing belongs to the UI layer and must preserve the actual matrix coordinates.

The chosen device must match the definition's VID and PID and expose exactly one matching `ff60/0061` Raw HID collection with a 32-byte input report and 32-byte output report. A matching USB ID alone does not authorize a session. An already-open device cannot be borrowed from another session.

## Session interface

```ts
const definition = parseViaDefinition(importedJson);
const session = createViaSession(device, definition, { confirmRead: true });
const state = await session.connect();

const updated = await session.setKeycode(0, 0, 0, 0x0029, {
  confirm: true,
  expectedKeycode: state.keymap[0][0][0],
});

await session.disconnect();
```

The session exposes `connect()`, `read()`, `setKeycode()`, `cancel()` and `disconnect()`. `statechange` carries a complete state copy; `disconnect` carries the terminal error. State includes the real protocol version, layer count, `keymap[layer][row][column]`, `hardwareVerified: false` and `writeMode: 'experimental-persistent'`.

Changing a key may persist in the keyboard's onboard configuration. QMK's [dynamic keymap implementation](https://github.com/qmk/qmk_firmware/blob/08c662f286ddfd12a985f57b584b02eca5af0ae6/quantum/dynamic_keymap.c) backs these updates with nonvolatile storage. The confirmation must describe that effect. Readback verifies what the firmware currently returns; power-cycle persistence has not been tested. Cancellation after a write was submitted cannot undo an already-saved keycode.

Before writing, the session reads the selected key again and compares it with `expectedKeycode`. A changed baseline requires a new read and confirmation. It then sends at most one key edit and performs a separate readback. The rest of the keymap remains untouched. Reads are sequential snapshots, so another configuration tool can change other positions between queries; the full keymap is not an atomic firmware snapshot.

## Verification

`node --test tests/hid-via.test.mjs` covers ten focused behaviors: definition and collection matching, exact report fields, every reviewed protocol, single-key confirmation and readback, stale confirmation and failed persistence checks, unknown commands and versions, cancellation and disconnection, finite response timeout, delayed-open ownership cleanup and refusal to read through somebody else's open session.

These tests use synthetic HID devices. They establish implementation behavior and do not establish physical keyboard compatibility. Real validation should start with a known VIA keyboard, its official matching definition and a spare key mapping that can be restored after readback.
