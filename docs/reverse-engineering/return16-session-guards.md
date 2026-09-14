# Return16: Scyrox and Finalmouse session correctness

This stage changes only the two existing brand sessions. It adds no device admission, commands, firmware policy, shared types, registry entries or hardware-verification claims. Manufacturer code was inspected as inert data. Tests use independently constructed simulated device replies.

## Finalmouse XPanel: require the published indicator capability

`finalmouse-session.ts:387` now checks that `receiverLedMode` was actually published before accepting its scalar setter. Previously the public `setSettingGroup` checked the receiver identity and family enum but omitted this capability check. A missing, malformed or unknown initial indicator GET could therefore hide the control while a direct session call still sent a SET. Existing UI dispatch already hid the control; the defect was in the public session API.

The fixed call rejects before any additional I/O and does not terminate otherwise usable DPI controls. Known modes retain the exact existing ULX values 0/1/2 and SLX values 0/1/2/4, one SET, bounded independent target GETs and complete two-pass readback. The three receiver identities are 361D:0100, 0300 and 0301. Wired 0310/0311 remain excluded from receiver controls. A receiver is a protocol identity, not a uniquely established retail model.

Processed evidence was read from `research/protocol-extraction/finalmouse/receiver-led-source-review.json` and the existing advanced-controls review. The complete saved 33,830-byte raw control module was independently hashed, then its two indicator-only functions were inspected. `Ar` at bytes 7370..7412 sends command20 with one byte; `_n` at 9869..9901 issues the empty GET. Full source and selected range hashes are in Return16 `FINALMOUSE_INDICATOR_SOURCE.json`. This comparison is independent of the stopped battery caller/navigation request and implements no battery capability.

## Scyrox S-center: unchanged macro saves preserve bindings

`scyrox-session.ts:414..423` now detects a byte-identical macro count/event/checksum prefix after the normal displayed-state and live-slot checks. The previous code always disabled and restored the active binding even when the requested macro was unchanged, producing two unnecessary SETs. A failure between those writes could leave that binding disabled despite the absence of an event change.

The no-change path performs another complete configuration snapshot, independently verifies all384 bytes of the target, checks protected settings, and only then publishes. It emits zero SETs and preserves the name, unused tail and bindings. Actual changes and deletions retain the existing verified transaction. Consent, captured request values, unknown fields, identity, profile and pairing checks remain. Repeated reads cannot establish an atomic device snapshot or detect every change-and-revert interval.

The existing Scyrox macro-facts record and current encoder/session were inspected. The attempted combined raw macro extraction and sensor/model navigation was blocked, so this stage does not claim a newly completed independent raw macro-format review. The fix changes only the local no-change behavior of the already implemented format. Shortcut storage and the stopped active-shortcut replacement lifecycle were not modified or tested.

Positive no-change tests cover all17 already admitted CID62 MIDs over representative F5F6 wired and F5F4 receiver routes. V8 and V6 have established source names; the other11 internal revisions retain their MID labels. This is34 simulated conditions, not34 fully supported retail mice. Changed-macro and deletion checks retain the existing 768-byte base,384-byte slot boundaries and independent readback.

## Validation

The two new test files contain57 cases:19 Finalmouse and38 Scyrox. Before the fixes,12 passed and45 failed. Afterward all57 pass. A sequential nine-file owned-lane regression completes with393 passes and no failures, skips or cancellations. The three receiver identities each have known, missing and unknown-mode React/JSDOM cases: nine real component mounts pass, with exact recorded inputs unchanged. No browser process, real HID or persistence test was used.

ESLint reports no errors or warnings for the five modified/new product/test paths. The actual whole-tree TypeScript observation exits2 and reports the existing Endgame TS2322 plus Nape fixture TS2739 at `tests/helpers/nape-bindings-ui.tsx(49,67)`. The Nape observation was sent to the main agent; that file was not read or edited in this lane. The parallel tree may subsequently change. The historical22 Valkyrie and25 other failures are excluded from this owned-lane regression and remain unresolved here.

## Native research and incomplete scope

A static scan of the already extracted Scyrox x64 program found no direct RIP-relative references to the two previously mapped wheel/release fields. It does not exclude indirect accesses and does not prove absent controls. Valid ranges, callers and firmware mapping remain unconfirmed. No wheel/release writes were enabled, no555-member extraction was repeated, and no upgrade tool was inspected.

Finalmouse battery/charging caller navigation and the Scyrox model/macro/sensor combined query each received an explicit platform refusal this stage. Their exact requests remain in the conversation and are summarized in the stage stop record. Neither was retried, split, redirected or delegated. All inherited stops remain effective.

The OEM batches and the original1675-model/191-brand/224-old-package plus new-material scope remain incomplete. No fully usable retail count is inferred from these fixes or tests. Existing KO-ONE user feedback is preserved without expansion.
