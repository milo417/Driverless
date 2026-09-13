# OpenMouse user contributions: verified source paths

Reviewed 2026-09-08. This is a read-only source review, not a test submission or a claim about the currently deployed website. No private database was accessed and no feedback, diagnostic, vote or capture was submitted.

Pinned repositories:

- Control panel: [`OpenMouse-Project/openmouse`, `812d0e133998d9cad87afab45bd2842e248d4cac`](https://github.com/OpenMouse-Project/openmouse/tree/812d0e133998d9cad87afab45bd2842e248d4cac).
- Landing/support website: [`OpenMouse-Project/openmouse-landing-page`, `af7e42c9c8540579d5b94c0505762c8768f59d79`](https://github.com/OpenMouse-Project/openmouse-landing-page/tree/af7e42c9c8540579d5b94c0505762c8768f59d79).

The inspected paths collect demand, diagnostic evidence and profile-layout comparisons. They do not contain an upload-to-driver generator. The evidence can help a maintainer identify the protocol, implement or repair a driver, build test fixtures, and request hardware verification; the precise maintainer workflow after receiving Discord feedback is outside the inspected source.

## 1. Model requests and votes collect demand

The landing repository's request client submits `manufacturer`, `model`, `connection` and a Turnstile token to `/api/mouse-request`. Its voting client submits `requestId` and a Turnstile token to `/api/mouse-vote`. These do not contain HID traffic, USB descriptors or firmware.

The server verifies Turnstile and sends the request to Supabase RPC `cast_protected_mouse_request`, or the vote to `cast_protected_mouse_vote`. The server derives a voter hash using HMAC over the Cloudflare-provided IP. The database migration stores model requests and protected submission/vote identities. Existing request records are read through `mouse_request_catalog` with vote-count ordering.

References: [request/vote client, lines 63–89](https://github.com/OpenMouse-Project/openmouse-landing-page/blob/af7e42c9c8540579d5b94c0505762c8768f59d79/src/support-requests.ts#L63-L89), [request API](https://github.com/OpenMouse-Project/openmouse-landing-page/blob/af7e42c9c8540579d5b94c0505762c8768f59d79/functions/api/mouse-request.js), [vote API](https://github.com/OpenMouse-Project/openmouse-landing-page/blob/af7e42c9c8540579d5b94c0505762c8768f59d79/functions/api/mouse-vote.js), [database migration](https://github.com/OpenMouse-Project/openmouse-landing-page/blob/af7e42c9c8540579d5b94c0505762c8768f59d79/supabase/migrations/20260812002000_protected_mouse_requests.sql).

The existence of these functions and API handlers does **not** establish that the current deployed UI exposes working request/vote buttons. No production submission was attempted, and no current UI caller of these client write functions was located in the inspected source tree.

## 2. Feedback can attach a diagnostic JSON file

The control panel's Feedback dialog accepts a free-text explanation, an optional contact handle, and an optional diagnostic attachment. Attachment selection starts off. The dialog receives `canAttachDiagnostics={status !== null}` from App, so the visible attachment checkbox is disabled without a successfully populated device status. This is narrower than a universal unsupported-device upload flow.

When an attachment is selected and available, `send()` creates `openmouse-diagnostics.json` in a multipart request with the feedback message. The browser posts directly to a Discord webhook configured in the source. This document intentionally omits that webhook URL and its credential. Without diagnostics, the request contains the feedback message and optional handle only. The inspected implementation proves the delivery endpoint, not any downstream automated analysis.

References: [App attachment gate, line 99](https://github.com/OpenMouse-Project/openmouse/blob/812d0e133998d9cad87afab45bd2842e248d4cac/src/app/App.tsx#L99), [feedback request construction, lines 115–150](https://github.com/OpenMouse-Project/openmouse/blob/812d0e133998d9cad87afab45bd2842e248d4cac/src/app/FeedbackDialog.tsx#L115-L150), [attachment checkbox, lines 210–222](https://github.com/OpenMouse-Project/openmouse/blob/812d0e133998d9cad87afab45bd2842e248d4cac/src/app/FeedbackDialog.tsx#L210-L222).

### Exact diagnostic fields

The diagnostic bundle is assembled by `collectDiagnosticsSnapshot()` and `supportDiagnosticBundle()`:

| Object | Fields |
| --- | --- |
| `app` | `build`, `userAgent` |
| `driver` | `brand`, `family`, `readOk`, `description` |
| `webhid` | `productName`, `vendorId`, `productId`, `opened`, `collections` |
| Each collection | `usagePage`, `usage`, arrays of input/output/feature **report IDs**, recursively serialized `children` |
| `status` | A copy of the parsed mouse status; truthy `unitId` becomes `"(masked)"` |
| `diagnostics` | `lastCommand`, `lastError` |
| `logStart` | ISO timestamp derived from the first recorded event, or null |
| Event log entry | `at`, `kind: "event"`, `label`, `detail`, `failed` |
| Report log entry | `at`, `kind: "report"`, `dir`, `reportId`, `ms`, `bytes`, `error` |

Directions are `OUT`, `SET`, `GET`, and `IN`. Report bytes are formatted by `maskBytes()`: printable ASCII runs of at least six bytes are replaced with `**`, and trailing zeros may be abbreviated with the original byte count. It is therefore not an unmodified binary capture. Collection serialization records report IDs, **not a complete raw USB/HID report descriptor**, report-item bit widths or the full descriptor bytes.

The diagnostic recorder intercepts this page's WebHID open/close/send/get calls and incoming reports. It also records permission, enumeration and connect/disconnect events, keeping up to 10,000 entries. It does not intercept another application or the vendor driver's process. A separate Download diagnostics button generates a local JSON download; downloading alone is not uploading.

References: [collection serialization, lines 1248–1256](https://github.com/OpenMouse-Project/openmouse/blob/812d0e133998d9cad87afab45bd2842e248d4cac/src/device/controller.ts#L1248-L1256), [snapshot, masking and log export, lines 1288–1438](https://github.com/OpenMouse-Project/openmouse/blob/812d0e133998d9cad87afab45bd2842e248d4cac/src/device/controller.ts#L1288-L1438), [WebHID recorder](https://github.com/OpenMouse-Project/openmouse/blob/812d0e133998d9cad87afab45bd2842e248d4cac/src/hid-diagnostics.ts).

## 3. Profile Capture compares Logitech onboard data

This path is specifically wired to a Logitech client with a reported onboard-profile format. The user takes a snapshot, changes one setting in G HUB or Onboard Memory Manager, and presses Compare. OpenMouse re-reads profile sectors and computes byte changes. It also checks whether its existing encoder can reproduce the changed bytes.

The exported comparison contains device description, profile format, selected action labels, notes, sector numbers, byte offsets, before/after values, known field labels, and offsets the existing encoder could not reproduce. Raw before/after sector bytes can accompany the report for a maintainer's test fixture. The user copies Markdown to the clipboard and is told to paste it into a GitHub issue. This path does not directly submit an issue or upload a file.

This is **not a USB sniffer listening to G HUB writes**. The source explicitly explains that the vendor application's writes are invisible to the page: the useful evidence is the resulting configuration difference. The automatic operation is comparison and validation against an existing encoder, not automatic discovery and generation of a new driver.

References: [Logitech capture context, beginning at line 1189](https://github.com/OpenMouse-Project/openmouse/blob/812d0e133998d9cad87afab45bd2842e248d4cac/src/device/controller.ts#L1189), [snapshot/compare, lines 43–95](https://github.com/OpenMouse-Project/openmouse/blob/812d0e133998d9cad87afab45bd2842e248d4cac/src/app/CaptureDialog.tsx#L43-L95), [clipboard export, lines 218–231](https://github.com/OpenMouse-Project/openmouse/blob/812d0e133998d9cad87afab45bd2842e248d4cac/src/app/CaptureDialog.tsx#L218-L231), [capture rationale and format](https://github.com/OpenMouse-Project/openmouse/blob/812d0e133998d9cad87afab45bd2842e248d4cac/src/capture-format.ts#L6-L12).

## 4. The older request-diagnostics upload is paused

The landing repository retains a `contributeDiagnostics(id, bundle, token)` function targeting Supabase RPC `contribute_mouse_diagnostics` with `p_request_id`, `p_voter_token`, and `p_bundle`. However, `SUPPORT_REQUEST_WRITES_ENABLED` is explicitly false, and this function throws `Diagnostic uploads remain temporarily paused.` before making a request. This paused path is separate from the control panel's Feedback attachment mechanism.

References: [disabled flag, line 26](https://github.com/OpenMouse-Project/openmouse-landing-page/blob/af7e42c9c8540579d5b94c0505762c8768f59d79/src/support-requests.ts#L26), [guarded upload, lines 99–104](https://github.com/OpenMouse-Project/openmouse-landing-page/blob/af7e42c9c8540579d5b94c0505762c8768f59d79/src/support-requests.ts#L99-L104).

## What a user should provide

Provide the exact model and wired/receiver/Bluetooth connection, the operation that reproduces the problem, expected versus actual behavior, and the matching diagnostic JSON; for a supported Logitech profile-capture path, additionally provide before/after snapshots while changing only one setting at a time.

A model request tells maintainers what people want. Diagnostics help identify the endpoint and failure. Controlled before/after samples help validate byte meanings and an implementation. None of the inspected contribution paths eliminates protocol research, model-specific implementation, tests or device readback.
