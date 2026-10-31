# Finalmouse current-source validation — 2026-10-11

This review checks the captured official XPanel protocol and its device/state dependencies against Driverless's Finalmouse codec, session admission and write paths. It uses REA directly and targeted synthetic HID tests. No physical mouse or receiver was exercised. A source discrepancy establishes a compatibility risk, not a demonstrated firmware failure.

## Evidence and coverage

Original files are under `.mouselab-local/rea-refresh-20261011/web/artifacts/xpanel.finalmouse.com/_app/immutable/chunks/`; acquisition metadata is in that run's `web/manifest.json`. These bytes were copied unchanged into `analysis/rea-inputs/finalmouse-validation-current/` for bounded REA analysis.

| Original | Bytes | SHA-256 |
|---|---:|---|
| `idjvmUDg.js` | 34595 | `8a78acbf01f69f855eb0ca089db04709c30812ac876c67fd803522c8edcd11c2` |
| `YNk7IF1T.js` | 2778 | `6da38da1751d0fea00b4f22ec003550dab31ba7af3771db29c3d8bf1a5be9cfa` |
| `Bebg4M4T.js` | 5018 | `1dfe08921d7c107a84512bdab6e3ca74af5d7f6b1870bb40f312ad242cb190f5` |
| `BnRtqQ9K.js` | 3275 | `836839a3d86a86ddef13c8f8f1af63aa02a9b22e1b62fc5221aa73b3ba28753f` |

REA `analyze_javascript_application` parent Evidence is `ev_1f500f0568a38e6fda5bca003e946237436579ed1909b1e1fe36de5d620a20f4`; summary view is `ev_d2362e9f28e2fbcaafb0d453d08c7ca50479fae464cb288cfbfcaa5e6dfd322b`. Input directory digest is `ee07742e2a49e787b95c52109d57be62022b450ef343de613e568aeefb85b9c9`. Summary receipt is saved at `analysis/finalmouse-validation-current.summary.json` within the local run. REA parsed all four files without parse failures, covering 45,666 text bytes and 14,051 AST nodes. Application inventory coverage is complete within this bounded group; semantic coverage remains unknown with 2,911 conservative unknowns. It is not an application-wide runtime proof.

The protocol was also analyzed alone: parent `ev_d3e16d9c88bf82925344a0ff0899744f55c06344e38c0792db6d6030c4e67017`, module view `ev_77c057c2be87c0d57a0c43ed319660d2588ee297de69876a50b91a6b8b19c038`. This view confirms the exact protocol artifact identity. Source-level conclusions below also come from direct inspection of the hash-identified original bytes. They are analyst conclusions, not automatic REA equivalence verdicts.

Prior comparison evidence remains in `analysis/finalmouse-delta.md`. Its old `Do-R1UTi.js` input has SHA-256 `5e9ae6ea31c1a47e52ff202a1041cdfbf7a24d8a5db9239610f17b10bdc26ea6`; it is historical evidence, not current firmware authority.

## Exact device and wire boundary

Current `YNk7IF1T.js` declares vendor 13853 (`0x361d`), ULX dongle 256, SLX dongles 768/769 and SLX mice 784/785. Driverless admits these five exact identities only:

| VID:PID | Family / connection | OUT / IN report ID | LOD edit admission after fix |
|---|---|---|---|
| `361d:0100` | ULX receiver | `4 / 5` | Legacy `0x15`, valid observed enum 1/2 |
| `361d:0300`, `361d:0301` | SLX receiver | `1 / 2` | Disabled pending complete route evidence |
| `361d:0310`, `361d:0311` | SLX mouse | `1 / 2` | Disabled pending complete route evidence |

Current protocol `P`/`Yt` and report constants retain the SLX versus ULX report routing. Driverless additionally requires one unambiguous matching vendor collection with 63-byte IN and OUT payloads, rejects protected-parent collections and duplicates, and rechecks identity/ownership before I/O. A product name alone grants no access. The separate ULX mouse PID `0102` is not admitted by this implementation.

Frames contain 63 data bytes: `[payloadLength+2, command|0x80, payloadLength, ...payload]`. GETs have zero payload. Driverless validates exact report length, command and declared payload lengths, and filters the device object and IN report ID before decoding. Relevant response layouts are:

| GET | Driverless accepted payload | Current vendor observation |
|---|---|---|
| DPI | Two bytes LE16; ULX cmd `03`, SLX cmd `10` | Same family mapping; SET uses `10` |
| Polling | Two bytes LE16; ULX cmd `04`, SLX cmd `11` | Same family mapping; SET uses `11` |
| Legacy LOD `15` | One byte | Current mapper discards this command for SLX |
| Click mode `1f` | Exactly `[rightMode,leftMode]` | Vendor additionally reads `[rightMode,leftMode,rightRelease,leftRelease]` |
| Actuation `35` | Exactly eight bytes, LE16 right/left threshold then right/left hysteresis | Vendor `Vr` accepts at least eight bytes with this order |
| MSP `37` | Exactly four bytes, LE16 right then left | Current reference layout is unchanged |

