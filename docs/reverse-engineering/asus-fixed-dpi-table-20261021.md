# ASUS fixed DPI-table editing — 2026-10-21

The existing registered ASUS wired adapter now supports complete **fixed-size linked DPI tables** for its three existing identities. This adds no models, firmware assumptions, receiver support or hardware-verification claims. It fills a public operation missing from an implementation that already reads every stored preset and writes individual preset fields.

Evidence and check results are in [asus-fixed-dpi-table-20261021.json](../../research/artifacts/asus-fixed-dpi-table-20261021.json). The existing [wired runtime report](asus-wired-runtime-20260909.md) remains the identity/transport boundary. No vendor code, physical HID request, firmware, browser or update tool ran.

## Three-family gap review

| Existing registered family | Reviewed gap | Decision |
|---|---|---|
| ASUS wired | Individual stored-stage editing existed, but public `setDpiTable` and its capability were missing for known fixed two/four-preset layouts | Implement complete linked table editing using the existing per-field protocol and independent full readback |
| ROCCAT Kone EMP | Settings GET/SET already contains five X/Y slots, enabled mask and lighting. Table editing would have to resolve dense table UI versus noncontiguous enabled-mask slots, plus retained independent Y semantics | Preserve the existing five-slot/mask boundary; no inferred enable/count edits |
| Rapoo VT wired | Public table editing already exists; the retained Return11 report explicitly says dedicated multi-write lifecycle verification remains incomplete | Highest next verification task: source-derived tests for count-last ordering, retained disabled axes and partial-write behavior; do not count existing code as newly verified controls |

These decisions concern existing implementations, not model-count expansion. The reviewed files were `asus-{codec,session}.ts`, `roccat-{codec,session}.ts`, `rapoo-{codec,session}.ts`, and their retained original/independent-source reports.

## Independent source proof

This extension uses complete pinned **libratbag** and **G-Helper** source files already retained locally. These are independent upstream implementation sources, not original ASUS vendor firmware or OpenMouse copies. The local verifier `.mouselab-local/strengthen-goal-20261021/asus-dpi-table/verify_sources.py` rehashes all six files against the original recorded hashes and checks both explicit batch-before-save paths. Paths, SHA-256 digests and exact spans are retained in the JSON.

- `asus.h:97–113` defines the two/four-preset layouts as uint16 values.
- `asus.c:333–418,420–449` reads the full resolution block and sets one requested preset index.
- `driver-asus.c:363–377` loops all dirty DPI resolutions through `asus_set_dpi`; `469–510` calls that profile writer before a single `asus_save_profile`. This independently supports a group of preset SETs before one SAVE.
- `AsusMouse.cs:1383–1436` constructs the normal `12 04 00` GET and `51 31 <index> 00 <LE16>` SET. Its `SetDPIProfileCount` resynchronization loop at `1507–1523` sends several preset SETs before one `FlushSettings`; this corroborates batching, without authorizing count changes in our existing model scope. `2218–2228` constructs `50 03` SAVE.
- `Models/GladiusII.cs` and `Models/KerisWireless.cs` retain the existing two/four-preset, increment, maximum and wired identity facts. No new use of their wireless subclasses is implied.

## Fixed model boundaries

| Existing identity | Presets required | Allowed linked DPI |
|---|---|---|
| ROG Keris `0b05:195c` | Exactly 4 | 100–16000, step100 |
| Gladius II Origin `0b05:1877` | Exactly 2 | 100–12000, step100 |
| Gladius II Origin PNK LTD `0b05:18cd` | Exactly 2 | 100–12000, step100 |

`state.dpiTable` has equal `minStages` and `maxStages`, with `axes:'linked'`. A variable stage count or independent X/Y request is rejected before I/O. The existing descriptor checks and experimental-device write mode remain intact. The adapter still does not add a new exact-build firmware gate.

Whole-table editing targets stored presets and remains available when the device reports active stage zero/unavailable. It does not invent a current DPI or switch active stage. Existing current-DPI capability continues to be withheld in that state.

## Wire and preservation behavior

All commands contain 64 bytes under unnumbered report ID0, excluding the Windows report-zero placeholder. Settings GET is `12 04 00`; a stage SET is `51 31 <zero-based-index> 00 <LE16(value/100-1)>`; SAVE is `50 03`. The table operation has no new wire opcode and never sends a count/activation command.

