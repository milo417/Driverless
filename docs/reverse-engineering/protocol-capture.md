# Configuration traffic recording

The reusable hook records calls already made by a driver to one explicitly selected WebHID device. It does not open the device, probe unknown commands, modify arguments, or transmit to a server. Installation, start, stop, export, review and upload are separate user actions.

## Use on an official web driver

1. Connect the mouse/receiver in the official web driver and close other configuration applications.
2. Open `/research/driverless-capture.js` on the local Driverless site. Paste the complete script into the official page's developer console. The script has no network requests or dependencies.
3. Run `await DriverlessCapture.devices()`. Match the VID/PID and vendor report lists. Use the corresponding index, for example `await DriverlessCapture.start(0)`.
4. Run `DriverlessCapture.label('DPI 1600 -> 1700')`, then make that single change through the official UI. Label a read and a restoration separately. The labels express the operator's observation, not a decoded opcode assertion.
5. Run `DriverlessCapture.export()`. This stops recording, restores the original methods, and downloads JSON.
6. In Driverless, open the connected device's **技术资料 → 配置通信录制**, import the JSON, expand the complete contents and review them. Tick consent and submit if appropriate. Export alone does not upload anything.

Some protocols receive configuration replies via `inputreport`. This is off by default. If the `devices()` output identifies an exclusive vendor input report, enable only the needed IDs: `await DriverlessCapture.start(0, {inputReportIds:[4]})`. Standard usage reports, and IDs shared with standard collections, are rejected. Normal keyboard and pointer streams are not recorded. Configuration payloads can still contain button mappings, macros, or vendor metadata and therefore require review before submission.

The same recorder can be started within Driverless's technical panel. Use the setting refresh or normal controls to produce traffic. Recording never adds a read/write by itself. A recording limit or stop does not cancel an operation initiated by the driver. The panel keeps the last user-started/imported recording in this browser tab's `sessionStorage`, bounded to 768 KiB. Refresh restores a stopped copy with upload consent cleared; it does not restart recording. **清除录制** removes the draft. Storage failure leaves a visible message and manual export remains available. The standalone official-page helper remains memory-only and requires export before leaving that page.

## Scope and limits

- `sendReport` and optional input responses require report IDs exclusively declared under vendor usage pages (`0xFF00`–`0xFFFF`). Feature reports also qualify when every report item explicitly lists only vendor usages. This covers the documented Razer Consumer Control configuration collection (`000c:0001`, feature 0, 90 bytes, item usage `ff000002`) without relying on a product-ID database or authorizing ordinary input/output reports. The capture carries separate bounded `vendorFeatureUsages` descriptor evidence; missing/mixed fields or an unproven collection sharing the same feature ID block capture. The [Razer descriptor evidence](razer.md) is source/public-capture evidence, not a new physical Razer test.
- The wrapper preserves the original receiver, arguments, promise identity and errors. Typed-array byte offsets are honored. Only safe error names are retained, never error messages.
- Observing promise rejection attaches a handler, so the page may no longer emit `unhandledrejection` for that same promise. The rejection itself and the promise returned to the driver are unchanged.
- Only HTTP/HTTPS origins are accepted. Run `devices()` before `start(index)`; the helper caches that exact selection and checks that it remains connected instead of resolving a changed list index.
- Maximum 5 minutes, 256 frames, 4096 bytes per frame and 256 KiB of payload. Oversize traffic stops observation without blocking the driver's operation. Disconnect and component unmount restore method wrappers and listeners.
- Device descriptors include VID/PID and report structure. Product names, serial numbers, page paths, queries, cookies and credentials are omitted. Only the source origin is retained.
- A hook cannot reveal a proprietary packet's meaning on its own. Compare controlled changes, official source and independent readback before constructing an adapter. Recorded traffic is never replayed by this feature.
- Hooks installed after a driver has saved bound copies of native methods, or in a different frame/realm, may miss traffic. A zero-frame file is not evidence of a missing protocol. Connect in the same page/realm before selecting, or restart the official driver's connection after installation.
- WebUSB, native HID DLLs, kernel drivers and Bluetooth GATT need their own acquisition methods. This hook does not claim universal native interception.

## Private ingestion

`POST /api/v1/protocol-captures` accepts `{consent:true, consentVersion:'protocol-capture-v1', capture}`. It enforces the exact schema, same-origin policy, a streaming 768 KiB request cap, 10 submissions/hour per rotating client digest, and capture UUID/content-hash idempotency. A reused UUID with different content returns 409. Empty or active recordings are rejected.

Captures live in a separate `protocol_captures` table and never create a compatibility record, verified capability or write permission. Payload retrieval requires the existing admin token at `GET /api/v1/admin/protocol-captures/:id`; the admin list returns metadata only. Public device/catalog responses contain no raw captures. SQLite migration `0003_protocol_captures.sql` and PostgreSQL migration `0004_protocol_captures.sql` add the table. Deploying this code and applying migrations are still required on a production server.

## Maintenance and checks

Source: `lib/protocol-capture.mjs`; regenerate the self-contained script with `node scripts/research/build-capture-hook.mjs`. Schema: `shared/protocol-capture-schema.mjs`. UI: `components/protocol-capture.tsx`.

Run `node --test tests/protocol-capture.test.mjs server/protocol-capture.test.mjs`. Tests cover original IO semantics, no default input collection, standard/shared report rejection, bounds, disconnect/unhook, pending completion behavior, private retrieval, consent, duplicate/conflict handling and actual streamed request size. Real official-driver captures remain a separate validation step and must not be inferred from mock tests.

On 2026-09-08, Chrome recorded 184 real feature-report frames through the Driverless panel, including KO-ONE wired stage-1 DPI `400 → 450 → 400` while stage 3 stayed active, and LOD `1 → 0.7 → 1 mm`. All 92 request/response pairs were checked against the implemented command layouts. The capture and a review summary are in `research/artifacts/koone-wired-browser-capture-20260908.json` and `koone-wired-browser-capture-review-20260908.json`. This verifies instance-method wrapping and file export in Chromium. It is a Driverless-page sample, not a claim that every official driver uses interceptable instance methods.

The real capture has **not** been uploaded. Automatic approval review required explicit approval of this exact payload and `http://127.0.0.1:4173/api/v1/protocol-captures` destination; after review of all pairs the retry was also rejected, so no alternative submission path was attempted. The independent API integration tests use their own synthetic fixtures.

## 追加实机与差分验证

Chrome 追加两份本地导出：[Motion Sync与刷新恢复124帧](../../research/artifacts/koone-wired-browser-draft-capture-review-20260908.json)、[侧键映射164帧](../../research/artifacts/koone-wired-browser-buttons-capture-review-20260908.json)。Motion Sync恢复草稿以停止状态出现，未勾选同意且提交禁用；侧键4完成后退→前进→后退。帧检查与UI观察在审核文件中分开记录。三份真实录制均未上传。

离线比较必须人工选择帧，输出位置必须尚不存在：

```sh
node scripts/research/capture-diff.mjs \
  --capture research/artifacts/koone-wired-browser-draft-capture-20260908.json \
  --sequences 30,92 \
  --output /tmp/koone-motion-diff-review.json
```

该步骤只列出字节差异，不猜测参数含义、单位或写入能力。仍需源码锚定、独立回读与实机恢复证据。
