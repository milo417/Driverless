# Capture evidence integrity review, 2026-10-21

A reproducible recorder data-loss bug is fixed: a synchronous `receiveFeatureReport` exception previously disappeared from the exported trace. The caller still received the exception, but the capture contained no frame for that attempted read. An asynchronous rejection of the same method was recorded, so evidence depended on how the underlying implementation surfaced its failure.

The original recorder repair changes `lib/protocol-capture.mjs`, its existing targeted tests and the generated public capture script. Follow-up panel repairs change `components/protocol-capture.tsx` and add `tests/protocol-capture-ui.test.mjs`. No privacy allowlist, capture schema, device session, hardware-command contract, server or harness behavior was changed. Verification uses synthetic or in-process I/O; the new panel checks mount the actual React component in jsdom. They are neither physical-device nor real-browser verification. No external upload or vendor program was used.

## Findings and repair

**Dropped synchronous read failure.** Read operations create their response frame only after completion. The synchronous catch previously updated an existing outgoing frame, which does not exist for a read. Reproduction against the saved baseline yields `frames:0`; the fixed recorder yields exactly one `receiveFeatureReport` frame with empty hex, status `error`, and a sanitized error name. It preserves the exact thrown object and does not retry or generate HID traffic.

**Recorder exception replacing the original exception.** Reading a thrown object's `name` property can itself throw. A direct reproduction confirmed that the recorder replaced the original thrown object with that getter failure. `safeError` now catches failures during name lookup and uses the fixed name `Error`. Tests cover all three wrapped methods, hostile getters and falsy thrown values. This is part of maintaining passive observation rather than changing the observed program's exception behavior.

The failure path respects the selected-instance and vendor-report allowlists. Foreign receivers, standard reports and calls after stop do not append frames. Stopping during the underlying call also prevents a later catch from recording. Error messages, stacks and causes are not serialized. The generated `public/research/driverless-capture.js` was rebuilt from the maintained source and its parity check passed.

**Pending import hides an upload receipt.** A slow `File.text()` could finish while an earlier displayed capture was uploading. The import replaced `captureRef`, the visible capture and the saved draft. The upload then suppressed its success or error receipt because the object-identity check no longer matched. Upload now increments the existing import generation after its eligibility guards and before sending the request, canceling older pending imports in the same way as clear/start/navigation. It introduces no new lock or completion handler. Four mounted React cases cover import success/error crossed with upload success/error. Three further cases verify latest-import-wins, clear and unmount cancellation. Supplying the retained pre-fix component through a Vite load hook produces four expected failures and three passes; the repaired component passes all seven.

**Impossible zero-frame recording.** A descriptor with no eligible vendor output, feature or opted-in input channel still allowed Start and displayed “recording”; none of its configuration traffic could pass the existing privacy filter. The panel now derives available channels through the recorder's existing `captureDescriptor`, `captureVendorFeatureUsages` and `vendorReportIds` functions. It disables Start with a visible interface-specific explanation when no channel qualifies. An input-only interface requires the existing explicit vendor-input checkbox before Start becomes available. Import and export remain available. No channel is admitted by a model name, VID/PID or report size.

Seven additional actual-component tests cover standard-root features without vendor usages, mixed usages, a feature ID shared with an unproven standard report, vendor output, vendor features, explicit vendor feature fields within a standard root, and input-only opt-in. Their descriptors and report sizes are synthetic fixtures rather than assertions about a physical ROCCAT model. Fake HID methods throw if invoked; these component tests perform no HID calls. Having an eligible channel permits passive observation; it does not guarantee a runtime action will produce frames or prove device support.

## Evidence chain reviewed

The review followed the recorder and sanitized descriptor through the strict capture schema, session-storage drafts, stopped-snapshot export/import, API storage, byte comparison, virtual replay and research harness:

- Recorder tests verify argument/receiver/promise preservation, byte-view offsets, vendor report filtering, explicit input selection, bounds, safe error names, device-list ordering and stop/start cancellation. Descriptor exports exclude product name and serial number; source origin excludes credentials, paths and query strings.
- Capture schema validates strict metadata, sequence continuity, byte bounds and descriptor/report associations. Drafts restore stopped copies without consent or live device handles. The panel's asynchronous import and upload paths now have the mounted React regressions above, including late completions, clear and unmount. These local tests do not establish browser lifecycle or hardware behavior.
- The in-memory API tests verify stopped/consented bounded submissions, same-origin checks, UUID normalization, idempotency, conflicting-content rejection, private admin access and no automatic support promotion. The API content hash is over the canonical stored capture JSON, whereas offline replay and diff hashes identify the exact supplied source bytes. These are distinct, intentional boundaries; a raw-file hash is not silently inferred from the API receipt.
- Virtual replay binds original source bytes and capture ID to a separate attribution manifest, rejects pending/ambiguous trajectories and unexpected/concurrent requests, preserves exact raw replies and has terminal lifecycle failures. Replay remains a single captured trajectory, not proof of model-wide support or authenticated physical provenance.
- The research harness verifies declared original source hashes and byte spans, checks source changes during codec execution, records declared implementation/test lineage, rejects source-path escape and blocks dependent checks after failure. Its report keeps shared component passes separate from per-model identity and hardware support. Targeted inventory/link/report tests passed.

No second reproducible storage, replay-association or harness-report defect was found in this bounded review. This is not a full security audit. No live browser import/navigation, external database instance, real device descriptor, unknown vendor report payload or unlisted transitive dependency closure was independently exercised.

## Verification

The new end-to-end regression validates the error export against the submission schema and replays it offline. A separate local reproduction also runs it through the real API handler and an in-memory SQLite database: POST201, private admin GET200, identical retrieved capture, matching canonical payload hash and completed virtual replay. It sends no network request.

Targeted capture/draft/replay/diff checks: **85/85 passed**. API and research harness checks: **31/31 passed**. Targeted ESLint passed with zero warnings. The generated capture hook parity check passed. Those original recorder checks include five new top-level tests covering one-frame synchronous failures, stop/foreign-instance behavior, report filtering/privacy, original exception identity and schema/replay compatibility. The subsequent panel suite adds **14 actual React/jsdom tests**; combined panel/recorder/draft checks pass **44/44**, with zero failures or skips. Scoped ESLint and whole-project TypeScript checks pass. Historical recorder/replay/API counts above are retained separately rather than added to the current panel count.

Reproduction and retained baselines/logs:

```text
node .mouselab-local/strengthen-goal-20261021/capture-integrity/reproduce.mjs
node --test tests/protocol-capture.test.mjs tests/protocol-capture-draft.test.mjs tests/virtual-hid-capture-replay.test.mjs tests/capture-diff.test.mjs
node --test server/protocol-capture.test.mjs tests/research-harness.test.mjs tests/research-harness-report.test.mjs tests/research-harness-links.test.mjs tests/research-harness-inventory.test.mjs
node scripts/research/build-capture-hook.mjs --check
```


Panel reproduction and validation are retained in `.mouselab-local/strengthen-goal-20261021/research-panel-audit/`, including the original dirty baseline, local race reproduction, pre-fix regression log, final targeted log and hash manifest. Its current audit status records both repairs as implemented. The earlier `capture-integrity/` evidence above remains the recorder's historical record.

```text
node --test tests/protocol-capture-ui.test.mjs tests/protocol-capture.test.mjs tests/protocol-capture-draft.test.mjs
node_modules/.bin/eslint components/protocol-capture.tsx tests/protocol-capture-ui.test.mjs
node_modules/.bin/tsc --noEmit --incremental false
```
