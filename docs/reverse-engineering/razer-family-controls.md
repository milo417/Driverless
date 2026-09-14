# Razer family controls and the browser transport boundary

The shared component contains 64 explicit USB command profiles. All are now eligible for a browser connection attempt when their actual HID configuration interface matches. This corrects an earlier mistake: Generic Desktop Mouse **Feature** reports have been permitted by Chromium since May 2023; mouse input/output restrictions do not prohibit that configuration transport. See the [Chromium and official Razer source findings](razer-browser-access-official-20260909.md) and [OpenMouse implementation comparison](razer-browser-access-upstream-20260909.md).

## Browser access and current DPI

The matcher accepts a 90-byte Feature report 0 on a Mouse, Consumer Control or vendor collection, including split report items and other input metadata. A sole known Mouse interface with no exposed Feature metadata can attempt the ordinary protocol GET handshake. A chooser entry or a successful open does not publish settings: the device must actually answer the configuration reads.

Viper V4 retains its captured full-stage and advanced-control path. Other models first read the separate current-DPI register with `04/85`, change it with `04/05`, and confirm using another `04/85`. The stored-stage query is optional; an unsupported or initially uninterpretable table does not prevent current DPI and polling from working. When a valid table is returned, existing stage edits and switching remain available. Each write compares current settings before applying and independently reads the affected values afterwards. Battery and charging support are handled separately.

Viper V3 Pro `1532:00c0/00c1`, Viper V2 Pro `00a5/00a6`, Viper Mini `008a` and Cobra `00a3` are among the upstream browser-tested paths. Those reports describe the upstream project's hardware tests; this project's new tests use synthetic devices. macOS opening failures now explain the browser's Input Monitoring permission rather than mislabeling the protocol as browser-blocked.

The original V3 receiver's 94-byte descriptor and its Mouse/Pointer collection tree remain in the regression tests. The corrected assertion admits its Feature channel. No mouse-input listener or output-report command is introduced by this Razer adapter.

## Source facts and per-endpoint parameters

Primary implementation references are pinned to OpenRazer commit `6820f9da169d354bc7e6e93a0aa8683a6bb75792`:

