# Turtle Beach Swarm II R01: component gaps

Status: experimental offline metadata readers, unregistered. No physical mouse protocol has been added.

## Provenance and application scope

The source handoff is `output/reviews/oem-expansion-20260912/turtlebeach/HANDOFF.md`; its `SOURCES.json` SHA-256 is `4e2657ab7572bcb5876400fc1906640940a1801090291cf5127c3f96f66da28d`.

The retained public application metadata identifies Swarm II 1.0.0.55, released 2026-09-10. Its archive SHA-256 is `3c0090ecf95e12fa893c994596c02f9d2fb3fce4721dbed2a31d962c83b3a741`, and installer SHA-256 is `7615e367f67d2b533b87791a8fb3bd873b849b3100fe6aca2cbf8c70bc97c9c7`. No vendor program was executed or installed.

The public relationship is model support page to details API, Software ID 319, and shared application download ID 451. The saved visible links point to the shared application and QIG documents. They do not disclose a per-model plugin filename or a per-model plugin binary URL. No CDN path is guessed.

## Model component metadata

| Support ID / identity | Component label | Latest declared component version | Release |
| :--- | :--- | :--- | :--- |
| 454 / Command Series MC7 | Mouse | 0.0.0.7 | 2026-09-02 |
| 453 / Command Series MC5 | Mouse(0x5030) | 0.0.0.2 | 2026-09-10 |
| 452 / Command Series MC3 | Mouse | 0.0.0.6 | 2026-09-10 |
| 330 / Burst II Air | Device | 1.0.0.16 | 2026-05-28 |
| 428 / Burst II Pro | Mouse | 0.0.0.10 | 2026-05-28 |
| 383 / Kone II | DEVICE | 1.0.0.9 | 2026-05-06 |
| 384 / Kone II Air | DEVICE | 1.0.0.12 | 2026-05-19 |
| 255 / Roccat Kone XP Air | Device | 1.0.0.18 | 2026-05-28 |
| 255 / Roccat Kone XP Air | Transmitter | 1.0.0.4 | 2024-12-10 |
| 340 / Kone XP Air | Mouse | 1.0.0.18 | 2026-05-28 |
| 336 / Pure Air | Mouse | 1.0.0.15 | 2026-05-28 |
| 337 / Pure SEL | Mouse | 1.0.0.12 | 2026-05-28 |

These are 11 public page identities and 12 declared component branches. Labels such as `Mouse(0x5030)` are opaque source strings, without a proven VID/PID interpretation. Component versions are not asserted to be firmware versions. The two Kone XP Air page identities retain their separate provenance. Legacy ROCCAT Swarm entries on page 255 remain separate from Swarm II; an old adapter is not reused to claim new support.

## Saved installer listing and version records

`SWARM55_INSTALLER_LISTING.txt`, SHA-256 `ae8ba604f028dcbb80a302e83007dfcd2402f07ae6c9d7e4806c4db3d7a5e30a`, contains 105 member paths. Only `QT_LIBRARY` and `SWARM_II` appear as `Data/Devices` subdirectories. No separately identifiable per-mouse plugin is provided by that listing. Opaque embedded resource contents were not examined.

The three version records are deliberately separate: application 1.0.0.55, a blank `Data/MetaData/SWARM_II/version.ini` version, and Qt library 6.5.3.1. Numeric compatibility sections remain opaque internal identifiers. `TurtleBeach\VirtualHID` in the retained INF describes a virtual driver and supplies no physical mouse identity. Its older Windows references do not broaden the application's OS scope.

## Manual references and limits

The lane extracted text from 11 retained QIG files with individual commands, exit codes and source/output hashes in `EXTRACTION_LOG.json`. Manual defaults never become current hardware state.

Burst II Air, Kone II, Pure Air and Pure SEL explicitly describe physical config modes for polling, LOD and debounce. Kone II, Pure Air and Pure SEL also describe physical lighting controls. These are local manual references only. A manual that does not qualify a setting by connection cannot establish the same capability over USB, the receiver and Bluetooth.

MC7 has an onboard display reference, including settings and widgets; some widgets require running Swarm II and depend on firmware. MC5 and MC3 have physical DPI and profile-cycle references. Their documented USB rates are not Bluetooth rates. Exact connection and feature qualifications for every page are in `MODEL_FEATURE_MATRIX.json` and `TURTLEBEACH_MODEL_MATRIX.md`.

Burst II Pro text extraction exited 0 but produced only a form feed. Its connection and physical settings therefore remain unresolved here. Later stateless web access to four exact QIG URLs for MC7, MC5, MC3 and Burst II Pro was explicitly rejected and stopped. No alternate access method was used. Earlier local text evidence is retained without claiming later visual verification. See `FAILURES_AND_STOPS.json` for the exact targets.

## Reader implementation and testing

`research/protocols/turtlebeach-swarm2-source-evidence.ts` parses retained JSON, INI and installer-listing text. It has no network, native process, HID or runtime registration path. Source unknown fields and complete component histories are preserved. The reader takes the first declared version entry as source ordering, without claiming to independently determine the newest release.

The focused suite covers all model fixture hashes, separate application/component identities, legacy separation, missing and malformed data, blank versions, opaque compatibility values, saved package classification and untrusted source text. The combined lane result is 38 passing tests and a passing explicit two-module TypeScript check; all 12 frozen test/toolchain inputs match before and after.

`MISSING_COMPONENTS.json` specifies every missing label/version, its exact source selector, public acquisition relationship and unknown binary fields. Ordinary host configuration remains stopped for insufficient evidence. No synthetic HID transport, request echo or ACK is used to manufacture success.

## Binding stops and independent next work

All four Return17 targets remain closed: old mixed ROCCAT directory navigation, the cancelled microtask 0..18 probe, Swarm II PE/Qt resource registration analysis, and the HID-export/CDN-separator combined extraction. The newer package does not reopen them.

A later independent task can review separately supplied legitimate official per-model component originals or a separately published ordinary configuration specification. It must retain exact model, firmware and connection identities and establish full GET, conservative SET, preservation of unknown bytes, pre-write comparison and independent post-write GET. That task cannot redo a closed target through different names, tools, packages, methods, sessions or delegation.
