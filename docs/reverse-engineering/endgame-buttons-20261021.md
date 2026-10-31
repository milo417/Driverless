# Endgame OP1 8k / XM2 8k v2 basic buttons

Only USB `3367:1964` (OP1 8k) and `3367:1980` (XM2 8k v2) gain basic mouse-action editing on the first five physical buttons. All USB identifiers here are hexadecimal. The other existing A0/A1 candidates retain their earlier settings scope without this button capability. No hardware verification or persistent-storage claim is added.

## Original evidence

The original OP1 V1.12 executable has SHA-256 `128478d3df9fba11971972aa8beeb8a80592dc31da04546feca6138737127069`; XM2 v2 V1.07 has `57b6f1d00eef03b82cf0df1034dac94db2e4e4dd4f4752d15e5a43a9c53f9195`. Both were analyzed statically and never executed. Author evidence checks203 assertions over47 original byte spans and287 offline policy cases. A separate Capstone/PE-resource verifier independently checks each original's56 byte-copy pairs, action handlers, MFC physical-slot dispatch, exact VID/PID and FF01/2 selector, and full1024-byte GET/SET copies. Original hashes and both review records are retained in the [artifact](../../research/artifacts/endgame-buttons-20261021.json).

Each native mapping is7 wire bytes at body offset `55+7*slot`; eight records span55..110. Internal host structures use stride8. Native type0 mouse actions are masks1 Left,2 Right,4 Middle,16 Forward,8 Back. The physical click slots are Left, Right, Middle, Forward, Back in that order. Slot5 has no established physical label;6/7 are wheel records. The independent review checks25 literal slot/action edits per model, preserving all other bytes. The last-primary protection is application policy, not a claimed native firmware rule.

## Runtime behavior

A row is editable only when its type is0, its action mask is known and both parameter words are zero. Its opaque record byte+6 remains untouched. Unknown rows display an unavailable current action and cannot be edited. The full eight-record raw data remains in telemetry. No generic ordinal action numbers are used as native masks.

An edit changes exactly `body[56+7*(button-1)]` in a full1024-byte copy. Other mappings, independent X/Y stages, tuning and unknown data remain unchanged. Two complete stable reads must equal the displayed configuration before an edit. A changed edit sends one complete A0/11 request, checks status, then independently reads the complete configuration twice and compares every byte. A no-op sends no SET. A change away from Left requires another canonical Left mapping among the first five physical click slots; auxiliary, wheel and opaque rows cannot satisfy it. Assigning Left can repair a missing known primary.

The existing serialized session captures input and displayed state before queueing, requires explicit write consent and stops after cancellation or uncertain write failure. Publication checks that the handle remains open after synchronous state listeners. No separate SAVE or unsupported native handedness operation is added.

## Validation and limits

The four released files match their immutable manifest. Dedicated tests pass19/19 and the existing Endgame suites pass137/137. The parent independently reran the dedicated tests. Baseline substitution fails both new actual-session capability cases. TypeScript and targeted lint pass. The independent original-PE verifier reports no source-derived blocker; the parent replay also passes using bundled Python with Capstone/pefile. The actual registered session and mounted React controls also pass13 captured scenes, independently replayed by the parent against28 source/artifact hashes. On both models, selecting Back for physical Forward button4 passes the shared command dispatcher, emits one SET, performs four full configuration GETs across preflight/readback and changes only body byte77. Opaque mappings, last-primary protection, unsupported PIDs, disconnected and read-only states behave as scoped. These are jsdom scenes, not browser or hardware E2E.

These are static and synthetic validations. Real WebHID report framing, physical button events, device acceptance and power-cycle persistence remain unverified. Matching stale data can still satisfy software readback checks. No vendor program, firmware emulator or physical mouse was run.
