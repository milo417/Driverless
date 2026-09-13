# Pulsar public driver research

Research date: 2026-09-07. Evidence is static analysis of files downloaded from Pulsar's international website. No manufacturer program was executed and no mouse was available. Manufacturer JavaScript, firmware and installers are excluded from the project archive. Download hashes and exact byte locators are recorded in `research/artifacts/pulsar.json`.

## Sources and outcome

- [Official software catalog](https://www.pulsar.gg/pages/download) links both the browser driver and separate Windows packages.
- [Bibimbap](https://bbb.pulsar.gg/) exposes three mouse routes: `/cMouse`, `/vMouse`, and `/zywoo`. This investigation downloaded the first two applications and their entry configuration.
- [Official compatibility guidance](https://support.pulsar.gg/hc/en-us/articles/58654774641433-Bibimbap-is-not-detecting-my-mouse) says compatibility must be checked per model and lists Chrome and Edge.
- [Official pairing instructions](https://support.pulsar.gg/hc/en-us/articles/58405649170329-How-to-pair-mouse-with-dongle-using-Bibimbap) describe receiver authorization, holding three mouse buttons, and starting pairing in Bibimbap. This establishes an official workflow, not successful pairing in Driverless.

The downloaded applications expose different protocols. A vendor ID alone cannot select one. The home configuration places `3710:9502` and `3710:9503` in both cMouse and vMouse groups. Neither overlapping identity is enabled by this research adapter.

## vMouse: report 14

Source: [vMouse application](https://bbb.pulsar.gg/vMouse/assets/index-CxlQeYOV.js). The bundle embeds an eS Xlite record identifying mouse PID `9604` and receiver PID `5602`; [home configuration](https://bbb.pulsar.gg/cfg.json) assigns both to vMouse under VID `3710`. Other default filters and fallback names are not used as model proof.

The read-only candidate scope is therefore exactly:

| VID:PID | Evidence mapping | Required follow-up |
| --- | --- | --- |
| `3710:9604` | Pulsar eS Xlite mouse | Device-reported mouse PID must equal `9604` |
| `3710:5602` | Pulsar eS Xlite receiver | Same mouse PID plus wireless connected state |

The required collection is vendor usage page `FF05`, usage `0001`, with one unambiguous feature report `0E` containing 504 payload bits. The manufacturer has broader vendor and output-report fallbacks. Driverless does not implement those fallbacks.

### Packet fields

`sendFeatureReport(14, payload)` sends 63 payload bytes. The report ID is supplied separately.

| Payload offset | Meaning |
| --- | --- |
| 0 | Header `A5` |
| 1 | Command |
| 2 | Request operation: `01` read, `02` write |
| 3 | Declared command payload length |
| 4 onward | Arguments; remaining bytes zero |

`receiveFeatureReport(14)` returns either 63 bytes or 64 bytes including a leading `0E` in the vendor implementation. Normalize only these exact layouts. Match the header, command and declared payload length. Command `FF` means keep polling; matching response field 2 equal to `03` also means keep polling. Other response status meanings are not documented in the source. The independent parser conservatively accepts field 2 values `00`, `01`, `02` as candidate data responses, rejects higher unknown values, and never treats these values as authenticated identity or completed writes.

The vendor implementation spaces queued commands by 80 ms. It falls back to output report 14 and then a legacy report 8 when feature sending fails. Those fallbacks risk crossing protocol families and are excluded.

### Read operations

Offsets below refer to the normalized 63-byte response, including its four-byte header.

| Command | Declared length | Interpretation |
| --- | --- | --- |
| `01` | 2 | Firmware low byte at 4, high byte at 5; display raw hexadecimal version |
| `02` | 2 | DPI stage count at 4 and active stage at 5; stages are 1-based, maximum six |
| `04` | 6 | Request selected stage at 4; response stage at 4, XY binding flag at 5, X at 6..7 LE, Y at 8..9 LE |
| `07` | 1 | Rate index at 4: 0=125, 1=500, 2=1000, 3=2000, 4=4000, 5=8000 Hz |
| `0A` | 2 | Attached mouse PID at 4..5 LE |
| `0B` | 1 | Battery at 4, in 5 percent units; `FF` means not ready |
| `0D` | 2 | Receiver firmware low/high bytes |
| `0F` | 1 | Wireless state: 1 connected, 0 disconnected |
| `10` | 1 | Charging flag at 4 |
| `14` | 1 | Active profile at 4; UI recognizes profiles 1 through 4 |

Read identity and wireless state first. A receiver with no connected mouse must stop before querying settings. Read identity, profile, stage selection and wireless state again before publishing a snapshot. This detects several practical races; it provides no cryptographic identity proof and cannot detect every change that occurs and reverses between queries. All exposed values come from validated responses, with unavailable battery represented as null.

The source contains write operations for settings, factory reset and pairing. Pairing command `1A` uses operation 2 with a declared length of 1 and zero arguments. Its UI reports success after transport submission without verifying that a new mouse has paired. No write, reset, firmware or pairing command is enabled in this adapter.

## cMouse: report 8

Source: [cMouse application](https://bbb.pulsar.gg/cMouse/js/app.7df3eacb.js), [model configuration](https://bbb.pulsar.gg/cMouse/cfg.json).

This application uses output report 8 with a 16-byte payload and input reports with the same ID. The source matches one input report and one output report in a collection, but does not establish a precise usage page. It must remain a research candidate until descriptors are supplied.

| Offset | Meaning |
| --- | --- |
| 0 | Command |
| 1 | Response status, zero handled as successful |
| 2..3 | Flash address in big endian for command 8 |
| 4 | Argument or flash chunk length |
| 5 onward | Arguments or data |
| 15 | Checksum |

The transmitted checksum is `(0x55 - 8 - sum(payload[0..14])) & 0xFF`, including the separately supplied report ID 8 in the sum. No vendor code was copied to implement this formula.

Commands observed: identity `01`, online state `03`, battery `04`, enter pairing `05`, pairing result `06`, flash write `07`, flash read `08`, factory reset `09`, profile read `0E`, profile write `0F`, mouse version `12`, receiver version `1D`.

Identity sends four random bytes followed by four zeros. Returned bytes 9, 10 and 11 are CID, MID and connection type. Type 2 indicates wired 1K; type 3 wired 8K; types 0/1/4/5 indicate receiver 1K/4K/2K/8K. The source labels the command EncryptionData but does not validate a cryptographic challenge, so Driverless cannot infer authenticated device identity from it.

Battery fields are percentage at 5, charging at 6, voltage at 7..8 big endian. The vendor UI further smooths battery values; research telemetry should retain raw data. Flash reads use up to ten data bytes per response. Settings offsets include rate 0, stage count 2, active DPI 4, LOD 10, packed DPI data 12, debounce 169, motion sync 171 and sleep 173. DPI decoding depends on the configured sensor and model; the byte fields must not be treated as a universal direct DPI integer.

The cMouse pairing request sets command 5, length 2, zero bytes at 5 and 6, and CID selector bytes `57 77 78 79 82 83` at 7..12. This differs from the homepage pairing implementation, which writes just one CID byte at offset 7. Pairing polling uses command 6 approximately once per second, response status at 5, remaining time at 6, with 1 pairing, 2 failed and 3 successful, and a 20-poll cap. These differences require physical captures and firmware-specific confirmation before enabling either path.

## Windows installer

The actual [Fusion 1.0.5.4 ZIP](https://www.pulsar.gg/cdn/shop/files/PulsarFusionDrvSetup_1.0.5.4.zip?v=10356048386053902801) was downloaded and inspected as an archive. It contains `PulsarFusionDrvSetup_Ver1.0.5.4.exe`, 7,413,888 bytes. Static PE inspection identifies a 32-bit x86 Windows GUI executable and an Inno Setup 6.3.0 container. The embedded installer header begins at file byte 6,528,700. The installed application payload has not been extracted because a compatible Inno extractor is unavailable in this runtime. Protocol facts cannot be inferred from this installer wrapper.

The catalog also links [Pulsar Hub 1.31](https://bbb-pulsar-cdn-huaadgambje7cub7.a02.azurefd.net/bbbpulsargg-cdn/PulsarHub/Pulsar_v1.31_setup.zip). That package was identified, not downloaded.

## Remaining work

Obtain actual HID descriptors and labeled read captures from eS Xlite users. Verify response status and length behavior, disconnected receivers, all supported firmware revisions, and driver coexistence. Then consider independent cMouse decoding and pairing after controlled hardware trials. Public model APIs and the advertised root source map returned HTML application shells during this investigation; those responses were not interpreted as JSON or source maps.
