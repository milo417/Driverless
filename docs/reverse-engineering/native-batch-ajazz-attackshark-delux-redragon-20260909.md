# Official native-driver batch: AJAZZ, Attack Shark, Delux, Redragon

Observed 2026-09-09. Seven official packages were freshly downloaded and statically unpacked: six native Windows applications and one Electron application. This investigation accessed no physical HID device and ran no vendor installer or application. No production adapter was promoted.

Machine-readable evidence: `research/artifacts/native-batch-ajazz-attackshark-delux-redragon-20260909.json`. Raw acquisition, extracted files, disassembly and reproducible extraction script: `.mouselab-local/native-batch-20260909/ajazz-attackshark-delux-redragon/`.

## Acquisition and version boundaries

| Official model/package | Bytes | SHA256 | Version evidence |
| --- | ---: | --- | --- |
| AJ159 / AJ159P dual-mode PAW3395 | 6,020,626 | `1cf903d533659963c187c66e28996150c47f749e1830f8216ed59f4642126123` | Installer filename `AJAZZ Driver (X)-V1.0.5.3.exe` |
| Attack Shark X3 original | 3,013,913 | `e7da2e8fa705ecaa0e8aede71daaa5e83984ea78c9fbbddbd5f65f917ec201dd` | `ATTACK SHARK X3 SOFT.exe`; no application version established |
| Attack Shark X11 Pro V2 | 139,666,468 | `22780bd0f759d6655cd1b53b463a65ac38c533b763b0cded99de2e5800d24ee3` | `Attack Shark-Setup-1.0.0.exe`; Electron package 1.0.0 |
| Delux M900PRO 8K | 7,272,669 | `28222be2dbd6ea9cf28c7dc751586e4ca600d1e5205c567c9f0f4765786950b0` | Official upload directory `20251219`; application version not established |
| Delux M900SE | 4,219,845 | `a43208518342894f724354e15995e2de8cb76624873ab6e4f0b3b74a138bca8b` | Official upload directory `20260804`; package label `20240325` |
| Redragon M995-PRO / tri-mode | 2,553,152 | `e369389a35809e547da7613d68c6fbe8a7a9b67849dfdb1e03aa8f5d93195719` | Installer filename `v1.0 20231108` |
| Redragon M995 Wired | 11,932,607 | `c68d856e97a096834f4d1a94946d41ef1a8a4b35aaf75af4fcce88720e36d7e8` | `M995 Gaming Mouse.exe`; application version not established |

All seven transfers returned HTTP 200 with no redirect. Full linked/request/final URLs, HTTP last-modified/ETag, download times, installer member sizes/hashes and extraction outcomes are retained in the artifact. Upload dates and Inno format versions are not treated as application or device firmware versions.

Official sources:

