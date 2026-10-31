# Original firmware mining — 2026-10-14

This pass follows the original firmware bytes behind the public hyperdrako lead and applies the same evidence-driven method to retained Razer, Chilkey, and WLmouse images. Static source/firmware observations, host implementation tests, and physical hardware acceptance are kept separate. No device writes, flashing, downloaded vendor-program execution, or custom firmware installation occurred.

| Family | New result | Host outcome |
|---|---|---|
| KO-ONE | Original Hyper/X-Y getters and setters, profile fields, RAM startup copies, separate press/release debounce state and timeout rescheduling | Original Hyper and independent X/Y controls implemented with complete preflight/readback; scalar edits preserve Y; unknown asymmetric state blocks ambiguous writes |
| KO-ONE table boundary | Original SET clamps stored count to five but still copies the requested number of pairs; a sixth pair overwrites polling/MotionSync/angle-snapping/ripple bytes | Table encoder capped at five; structurally valid anomalous larger tables retain telemetry but disable DPI-related writes |
| Razer DeathAdder V3 Pro | `FE/32` other-than-1/2 path issues MCU `SYSRESETREQ`; `FE/70`, `FE/71`, `FE/F1` trace to radio test configuration/counters | Research correction only; indirect sensor restoration after restart remains hardware-unverified |
| Chilkey Glacier LW WJ006/WJ007 | Correct family attribution, near-identical auxiliary MCU pairs, primary firmware command → profile Boolean → sensor register → deferred persistence | Research only; exact UI naming and sensor model mapping remain unresolved |
| WLmouse BEAST G | Official model/SDK identity, vector table after an image prefix, internal sensor queue Boolean and DPI register writes | Research only; wire command → profile → internal queue connection remains unresolved |

The payload inventory contains **787 retained firmware-file SHA identities** across 1,468 retained paths, from 1,875 candidates. Counts distinguish original file encodings from decoded program bytes. Most candidate URLs still require acquisition-chain validation; the inventory does not call all files fully attributed, decoded, or unencrypted. A historical Razer-derived image was explicitly excluded during independent review. All 69 retained Intel HEX identities passed record/checksum/address-map validation: 52 contiguous and 17 sparse, with no conflicting overlaps.

Detailed evidence:

- [KO-ONE native firmware](koone-firmware-mining-20261014.md) and [implemented stock controls](koone-stock-controls-20261014.md).
- [Razer native firmware](razer-firmware-mining-20261014.md).
- [Chilkey native firmware](chilkey-firmware-mining-20261014.md).
- [WLmouse native firmware](wlmouse-firmware-mining-20261014.md).
- [Inventory and remaining formats](firmware-inventory-20261014.md).

SpeedClick remains deferred until its switch-type capability domain is established. Profiles 2/3 and custom hyperdrako commands are not introduced as stock features. The next useful research targets are exact Chilkey SDK/UI associations, KO-ONE SpeedClick initialization/variant mapping, the WLmouse wire-command-to-worker connection, and source-container attribution for unresolved raw files.

Validation is recorded in `research/artifacts/firmware-mining-20261014.json`. An initial complete verifier run was deliberately interrupted after the newly recovered five-stage boundary required a host guard; its isolated PostgreSQL instance was stopped. The final validation record identifies the tested input hashes and outcome. Synthetic host tests do not claim new physical hardware acceptance.

Validation completed across separate runs. The complete application run passed **6,385 of 6,392 tests**, with zero skips and seven failures caused by obsolete KO-ONE synthetic peers. After correcting only those fixtures, the **complete old and new KO-ONE suites passed all 122 tests**, including each previously failing case and the 17 new cases. Runtime code was unchanged between these runs. TypeScript, VPS/SSR builds, **35 offline Python tests**, research/coverage snapshot checks, and the Cloudflare production build all passed. Real PostgreSQL integration passed; the isolated database was stopped and its socket removed. The original full-verifier failure is retained in the evidence, rather than represented as a single green full run. The coverage-description changes separately passed 13 existing tests.