The caller supplies all two or four explicit linked stages. The codec validates and encodes them synchronously before queueing, so later mutation of nested caller arrays cannot change an authorized operation. Sparse arrays, wrong counts, nonlinked axes, unsupported values and missing consent produce no I/O.

The session binds the complete displayed snapshot when invoked, then obtains the existing pair of independent complete profile/settings snapshots before writing. Any stale profile, firmware, active stage or preserved settings byte blocks the edit. It copies the complete baseline internally, changes only preset bytes at offsets `4+index*2`, and sends only changed presets in source index order. Equal target tables produce no SET or SAVE. Raw neighboring data, polling, debounce, snapping, inactive/unknown fields, profile and current stage are retained.

After each SET it independently GETs the profile identity. A profile, firmware or active-stage change during table editing prevents subsequent SETs and SAVE. The active-stage check is specific to table preservation, leaving the established explicit stage-selection operation available in its original scope. Following all SET acknowledgments, the session sends one SAVE, then reads the complete profile/settings snapshot twice. Every expected changed byte and every preserved byte must match before publication. The existing synthetic staged fixture models that settings may become visible only after SAVE; the implementation does not require an unsupported pre-SAVE settings GET to expose pending values.

Several SETs are **not an atomic hardware transaction**. An earlier stage can have changed when a later SET, ACK, profile guard or SAVE fails. Failure stops subsequent traffic, terminates the uncertain session, publishes no optimistic table and performs no retry or rollback. Fresh reconnection and inspection are required. Post-SAVE readback is not proof of persistence through power-cycle.

## Verification

The new independent fixture imports no production candidate or codec to construct responses. Its two literal raw layouts include nonzero unknown bytes and use a draft that accumulates multiple SETs until SAVE. Separate fault cases make SETs visible immediately, proving partial-write uncertainty rather than assuming atomic staging.

The 27 existing ASUS tests pass unchanged. Nineteen new tests cover all three identities, exact full-table frames, fixed count/axis/step limits, unavailable current stage, no-op and changed-only SETs, complete preflight/post-save windows, retained byte equality, queued/caller mutation, stale state, mid-write profile/active transitions, ignored SET/SAVE, unrelated drift, lost ACK, cancellation and send failure. Scoped ESLint and whole-project TypeScript checking pass. Hardware acceptance remains unverified.

## Original ASUS SDK/HAL follow-up

A later independent static review resolved the Windows InstallShield extraction blocker. A task-local build of the open-source unshield tool extracted the original MouseSDK; CAB → MSI → CAB extraction then recovered `AacMouseHal_x86.dll` (3,315,552 bytes, SHA-256 `0a555a4b2671fad15d90d5b43c11636882f3677428c9821f5fc150caee4d15bc`). No ASUS installer or DLL was executed.

The original `config.ini` directly maps decimal PIDs 6263, 6349 and 6492 to Gladius II Origin, Origin PNK and P509. HAL initialization binds exact `0B051877`, `0B0518CD` and `0B05195C` CLSID keys to separate read callbacks. The Origin/PNK `12 04` getters at `100f3980` / `1003a7d0` read two LE16 fields at offsets 4/6; Keris at `10102270` reads four at 4/6/8/10. Matching `12 00` / `12 04` callbacks retain complete 64-byte replies. Three native control builders independently construct `50 03`. These observations corroborate the existing core layout and packet construction without establishing save completion or power-cycle persistence.

The full local manifest verifies 678 original-source/tool/extraction files and 18 native byte ranges across 11 functions. The public JSON retains the relevant hashes, model mapping and native ranges. Complete report descriptors, concrete transport report IDs and OS framing remain unresolved in this follow-up. Existing runtime qualification remains unchanged; these newly recovered native facts do not turn upstream assumptions into firmware guarantees. Detailed retained analysis: `.mouselab-local/strengthen-goal-20261021/asus-native-admission/unshield-followup.md`.

A subsequent transport closure independently established the exact original primary `FF01/1` predicate for all three IDs and the native 65-byte framing. The matcher has now been narrowed accordingly; report ID remains dynamically derived in the vendor code. See the [native admission correction](asus-native-admission-20261021.md) for evidence and current validation.
