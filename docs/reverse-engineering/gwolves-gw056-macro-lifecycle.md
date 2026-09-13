# GW_056 firmware 0.0.9.4 macro lifecycle

This implementation is limited to the source-declared G-Wolves HTX Ultra/GW_056 mouse endpoints `33e4:5608` and `33e4:5617`, Feature report 0, with the mouse firmware read returning the exact native fingerprint **`00 00 09 04 56 08`** (version **0.0.9.4**). Other firmware retains its existing reviewed controls without macro commands. No vendor updater or mouse HID was executed for this work. The tests simulate the official firmware behavior; they are not hardware validation.

## Evidence

The current official [firmware pointer](https://www.mouse.fit/Config/GW_056/FWLINK.txt) resolves to [HTX_Ultra_54XG.zip](https://www.mouse.fit/firmware/HTX_Ultra_54XG.zip). Static extraction of the 0.9.04 mouse updater produces an Intel HEX image for the mouse. Every Intel HEX record checksum was validated. The application is Thumb code at virtual base `0x21800`.

The [machine-readable firmware facts](../../research/protocol-extraction/gwolves/gw056-macro-firmware-0904.json) record source SHA-256 values, byte ranges, virtual addresses, response layouts and remaining limits. They supersede the capacity, allocation and reference unknowns in [the earlier SDK/UI-only review](../../research/protocol-extraction/gwolves/gw056-macro-source-review.json). The official [SDK](https://www.mouse.fit/static/js/index-BvT4fMO1.js) and [model UI](https://www.mouse.fit/static/js/index-BM3jT5ry.js) were fetched again and matched the previously reviewed hashes.

## Capacity and storage

The native page-4 handler at `0x28e68` exposes a capacity read omitted by the host SDK: command `0x80` returns a 102,400-byte store and free bytes calculated from 25 bitmap entries of 4,096 bytes each. Commands `0x84` and `0x85` return the live directory count and IDs. The directory can contain 31 entries; the official GW_056 editor offers IDs 1–3.

The adapter reads the actual capacity and enumerates the entire directory. It reads sizes for all directory entries and bodies only for the three reviewed IDs within the supported size limit. It does not interpret an absent/oversized/unknown body as an empty macro.

Native allocation (`0x01`) deletes an existing ID before allocating its replacement. Native deletion (`0x02`) releases one bitmap block, and the allocator does not prove a contiguous free run for a larger body. The adapter therefore limits a macro body to **4,090 bytes**: a 4,096-byte native block minus its six-byte ID/size header. This is an implementation bound, not a claim that the device has only 4,090 macro bytes.

Macro writes require all live directory IDs to be in 1–3, all allocations to fit one block, and the actual bitmap free count to match that inventory. A foreign ID, oversized allocation, inconsistent bitmap, malformed macro reference or dangling reference disables macro writes. Unknown event syntax makes that slot unavailable for editing and deletion while preserving its bytes.

Applying a changed macro replaces the entire target slot, including its native metadata. Other slots and binding records are preserved. The source UI uses fixed slot labels; there is no native macro-name editor in this implementation.

## Typed event grammar

| Event | Native encoding |
| --- | --- |
| Ordinary key press/release | `02` / `03`, keyboard usage byte |
| Modifier press/release | `09` / `0A`, one mask from 1, 2, 4, 8, 16, 32, 64, 128 |
| Mouse button state | `01`, value 0, 1, 2, 4, 8 or 16 |
| Wheel | `10`, 1 for up or 255 for down |
| Delay | `20`–`23`, followed by a 1–4-byte unsigned big-endian delay |

Delay values span 0–4,294,967,295 ms, with the shortest valid width used for newly encoded events. Reads also accept valid longer-width delay encodings. The editor receives exact event byte costs and a maximum of 2,045 events, subject to the 4,090-byte bound. Ordinary keyboard usages come from the source's finite key table; modifiers are represented by their dedicated event type.

Official row editing permits separate and repeated presses/releases, so the parser validates the proven grammar without imposing an invented pairing rule. No raw packet editor or unreviewed event tag is exposed.

## Binding and deletion

The firmware persists one 203-byte user-settings record. Its seven native button IDs are `16,17,1,2,3,4,5`, each with two seven-byte binding records, for modes 0 and 1. The adapter scans all **14** records on settings index 1. It never probes hypothetical profile indexes 2 or 3.

The UI can bind reviewed physical buttons 1–5 to a populated, decoded macro slot while retaining a left-click binding. Source-defined macro bindings are:

| Mode | Type | Data |
| --- | --- | --- |
| Repeat | 16 | Big-endian slot ID, repeat byte 1–255 |
| Hold | 17 | Big-endian slot ID |
| Toggle | 18 | Big-endian slot ID |

The repeat count belongs to the binding. Hold and toggle use a normalized repeat value of 1 in the shared UI contract.

Deletion first restores the factory function for every reference to the selected slot, including hidden IDs and mode-1 records. Each repair is read back independently before continuing. Only then is the slot deleted. Replacement follows the same detachment sequence, allocates and writes the new body, verifies the complete state, then restores the original macro bindings and verifies again.

## Readback and failure behavior

Every operation uses the session queue, copies caller input before queuing, checks the displayed configuration against a new complete read, and verifies the receiver's declared companion identity. A macro-state read repeats both the complete bounded store and all native binding records; it also checks the ordinary five visible bindings and the firmware version.

Native responses preserve the request's target, command, slot, offset and count. The decoder checks the exact 64-byte Feature report, declared lengths and the source-proven echoes. Missing IDs return failure `0xA2`; they are not silently treated as empty. Empty slots are established by directory enumeration.

The UI's original writer uses 51-byte chunks and the reader uses 50-byte chunks. The adapter keeps these limits and never sends a zero-count final read. Native writes flush the scratch block only when the final body chunk is reached, so independent full-body readback occurs after all chunks have been sent.

Ignored allocation, ignored chunks, failed repairs, stale snapshots, altered unrelated slots, malformed echoes, receiver changes, cancellation or a readback mismatch stop the session. No speculative rollback, write retry or success publication follows a partial failure. The user must reconnect and inspect the actual device state; an interrupted replacement can leave repaired buttons or a partially replaced macro.

Reconnect and power-cycle persistence remain unverified on hardware. The firmware analysis identifies persistent settings and macro-directory writes, but it does not substitute for a physical power-cycle test.

## Keyboard and media additions

The GW_056 combine-key handler `Ra` directly assigns the SDK's `qa(keyCode, location)` result to the keyboard draft. Its `fe` helper directly registers that handler as the window keydown listener. Unlike the separately reviewed KOONE UI, this handler has no modifier-usage exclusion. Its 101 finite usages therefore include six left/right Ctrl, Shift and Alt usages. Four independent modifier checkboxes sum values 1, 2, 4 and 8, permitting all 0–15 shortcut masks.

Sixteen official consumer actions supplement the existing mouse/DPI/sensor actions: media player, play/pause, next, previous, volume up/down, mute, stop, calculator, computer, browser home/refresh, mail, browser, brightness up/down. They use source-defined type-5 big-endian consumer usages. The shortcut and finite-action paths share complete baseline/readback checks and preserve unknown bindings and the last left-click assignment.
