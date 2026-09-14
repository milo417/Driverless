# NZXT Rye/Fescue settings R01

## Admission

The saved CAM 4.76.5 application maps both `device-Rye` and `device-Fescue` to the display label `Lift 2`. The reviewed native backend is cam-core 71.9.2. The exact Symm/Ergo assignment, USB IDs, interface/usage/report ownership, connection transport and firmware compatibility remain unqualified.

The shared `RyeFescueMouseSettings` software structure does not establish a shared HID protocol. The implementation is an offline value-field decoder and CAM JSON snapshot parser. There is no hardware GET, SET, session, registration, reset, firmware operation or success claim.

## Pinned sources and locations

All paths below are rooted at `.mouselab-local/brand-acquisition-20260912/nzxt/` unless stated otherwise. Bundle offsets count UTF-8 bytes. Native virtual addresses use PE image base `0x180000000`.

| Source | SHA256 |
| --- | --- |
| `asar-static/421.bundle.js` | `a0f2d0879e5afff427ea461b8f08589eec6b1696b98e0adf1c0ae302940dbfa1` |
| `app-static/resources/app.asar.unpacked/node_modules/@nzxt/cam-core/dist/index.node` | `d5089dc32f62cce126cf0b82b4bd47a6c0459995fe08023bc498a53d580f4765` |

| Relationship | Evidence |
| --- | --- |
| Family-specific default | Bundle `988880..989600`: Rye/Fescue get five CPI defaults 400, 800, 1600, 3200, 6400, `Hz1000`, `Mm1` |
| Five software slots | `getMaximumCpiIndices` at byte `2507621`, explicit Rye/Fescue branch |
| UI CPI range | `2509900..2510530`: FWK1 UI minimum 100, Rye/Fescue maximum 26000, step 50 |
| Settings object | `getFirmwareProfileSettings` at byte `2610565`: `kind:1`, polling, lift-off, active count, initial index, five values padded with 100 |
| Native structure name | `0x1807385d0..0x180738a14` formats the `RyeFescue` settings variant and its five ordinary fields |
| Polling labels | `0x18071e9c0..0x18071eb6f` recognizes `Hz125`, `Hz250`, `Hz500`, `Hz1000`, `Hz2000`, `Hz4000`, `Hz8000` |
| Lift-off labels | `0x18071f170..0x18071f26f` recognizes `Mm1` and `Mm2` |
| Embedded CPI field | `0x180965640..0x18096582c`; five word loads, byte rotation by eight bits, multiply by 50 and add 50 |
| Independent source-location anchor | Native file offset `31944688` contains a location record pointing to `revision/rye_fescue.rs:184:49`, path bytes at `31944616` |
| Native response-value conversion | Existing accepted `0x180774540` profile conversion calls `0x180965640` at `0x1807746d0`; its in-memory offsets are not HID offsets |
| CoreClient read/set entrances | Saved batch 1 CoreClient descriptor and callback evidence is reused as a shared API boundary, without borrowing its CPI vectors or admitting any hardware protocol |

`pro/nzxt/batch2/layout01/INDEX.json` records exact source file offsets, byte-range hashes, instruction references and decode coverage. A complete disassembly range does not imply complete semantic validation of every branch.

## Compact CPI field

The independent family vector is:

```text
00 07 00 0f 00 1f 00 3f 00 7f
  400   800  1600  3200  6400 CPI
```

Each canonical big-endian word `n` converts to `(n + 1) * 50`. The offline decoder admits `0..519`, producing `50..26000`. The native iterator performs 16-bit arithmetic and assumes an already validated bit pattern. The decoder explicitly rejects noncanonical overflow aliases; the upstream validator and complete response association remain unresolved. No claim is made that malformed wire data follows the same acceptance policy as this strict offline parser.

