# NZXT MouseV1 / Lift R01

## Admission

CAM 4.76.5 and cam-core 71.9.2 supply the evidence. The English `devices.json` maps `device-MouseV1` to `Lift`. This establishes the desktop product label. No VID/PID, usage page, usage, interface number, report ID or connection transport is admitted by this implementation.

`nzxt-mousev1-settings-codec.ts` exposes an offline four-byte CPI-field decoder and a saved CAM settings-object parser. It has no transport, session, GET command, SET command, registration or hardware success result. `initialCpiIndex` belongs to the saved settings object; it is not an independently observed live stage.

## Pinned inputs

| Input | SHA256 |
| --- | --- |
| `asar-static/421.bundle.js` | `a0f2d0879e5afff427ea461b8f08589eec6b1696b98e0adf1c0ae302940dbfa1` |
| `app-static/resources/app.asar.unpacked/node_modules/@nzxt/cam-core/dist/index.node` | `d5089dc32f62cce126cf0b82b4bd47a6c0459995fe08023bc498a53d580f4765` |
| Acquisition `SOURCES.json` | `de95d9cb664c1834265b423748add9db11beffa867f2e6a6b4edf76b4ebe9ea6` |

Original paths are relative to `.mouselab-local/brand-acquisition-20260912/nzxt/`. The full installer, inner application archive and ASAR were retained. `pro/nzxt/SOURCE_BASELINE.json` records 89 matching original-file records. Source-map labels contain no `sourcesContent`; the labels are not recovered TypeScript source.

## Evidence chain

All bundle offsets below are UTF-8 byte offsets. Native addresses are PE virtual addresses with image base `0x180000000`. The saved native indexes give file offsets, `.pdata` boundaries and source-range hashes.

| Layer | Location and observation |
| --- | --- |
| Software product name | `batch1/PRODUCT_LABELS.json`, English `devices.json`, key `device-MouseV1` |
| CPI count | Bundle byte `2507621`, `getMaximumCpiIndices`, MouseV1 takes the four-slot branch |
| UI units | `batch1/JS_CONSUMERS.json`, `cpi-row` range `2508900..2510530`: minimum 100, MouseV1 maximum 16000, step 100 |
| Settings construction | Bundle byte `2610565`, `getFirmwareProfileSettings`: `kind:0`, active count, initial index, four CPI values, inactive padding 100, brightness multiplied by 100, AFK value 0 |
| Ordinary choices | `MouseV1PollingRate` string parser at `0x18071c4c0`: `Hz1000` and `Hz500`; lift-off string parser at `0x18071e4c0`: `Mm2` and `Mm3`; UI maps the labels to Hz and mm |
| Compact CPI values | `0x180963b60..0x180963d18`, source-location pointer to `revision/mousev1.rs:180:49`. At `0x180963b93` the iterator loads one byte, `0x180963b9b..0x180963ba0` checks the inclusive 1..160 domain, and `0x180963bbe` multiplies by 100. The loop bounds four elements |
| Native read entry | CoreClient descriptor array at `0x18094f710` associates `getMouseProfileData` with callback `0x18094b250`; its call at `0x18094b659` enters `0x1807adb40` |
| Native set entry | The same descriptor array associates `setMouseSettings` with `0x18094a450`; settings conversion at `0x18094a81b` calls `0x1807167f0`, and `0x18094a922` calls `0x1807b1720` |
| Read failure boundary | Bundle byte `2770995`, `getOnboardMouseProfileData` catches native read rejection and returns `[]` |
| Incomplete vendor comparison | Bundle byte `2611417`, `areMouseSettingsEqual` omits `initialCpiIndex` and `afkTimeout` |

The compact CPI layout is an embedded value field. The iterator's in-memory offset is not a HID payload offset. Native enum discriminants are not asserted to be wire enum bytes.

The saved `nzxt-device` framing routines contain a `0x43` header and fragmentation machinery. The neighboring mouse-device path also contains a `Mouse::process_usb_message` deprecation warning. Their current transport linkage to the admitted CoreClient path remains unresolved. They are retained as static leads, without producing a packet codec from them.

## Parser behavior

The saved-object parser requires all ordinary settings fields emitted by the MouseV1 branch, with exactly four CPI values. It rejects unknown polling/lift-off labels, wrong `kind`, out-of-range CPI and inconsistent active count/initial index. Brightness is treated as the emitted software percentage. The AFK number is retained without assigning a device time unit or declaring a writable range.

Unknown JSON fields, nested arrays and prototype-like keys survive in a deeply frozen null-prototype object. No default replaces an unknown field. The comparison checks all supplied fields, including those omitted by CAM's comparison, and returns `sameData` plus changed field names. It does not establish read freshness, device identity, request correlation, persistent storage or successful writing.

## Validation

`batch1/validation01/RESULT.json` records 25 executed tests, 25 passes, zero failures and a subsequent explicit TypeScript check with exit code 0. Five inputs matched before and after validation.

The handwritten vector `04 09 12 24` gives `[400, 900, 1800, 3600]`; `01 02 9f a0` gives `[100, 200, 15900, 16000]`. Tests also cover every field position's invalid compact values, wrong lengths and input types, count/index boundaries, wrong family, unknown enums, malformed/oversized/deep JSON, full-field presence, unknown-field preservation, immutable isolation and complete data comparison.

There are no timeout, ACK, late-response, close, asynchronous concurrency or independent hardware-read tests because no hardware session exists. These capabilities are unimplemented, not passed. No vendor code or physical device was executed.

## Remaining qualification

An independently assigned task must establish the current device/interface/report identity, complete fresh GET bytes and their correlation, current native transport ownership, field offsets within the complete response, ordinary SET and a separate full GET. Until then, keep all shared registries, runtime routes and UI support claims unchanged. Profile/remap/macro/RGB behavior remains an evidence matrix only.
