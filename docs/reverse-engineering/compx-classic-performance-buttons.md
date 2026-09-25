# LAMZU / WLMOUSE classic performance modes and parameterized buttons

The existing 49 exact endpoints cover 11 LAMZU and 10 WLMOUSE catalog rows. All selected rows declare `HyperModeEnable: "1"` and the five normal button IDs 1–5. No USB identities or receiver button targets are added. The [source fact manifest](../../research/protocol-extraction/compx/classic-performance-buttons-source-facts.json) records all 21 rows, six complete official files, hashes and UTF-8 spans. The source extraction read vendor JavaScript as text. A later, separately recorded official-client pilot is described below.

## Coupled performance mode

LAMZU Aurora and WLMOUSE's own SDK independently define two profile flags, using Feature report 0 and 64-byte bodies:

| Flag | GET page/command | SET page/command | Payload |
|---|---|---|---|
| Hyper | `01 8B` | `01 0B` | profile, raw flag |
| Tracking / 20K FPS | `01 93` | `01 13` | profile, raw flag |

Only flag values 0 and 1 are understood. WLMOUSE's classic UI reads Tracking directly. LAMZU reads it when the catalog's `_20KFPS` is 1 or its four firmware fields satisfy the actual UI expression `a*10000+b*1000+c*100+d >= 16`. Of the selected LAMZU rows, Atlantis OG Champion and Atlantis Mini have `_20KFPS: "1"`. Earlier LAMZU firmware gets a Hyper-only selector; Driverless does not query or write an unestablished Tracking flag.

Both official UI handlers first set Hyper and then, when disabling it, explicitly set Tracking false. This is two ordered SETs, not an automatic firmware dependency. Driverless exposes one `performanceMode` group with `mode` values 0 = Standard (`00`), 1 = Hyper (`10`), and 2 = 20K FPS (`11`). The group explains that a mode change applies its required settings in sequence. It sends only changed flags, in the official Hyper-then-Tracking order. Enabling 20K FPS enables Hyper first. Each SET is followed by a new complete independent snapshot, firmware and receiver verification before the next SET. Only the fully confirmed final state is published. A second-stage failure leaves the session closed; the first mutation may have applied. There is no retry or rollback.

The temporary `01` state during an ordered shutdown is retained as raw state and verified. A normal read that starts in `01`, or reports an unknown flag, hides only the mode group. Basic settings continue to preserve those raw flags. The selected classic handlers do not change the polling rate when applying these flags; Driverless preserves and checks it. A legacy translated Hyper tooltip mentions high-rate incompatibility, but does not establish an additional rate-dependent command contract for these selected handlers.

## Five normal buttons

Each brand's main five-button menu, dispatcher, enums and keyboard-name switch were inspected independently. Driverless exposes their 25 common fixed actions: five standard buttons, disable, wheel up/down, DPI cycle/up/down, eight media functions and six desktop shortcuts. Dispatcher cases shown only by a separate DPI/receiver menu are not copied into the five normal buttons. This excludes profile/polling/LOD/Hyper cycles, browser refresh, file explorer and the standalone double-click action.

The GET uses page `03`, command `80`, declared length 15 and request payload `[profile, button, 0, FF, 10]`. The returned value must have the exact profile, button, layer 0, binding type and at most ten declared parameter bytes. Unknown types and parameters remain in raw telemetry and all preservation comparisons. Those rows do not get writable controls. The SET uses page `03`, command `00`, declared length `5 + parameterCount`, then `[profile, button, 0, type, parameterCount, parameters...]`.

The keyboard vocabulary follows the entire readonly input → `keyCode`/location decoder → modifier exclusions → SDK encoder chain. Neither decoder handles Caps Lock, and both dialogs divert eight modifier names into checkboxes instead of the normal-key field. LAMZU's decoder returns `;` while its encoder accepts `:`, making usage 51 unreachable there; WLMOUSE has matching semicolon and keeps it. The resulting selectors contain 94 options for LAMZU and 95 for WLMOUSE, including modifier-only usage 0. SDK-only modifier usages 224–230 are not offered. Both dialogs combine Ctrl, Shift, Alt and Win into masks 0–15. A blank key with a nonzero modifier is explicitly accepted, so an additional “Modifier only” option encodes usage 0. Zero usage plus zero modifiers is rejected. Type 4 carries exactly `[modifierMask, usage]`.

| Parameter action | Scope | Binding bytes | Accepted values |
|---|---|---|---|
| DPI Lock | Both brands | type 7; `[5, Xhi, Xlo, Yhi, Ylo]` | One `dpi`, 50 through the current model/sensor maximum, step 50; write X and Y equally |
| Repeated left clicks | LAMZU only | type 2; `[1, 1, count, intervalHi, intervalLo]` | `count` 1–255; `interval` 10–65535 ms |

DPI Lock's bounds and step come from each official dialog. An existing asymmetric X/Y lock remains opaque, rather than being silently normalized. LAMZU's click dialog requires at least 10 ms; positive counts and both integer fields are bounded to their actual wire widths to prevent truncation or wrapping. WLMOUSE's main menu has no repeated-click editor, so that action is not offered there.

The session publishes the generic action parameter contract for the shared editor. A new parameterized action has no invented current value. An existing supported binding publishes its decoded parameters. Parameters and keyboard inputs are captured before queueing. Every operation requires a matching full displayed/preflight snapshot, sends one binding SET and independently reads back the entire snapshot. The other four bindings, modes, colors, DPI, polling, settings, firmware and receiver must remain unchanged. At least one known left-click binding is preserved; if none exists, writable known rows offer only repair to left click.

## Verification and limits

Synthetic tests cover all nine mode transitions in both dialects, exact independent command vectors, every fixed action through the real session, every existing endpoint's DPI Lock and modifier-only keyboard write, all supported keyboard usages and modifier masks, catalog/firmware gates, opaque and asymmetric bindings, copied inputs, no-ops, last-left protection, stale and torn reads, malformed responses, ignored writes, ordered first/second-step failures, unrelated drift and cancellation. G-Wolves retains its separate action tables and macro protocol.

This is source-reviewed implementation with synthetic transport verification. No physical HID device or power-cycle persistence verification was performed. A later pilot ran the actual official LAMZU web client against an isolated JavaScript WebHID virtual device: six UI edits emitted ten SET frames, all exactly reproduced by the Driverless encoder; reentry read back the modeled settings. Incoming responses remain emulated. See official-client pilot (`output/browser/vendor-virtual-hid-20260909/README.md`, local only).