The UI snapshot parser separately requires `100..26000` in steps of 50. Thus `00 00` decodes to 50 in the native field layer, while a software settings object containing 50 CPI is rejected by this UI-profile parser. The two layers are intentionally distinct.

Native enum discriminants are not exported as report bytes. The native iterator's object-memory offsets are not exported as payload positions. There is no field encoder or write command.

## The 1.1.0 gate

The map at bundle bytes `238963` and `239014` contains `minVersion:1.1.0`. Its actual lookup at byte `2769100` belongs to `autoUpdatableDevices`, which selects devices whose `versionString` compares lower and which satisfy `CoreDevice_isUpdatableDevice`.

The eligibility helper at `877447..878167` checks Ready with an available firmware update, FirmwareUpdateRequired, or Stuck. The FWK1 `toAutoUpdateReaction` around `2734758` consumes that list and invokes `updateDeviceFirmware(tempId)`. These are static observations only; no update code was run.

This is an automatic-update threshold. It is not an observed device firmware version, a proof that every firmware at or above 1.1.0 supports these settings, or a requirement admitted by the new parser.

## Storage and profile boundaries

`batch2/PROFILE_STORAGE_EVIDENCE.json` pins the inspected FWK1 reactions. Initial ready-device reconciliation calls `getOnboardMouseProfileData`, then `compareProfiles`, and uses the device model's `activeProfileId` and `activeCpiIndex`. The wrapper catches read errors and returns an empty array, so the inspected application path does not by itself establish a fresh, complete hardware response.

Ordinary settings reactions pass `storedSlot` as the `profile` argument to `setMouseSettings`; the observed setter reaction also permits that value to be absent. Profile switching has a separate `switchMouseProfile` call. The current CPI index has a separate `setMouseActiveCpiIndex` call and a debounced device-model observer.

The copied-profile path awaits setters and action updates, then clears the software `copiedSettings` flag. The inspected reaction does not perform an independent full GET before clearing that flag. Neither this flag nor the awaited call is accepted as proof of persistence. The RAM versus onboard nonvolatile write semantics remain unproved.

The following archived migrations were read as text, never imported or executed:

| Migration | SHA256 and meaning |
| --- | --- |
| `1707244952468-mouse-v2-properties.ts` | `e72a8da28dd1ae4b40758f0a3abe113b631fbe3a7d81ebb16a6ba4c7cd4d56d0`; adds defaults to user profile storage, with existing profile properties taking precedence |
| `1707338884718-add-mouse-device-type.ts` | `ff5540b359c6c2aa5250fc189872e863231513b28412bdd0413e18349e50c425`; derives software device type from the master profile's unique-ID map, with Unknown fallback |
| `1711653421715-remove-remaps-v2-from-mouse.ts` | `3c9d78e82becf53797a8c5e523f796f947aa0f91e62cc4480ae7a0217e82ede8`; removes software `macrosV2` and `remapsV2` fields |

These are real archived TypeScript migration members. The separate source-map path labels have no `sourcesContent` and are not recovered TypeScript implementation files. Migration names containing v2 do not establish a physical mouse generation or protocol family.

## Validation and remaining work

`batch2/validation01/RESULT.json` records 32 executed synthetic tests, 32 passes, no failures, followed by an explicit TypeScript check with exit code 0. All five inputs matched before and after. The shared pure JSON helper remained unchanged after batch 1.

The tests cover this family's own manual values, endian and offset behavior, ten-byte length, all five positions, overflow aliases, native versus UI ranges, each polling label, lift-off labels, active count/index, wrong kind, unknown-field preservation, immutable isolation and full-data comparison. They do not test device identity, reports, commands, ACK loss, timeout, close, asynchronous concurrency or independent readback because no device session exists.

A newly assigned continuation would need a numeric physical identity and current transport trace, then full fresh GET correlation, complete settings layout, SET and independent full GET, plus persistence and firmware qualification. The finite R01 ends with this offline boundary. Lift Elite Wireless remains outside these two batches.
