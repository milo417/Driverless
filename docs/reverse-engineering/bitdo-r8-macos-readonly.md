# Retro R8: macOS V2 1.0.20 offline callback-body readers

Status: experimental static implementation with synthetic validation. No device admission, runtime integration, hardware verification, live GET, SET or session is provided.

## Source boundary

The source is the ARM64 slice of the saved `8BitDo Ultimate Software V2` Mach-O, SHA256 `0f2cc44f77e84c6008492de8417ebd1ced05f446746b840b2809995de4f6f255`. The full source and absolute original paths are indexed in `output/reviews/brand-parallel-20260912/pro/8bitdo/INPUT_MANIFEST.json` and `MACOS_INPUT_OBSERVATION.json`.

The application class is `_TtC27_BitDo_Ultimate_Software_V212MouseManager`. Its reflected callback fields identify `dpiCallback` at instance offset `0x78` and `reportRateCallback` at `0xc8`. The decoder functions directly load and invoke those callback fields. The class and method addresses were resolved from this Mach-O's chained fixups, Objective-C metadata and Swift class descriptors. No vendor code was loaded or executed.

## Parsed bodies

| Function | Body requirements | Returned values | Preserved bytes |
| --- | --- | --- | --- |
| `parseBitdoR8MacosDpiCallbackBody` | At least 18 bytes | Opaque LE prefix word at 0; six raw LE words at 4, 6, 8, 10, 12, 14 | Entire input, including 2, 3, 16, 17 and any tail |
| `parseBitdoR8MacosRateCallbackBody` | At least 16 bytes; complete `4 + 2*count` span | Count byte at 0; opaque byte at 1; count raw LE words from 4 | Entire input, including 2, 3 and unused tail |

The rate helper traps when its byte-offset computation reaches index 126. The reader rejects counts above 126 and rejects truncated arrays before reading values. This limit describes source helper arithmetic. It does not establish a device-supported number of rate settings. The DPI prefix word and rate prefix byte retain opaque names because their full UI meaning has not been established. No unit, scaling, enumeration, default or accepted configuration range is invented.

`copyBytes()` returns an independent copy of the full supplied body. The parsed result and value array are frozen. Input mutation and returned-copy mutation cannot alter a parsed snapshot. These are ordinary memory snapshots; they do not prove freshness of device state.

## Locatable evidence

All addresses below are unslid ARM64 virtual addresses. Static assembly and span hashes are under `pro/8bitdo/macos`.

| Evidence | Location |
| --- | --- |
| DPI helper | `0x1000e6e00..0x1000e6f68`, original absolute file offset 11103744; `dpi-rate-responses/1000e6e00.asm` |
| DPI length and word reads | `0x1000e6e24`, `0x1000e6e34..0x1000e6e78` |
| DPI callback and prefix packing | `0x1000e6f14..0x1000e6f34` |
| Rate helper | `0x1000e7010..0x1000e71bc`, original absolute file offset 11104272; `dpi-rate-responses/1000e7010.asm` |
| Rate length, count and LE words | `0x1000e7034..0x1000e70b8` |
| Rate callback | `0x1000e715c..0x1000e7180` |
| Callback-body dispatch | `mouse-response-header/1000e67b4.asm`, `mouse-response-dispatch/1000e4b1c.asm` |
| Callback field names | `mouse-fields-vtable.json` |

The native header reader checks at least four bytes, reads positions 0..3, masks byte 0 with `0x1f`, constructs a packed dispatch key, and sends the remainder through the callback-body path. Its helper `0x1000e99a4` slices from the supplied position 4 to the Data end. This parser deliberately accepts the callback body directly. It does not guess where a platform transport includes or removes the HID report ID.

MouseManager's DPI and rate read-entry functions install their respective callbacks and pass packed constants `0x01120601` and `0x010d0601` to `0x10030e4bc`, then reach MouseDevice's sender. These are verified call arguments. The builder's full framing/closure and mode-specific transport chain are not claimed complete. No request encoder is exported.

## Unsupported operations

No device or receiver VID/PID, interface matcher, raw HID report parser, transport adapter, response correlation, generation counter, timeout, close, stale-state protection, writer or independent reread has been admitted. ACK success cannot become state verification through these helpers. Passing arbitrary bytes to a pure parser does not identify a mouse or establish read success.

The Windows V1.35 batch has only metadata-level evidence and a preserved exact stop. Its native export/body mapping remains stopped. No Windows/macOS byte equality or shared codec is asserted. R8, R8 Xbox and R8 Forest product names do not admit any individual model to runtime support.

Software configuration is limited to wired and 2.4G according to the saved official material. Bluetooth configuration is excluded. The official macOS requirement is 13.0+, separate from the app's minimum load-version metadata of 12.0.

## Validation boundary

`research/tests/fixtures/bitdo-r8-macos-readonly.json` contains analyst-authored synthetic byte strings and independently transcribed expected integers. They were not captured from hardware or produced by an encoder under test. `research/tests/hid-bitdo-r8-macos-readonly.test.mjs` checks decoding, truncation, unknown-byte retention, source arithmetic bounds, frozen values and snapshot isolation. It creates no fake or live transport because no transport behavior is implemented. Actual outcomes are retained in `TARGETED_TEST_RESULT.json` and the corresponding log files; brand-only type checking is separate.
