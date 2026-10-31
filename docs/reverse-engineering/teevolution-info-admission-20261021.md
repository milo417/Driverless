# Teevolution / Fantech native input checksum and runtime admission — 2026-10-21

Original native evidence now establishes an input-report checksum missing from the injected Controlhub codec. The codec rejects corrupt input before returning any response; its independent simulator and tests now use valid input checksums. This is a reliability fix for the **existing unregistered experimental implementation**. No real HID adapter or registered support was added, because actual usage/report descriptor bytes and firmware-specific response correlation remain unresolved.

Machine-readable evidence is [teevolution-info-admission-20261021.json](../../research/artifacts/teevolution-info-admission-20261021.json). This record supersedes the statement in the earlier [Teevolution experimental document](expansion-teevolution-controlhub.md) that an input checksum was not established. It does not change that document's injected-port and hardware limitations. No vendor program, firmware, browser or hardware transaction ran.

## Original-byte lineage

The embedded x86 `hidusb` DLL is 114,688 bytes, SHA-256 `09bb39ac086ddba379fcb9caf4bae88afb3033117075af9c8fbba4a6ee6720fc`. This round checked its exact byte range, embedded length prefix and original parent application SHA-256 in both retained originals:

- Terra Pro application SHA-256 `48e7db906fa30b99a828febe502f6bf0be16be3852d67cb78a6c0f43bf759bfd`.
- Fantech ARIA II Pro application SHA-256 `f59265cd11e6c816627007b8151a038e8851aef559e96bd9d98dcbecba3e5832`.

The earlier byte-identical application comparison links the selected Terra BK/WH and GN/OR applications, and separately the selected Fantech ARIA II Pro and HELIOS II Pro S applications. No claim is made for older ARIA, HELIOS II Pro, JP or unrelated devices. Local originals and resource offsets are retained in the JSON.

Fresh LLVM objdump disassembly reads the original embedded DLL without loading or executing it. The local verifier `.mouselab-local/strengthen-goal-20261021/teevolution-info/verify_original.py` independently maps PE sections and asserts six exact instruction ranges. It also verifies the retained vendor source map and all five firmware resource containers directly against their original updater bytes. Its result and disassembly are retained in that directory. Baseline source/tests/helper/fixture files were copied to `baseline/` before edits. No REA analysis session was opened.

## Native input checksum

Native `UsbReaderWriterServer` begins at `0x1000e320`. At `0x1000e633` it requests **17 bytes** through `ReadFile`, including Windows HID report ID. At `0x1000ea1d..0x1000ea37` it calls helper `0x1000c190` with the input start pointer and end index 16, then compares the result against byte 16 before parsing the report. The helper sums the selected bytes modulo 256 and returns `55 - sum`; its scalar return at `0x1000c25d` is `5f b0 55 2a 45 fc 5e 5b 8b e5 5d c3`.

The valid complete Windows report therefore satisfies:

```text
sum([reportId=08] + 16-byte body) mod 256 = 55
```

WebHID and the injected port separate report ID from the 16-byte body. For the existing body representation the check is `(8 + sum(body16)) & 255 == 0x55`. The final body byte is the checksum. Omitting the separate report ID produces the wrong result. This is the same boundary as the original outgoing checksum, now independently confirmed for native incoming reports.

Two literal **source-derived synthetic** responses in the golden fixture illustrate the boundary; neither is a hardware capture:

```text
08 00 01 23 02 11 12 00 00 00 00 00 00 00 00 fc  # body: memory addr0123, len2, data11 12
12 00 00 00 00 02 21 00 00 00 00 00 00 00 00 18  # body: version bytes02 21
```

The leading `08` in the first body is memory command 8, while the report ID is supplied separately. The checksum covers all body bytes, including otherwise reserved/padding bytes. The updated `responseBytes()` retains exact report length, report ID, command, status and memory address/length checks and then requires this checksum before returning copied bytes.

Every simulated response now receives an independently calculated valid checksum **before** fault-injection hooks run. A hook that models a semantically invalid but intact device reply must explicitly reseal it; hooks simulating corruption leave it unsealed. This preserves the existing battery-range and other validation tests while exposing checksum faults.

The existing injected session already invalidates cache and records incomplete mutation receipts when response decoding throws. Corrupt read responses cannot publish a snapshot or status. A corrupt write ACK may follow a physical mutation in the simulator; it records an attempted but independently unverified chunk, performs no automatic retry/rollback, rejects stale snapshot reuse, and requires a deliberate fresh read through the injected port. No transport drain guarantee is claimed for real hardware.

