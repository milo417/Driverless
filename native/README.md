# Native mouse Bridge

This optional local companion connects Driverless to selected macOS HID interfaces. Its experimental Razer and wired Logitech settings paths reuse the existing mouse controls and family sessions. Its Rapoo path retrieves a descriptor for local inspection only.

| Candidate                                              | Available path                                                                              | Qualification                                                                  |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Wired Razer Basilisk V3 `1532:0099`                    | Actual USB interface 3, subject to descriptor admission and successful protocol reads       | Published Windows descriptor; macOS physical operation unverified              |
| Wired Razer Basilisk V3 35K `1532:00cb`                | Same strict native admission                                                                | Source-reviewed; physical operation unverified                                 |
| Wired Logitech G102 / G203 LIGHTSYNC `046d:c092`       | Actual USB interface 1, subject to complete descriptor admission and successful HID++ reads | Source-reviewed; no complete captured raw descriptor or physical qualification |
| Rapoo `24ae:1205` / `24ae:4405`, USB usage `ff00:000e` | Selected-interface descriptor inspection and local export                                   | Candidate evidence only; no settings operations                                |

The existing WebHID Rapoo adapter for `4610/4611/4612` is separate. Receivers, Pro variants, other product IDs and other interfaces are outside this native settings scope. A listed interface is a candidate; it does not establish that settings are accessible.

## Foreground folder package

`npm run bridge:package --` builds an arm64 macOS folder from explicit local inputs. It requires a standalone official Node 22.x binary (at least 22.13.0), its complete matching LICENSE and a small provenance JSON, plus hidapi headers, dylib and notices. It downloads and installs nothing. The builder checks actual Node version/architecture, byte hashes and Mach-O dependencies/minimum OS, then uses the existing compiler and runtime bundler. Example maintainer invocation:

```sh
npm run bridge:package -- \
  --output output/local-bridge-package \
  --node /inputs/node/bin/node \
  --node-license /inputs/node/LICENSE \
  --node-provenance /inputs/NODE-PROVENANCE.json \
  --hidapi-include /inputs/hidapi/include/hidapi \
  --hidapi-library /inputs/hidapi/lib/libhidapi.0.dylib \
  --hidapi-license /inputs/hidapi/LICENSE.txt \
  --hidapi-bsd-license /inputs/hidapi/LICENSE-bsd.txt
```

Provenance has exactly `version`, `architecture`, `archiveUrl`, `archiveSha256`, `binarySha256`, and `licenseSha256`; use the official `https://nodejs.org/dist/v<VERSION>/node-v<VERSION>-darwin-arm64.tar.gz` URL and SHA-256 values. Selecting a current official distribution and verifying its archive precede the build; these fields describe the supplied input and do not certify security. The complete Node and hidapi notices are copied verbatim. Driverless's generated notice identifies its source/revision without granting a license or redistribution rights. This workflow currently creates local private artifacts.

The output path must not exist, even as an empty directory or symlink. A private staging child becomes `Driverless Bridge` only after all checks pass. The package has its own Node, controller, shared modules, worker and bundled mouse runtime; it needs no checkout, compiler, Node installation or external hidapi installation at launch. The production worker loads only its sibling copied hidapi library and system dependencies. Only the copy's ID/RPATH and ad-hoc signature change. The manifest records source/input/output hashes, actual architecture and component OS floors; source hashes describe the selected source trees, not a dependency-closure proof.

Move the ready folder as a whole. From Terminal, run the quoted absolute path to `Start Driverless Bridge.command`, enter the exact page origin, and keep the terminal open for its per-start pairing code. The launcher clears preload/library-search overrides for its process and execs the existing controller; optional arguments such as `--port 0` go to its existing parser. Ctrl+C stops it and retires its child. Add `--mock` at build time for a folder containing only the strict fake worker and no hidapi dylib; that launcher always chooses mock mode.

The compiler target follows the maximum actual input minimum, and emitted components are inspected. The earlier R25/R26 private packages used a macOS 26.0 Homebrew dylib. The [fixed-source HIDAPI 0.15.0 recipe](hidapi-build.md) instead produced an arm64 library and worker with an inspected 12.0 minimum; official Node 22.23.3 retains its 11.0 minimum. Static floors and signatures do not establish execution on those systems, real dynamic linking, physical HID operation, Finder launch, Gatekeeper, notarization or hosted-browser loopback permission. Node retains its existing signature; ad-hoc worker/library signatures are separate from Developer ID and notarization.

## Run from the checkout

