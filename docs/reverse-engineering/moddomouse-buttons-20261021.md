# moddoMOUSE physical mouse buttons — 2026-10-21

The registered `moddomouse-config` session adds Feature13 mouse mapping through `buttonMappings` / `setButtonMapping`. This permits actions1–5 on **known current mouse rows only**. Existing keyboard and unknown rows remain preserved and cannot be replaced. Four retained originals,39 independent source checks and21 hashed spans support this bounded path; hardware remains unverified.

[Machine-readable evidence](../../research/artifacts/moddomouse-buttons-20261021.json) records original URLs, full SHA-256 hashes, half-open byte spans, source checks, installed file hashes and validation. [Earlier ordinary-control evidence](moddomouse-native-controls-20261021.md) remains the channel/identity baseline; this is its limited button followup.

## Original model and wire contract

| Original | SHA-256 | Bytes |
| --- | --- | --- |
| `3f923ae93c354a59-main.js` | `3f923ae93c354a592cfa6e02378f5f56515f3e10627df7da8d15445e9118624f` | 69317 |
| `e33ad0c0b37b02b5-deviceProfiles.js` | `e33ad0c0b37b02b500136ec8768756fe0517a61f6488cf77b452e15a5b9b0460` | 3247 |
| `ea8f7e38e434a8e6-templates.js` | `ea8f7e38e434a8e618e84c1c8c8eaae1e6b5140525e7be185d55a6d731fa84ef` | 6388 |
| `31b2bdcd3cbca730-firmware.js` | `31b2bdcd3cbca73077e6d455ffc0dbdd1fccce9084519f42a6881e33f44afe82` | 40188 |

The pinned acquisition manifest SHA-256 is `5e483064ac8025b3d08222bad2e65bd66f92abcc2f0c3c0045f6b308ee1d2c30`. The independent verifier reads/parses original JavaScript as data; it never imports or evaluates vendor code.

Original `firmware.js` reads the live Feature3 TX product word as uint32LE. Its high16bits `a001` select `deviceProfiles.moddoMOUSE`, whose active clicks include all five physical slots. `ALL_CLICK_SLOTS` determines serialization order. The profile and template display order differ and must not substitute for that wire order.

| Physical/public button ID | Slot | Physical position | Public mouse action | Feature13 option |
| --- | --- | --- | --- | --- |
| 1 | 0 | Primary / left | 1: primary | 0 |
| 2 | 1 | Secondary / right | 2: secondary | 1 |
| 3 | 2 | Middle | 3: middle | 2 |
| 4 | 3 | Backward / rear side | 4: backward | 3 |
| 5 | 4 | Forward / front side | 5: forward | 4 |

Every known mouse row can select these mouse actions subject to the primary-click guard; the table does not restrict an action to its corresponding physical position. Template option index5 is keyboard and is outside the writer scope.

Feature13 GET returns its numbered prefix followed by5 option bytes and10 key-parameter bytes:16bytes total. SET sends15 payload bytes without the prefix. For slot `s`, the option is payload[s], with modifier/scancode at payload[5+2*s] and payload[6+2*s]. These used lengths come from original host readers/serializers; no captured complete descriptor is claimed. Existing live top-level00ff:1/legacy2 collection constraints and exact Feature2/3/10/13 capacities remain required. USB2fe3:0001/0002 access hints alone do not establish model or connection role.

The ordinary original mouse-selection apply path calls `buildClickmapArrays` then `writeClickmap`. The latter sends Feature13 directly, with no separate commit, Feature2 write or mode switch in that path. This proves the observed host sequence; it does not prove device persistence or radio delivery. No inferred save packet is added.

## Preservation and bounded edits

A same-action request preserves the complete15-byte image, including nonzero target key bytes, and sends no SET after independent preflight. A changed mouse action copies the observed image, changes the target option and clears exactly that target's two key bytes. Original serialization explicitly clears key parameters for mouse actions. Other slots' option/key bytes, including keyboard and unknown peers, remain unchanged. The original UI rebuilds and normalizes a wider image; preserving unselected raw bytes is the project's stricter edit policy.

Raw current options0–4 publish mapping rows. Raw5 and unknown options are absent from the capability. Existing generic UI still displays their physical rows as disabled “Unavailable” placeholders; it does not hide those DOM rows or invent their current action. Other known rows remain editable. No keyboard, expansion, macro or unknown-row replacement is admitted.

A changed image must retain at least one raw0 primary click. The last primary offers only action1. With no primary, a known row offers its current action plus action1: current remains a no-op, while only restoration to1 can dispatch. Keeping current in options satisfies shared UI validation. An allunknown image offers no mapping control. This is stricter than the original UI, which has a confirmation path for removing the last primary.

The original click minimum is1.0.0, compared using the first three version bytes of each present partner. The existing writer policy additionally requires full23-byte identity, awake state, mouse categorya001, categorya002 for a present receiver, mouse-major1 and present-receiver-major1. **This is a conservative policy, not a guarantee for all1.x firmware or PCB combinations.** Other majors remain read-only.

## Transaction and lifecycle

Configuration Feature2 and click Feature13 edits share `editImage`. Button/action intent is captured synchronously. Before SET, a fresh full snapshot must equal the displayed one: sequence3,2,13,10,3 twice, including full identity, configuration, clicks and expansion. Changed click edits send only SET13. Another independent double snapshot must match the complete expected image before publication. Unknown/keyboard peers and unrelated configuration/expansion bytes participate in that comparison.

Stale queued edits require refresh. ACK-only success, uncertain SET or failed readback ends the session without retry or rollback. After dispatching statechange, `connected()` checks lifecycle again; a synchronous listener cancellation cannot return successful state. No-op publication uses the same final check. These are project safeguards, not evidence of device-side atomic transactions or power-cycle persistence.

## Validation

The prepared implementation passed134/134 targeted tests with0skips:72 existing native tests plus62 new button tests. All three installed release files independently match the hashes of the tested prepared copies. New checks include25 changed slot/action combinations, preserved raw peers/full images, same-action nonzero key bytes without SET, primary guards, invalid intent/consent, version scope, stale/readback changes, ACK-only and uncertain SET, queued intents and publication/pending-SET cancellation. The fixture imports no production codec and represents source-derived synthetic traffic, not device captures.

ESLint reported0errors/0warnings for all3release files. TypeScript reported0diagnostics with repository compiler options and a virtual CompilerHost substituting prepared session text without modifying frozen production. These are the prepared validation results; parent integration checks are recorded separately.

Actual HardwareControls and control-actions dispatch were also exercised through SSR and mounted React/jsdom with the prepared session: known mappings, keyboard/unknown peers, no-primary recovery, and major2 read-only. Physical labels/order matched left, right, middle, rear side, front side; the sole primary offered only left click. Three simulated UI applies dispatched exactly one SET13 each, with correct physical ID/action conversion. Major2 dispatched none. Unknown/keyboard placeholders remained disabled; known peer rows remained editable. This is **actual component validation, not browser/E2E or physical-device validation**.

Local replay archive: `.mouselab-local/strengthen-goal-20261021/moddo-buttons-native/`. Run `node .mouselab-local/strengthen-goal-20261021/moddo-buttons-native/verify.mjs` for original AST/span checks. Targeted maintained tests are `tests/hid-moddomouse-native.test.mjs` and `tests/hid-moddomouse-native-buttons.test.mjs`.

No hardware, vendor-code or firmware execution occurred. Complete physical descriptors, firmware/PCB compatibility, radio propagation and power-cycle persistence remain unverified. Independent GET readback establishes only the observed configuration at that time.