Vendor envelope checks are looser than Driverless's exact sizes. An unreviewed optional first response expires into an unavailable capability; an established capability changing to an invalid layout terminates the session. This distinction is intentional fail-closed behavior.

## Findings and changes

### SLX LOD: potential stale echo / capability misclassification

In the current original protocol, `Ts` begins at byte offset 26307 and ignores `CMD_ID_LOD` for SLX using imported device-type predicate `De`. Its `PAW_LOD` case decodes raw values through `Dt` and marks custom values using `Ve`. `Gs`, byte offset 32602, sends SLX **mouse** presets through `0x19`, mapping preset 1→raw2 and 2→raw3. SLX **dongles** still take the helper's `setLod` (`0x15`) branch. Therefore a blanket assertion that the vendor writes `0x19` on every SLX endpoint would be false.

Driverless previously treated a syntactically valid legacy `0x15` echo with value 1/2 as sufficient to expose an editable SLX LOD control. The official mapper now explicitly discards that response for this family. The current source therefore does not establish that this legacy echo confirms the active LOD, especially across receiver routing. No real stale echo or failed SLX write was observed.

The minimal repair disables LOD editing on all four admitted SLX endpoints at publication and direct-setter admission. Existing optional `0x15` reads remain in the raw snapshot, preserving drift checks on already established fields. No `0x19` encoder, custom-value UI or firmware threshold was inferred. ULX LOD remains available with the existing validation, consent, full preflight, independent readback and one-SET behavior. This deliberately restricts older SLX firmware that might have supported the previous path until its compatibility can be established independently.

### CLICK_MODE: extended replies already fail closed

Current `Ss`, original byte offset 33577, serializes `[rightMode&1,leftMode&1,rightRelease,leftRelease]` when a release pair is supplied. The older two-byte path remains when no release pair is supplied. The mapper exposes release bytes for payloads of at least four bytes; release enums 0/1/2 are normal/early/late. This does not establish extra click-mode enums: mode values are still masked with 1 on writes.

Driverless's exact two-byte decoder rejects a four-byte GET; its first optional probe hides `tmrClickMode` and both dependent actuation controls. Direct setters require those displayed groups. If an initially established two-byte capability later returns four bytes, preflight fails before SET. Unknown two-byte modes also hide those controls. An unrelated DPI write does not serialize click bytes and leaves the fixture's release values untouched. Thus no reachable demonstrated path discards new release fields. The two-byte setter cannot preserve fields that firmware does not report; behavior of firmware that hides release state behind a legacy reply remains unknown.

### TMR actuation: bytes known, current units unresolved

Current low-level `mr` at byte offset 8984 already supports the four-byte threshold-only write and optional eight-byte threshold/hysteresis write. New `Xs`, offset 33620, forwards optional left/right values into that existing format. Driverless uses the old four-byte threshold path and verifies both hysteresis values in independent GETs and its final snapshot. A post-write check detects changes but cannot undo a device-side alteration.

The current vendor logs thresholds as steps and the separately captured upstream OpenMouse snapshot now documents a step-based model. Removed old conversion helpers and changed labels alone do not prove a firmware-wide unit change, nor identify which firmware/device combination requires it. Driverless still uses its historical MSP-based conversion on admitted legacy click layouts. This review neither certifies that conversion for current SLX firmware nor replaces it with upstream's interpretation. Needed evidence: exact current caller inputs and units, device firmware/version binding, and independent observed GET/SET traces. This is a remaining compatibility gap.

### Capture decoder boundary: upstream-only static concern

Current vendor `As` starts at original byte offset 8332. Its status threshold is `6+4*8=38`, but it consumes seven header bytes and 32 bucket bytes, through offset38: 39 bytes total. A 38-byte status can enter parsing with the final high byte absent and bitwise operations substitute zero. This is a static boundary inconsistency; no device response was observed. Driverless has no capture decoder or capture command in its allowed command set, so there is no corresponding production path to repair here. No vendor capture implementation was transplanted.

## Validation and remaining limits

`node --test --test-reporter=spec tests/hid-finalmouse*.test.mjs`: **127 passed, zero failed**. New literal vendor-fact fixtures cover all four exact SLX PIDs, legacy LOD echoes granting no write permission, four-byte click replies preserving release bytes across unrelated edits, unknown mode negatives, and an established click capability changing shape before a write. Existing ULX LOD stale-edit, no-op, ignored SET, independent readback, cancellation and no-ack checks remain active on the ULX endpoint.

Fixtures use independent literal response bytes rather than production encoders. They establish Driverless admission and frame behavior against declared vendor facts; they do not establish physical firmware compatibility, timing, calibration or unit correctness. No full repository build was run by this subtask. Firmware helper thresholds present in dependencies were not assumed to be enforced by the current UI or hardware. Original upstream files and unrelated local research were not modified.