Use macOS, Node.js 22.13 or newer, a C compiler and an existing hidapi 0.15 installation. The build does not install dependencies, request elevated privileges or configure a background service. Run the repository's browser app or use a Driverless page at an origin you control.

```sh
npm run bridge:build
npm run bridge:start -- --native --origin http://127.0.0.1:3000
```

Replace the origin with the exact origin shown on `/mouse/bridge`, including its port. Keep the companion terminal open. It prints its numeric loopback address and a pairing code for this run. The build produces the native worker and bundles the existing TypeScript Razer and HID++ sessions for the companion.

1. Open `/mouse/bridge`, enter the local port and pairing code, and pair. Pairing does not enumerate devices or authorize settings writes.
2. Explicitly list candidate interfaces and select one. Distinct native paths remain separate choices; valid C092 usage aliases sharing one exact path form one choice.
3. Inspect the selected descriptor. This opens only its exact native path, rechecks metadata, reads the descriptor and closes the handle. The observation can be exported to a local JSON file.
4. For an admitted settings selection, open its settings. The companion rechecks the same interface and descriptor on a new retained handle before reading settings. The usual Performance and Lighting controls show only capabilities established by those reads.
5. Edit and explicitly save a setting. A successful write requires the existing protocol acknowledgement and separate GET readback. Close other mouse configuration apps before using this experimental path.
6. Disconnect when finished and stop the companion with Ctrl+C.

Rapoo inspection ends at step 3. It does not infer setting capabilities or issue Input, Output or Feature reports. Hidapi may install OS input callbacks internally while a handle is open; descriptor inspection does not consume or export input events.

## Admission and settings

Razer native admission requires USB bus metadata, one of the two exact product IDs, interface number 3 and a complete raw report descriptor from the selected handle. The parser requires exactly 720 aggregate unnumbered Feature bits in an accepted configuration collection. It rejects protected collection overlap, unsupported or malformed structures, numbered report descriptors, and potentially truncated descriptors. It never substitutes a browser probe or fabricates collection metadata. A real device may fail this deliberately narrow gate; export its observation for review rather than trying another interface automatically.

