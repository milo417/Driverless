# Fantech experimental ControlHub source profiles

Status: unregistered, injected-port ordinary configuration only. No new hardware support count is claimed. The stage delivery is under `output/reviews/oem-expansion-20260912/pro/fantech-teevolution/`.

## Byte-supported reuse

`NATIVE_COMPONENT_COMPARISON.json` records byte-identical `Mouse Drive Beta.exe` files for the selected ARIA II Pro and HELIOS II Pro S packages: SHA-256 `f59265cd11e6c816627007b8151a038e8851aef559e96bd9d98dcbecba3e5832`. The matching application bytes establish that the extracted ARIA II Pro embedded components also occur in the selected HELIOS II Pro S binary.

`EMBEDDED_HID_DERIVATION.json` records identical Fantech ARIA II Pro and Teevolution Terra HID components: x86 SHA-256 `09bb39ac086ddba379fcb9caf4bae88afb3033117075af9c8fbba4a6ee6720fc`, x64 SHA-256 `abbc0a8175fe91471ae6e082abacd69137ac725f22079104478e6ff0b7a9e6e1`. Reuse is limited to the lane-owned experimental codec/session and the exact source profiles below. Whole application equality with Terra is not claimed.

| Source profile | Package and internal version | Identity | DPI source limit |
| --- | --- | --- | --- |
| ARIA II Pro XD7V2P | Official package 1.1; internal INI 1.0.0.43 | VID `3554`, wired PID `f5a5`, receiver PID `f523`, CID 13, MID 8 | 3395, 50–26000 in 50-DPI steps |
| HELIOS II Pro S XD3V3 4K8K | Package and INI 1.2.0.43 | VID `3554`, wired PID `f5a5`, receiver PID `f523`, CID 13, MID 5 | 3395, 50–26000 in 50-DPI steps; 26100–32000 in 100-DPI steps |

Exact evidence: `fantech-aria2-pro-Config.ini.txt:3-10,28-40` and `fantech-helios2-s-Config.ini.txt:3-10,29-41`. An identical VID/PID cannot select between these models. `createFantechExperimentalSession` requires an explicit source-profile key and the repeated CID/MID identity check. Firmware bytes remain opaque and are checked for changes; `not-classified` does not assert an early/current-batch classification.

## Included work and exclusions

`research/protocols/fantech-controlhub-experimental.ts` delegates to the owned Teevolution core, preserving the separate model and sensor ceilings. It exposes the same experimental full-snapshot, per-field edit, independent readback, identity and failure-recovery behavior described in `expansion-teevolution-controlhub.md`. DPI, raw timing/sensor/effect fields and known binding, shortcut and macro record codecs are available only through the injected port. Three-key shortcut writes are enforced at the session boundary. Source storage slots and raw field codes do not imply all controls are enabled on both products.

No real wired or receiver connection is claimed. A 1 kHz wired source connection cannot request 8 kHz merely because another family member uses the same DLL. The connection-code limits still need a model/firmware-specific admission review. Bluetooth configuration is not implemented. The INI's `DPIMaxGrade=4`, hidden lighting controls and other model-facing options remain explicit integration gaps.

Old ARIA Kailh/Huano/Atomic XD7, ARIA II non-Pro, ARIA E, older HELIOS 1K/4K, HELIOS Go, early/current production variants and JP versions are not aliases for these two profiles. Legacy Fantech XD7 and Teevolution ARIA have different native `OemDrv.exe` hashes. The older Teevolution HELIOS II Pro embedded DLL hashes also differ. Their materials remain available for separate future brand tasks; this stage does not extend configuration writes to them.

`FANTECH_WEB_COMPONENT_EVIDENCE.json` retains official model-to-web-entry links and static component clues. QMK-hosted programs cover the saved Yari Pro/Yari E/Tanto Pro references; YXT-hosted programs cover Crypto II WIRELESS/Helios Neo references. The saved lexical HID/API clues do not establish either stack as this ControlHub family. KANATA's link resolves to a native package despite its web-driver label. No web program was executed or registered. Pairing, update, patch and manual records remain distinct from ordinary configuration packages.

## Verification, incident and continuation

Five Fantech-specific tests cover the two profile DPI ceilings, mismatched MID rejection, rejection of legacy/unknown names and unrelated endpoint IDs, and the wired 1 kHz limit. They run alongside the common Teevolution synthetic suite. The final combined run has 52 passes and zero failures; this is not 52 devices. All three explicit TypeScript entry checks passed. Exact commands, timestamps, exits, logs and input hashes are in `validation-03/RESULT.json`; earlier failed and older passed attempts are retained.

The prior static `monodis --output` invocations emitted 41 embedded resources outside lane ownership. `SCOPE_INCIDENT_01.json` preserves the violation. Root subsequently moved them unchanged to its quarantine; `ROOT_REMEDIATION_VERIFICATION.json` already verified the 41 recorded hashes. Recovery did not repeat extraction, movement or that verification. No pre-invocation root-file baseline exists, so preservation of the observed outputs does not prove preexisting contents were unaffected.

No registry, runtime, shared types, dependency files, UI, catalog or shared service was changed by this recovery. The next Fantech task is independent: preserve the exact model/region/batch source records while resolving one legacy ARIA or other assigned native family. Any future edit to the Teevolution-prefixed core requires explicit ownership coordination; this handoff grants no shared-file write authority.
