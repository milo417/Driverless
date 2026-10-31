# Endgame OP1 8k / XM2 8k v2 keyboard mappings

The exact OP1 8k `3367:1964` and XM2 8k v2 `3367:1980` configuration adapters expose 94 ordinary keyboard keys and combinations of Ctrl, Shift, Alt and Win on the first five physical buttons. This extends their existing basic mouse actions. Other Endgame PIDs, auxiliary slot 5 and wheel slots 6/7 remain outside this extension. Actual device behavior and persistence remain unverified.

## Original evidence

The original OP1 configuration tool V1.12 has SHA-256 `128478d3df9fba11971972aa8beeb8a80592dc31da04546feca6138737127069`; XM2 8k v2 V1.07 has `57b6f1d00eef03b82cf0df1034dac94db2e4e4dd4f4752d15e5a43a9c53f9195`. These are host-tool versions and hashes, not authentication of connected firmware.

Both tools serialize eight seven-byte records at configuration-body offsets `55..110`, from internal structures with stride eight. Keyboard handlers write type `2`, modifier byte, a little-endian usage word and a zero reserved word. Record byte `+6` is preserved. The actual current-row display invokes each tool's inverse converter. Four independently checked modifier controls use bits `1/2/4/8`; native capture collapses left/right variants into those categories.

The 94-key allowlist comes from the direct arithmetic branches and actual two-level switch tables in both forward and inverse converters. It includes letters, digits, F1–F12, editing and navigation keys, punctuation and numpad keys. Each approved value has an explicit inverse pair. Numeric default passthrough is excluded, as are modifier-only keys, Apps/Menu and volume keys. The `VK03` alias fails strict round-trip because its inverse selects `VK13` (Pause). Punctuation labels use US key names for orientation; the operating system's keyboard layout determines the produced symbol.

The independent reviewer derived the tables from original bytes before comparing them with the author's map. Parent replay passed 279 record/path assertions over 81 span selections and 596 keymap assertions over 200 selections. Span selections overlap and do not denote unique-function coverage. Parent REA analysis separately inspected the OP1 keyboard writer and both converter functions. No vendor program, firmware or emulator was executed.

## Runtime contract

An editable keyboard row must have type `2`, modifiers within `0..15`, one of the 94 approved usages and a zero reserved word. Unknown rows stay opaque and cannot be normalized by this editor. Basic-to-keyboard, keyboard-to-keyboard and keyboard-to-basic operations clone the complete 1024-byte body and change only the selected record's first six bytes; its opaque byte, all peer records and unrelated settings survive.

The existing descriptor gate, ownership, cancellation and connected-handle checks remain in force. A request captures usage and modifier values once, validates the displayed snapshot, performs a fresh stable complete preflight, sends at most one changed configuration, then checks status and independently rereads the complete body twice. A no-op sends no SET. No new save opcode or persistence claim is introduced.

Changing a keyboard binding requires another known Left click among physical buttons 1–5. If no known primary remains, a canonical keyboard row offers only Left repair; its keyboard fields are disabled. A direct identical no-op remains allowed. This is application policy, not an inferred firmware rule. Unknown auxiliary or wheel mappings cannot satisfy the primary guard.

The shared editor uses the adapter's optional modifier labels, preserving existing labels for other adapters. Endgame displays Ctrl/Shift/Alt/Win without implying laterality. It uses the existing typed keyboard command route, without a raw numeric command entry point.

## Validation status

The shared UI, command and draft checks pass 49/49; parent protocol/catalog/manifest integration passes 69/69. The implementation lane passed 163/163 targeted checks, then 8/8 in the final keyboard file after adding a test-only direct accessor case. TypeScript and targeted lint pass. Independent review found no material issue: parent replay passed 43 registered-session scenarios, 15,040 full-body codec placements and six actual mounted React scenarios through the typed command route. These runs overlap and are not added together as a single suite. This extension postdates the successful whole-project ninth verification snapshot.

[Machine-readable evidence](../../research/artifacts/endgame-keyboard-20261021.json)