A [published Windows capture](https://github.com/openrazer/openrazer/pull/1703) supplies a complete 22-byte Basilisk V3 `1532:0099` interface-3 descriptor. Offline replay accepts it with the unchanged parser and refuses the other three captured interface descriptors. The [fixture](../tests/fixtures/razer-basilisk-v3-captured-descriptors.json) and [detailed provenance](../docs/reverse-engineering/native-razer-bridge.md#captured-basilisk-v3-descriptor-evidence) preserve the evidence. This supplies no complete `1532:00cb` descriptor or macOS physical qualification; selected-handle admission remains mandatory for both models.

After admission, the companion runs the existing Razer reader and setters for DPI, stored DPI stages/table, active stage, polling rate and the independently optional overall-brightness and [Smart Reel preference](../docs/reverse-engineering/razer-smart-reel.md) groups. Available controls come from actual accepted reads. Overall brightness uses raw integer levels 0–255. Smart Reel accepts only enabled values 0 or 1; unknown raw values retain the existing read-only limitation, and changed values require independent GET confirmation. No lighting effects, per-zone controls, buttons, firmware or persistence behavior are added by the Bridge.

Wired Logitech `046d:c092` requires USB/interface 1, one consistent same-path usage chain with exactly one `ff00:0002` anchor, and a complete actual descriptor with one Data-only long Input/Output owner (report `0x11`, 19-byte bodies). Short Input and Output are admitted independently only when actually declared (report `0x10`, 6-byte bodies); protected or unrelated raw Input is never exported. The existing HidppSession discovers actual DPI/polling capabilities, including independent X/Y and named LOD when reported by 2202. Unknown capability flags or zero observations retain the session's read-only telemetry behavior. Receivers, other IDs, onboard sectors and persistence behavior are excluded. [Native HID++ evidence and boundaries](../docs/reverse-engineering/native-hidpp-bridge.md) distinguish published parsed Windows evidence from the synthetic regression fixtures; no complete raw C092 capture or macOS hardware qualification was found.

Each settings write includes explicit confirmation, the current opened-session generation, an observation revision and a unique operation ID. The companion rejects stale or repeated requests. It preserves the existing fresh hardware preflight, single settings SET, busy polling without resending, and independent readback. An ACK alone is not success. A lost or invalid write response leaves the outcome uncertain; the old settings view and drafts remain visible for review while access is stale. Re-pair and inspect before choosing a replacement session. Drafts are not automatically transferred between native selections whose physical identity is unverified. No automatic SET retry or rollback occurs.

Native opening is nonseizing on macOS, preserving ordinary mouse input. This is not exclusive configuration ownership: another application or companion process can still race the device. Fixed Razer transaction IDs and reused HID++ software IDs do not prove freshness of identical-header replies. Successful reads do not establish unique physical identity, and physical behavior remains unverified for all native settings models.

## Connection lifetime

The controller binds `127.0.0.1`, checks the exact Host and configured web Origin, and accepts one bearer-authenticated owner per startup pairing code. Protocol version 3 must match between page and companion. Pairing credentials remain in memory. A new inventory invalidates old selections; settings use the one admitted selection retained by the same owner.

Each native settings transport call is bounded by 1.8 seconds; descriptor-only inventory and inspection retain their ten-second operation deadline. A settings operation has a separate fixed five-minute maximum to accommodate the existing bounded busy polling across preflight and readback. Progress does not extend that deadline. Idle ownership expires after one minute by default; the idle lease pauses while an owned operation runs and renews only after an accepted operation. The page clears usability when ownership expires. Idle retention does not prove the device remains attached; the next native operation may be the first observation of an unplug.

Disconnect, expiry, worker failure, cancellation or an unfinished response revokes ownership before terminating and reaping the worker. A blocked native call cannot be cancelled by a Promise timeout alone. The companion does not admit a replacement owner until the old child is confirmed stopped. Failed cleanup requires attention in the local terminal; it does not silently open another process.

If no candidate appears, hidapi returned no interface within this narrow scope. An empty result can also arise from backend failures; it does not prove a mouse is absent or unsupported. Unknown interface metadata, conflicting C092 usage aliases and other ambiguous duplicate paths are refused. No other-brand scan or fallback interface is attempted. The companion never changes OS permissions automatically.

The dedicated Bridge document permits HTTP connections to numeric loopback ports. Other pages keep their existing connection policy, and navigation to the Bridge loads a full document. A browser may still require local-network permission or refuse HTTPS-to-loopback access. Address a displayed permission request explicitly before retrying; hosted-page browser behavior remains unverified.

## Test without physical HID

Build the same native source against its strict fake backend:

```sh
npm run bridge:build -- --mock
npm run bridge:start -- --mock --origin http://127.0.0.1:3000
```

Mock mode does not load the native HID library. The page and exports identify mock observations. Only the local launch command chooses the backend; HTTP clients cannot change it. The production controller and existing family sessions run against the same worker boundary in both modes.

The package checks opt in to supplied runtime inputs containing `node-extracted/bin/node`, `node-extracted/LICENSE` and `NODE-PROVENANCE.json`:

```sh
DRIVERLESS_PACKAGE_INPUTS_DIR=/absolute/runtime-inputs node --test tests/native-bridge-package.test.mjs
```

They skip on non-arm64 macOS hosts or when explicit inputs are absent; no runtime is downloaded. The package execution checks use only the strict fake worker and vendored hidapi headers/notices, including relocation, actual loopback HTTP, Razer runtime loading and signal/reap behavior. A production package is compiled and inspected separately without launching it.

Targeted native, controller, descriptor, browser-client and component tests live under `tests/`. Compile the real backend separately without starting it to check the installed library and native symbols. Passing fake-native or component checks does not establish physical compatibility, other operating-system support or browser permission behavior.

## Evidence and responsibilities

Descriptor exports include the versioned native/mock observation, public USB/interface metadata, capture time, bytes, length, SHA-256 and truncation status. Native paths, serials, pairing codes and bearer tokens are excluded. Downloads remain local. A descriptor observation is unverified evidence, not a hardware qualification certificate.

The C worker owns the selected native handle and exact HIDAPI framing. The Node controller owns authentication, semantic operation lifetime and child retirement. The reused Razer or HID++ session owns protocol bytes, write consent, queueing, preflight and readback. The browser connection owns RPC correlation and lifecycle; the existing HardwareSession owns drafts and accepted UI readback. Raw Feature/Output/Input commands remain private; no second family codec or protocol queue is added.

This companion is not part of the VPS service, installed as a daemon or started automatically. Implementation is independent of OpenMouse's grouped-device native bridge and does not depend on `@openmouse/protocol`. Source facts and remaining physical evidence are recorded in [native Razer research](../docs/reverse-engineering/native-razer-bridge.md). Rapoo scope remains based on the [pinned first-generation interface research](https://github.com/OpenMouse-Project/mouse-protocol/blob/ed8f64c66cac4b7666727db4fd20f8f4c981dbab/docs/rapoo-vt9-pro-testing.md).