## Runtime admission evidence and remaining gaps

Original source map SHA-256 `37b7917821d6f86cfd88b025f48397f10a7ce4d1fe6da11505a205f1cd301a7d`, source index 7, `HIDHandle.js` SHA-256 `41f789c208366108f172ea072782f93baca116526bb2cd50589e09c53fd00233`, was parsed as data and compared byte-for-byte with the retained extracted source. No vendor JavaScript was evaluated.

| Question | Original evidence | Boundary |
|---|---|---|
| Normal transfer | `HIDHandle.js:422,889–895,1224–1228,1647`: report ID8, one input/output report, `sendReport`, 16-byte outgoing body | No actual HID Usage Page/Usage, report-item layout or complete descriptor bytes |
| Native endpoint selection | `UsbFinder_FindHidDevicesByDefaultDeviceId:0x10008fee` passes interface1 and collection5; Terra INI uses Interfaceid1/Deviceid5 | Windows `mi_01/col05` is a path selector, not proof of a WebHID usage or collection tree |
| Model and connection | `HIDHandle.js:1233–1270`: CID/MID/type at body9/10/11; type2/3 wired, others receiver | INI PIDs alone cannot identify a shared receiver's model or firmware |
| Live version | `HIDHandle.js:1505–1510,1982–1984`: command12, version at body5/6; native builder at0x1000d603 writes report8/opcode12 | Exact normal-firmware identity still needs an admitted endpoint and correlated reply |
| Live current state | `HIDHandle.js:1336–1361`: command8 updates addressed memory; native current-DPI getter0x1000d650 uses address4/length1 | Storage capacity and DPIMaxGrade4 do not prove eight active stages or a model-facing table capability |
| Response association | `HIDHandle.js:1640–1688`: command/header comparison, five bytes for command8; native parser0x1000de42 compares pending command | Neither establishes nonce echo, sequence numbers or cancellation/drain semantics for real USB. Input CRC detects corruption, not a stale same-command response |

The identity command1 carries four random bytes, but the retained client does not verify a nonce echo in its reply. The existing synthetic `quiesce()` port contract cannot supply that missing device guarantee. Descriptor matching and response association must be resolved before building `teevolution-info-session.ts`; no placeholder adapter was created.

## Original firmware-container findings

Each retained updater embeds a resource with a `ComUsbUpgradeFile` header. This round checked each entire embedded resource against its original executable, walked chained headers and independently verified the header checksum `0x55555555 - sum(header[8:headLength])`. These are package/header facts, not executed or decrypted firmware observations.

| Official package label | Header version | IC header | Normal path | Sensor header |
|---|---|---|---|---|
| Batch1 V2.17 | 0217 | CH32V305 + NRF52840_8K | `3554:f5bb`, mi01/col05 | 3395 |
| Batch1 V2.18 | 0218 | CH32V305 + NRF52840_8K | `3554:f5bb`, mi01/col05 | 3395 |
| Batch2 V2.18 | 0218 | NRF52840 | `3554:f522`, mi01/col05 | 3395 |
| Batch2 V2.19 | 0219 | NRF52840 | `3554:f522`, mi01/col05 | 3395 |
| Batch2 V2.21 | 0221 | NRF52840 | `3554:f522`, mi01/col05 | 3950 |

All these upgrade headers contain CID/MID zero; they cannot replace normal command1 identity. The earlier sensor header3395 also conflicts with Terra's desktop3950 profile, so it must remain a package observation. Encoded payloads were not decoded to native firmware or treated as descriptor proof. A useful next route is to resolve the payload encoding and extract the actual normal descriptor/dispatcher, or obtain an authorized descriptor and transaction capture for one exact batch. No update/pairing/bootloader commands are authorized by this research result.

## Checks

The original verifier passed: two original application embeddings, six native byte blocks, source-map lineage and five firmware containers. The combined Teevolution/Fantech suite passes **63 tests** (52 existing plus 11 checksum tests), including all 16 single-byte corruption positions, checksum damage, offset views, corrupted identity/status/configuration responses and uncertain write ACKs. Scoped ESLint has zero errors and two existing unused-variable warnings. The three explicit TypeScript protocol entries are checked separately. Hardware remains unverified and both families remain unregistered.
