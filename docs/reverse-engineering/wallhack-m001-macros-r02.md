# WALLHACK M-001 R02: macro images and bounded memory planning

Status: experimental, unregistered, synthetic validation only. Macro transport writes remain disabled. This batch continues the WALLHACK session and changes no moddoMOUSE files or old combined delivery records.

## Pinned evidence

The original program is `https://terminal.wallhack.com/assets/index-CoWlRbk1.js`, retained at `.mouselab-local/oem-expansion-20260912/wallhack/web/75fd0ef8964b-index-CoWlRbk1.js`. Its SHA-256 is `9e35366bfa2c0649d2699982cf2945c9c0f3b71ac0b967cd53e6b1e3b2d795ee`, with 1,409,996 bytes. The retained acquisition timestamp is 2026-09-12T10:31:42.743150+00:00. This round rechecked the original hash before static slicing. No original JavaScript was evaluated, imported or executed.

`output/reviews/brand-parallel-20260912/pro/wallhack/MACRO_SOURCE.json` retains 44 source fragments, their original UTF-16 code-unit ranges, separately calculated original UTF-8 byte ranges, and fragment hashes. `MACRO_SOURCE.txt` is a readable derivative. Its line numbers are not offsets into the original program.

The following ranges are original UTF-16 code units, start inclusive and end exclusive:

| Range | Evidence |
| --- | --- |
| 1061436..1061992 | Four macro slots, 30 actions, report 4, 63-byte frames, AC/AD command values |
| 1062136..1063188 | Frame padding, ordinary transaction markers and basic identity/capacity decoder |
| 1068438..1070317 | Key triplets, modern macro type 112 and legacy type 11 |
| 1070465..1070675 | GET_MACRO and SET_MACRO request layout |
| 1070675..1071337 | Index/arena boundaries, alignment and 24-byte chunk size |
| 1071337..1072026 | Original allocation and index cleanup policy |
| 1072026..1074235 | Header/action encoding and original lossy decoding |
| 1094672..1095735 | Original pending reply and late-response debt mechanism |
| 1095735..1109718 | Original complete macro read/write callers and transaction handling |

For example, the original GET_MACRO function occupies UTF-16 `[1070465,1070547)` and original UTF-8 bytes `[1107587,1107669)`. These are distinct coordinate systems.

## Source channels and excluded components

The saved official product/Terminal handoff, SOURCES.json and COMPONENTS.json were read for both desktop and web provenance. The retained normal configurator is the Terminal main bundle. The packet has no saved ordinary M-001 desktop application or plugin. This is a statement about the supplied packet, not proof that no desktop application exists anywhere.

The eight K-001 firmware-data JavaScript assets belong to a different device and function. Fonts, styles and icons add no mouse functions. The historical handoff lists a WH Audio Tool Setup 1.0.16.exe link for the K-001 dial; it is not treated as a mouse configuration application or as a downloaded executable. The additional native-link/reference-window source-navigation request in this round was explicitly refused. Its exact target and constituent operations remain stopped in FAILURES_AND_LIMITS.json. No substitute extraction or acquisition was performed.

## Confirmed managed format

The configuration report ID is 4. Request data has 63 bytes, excluding the report ID. A seven-byte header contains two leading zero bytes, command, length, 16-bit little-endian address, and status/reserved byte. GET_MACRO is AC. The new encoder admits AC reads only, of 1..24 bytes, wholly within the known index or managed arena. AD remains absent from the command allowlist.

The four-entry index occupies `[16,24)`. Each entry is an absolute 16-bit little-endian pointer. Only 0000 and FFFF are recognized empty-index sentinels. The managed content arena is `[32,544)`, totaling 512 bytes. The source computes a 128-byte aligned budget per macro from a 124-byte maximum record. This does not establish a physical flash-page or erase-block size. The allocator uses 16-byte alignment for new placement; existing valid pointers are not assumed to be aligned.

A content record has a four-byte header and `count * 4` bytes of actions. Count is uint16 little-endian at bytes 0..1. The source encoder initializes bytes 2..3 to zero, while their general semantics are unspecified. Nonzero reserved headers remain opaque in this implementation. A nonempty index pointing to a zero-count record remains an allocated opaque header, not a free slot.

Each action has uint16 little-endian delay in milliseconds, a seven-bit type with high-bit flag, and an eight-bit code. The confirmed types are mouse button 1, wheel 3, movement X/Y 4/5, keyboard modifier 9 and ordinary keyboard usage 10. Keyboard and button flags distinguish press/release; wheel flags distinguish motion/reset; movement flags encode negative magnitude. Modifier codes are single-bit masks. The strict encoder and decoder reject unknown types, invalid masks, invalid codes, sparse action arrays, unsupported values and count/length disagreements.

The format has no evidenced nested macro-call or linked-list action. Index pointers into the index itself are rejected by arena bounds. Unknown action types are never traversed as hypothetical links. No general recursive macro format or firmware cycle-detection capability is claimed.

Addresses `[0,16)`, `[24,32)` and `[544,reported capacity)` are not captured or classified by this feature. The word 'complete' applies to all eight index bytes, all 512 managed arena bytes, all eight key triplets and the required identity/profile fields. It never denotes a dump of all device memory.

## Read-only image and session

