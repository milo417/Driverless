# Glorious CORE: Windows feature-report framing

The subsequent [stored-profile runtime](glorious-eternal-runtime.md) uses this framing result. The implementation and its current limitations are documented there; the inspection-time runtime status below is historical.

Static analysis of the official Windows CORE 2.1.21.4 native module confirms that its `GetFeatureReport` wrapper removes the leading report-ID byte before returning a Node Buffer. Consequently, returned byte 7 corresponds to byte 8 of the Windows native report buffer. This closes the native-wrapper question recorded in [the earlier report](glorious-core-round2.md); the earlier artifact is preserved unchanged.

The [component evidence manifest](../../research/artifacts/glorious-framing-component.json) pins the native PE, main JavaScript and ASAR index by size and SHA256. Each evidence span uses original-file byte offsets, with an exclusive end, and its own SHA256. Supplemental virtual addresses below use PE image base `0x180000000`. The native file is 3,411,456 bytes, SHA256 `6b262a242637c5dd157a092106884a24430c44c1236e2e9a888b5728fcec5057`; it matches the already verified ASAR integrity entry. Raw binaries and vendor source remain under the ignored `.mouselab-local` directory.

## Direct native evidence

The JavaScript bundle loads `hiddevice-6b262a24.node` at lines 4489–4494. Lines 4537–4542 delegate feature operations to that native module. The Eternal handler requests feature report 4 with a native buffer length of 520 at line 58872.

| Native locator | Established behavior |
| --- | --- |
| `0x180025c02`, string at `0x180283070` | Registers `GetFeatureReport` with thunk `0x1800085e4`, which jumps to `0x180022620`. |
| `0x1800229bf`–`0x180022a01` | Constructs the receive vector using the length argument and sets vector byte 0 to the report-ID argument. |
| `0x180022a8a` | Calls thunk `0x180001c62` → `0x180078710` → Windows helper `0x18007e180`, passing that vector's data and size. |
| `0x18007872e` | Uses IOCTL code `0x000b0192`; the helper calls imported `DeviceIoControl` and `GetOverlappedResult` with the same report buffer. |
| `0x180022aa4`–`0x180022bb1` | Negative receive results take the error path; nonnegative results reach the copy path. |
| `0x180022bd8`–`0x180022be8` | Decrements a positive result by one; leaves zero length zero. |
| `0x180022bf8`–`0x180022c25` | Requests vector index 1, then calls `node::Buffer::Copy` with that pointer and the adjusted length. |
| `0x180004b24` → `0x180063700` | Byte-vector accessor returns the underlying data pointer plus the requested index at `0x180063776`–`0x180063789`. |
| `0x180080943`, import slot `0x180340338` | Copy call resolves to imported `node::Buffer::Copy(Isolate*, const char*, unsigned __int64)`. |

The successful return is therefore equivalent to copying `nativeBuffer[1:res]`, where `res` is the backend return value, rather than assuming a fixed 519-byte response. The Windows helper increments the transferred-byte count if the returned buffer's byte 0 is zero (`0x18007e2df`–`0x18007e306`); this does not change the outer wrapper's start-at-index-1 behavior. This analysis does not assume that a physical device always returns the expected ID or a complete requested length.

The corresponding SET binding (`0x180025bea`) reaches `0x180021b80` through thunk `0x18000167c`. It copies the supplied JavaScript buffer into a byte vector, sets vector byte 0 from the explicit report-ID argument (`0x180021fe9`), and sends the vector data and size through `0x180006852` → `0x1800785c0`. Combined with the Eternal setter's `outBuffer[8+i] = inBuffer[7+i]` at lines 58707–58715, this explains the one-byte difference in the official Windows path.

## Active profile and remaining limits

`GetCurrentHIDProfile` at lines 58629–58635 selects an index from `device.deviceProfiles` using `rendererState.currentProfileData.id`. It is a local-state lookup, not a hardware GET. The Eternal initializer at lines 58754–58765 registers notification reads; its profile-switch notification (`07 83`) at lines 58766–58769 only logs that handling is not implemented. No hardware active-profile query was established by this focused inspection.

Runtime eligibility remains false. The following still require evidence: actual WebHID report descriptor and browser framing; hardware active-profile query or an explicit profile-selection design; safe association of both required endpoints with duplicate-device cases; complete response identity/status, record length and independent preservation readback. The native result alone does not close those conditions or justify a runtime write.

## Reproduction and validation

The manifest records exact read-only `r2` and `objdump` commands, registration and thunk locators, PE sections and byte ranges. For `.text`, file offset is `VA - 0x180000000 - 0xc00`; the manifest generator used the PE section table for every span rather than applying that relation to other sections. The conclusion was checked with both radare2 and LLVM objdump output, then the source and span hashes were recomputed from the original files. Both source files also matched their ASAR index sizes and integrity hashes.

No manufacturer executable, JavaScript entry point, native module or firmware was executed. No HID transport was used. Only this report and its new component manifest were written; runtime modules and previous evidence artifacts were not changed.