- [AJAZZ AJ159 series driver page](https://ajazzstore.com/blogs/software/ajazz-aj159-series-driver) distinguishes dual-mode AJ159/AJ159P from Pro/APEX branches. This investigation downloaded the dual-mode package.
- [Attack Shark downloads](https://attackshark.com/pages/driver-download) links the original X3 package, current X11 Pro V2 package and [current web driver](https://inputdrv.com/Attack-Shark/).
- [Delux M900 catalog](https://www.deluxworld.com/en-service-12.html?title=m900) separates M900PRO 8K, M900SE and other M900 variants; firmware updater entries were excluded.
- [Redragon FYZU M995 downloads](https://redragonshop.com/blogs/product-download/fyzu-m995) supplies separate wired and tri-mode packages.

Extraction used `7z`, `unar` and `innoextract`. The initial `7z` extraction of RAR5 archives failed; `unar` successfully extracted both Redragon installers, which were then unpacked with `innoextract`. Native reconnaissance used radare2/rabin2 6.1.6 in read-only mode.

## Attack Shark X11 Pro V2: exact candidate and current-web differences

The current X11 Pro V2 download is NSIS → `app-64.7z` → `resources/app.asar`. Its renderer calls WebHID directly. The Electron main process only handles window creation and HID permissions; its broad VID `1D57` permission is not a model identity rule.

| Source | SHA256 | Size |
| --- | --- | ---: |
| Packaged renderer `page-67bb99aaf17ae929.js` | See artifact source entry | 396,848 |
| Current online renderer `page-967f5cf48fdb6950.js` | `a28c8030387f01cec0eaf334aefff448f4983f03d10f05380bb79547ec884f69` | 468,460 |

The packaged catalog contains 11 models; the current online catalog contains 21. Both pin X11PRO V2 to internal device ID **169 / A9**, wired **1D57:22A9**, and receiver **1D57:FA60**. `FA60` is shared and requires the internal identity. Configured DPI range is 50–30,000, step 50, six visible stages and an eight-slot wire layout. Both wired and receiver menus expose 125/250/500/1000 Hz, encoded as 8/4/2/1.

Communication collections use usage page `000B`, usage `0`; status listeners use `000A`, usage `0`. The source supports a single HIDDevice containing both collections by creating separate logical communication/listener instances. It does not establish a physical input report ID. The listener identifies a model from input payload byte 0; a virtual X11PRO V2 must report `A9`, rather than borrowing another device's status frames.

### Feature framing

The wrapper receives a full frame with report ID at index 0, then calls `sendFeatureReport(frame[0], frame.slice(1))`.

For ordinary configuration reads, send Feature `A0` with seven payload bytes:

```text
[targetReportId, fullFrameLengthLo, fullFrameLengthHi, profile, 00, 00, 00]
```

The client polls Feature `A0` up to six times, waiting 160 ms before each poll. After readiness it waits 120 ms, then reads the target Feature. Its ordinary full-read retry limit is six. An offline virtual device should model readiness and error paths explicitly, rather than returning a plausible packet for every unknown request.

| Target | Full frame size | Fields |
| --- | ---: | --- |
| `0C` profile | 9 | Version-sensitive; see below |
| `06` polling | 9 | Rate code at index 3 |
| `04` DPI | 56 | Enable mask 5; active stage 24, one-based; DPI bytes below |
| `05` light/settings | 15 | Includes RGB, sleep and debounce fields; no adapter promotion here |
| `08` keys | 59 | Captured as a source candidate only |
| `0B` version | 8 | Firmware major/minor in indices 2/3 in packaged reader |

For device ID 169, DPI is an unscaled unsigned 16-bit value: low byte at `8+i`, high byte at `16+i`. The strategy's constructor has an unused `scale=50` property; it does **not** multiply decoded values by 50. The UI step and the wire encoding must remain distinct. RGB triples begin at `25+3*i`; indication type is at 49. The DPI checksum is the sum of full-frame bytes 3 through 49, stored big-endian at 50/51. The full frame is 56 bytes, so Feature `04` carries a 55-byte payload.

Polling writes use Feature `06` with eight payload bytes:

```text
[09, profile, rateCode, (~rateCode)&FF, 00, 00, 00, 00]
```

DPI writes wait for an input ACK with payload index 1=`50`, index 2=status, and optional index 3=`04`. Status zero means success. Explicit nonzero ACK status throws immediately; missing ACK may cause up to three DPI sends with 180 ms delays. The transport wrapper itself retries a failed feature send once after 120 ms. The source ACK predicate does not validate the model byte; a stricter local model should correlate it with the known endpoint.

### Asynchronous identity and state

| Input payload byte 1 | Meaning |
| --- | --- |
| `10` | DPI-stage change. For device 169 specifically, the **high nibble** of byte 2 is the one-based stage; this differs from Feature `04` index 24. |
| `20` | Polling code in byte 2 |
| `40` / `41` | Charge state in byte 2; battery value in byte 3. Charge states 1=discharge, 2=full, 3=charging. |
| `50` | Configuration ACK; status byte 2 and optional command byte 3 |
| `70` | Profile notification in byte 2 |

The packaged manager checks online status every ten seconds and marks a device offline after twenty seconds without an input report. Its first report performs internal-ID matching. Offline simulations therefore require an explicit input event stream to exercise connection and liveness behavior.

### Material version conflict

The packaged `getProfileId()` reads full-frame **index 3**, with no complement validation. The current web reader reads **index 2**, requires 1–5, and validates index 3 equals the inverse byte. A single response cannot satisfy these two interpretations with the same profile value. Preserve separate client-version fixtures and record the discrepancy; do not manufacture a response claimed to reproduce both physical behaviors.

The current web reader also normalizes replies with or without a report-ID prefix; its readiness test accepts `[A0,01]` or `[01]`. The packaged reader expects the prefixed form. The current online catalog additionally distinguishes R1/X3/X6 on shared wired `1D57:FA61` and shared reported hardware ID `10` using version-report logic. Those branches were not promoted by inference from a PID.

All product entries, configured range/rate tables and UTF-8 method offsets are recorded separately for the packaged and online source versions. The online renderer was fetched directly from the script URL in the live HTML and hashed; it is not assumed byte-identical to the installer renderer.

## AJAZZ: native identity transaction and shared USB IDs

The dual-mode package contains eight logical model names represented by twelve variant definitions and fifty mode rows. The extra definitions distinguish the `5B2E/5B2F` generation. Names include AJ139 PRO, AJ159, AJ159 MC, AJ179, AJ139 V2 PRO, AJ179 V2, AJ179 V2 MAX, and AJ159P MC.

USB identity alone cannot distinguish them. Source endpoints are `248A:5B2E`, `248A:5B2F`, `248A:5C2E`, `248A:5C2F`, `248A:5D2E`, `248A:5E2E`, and `249A:5C2F`; the configuration also specifies interface `MI_02` and an internal four-character `dev_id` such as `M620`, `M630`, `N624` or `N625`. Full rows are preserved in the artifact. An AJ179 M603 receiver row has a source inconsistency between VID `249A` and interface text `VID_248A`; it is not silently corrected.

Native application SHA256: `aaa76f4b0ef0f09ca43b3e4990d087223ffcc8d66987ebf2a5eca59a6b697d46`.

Read-only disassembly establishes an actual identity exchange beyond configuration strings:

- `0x44d35e..0x44d36b` resolves `HidD_SetFeature` into global `0x589618`.
- `0x44b250` constructs the identity frame beginning `0C 01 20 00 sequence`; the sequence increments modulo 255.
- `0x44dc30` invokes that resolved `HidD_SetFeature` with **33 bytes**, including report ID `0C`.
- `0x44b2f3..0x44b304` calls `DeviceIoControl(0xB0192)` with 33-byte input and output buffers. Response byte 8 must be nonzero; the code waits 16 ms and makes at most two reads.
- `0x44c138` invokes this transaction during enumeration; a failed transaction is retried after 100 ms.
- `0x44c187..0x44c1af` converts response bytes **8..11** into the four-character internal model identifier, which is passed with VID/PID for model-type lookup at `0x44c222`.

The complete settings read/write layout and preservation rules remain unverified, so these native identity facts are not sufficient for a production configuration adapter.

## Delux and Redragon: precise remaining gaps

Both Delux packages were unpacked into native DuiLib/HIDAPI applications. M900SE contains five mouse UI branches; the M900PRO 8K package contains twenty-four. Shared `1D57`, `FA60`, `FA65` strings and numbered HID DLLs are insufficient to connect an exact model to a transport and a settings structure. Both remain native-analysis candidates pending constructor/enumeration cross-references and field derivation.

Redragon M995-PRO's own `Cfg.ini` names the model and declares VID `25A7`, PID `FA7B`, alternate PID `FA7C`, CID `33`, MID `06`, and sensor `3395`. Its five default DPI values are 1000, 2000, 4000, 8000, 26000. Defaults are not treated as a wire encoding. The native binary contains actual `HidD_SetFeature` imports and profile debug labels, but this pass does not establish full packet semantics.

Redragon M995 Wired is a separate Qt5/HIDAPI application. Its shipped top-level configuration unexpectedly declares product `G881-B`, VID `04D9`, PID `FC71`, usage page `FFA0`, usage `1`, and release range `0100..01FF`. The official download establishes package provenance, while the stale/internal model label leaves exact M995 identity unresolved. It must not be merged with the M995-PRO route or admitted solely from its archive name.

## Validation and limits

The evidence builder asserts seven successful downloads, the 11/21 catalog counts, and identical exact X11PRO V2 endpoints across both source versions. Archive, installer, source and disassembly hashes make acquisition and interpretation reviewable. Packaged source was never imported or executed.

These findings support an exact X11PRO V2 source-model fixture and an AJAZZ native identity candidate. They do not establish real-device timing, report-descriptor details, persistence, firmware behavior, all settings support, or hardware validation.