`readMacroImage()` is a method on the existing WallhackResearchSession and uses the same operation lock as ordinary reads/writes. It first captures the inherited ordinary identity/profile/settings/keys state. It then reads the entire index and arena twice through separate AC exchanges, followed by another inherited state capture. Each sweep uses one eight-byte index read and 22 arena chunks; the last chunk is eight bytes at address 536. Every response must match report, command, address, declared size and successful status. Missing bytes are not synthesized.

The two macro sweeps and the bracketing ordinary captures must match. The macro layout is limited to the inherited experimental firmware tuple 57/40/53, candidate VID/PID 3879:1110 and an eight-triplet matrix. The reported capacity must conservatively cover address 544. Different capacity semantics or firmware versions require independent evidence before widening this gate. No demo device-type value is used as admission evidence.

`createWallhackMacroImage()` copies and freezes every raw array, slot, decoded event, reference, issue and capacity object. Invalid pointer ranges, allocation ends and conflicting distinct overlaps reject construction. Identical pointers become explicit shared aliases and consume capacity once. Unknown action/header encodings remain raw opaque allocations with an explicit issue; `wallhackMacroSlot()` rejects semantic access to those entries. Thus callers can inspect original bytes without receiving fabricated empty macros or silently shortened action lists.

All eight key triplets are preserved, including slots outside the five visible mouse buttons. Modern/legacy macro references are retained when their slot and stop encoding fit the confirmed model. Unknown or dangling key references make mutation planning unavailable. The inherited opaque device-type byte remains unchanged.

Image revisions bind a UUID to the session and a monotonic sequence. Ordinary snapshots and macro snapshots invalidate one another. Preview requests require the same instance's unexpired macro revision and perform another complete double-sweep capture before returning. Freshness timers use a monotonic clock. A timeout closes the instance and discards snapshot authority; a late response cannot republish state or start another operation. Final publication checks also reject closure during the final response. Ordinary uncertain-write state must be recovered through the inherited ordinary read path before reading macros.

The injected transport remains a contract requiring request isolation and exclusive connection ownership. There is no real HID descriptor, connection-generation bridge or physical device validation. Separate source reads do not make the hardware snapshot atomic; changes immediately after the final read and indistinguishable cached responses cannot be ruled out by this module.

## Conservative allocator/patch planner

`planWallhackMacroPatch(image, slot, steps)` and `session.previewMacro(revision, slot, steps)` return immutable before/after images and bounded memory differences. They never emit AD packets, call a transport write, perform a commit, update a real device or claim readback-confirmed macro saving.

No authoritative free-space bitmap, reserved-region ownership ledger or erase-pattern rule was evidenced. Therefore `provenFreeBytes` is always zero. Unindexed bytes remain unclassified and reserved, including all-zero/all-FF spans, the old tail after shrinking, and content detached by deletion. A free index entry does not establish a free arena address.

Permitted previews are an exact no-op, an original-address replacement no larger than a known exclusively owned record, a shorter replacement preserving the entire old tail, or clearing the selected index for an unreferenced exclusive record while preserving its content bytes. Every unselected index, allocation and key reference is unchanged. Patches contain their exact before/after bytes and are at most 24 bytes each. The after-image is parsed again before a preview is returned.

The planner rejects new placement, growth, relocation, compaction, implicit cleanup, shared-allocation modification, referenced deletion, unknown encodings and unknown key references. An opaque image may receive an exact no-op preview only. No assumed free map can be supplied to bypass the policy. Adding a general first-fit allocator requires new evidence of ownership for the proposed free regions and their references.

This deliberately avoids the original oH cleanup behavior, which can clear other indexes missing from a filtered allocation list. It also avoids the original read caller's count clamp, zero-filled partial records and silently ignored unknown actions.

## Macro writes remain unavailable

The pinned client proves the existence of ordinary AD command construction and AC readback callers. It does not sufficiently establish safe partial-transaction recovery. The original AD response path resolves an echo without the A5 path's status checking. The generic writer can execute A2 from finally, retry payloads/transactions and use echo shortcuts. Its macro verifier checks only requested ranges, then publishes requested steps. There is no evidenced abort or rollback operation for a partly staged macro transaction.

Accordingly, `writeMacro` is not implemented and `wallhackFrame(0xad, ...)` still throws. The inherited ordinary A1/narrow writes/A2/500ms settle/independent GET flow remains, with its prior persistence and recovery limitations. The normal button path also rejects prototype member names before any write.

## Validation and artifacts

Validation is scoped to `research/tests/hid-wallhack-r01.test.mjs` and `research/tests/hid-wallhack-macros-r02.test.mjs`, followed serially by three explicit TypeScript roots. No old cross-brand wrapper or full build is run. The latest results, input hashes, failed versions, synthetic request trace and full before/after preview examples are stored under `output/reviews/brand-parallel-20260912/pro/wallhack/` and identified by DELIVERY.json.

These tests cover four full slots, exact aliases, multiple key references, unknown headers/actions/keys, truncated index/body/tail, index-referential pointers, overlap, capacity, chunk boundaries, stale data, concurrency, expiry, wall-clock shifts, cancellation, late results, cross-instance tokens, and inherited ordinary settings/readback failures. They are synthetic tests, not hardware or UI acceptance.
