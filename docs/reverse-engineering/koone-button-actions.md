# KO-ONE fixed actions, keyboard bindings and DPI Lock

The 2026-09-09 extension adds KO-ONE's own main mouse menu to the existing wired session. It exposes 26 fixed actions, a keyboard binding setter and the parameterized DPI Lock added later on the same day. The earlier physically verified `setButtonMapping` method is unchanged. These additional encodings have official source and simulated transport verification; they have not been exercised on physical hardware.

The implementation remains restricted to USB `373e:006a`, target 2, firmware payload `01 07 01 0e 00 6a`, profile 1, the existing validated DPI table, and physical buttons 1–5. The `373e:006b` receiver retains its previous capabilities. There is no sixth physical DPI button or receiver button extension.

## Evidence chain

The captured official files are:

| File | SHA-256 |
| --- | --- |
| [UI index-473cc18d.js](https://panel.crdrako.com/static/js/index-473cc18d.js) | `f635560f42de8e3cd44f671cab6e61b06e51288fde4138f6a41d9740870fb831` |
| [SDK index-fc0939af.js](https://panel.crdrako.com/static/js/index-fc0939af.js) | `0a01ddd146dcdbaad9cc4aa1dbe1b4f73487a306108500e6c91d8b2103c2db0f` |

The [source artifact](../../research/artifacts/koone-button-actions-source-20260909.json) records full file hashes, exact UTF-8 byte and JavaScript string spans, excerpt hashes, all 26 encoded 64-byte SET frames, and the keyboard capture witnesses. Isolated execution evaluates the selected enum expressions and the actual `Ct` dispatcher, then invokes the SDK `SetButton` method with a simulated transport. The full application is not loaded and no HID traffic is sent during this extraction.

The relevant byte ranges are half-open:

| Evidence | File | Byte range |
| --- | --- | --- |
| Main mouse `KeyOptions` | UI | `[162014,164045)` |
| Separate `KeyOptionsReceiver` | UI | `[160701,162013)` |
| `Ct` dispatcher | UI | `[172781,175840)` |
| Mouse action enum `qfe` | SDK | `[1557301,1558090)` |
| DPI enum `Xfe` | SDK | `[1558091,1558299)` |
| Consumer enum `the` | SDK | `[1559123,1559795)` |
| `sv.SetButton` | SDK | `[1373840,1374207)` |
| Modifier options | UI | `[160003,160156)` |
| Keyboard modal and radio group | UI | `[255987,257093)` |
| `Pa` keyboard event handler | UI | `[211293,211815)` |
| `Hhe` keyboard usage encoder | SDK | `[1569991,1572136)` |
| `jhe` browser event decoder | SDK | `[1572137,1574452)` |

## Fixed actions

The main menu permits five mouse clicks, scroll up/down, left double-click, fourteen media/shortcut actions, three DPI actions, and disabled. Every entry has a named action ID in [koone-button-codec.ts](../../lib/protocols/koone-button-codec.ts).

| Group | Action encoding |
| --- | --- |
| Left/right/middle/back/forward | type `01`, one byte `01`/`02`/`03`/`04`/`05` |
| Scroll up/down | type `01`, one byte `10`/`11` |
| Left double-click | type `02`, bytes `01 01 02 00 64` |
| Media and shortcuts | type `05`, big-endian consumer usage |
| DPI cycle/up/down | type `07`, one byte `06`/`01`/`02` |
| Disabled | type `00`, zero data bytes |

The fourteen consumer usages are decimal 387, 205, 181, 182, 233, 234, 226, 183, 402, 404, 547, 394, 111, and 112, in main-menu order. Refresh and Explorer have dispatcher cases but no main-menu entries, so they are excluded. Profile, polling-rate and LOD cycling belong to the separate receiver menu. Macro bindings remain outside this extension. DPI Lock now has its own typed parameter setter, described below.

The SDK frame is a zero-filled, 64-byte feature report:

```text
00 00 02 (05 + N) 03 00 01 BUTTON 00 TYPE N DATA...
```

For example, left double-click on button 4 begins `00 00 02 0a 03 00 01 04 00 02 05 01 01 02 00 64`. Disabled uses declared length 5 and data length 0; it does not append a dummy action byte.

## Keyboard bindings

The official keyboard modal uses a readonly input. Its event handler `Pa` obtains a key name from `jhe` and excludes the eight left/right modifier names. The dispatcher then uses `Hhe` to produce a usage byte. Driverless exposes the 93 ordinary usages that successfully pass this complete chain: decimal 4–99 excluding 50, 51 and 57. Usage 50 has no entry, the semicolon capture name does not match the encoder's colon name, and Caps Lock has no browser capture case. Modifier usages 224–231 are not ordinary keys in this modal.

The `modifierSettings` list contains 0, 1, 2, 4 and 8. The rendered radio group directly replaces `modifierValue`, and its supplementary `Di` handler is empty. Accordingly, the capability publishes `modifierOptions: [0,1,2,4,8]`; multiple simultaneous modifier bits and right-side modifier values are rejected.

Keyboard assignment uses type 4 and two bytes `[modifier, usage]`. Ctrl+A on button 4 begins `00 00 02 07 03 00 01 04 00 04 02 01 04`. The typed setter captures these values when invoked so caller mutation cannot alter a queued command.

## Session behavior and verification

Only fully recognized fixed actions or supported keyboard pairs become editable. Unknown types, unsupported parameters, receiver-only actions and macro references remain in raw telemetry. Their complete declared data remains part of the comparison when another setting is written.

The named and keyboard setters require consent, re-read the full configuration before SET, compare against the invocation snapshot, send one write, require the existing strict button ACK, then read the full configuration again. Both type and every target parameter must match; all other button rows and tracked settings must be unchanged. Any failure closes the session without a retry, fallback or rollback write. A failed result is never returned as success.

At least one recognized left-click binding must remain. If no known left click exists, only an exact no-op or a repair to left click can proceed. Keeping the action ID `keyboard.combo` while changing its parameters is not a no-op.

The regression suite [hid-koone.test.mjs](../../tests/hid-koone.test.mjs) covers every source-derived fixed frame, all 465 permitted keyboard pairs, the actual session path for all 26 fixed actions, variable-length SET payloads including disabled, parameter capture, opaque-row preservation, last-left protection and repair, firmware/profile/interface scope, stale state, ACK mismatch, ignored writes, unrelated readback drift and queued edit isolation. Existing captured basic-button tests continue to exercise the physically verified path.

The full suite passed 52 tests. The latest source-frame comparison passed separately after adding the aggregate proof for all 465 keyboard frames. TypeScript and targeted ESLint also passed.

An independent Ego Browser session used the actual controls, command dispatcher and KO-ONE session with a simulated transport. Ctrl+A remained a draft through tab changes and a full device refresh, with zero SETs. The UI exposed 93 keys and only the five allowed modifier choices. Applying sent one correctly encoded SET and independently read back all five button rows plus the other tracked settings; the opaque fifth row stayed unchanged. The last left-click row offered only left click, and the opaque row had no writable control. The browser space and local harness server were closed after verification. This is browser/session integration evidence, not physical hardware validation.


## Parameterized DPI Lock

The [DPI Lock source manifest](../../research/protocol-extraction/koone-dpi-lock-source-facts.json) independently links the same official KO-ONE UI's main-menu entry, `Ct` dispatcher, `yi` dialog and `Ie` big-endian helper to the selected SDK's `SetButton` and `GetButton`. The official [model catalog](https://panel.crdrako.com/Config/env-models.json), retrieved on 2026-09-09 and hashed in the manifest, confirms `373e:006a`, model KO-ONE and maximum DPI 30000. The dialog requires 50–30000 in multiples of 50.

The new `setButtonParameters(button, 'dpi.lock', {dpi}, consent)` writes type 7 with five parameter bytes `[5, dpiHi, dpiLo, dpiHi, dpiLo]`. Its frame begins `[00,00,02,0A,03,00,01,button,00,07,05]`. The shared parameter editor receives the actual stored `parameters.dpi`; a new action starts with a blank draft. Symmetric valid stored locks are decoded. Asymmetric X/Y locks and invalid raw values stay opaque and cannot be silently normalized.

The existing wired firmware/profile and five-button limits remain in force. The typed frame captures values before queueing; `changeButton` compares the complete displayed and fresh snapshots, preserves a known left click, sends one SET and independently verifies the entire state. Matching values send no SET. Stale inputs, malformed acknowledgements, ignored writes or unrelated readback changes close the session without resending.

The added four synthetic test groups cover exact vectors for all 600 legal DPI values, caller mutation, no-op/restoration, opaque/asymmetric values, last-left protection, receiver/firmware/profile exclusions, bad parameters, ignored writes, stale state, malformed ACKs, unrelated changes and queued edits. This adds no physical hardware or persistence verification.
