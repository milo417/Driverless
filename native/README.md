# Native mouse interface inspector

This optional local companion lets the browser list and inspect native HID interfaces that need further investigation. It retrieves a report descriptor and exports a local JSON file. It does not read or change mouse settings.

The first scope is USB interfaces with VID `24ae`, PID `1205` or `4405`, and usage `ff00:000e`, based on the [pinned Rapoo VT9 Pro first-generation research](https://github.com/OpenMouse-Project/mouse-protocol/blob/ed8f64c66cac4b7666727db4fd20f8f4c981dbab/docs/rapoo-vt9-pro-testing.md). These are candidate interfaces, not a new declaration of supported mice. The existing WebHID Rapoo adapter for `4610/4611/4612` is separate.

## Run a native inspection

The initial native build targets macOS with Node.js 22.13 or newer, a C compiler, and hidapi 0.15. The build uses an existing installation; it does not install dependencies, request elevated privileges or configure a background service. The repository's browser app must also be running or available at an origin you control.

```sh
npm run bridge:build
npm run bridge:start -- --native --origin http://127.0.0.1:3000
```

Replace the origin with the exact origin of the Driverless page, including its port. Use the origin shown on `/mouse/bridge`. Keep the companion terminal open. It prints its numeric loopback address and a pairing code for this run.

1. Open `/mouse/bridge`, enter the local port and pairing code, and pair.
2. Click to list candidate interfaces. Pairing alone does not enumerate HID devices.
3. Select one interface, then inspect it. Identical interfaces remain separate numbered choices.
4. Export the descriptor observation if needed. The download stays on your computer; this feature does not upload it.
5. Disconnect when finished, then stop the companion with Ctrl+C.

A native inspection opens only the selected system path, checks its metadata, retrieves the descriptor and closes the handle before returning the result. On macOS, it configures hidapi for a nonseizing open after initialization. The application never invokes Output, Feature or Input-report operations. Hidapi may install its own OS input callbacks internally while a handle is open; the inspector does not consume or export them.

The result is marked `unverified`. It does not infer report capabilities, validate a protocol or establish which physical mouse owns a reused system path. USB device release is metadata, not a verified firmware version. A descriptor that fills the entire 4096-byte buffer is marked possibly truncated.

If no candidate appears, no interface was returned within this narrow scope. Hidapi can return the same empty result for no matches and some backend failures, so an empty list does not prove a device is absent or unsupported. The inspector does not scan other brands or fall back to another device. It does not automatically change OS permissions. The browser may also refuse local-network access; retry only after addressing the displayed error or an explicit browser permission prompt.

## Test without physical HID

Build the same inspector source against the strict fake HID implementation:

```sh
npm run bridge:build -- --mock
npm run bridge:start -- --mock --origin http://127.0.0.1:3000
```

Mock mode does not load the native HID library. The page and every export identify its observations as mock evidence. It is selected only by the local launch command; HTTP clients cannot change the backend. There is no simulated mouse-settings screen or alternative controller implementation.

```sh
node --test tests/native-inspector.test.mjs tests/native-inspector-controller.test.mjs tests/native-bridge-csp.test.mjs tests/mouse-bridge-inspector.test.mjs
```

The native backend is compiled separately. Passing fake-native tests is not evidence of physical device operation, other operating systems, or HTTPS-to-loopback browser permission behavior.

## Connection and evidence boundaries

The controller binds `127.0.0.1`, checks its exact Host and configured web Origin, and issues one short-lived session from the startup pairing code. Only one client owns the companion at a time. A new inventory invalidates old selections. Disconnect, expiration, native failure requiring retirement or a hard operation deadline invalidates the current work. The controller terminates and reaps a blocked worker before allowing replacement work.

Native paths and serials stay in the worker. Pairing codes and session credentials are not included in exports or stored by the webpage. Exports contain only the versioned observation, native/mock source, public USB/interface metadata, capture time, descriptor bytes, length, SHA-256 and truncation status. The descriptor is not parsed into a compatibility verdict.

The dedicated page permits HTTP connections to numeric loopback ports in its content security policy. Other pages retain their previous connection policy. Navigation to the inspector uses a full document load so the correct policy applies. The companion's Origin and pairing checks remain necessary even on loopback.

The process boundary is required because native calls can block: a Promise timeout alone cannot cancel them. The C worker owns HID access, the Node controller owns HTTP and process lifetime, and the webpage owns explicit user operations. Existing WebHID sessions and mouse protocols are unchanged. This companion is not included in the VPS service, installed as a daemon, or started automatically.

## Research and implementation provenance

The implementation is independently written from the public hidapi API and recorded interface facts. It does not copy OpenMouse's grouped-device native bridge or depend on `@openmouse/protocol`. [OpenMouse Bridge at the reviewed revision](https://github.com/OpenMouse-Project/OpenMouse-Bridge/blob/9afb37b9691480e763d2c6fe2b32091c983bdeea/src/hid.rs) groups interfaces by VID/PID/serial, which is unsuitable for this inspector's one-selected-path operation. Native Input GET may enable future configuration reads, but those operations and their decoders are outside this feature.