- [USB identity table](https://github.com/openrazer/openrazer/blob/6820f9da169d354bc7e6e93a0aa8683a6bb75792/driver/razermouse_driver.h).
- [Mouse operation routing](https://github.com/openrazer/openrazer/blob/6820f9da169d354bc7e6e93a0aa8683a6bb75792/driver/razermouse_driver.c): polling read/write, DPI stages, battery, charging and per-device delays.
- [Command field layouts](https://github.com/openrazer/openrazer/blob/6820f9da169d354bc7e6e93a0aa8683a6bb75792/driver/razerchromacommon.c): 90-byte reports, legacy/extended polling and fixed 38-byte stage tables.
- [Model limits and capabilities](https://github.com/openrazer/openrazer/blob/6820f9da169d354bc7e6e93a0aa8683a6bb75792/daemon/openrazer_daemon/hardware/mouse.py): inherited DPI ceilings, rates and telemetry capabilities.

No upstream implementation was copied; the TypeScript codec encodes protocol facts independently. Public source files and captures were only read, never executed. The checked source hashes are:

| Source | SHA-256 |
| --- | --- |
| `mouse.h` | `7a34037673253eb5e75889333a3e63dd59924cc7a9b5c14b294a2ee40947b336` |
| `mouse.c` | `73ccf9e31d04db2d6a4b300376d3545d14c10ff7ae417bf4d11fa18e60ebb0ff` |
| `common.c` | `3aeaf974d3ecd5b6b3fd405dc22a4383dc1951e1f3c64824f1bdcf4caf852829` |
| `mouse.py` | `c36180167f3f07f2299eb2653dd171ce6086a5cb0c30a898d9ee2be3dc3c4c03` |
| `v3-wired.txt` | `4a7b7c63c9e22dd04d32f0aa0f118000c806203a5c9abbea7caf10d511802570` |
| `v3-wireless.txt` | `bb1d03c2aa47c8eb4b011873937a17729fef4687389cc19bb7321b102eeb63da` |

The table below describes the implemented endpoint command profiles. USB vendor is `1532` throughout. W means wired; R means dedicated receiver. Upstream-defined rates are intersected with the rates actually implemented by that endpoint's polling command. In particular, 250 Hz advertised by the Pro Click V2 daemon is omitted because its routed legacy command has no supported 250 Hz code. Shared HyperPolling receiver `00b3` is omitted because its identity does not establish the paired mouse's DPI ceiling; Orochi Bluetooth `0095` is omitted because USB transport evidence cannot establish Bluetooth framing.

| Model | Endpoint IDs | DPI ceiling | Polling options by endpoint |
| --- | --- | ---: | --- |
| Razer Lancehead | `0059` W, `005a` R | 16000 | `0059`: 125/500/1000; `005a`: 125/500/1000 |
| Razer Lancehead TE | `0060` W | 16000 | `0060`: 125/500/1000 |
| Razer Atheris | `0062` R | 7200 | `0062`: 125/500/1000 |
| Razer Basilisk Essential | `0065` W | 6400 | `0065`: 125/500/1000 |
| Razer Lancehead Wireless | `006f` R, `0070` W | 16000 | `006f`: 125/500/1000; `0070`: 125/500/1000 |
| Razer Pro Click | `0077` R, `0080` W | 16000 | `0077`: 125/500/1000; `0080`: 125/500/1000 |
| Razer Viper | `0078` W | 16000 | `0078`: 125/500/1000 |
| Razer Viper Ultimate | `007a` W, `007b` R | 20000 | `007a`: 125/500/1000; `007b`: 125/500/1000 |
| Razer DeathAdder V2 Pro | `007c` W, `007d` R | 20000 | `007c`: 125/500/1000; `007d`: 125/500/1000 |
| Razer Basilisk X HyperSpeed | `0083` R | 16000 | `0083`: 125/500/1000 |
| Razer Viper Mini | `008a` W | 8500 | `008a`: 125/500/1000 |
| Razer DeathAdder V2 Mini | `008c` W | 8500 | `008c`: 125/500/1000 |
| Razer Naga Pro | `008f` W, `0090` R | 20000 | `008f`: 125/500/1000; `0090`: 125/500/1000 |
| Razer Viper 8KHz | `0091` W | 20000 | `0091`: 125/500/1000/2000/4000/8000 |
| Razer Orochi V2 | `0094` R | 18000 | `0094`: 125/500/1000 |
| Razer Naga X | `0096` W | 18000 | `0096`: 125/500/1000 |
| Razer Basilisk V3 | `0099` W | 26000 | `0099`: 125/500/1000 |
| Razer Pro Click Mini | `009a` R | 12000 | `009a`: 125/500/1000 |
| Razer DeathAdder V2 X HyperSpeed | `009c` R | 14000 | `009c`: 125/500/1000 |
| Razer Viper Mini SE | `009e` W, `009f` R | 30000 | `009e`: 125/500/1000; `009f`: 125/500/1000/2000/4000/8000 |
| Razer DeathAdder V2 Lite | `00a1` W | 8500 | `00a1`: 125/500/1000 |
| Razer Cobra | `00a3` W | 8500 | `00a3`: 125/500/1000 |
| Razer Viper V2 Pro | `00a5` W, `00a6` R | 30000 | `00a5`: 125/500/1000; `00a6`: 125/500/1000 |
| Razer Naga V2 Pro | `00a7` W, `00a8` R | 30000 | `00a7`: 125/500/1000; `00a8`: 125/500/1000 |
| Razer Basilisk V3 Pro | `00aa` W, `00ab` R | 30000 | `00aa`: 125/500/1000; `00ab`: 125/500/1000 |
| Razer Cobra Pro | `00af` W, `00b0` R | 30000 | `00af`: 125/500/1000; `00b0`: 125/500/1000 |
| Razer DeathAdder V3 | `00b2` W | 30000 | `00b2`: 125/500/1000/2000/4000/8000 |
| Razer Naga V2 HyperSpeed | `00b4` R | 30000 | `00b4`: 125/500/1000 |
| Razer DeathAdder V3 Pro | `00b6` W, `00b7` R, `00c2` W, `00c3` R | 35000 | `00b6`: 125/500/1000; `00b7`: 125/500/1000; `00c2`: 125/500/1000; `00c3`: 125/500/1000 |
| Razer Viper V3 HyperSpeed | `00b8` R | 30000 | `00b8`: 125/500/1000 |
| Razer Basilisk V3 X HyperSpeed | `00b9` R | 18000 | `00b9`: 125/500/1000 |
| Razer DeathAdder V4 Pro | `00be` W, `00bf` R | 45000 | `00be`: 125/500/1000/2000/4000/8000; `00bf`: 125/500/1000/2000/4000/8000 |
| Razer Viper V3 Pro | `00c0` W, `00c1` R | 35000 | `00c0`: 125/500/1000; `00c1`: 125/500/1000/2000/4000/8000 |
| Razer DeathAdder V3 HyperSpeed | `00c4` W, `00c5` R | 26000 | `00c4`: 125/500/1000; `00c5`: 125/500/1000 |
| Razer Pro Click V2 Vertical Edition | `00c7` W, `00c8` R | 30000 | `00c7`: 125/500/1000; `00c8`: 125/500/1000 |
| Razer Basilisk V3 35K | `00cb` W | 35000 | `00cb`: 125/500/1000 |
| Razer Basilisk V3 Pro 35K | `00cc` W, `00cd` R | 35000 | `00cc`: 125/500/1000; `00cd`: 125/500/1000 |
| Razer Pro Click V2 | `00d0` W, `00d1` R | 30000 | `00d0`: 125/500/1000; `00d1`: 125/500/1000 |
| Razer Basilisk Mobile | `00d3` W, `00d4` R | 18000 | `00d3`: 125/500/1000; `00d4`: 125/500/1000 |
| Razer Basilisk V3 Pro 35K Phantom Green Edition | `00d6` W, `00d7` R | 35000 | `00d6`: 125/500/1000; `00d7`: 125/500/1000 |
| Razer Viper V4 Pro | `00e5` W, `00e6` R | 50000 | 125/500/1000/2000/4000/8000 |

## Validation and remaining limits

The Razer regression suite exercises all 64 profiles using the actual session implementation. Additional batch cases cover all 62 classic profiles with a sole Mouse interface, absent Feature metadata, unsupported stage tables, separate current-DPI writes, independently readable battery with unsupported charging, and fresh-session readback. V4 capture vectors and controls remain covered.

The catalog marks these as experimental protocol candidates. Actual browser/OS access, the selected interface and successful GET replies determine availability. Shared receivers without established paired-mouse identity remain separate work.

For upstream stage replies, documented one-based stage IDs and the five-stage bounds are checked; nonzero per-stage reserved bytes are retained and emitted unchanged. Unused slot and report padding are not interpreted as settings. V4 retains its stricter capture-established zero padding. Stage tables with no active stored stage, unsupported ranges or malformed replies fail before exposing controls. DPI input retains the application's conservative minimum of 100 and integer increments; the model maximum comes from the source and any firmware quantization causes readback mismatch rather than success.

Fixed transaction bytes are routing facts, not a freshness guarantee. Serialized transfer/readback and stale snapshot checks remain in place, and no hardware verification is claimed. The two-write extended polling operation can partially take effect if the second write fails; the session terminates without publishing success and requires reconnection. The protocol has no independently established active-profile field, so no profile, remapping, lighting, firmware, lift-off, debounce or other unimplemented controls are exposed.
