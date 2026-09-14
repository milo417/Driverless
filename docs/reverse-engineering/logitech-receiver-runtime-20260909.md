# Logitech receiver and USB routing — 2026-09-09

The HID++ runtime now reaches source-listed Logitech receiver pairing slots and known PRO mouse USB endpoints. Previously, discovery excluded the entire `c5xx` receiver range and `c0a8`, and every command targeted `ff`. The new path selects a slot that actually advertises an implemented DPI feature, reads the selected mouse identity/name, and exposes the existing DPI controls plus legacy or extended polling rates. It does not identify the paired mouse from the receiver's USB PID.

## Source refresh

The current public repository heads were fetched again on 2026-09-09:

- OpenMouse protocol: `afe443cbdd1f85fc629b998a4b06141078b91077`.
- Solaar: `e7304c4c451cc9bb4f206a914844525e67856a28`.
- libratbag: `b8d4d3ca1f4d6b23c664ffee2888b8eb669bee21`.
- Logitech public HID++ documentation: `f9107a4e3190d798f9be8c5d596f255f5e5741d2`.

Exact URLs and file hashes are recorded in `.mouselab-local/logitech-runtime-20260909/manifest.json`. The [current OpenMouse driver](https://github.com/OpenMouse-Project/mouse-protocol/blob/afe443cbdd1f85fc629b998a4b06141078b91077/src/drivers/logitech/hidpp.ts) provides the practical slot discovery and host-control path. [Solaar's receiver table](https://github.com/pwr-Solaar/Solaar/blob/e7304c4c451cc9bb4f206a914844525e67856a28/lib/logitech_receiver/base_usb.py) distinguishes LIGHTSPEED, POWERPLAY and Bolt transports. [The Logitech Root specification](https://github.com/Logitech/cpg-docs/blob/f9107a4e3190d798f9be8c5d596f255f5e5741d2/hidpp20/features/0x0000-IRoot.rst) defines feature discovery; the runtime continues to verify an echoed ping mark before negotiating features.

Existing official G HUB `2026.5.939708` artifacts were inspected as data. The plaintext `core/data/receivers/receivers_0001.json`, SHA-256 `268ff0af92c98b238766f1634c87ba76d34be1b5ba4c70eecce9c22734890e84`, names `c539` as LIGHTSPEED MOUSE, `c53a` as POWERPLAY, `c53f` as G304/G305, and `c547` as LIGHTSPEED MOUSE with keyboard/combo derivatives. That last distinction explains why the runtime must inspect the paired slot instead of assuming a mouse. The previously decoded device records provide newer PRO identities; their source hashes remain in `research/artifacts/ghub-round4-resource-decode-20260909.json`.

## Scope

| USB IDs (`046d:`) | Candidate |
| --- | --- |
| `c539`, `c547`, `c54d` | LIGHTSPEED receiver |
| `c53a` | POWERPLAY receiver |
| `c53f`, `c543` | G304/G305 receiver |
| `c548` | Bolt receiver |
| `c088` | PRO Wireless USB |
| `c094` | PRO X SUPERLIGHT USB |
| `c09b` | PRO X SUPERLIGHT 2 USB |
| `c09f` | PRO X SUPERLIGHT 2c USB |
| `c0a0` | PRO X SUPERLIGHT 2 DEX USB |
| `c0a8` | PRO X 2 SUPERSTRIKE USB |

`c543` is explicitly identified in [OpenMouse's Logitech checklist](https://github.com/OpenMouse-Project/mouse-protocol/blob/afe443cbdd1f85fc629b998a4b06141078b91077/docs/logitech-testing.md). These USB candidates still require the existing bounded `ff00:0002` descriptor with 19-byte report-`11` input/output bodies. Explicit Bluetooth collections remain outside this implementation.

Official G HUB records identify, among others, wireless transport IDs `4074` (G304/G305), `4079` (PRO Wireless), `4093` (PRO X SUPERLIGHT), `407f` (G502 LIGHTSPEED), `4086` (G703 HERO), `4087` (G903 HERO), `40a9` (SUPERLIGHT 2), `40b7` (SUPERLIGHT 2c), and `40b8` (SUPERLIGHT 2 DEX). These names help identify a reply; they do not imply that every feature is implemented or verified on each model.

## Runtime behavior

The receiver path probes slots 1–6 serially. A HID++ 1.x error, absent slot, keyboard or admin endpoint does not become the selected mouse. The known USB path tries `ff`, then slot 1 when necessary. This follows the upstream report of a SUPERLIGHT USB admin endpoint answering at `ff` without a sensor while its mouse answers at slot 1. Other uncatalogued endpoints retain the existing `ff`-only discovery behavior.

Every reply is correlated with the selected HID device, report ID/length, target slot, feature index and software/function address. Read-only discovery may proceed after a completed probe times out or receives a protocol rejection; OS send failures and sends that do not settle still terminate the session. No write is retried automatically.

Feature `0003` supplies unit/transport identity and feature `0005` supplies the fixed device name when available. Identity is checked again during refresh and immediately before edits. A changed paired identity requires reconnection. The common `settingsTarget` includes slot, identity, configuration mode and active profile so controls discard drafts when the target changes. USB transport identity distinguishes a cable pass-through slot from a wireless receiver connection.

The current controls remain feature driven:

- `2201`: current DPI using the mouse's declared range/list.
- `2202`: existing extended X/Y DPI and LOD implementation, preserving the complete supported parameter group.
- `8060`: legacy polling, using the advertised millisecond bitmap.
- `8061`: extended polling, using the advertised big-endian bitmap and rate indices for 125/250/500/1000/2000/4000/8000 Hz. GET uses function 1 for options and function 2 for the current value; SET uses function 3. Unsupported options are not offered.
- `8100`: onboard/software mode and active profile reads, plus explicit mode selection. No profile memory sector is read, erased or written by this change.

The extended rate and mode encodings agree with [Solaar's setting definitions](https://github.com/pwr-Solaar/Solaar/blob/e7304c4c451cc9bb4f206a914844525e67856a28/lib/logitech_receiver/settings_templates.py). After each setting write, separate GETs must match the requested result.

For a mouse addressed through a pairing slot, OpenMouse switches `8100` to software mode before a live DPI/rate edit when the feature is present. This runtime follows that behavior and independently verifies the mode before continuing. The configuration-source control explains the transition and lets the user return to saved onboard mode. An actual `ff` direct endpoint retains its existing mode. The switch preserves stored profile contents but changes which configuration the mouse is running. It is not silently undone when the tab disconnects; the user can select onboard mode to restore it.

All new routes publish `experimental-volatile`. No power-cycle persistence is claimed for cable or receiver live writes. No USB interface was opened, physical mouse used, or vendor program executed during implementation. Source evidence and synthetic tests are distinct from local hardware verification (`hardwareVerified: false`).

## Validation

`node --test tests/hid-runtime.test.mjs` passes 68 tests: all 61 earlier cases plus receiver identity/rate fixtures, all listed receiver transports, keyboard-before-mouse routing, host-mode/readback behavior, USB admin fallback, cross-slot reports and absent slots, changed identities/ignored writes, and hung-probe cleanup. Targeted ESLint passes. The final whole-project TypeScript check passes.
