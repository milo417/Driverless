# Return17: ROCCAT and Turtle Beach native core boundaries

This stage inspects the saved Swarm II 1.0.0.54 distribution and the existing Kone EMP adapter. It adds no product capability or model admission. The only new file under tests is an unvalidated, unregistered synthetic EMP helper. Source navigation, selected static analysis, existing software tests and physical acceptance remain separate.

## Existing product scope

`roccat-candidates.ts` admits only wired ROCCAT Kone EMP `1e7d:2e24`. Its existing Feature 4/5/6 session reads the active profile, selects the read bank, compares two complete 41-byte settings reports, and supports enabled-stage DPI, active-stage and polling changes. DPI is 100 to 12000 in steps of 100; polling is 125/250/500/1000 Hz. A change sends one Feature6 settings SET and independently reads back the entire expected report. These capabilities existed before Return17.

The prior provenance is libratbag commit `b8d4d3ca1f4d6b23c664ffee2888b8eb669bee21`. This stage read the current implementation, tests and its prior source report. It did not complete a new independent read of the underlying C source or an EMP vendor module. The subsequent package/source-navigation request was explicitly stopped. Existing capability boundaries were therefore preserved.

The existing sixteen ROCCAT test groups completed and passed in Return17. They use synthetic data and do not prove physical operation or power-cycle persistence. No new component mount or hardware test was completed.

## Raw distribution chain

The complete saved original ZIP is `.mouselab-local/native-batch-20260909/asus-corsair-turtlebeach/turtlebeach-swarm2.zip`, 86550080 bytes, SHA256 `57596e773dcd1ac4e527fc3fe0cb54e8d0b89ecafa2468d02ce7a01279fcf6c1`.

Its sole member is `Turtle Beach Swarm II Installer Setup_1.0.0.54.exe`, 86611280 bytes, SHA256 `e09fb254c946549ef348850913a92754347ba32d68d552345c7f6b1a8068d805`. It was read with Python ZIP parsing and p7zip archive extraction only. The installer and extracted vendor modules were never executed.

The full NSIS listing contains 105 payload entries. Twelve selected members were extracted: the main application, device service, Utility, PluginManager, SMART_KEY and SystemMedia components, plus version files. Five exact archive-member paths overlap the earlier processed extraction; all five match byte-for-byte and match the earlier recorded SHA. Comparisons use full archive member paths. Earlier basename-only diagnostic comparisons of files named `version.ini` do not establish source differences.

The inspected installer has `Data/Devices/QT_LIBRARY` and `Data/Devices/SWARM_II` version files, generic plugins, shared libraries and application files. No per-mouse device DLL was identified in this distribution's complete member listing. This finding is limited to this ZIP and does not assert that all separately saved vendor material lacks such modules.

`Data/Devices/SWARM_II/version.ini` contains forty numeric compatibility sections. These values have not been mapped to USB identities or commercial model names. The empty metadata version, generic plugin versions and website product labels are not protocol-admission evidence. Swarm I and Swarm II remain distinct software families; neither shared branding nor a common HID API establishes compatible reports.

## Selected native semantics actually read

The main application's raw SHA is `11d6933df35cce173f2bbe2d0abf905ebcd502732807ee61cbdf9f937297361b`.

### DLL load is distinct from device-module registration

Function `0x140130140..0x140130476` was fully read (212 disassembled instructions). It checks file existence, deduplicates by basename, constructs QLibrary and calls load. It resolves `init_module` at `0x1401302f7`; a null result skips the initialization call at `0x140130309`, yet execution can still cache the library, log a successful load and return true. Thus a library-load success log alone does not prove registration, startup, a supported physical device, or a successful settings operation.

Function `0x140132e80..0x1401333d1` was fully read (326 instructions). It obtains two path/name values via metadata-interface virtual calls, appends `.dll`, and invokes the loader. Afterwards it separately checks a module-registration map, obtains a factory-created interface, and starts it through a virtual method. Missing registration takes the explicit diagnostic path at `0x1401330b7`. The numeric module type and metadata-derived name/path have not been aligned to commercial mouse identities here.

The device-arrival function `0x140130520..0x140131033` and another module loader `0x14017dba0..0x14017dddc` were located and disassembled, but their complete semantics were not reviewed. They remain navigation outputs, not completed device routing.

### CDN response handling is only a partial acquisition contract

Within function `0x1400ab8d0..0x1400ac423`, disassembly lines300 through539 were actually read. The observed path converts reply bytes to UTF-8 text, trims the text, rejects an empty result, and searches for `.7z`. It then extracts a substring using another delimiter and the extension position. The delimiter literal was not confirmed because its subsequent read was part of a stopped request. The actual request body, authentication, complete response contract, device-to-package mapping and download integrity remain unclosed. No online endpoint was called.

The constructor at `0x1400a76f0..0x1400a7d41` yielded environment, URL and resource-path navigation. It was not fully semantically reviewed. No resource-registration or embedded-resource extraction result was obtained after the explicit stop.

### Disassembly coverage limitation

An initial linear section sweep did not locate all module-loading references. A subsequent bounded pass over PE exception-table function ranges located the additional loaders. The initial absence of references cannot establish absence of a feature. Raw function-range hashes and both navigation outputs are retained. Generated disassembly size is not a count of fully analyzed code.

## Product change status

The ROCCAT product files and existing test file remain unchanged. `tests/helpers/roccat-settings-device.mjs` was created as an independent literal fixture, but its intended cancellation probe was blocked. It is not a test pass, a registered driver, a supported model or an established defect reproduction. The suspected final-publication cancellation boundary remains unconfirmed and no corresponding product fix was applied.

No new Turtle Beach runtime was created: the necessary per-device normal configuration protocol has not been established. No registry integration request is ready. This avoids granting generic core components or website product labels unproven hardware capabilities.

## Remaining dependencies and exact stops

Current missing evidence includes separately identified Swarm II mouse modules and their metadata, model/VID/PID/transport/firmware routing, normal settings GET/SET and save semantics, and independent persistence readback. A future independent material contribution must preserve the original URL, complete archive SHA, member SHA and provenance. This report does not delegate the blocked package/source search or resource extraction to another executor.

Four Return17 stopped requests are recorded in the stage directory: ROCCAT package/source navigation, EMP cancellation probe, Swarm resource-registration navigation, and the native HID-wrapper/separator-read combination. Do not retry, split, rename, change methods/tools/sessions, or delegate equivalent operations. All earlier precise stops remain in force.

No shared registry/runtime/UI/types/dependencies, Keychron/Nape, SteelSeries, online data or shared services were changed. Prior compiler errors and historical failed test groups were not retested here. The original 1675-model, 191-brand, 224-old-package and all-new-material task remains incomplete; no complete retail-model support total is claimed.
