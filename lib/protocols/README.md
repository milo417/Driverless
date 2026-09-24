# Scoped mouse protocol runtimes

The [shared device controls](../../docs/shared-device-controls.md) connect all driver components to one control-action interface. Model IDs and protocol parameters select the driver; actual session capabilities select the available controls. CompX shares its model-supported controls across 49 admitted endpoints; EEPROM16, Pulsar and Ninjutso add their supported controls to the same interface. Discrete value lists and per-stage X/Y bindings remain model capabilities, without separate brand UI components.

All mouse drivers use [`hid-close.ts`](hid-close.ts) for retryable cleanup. A close timeout retains the unfinished close attempt and device ownership; another explicit disconnect waits for that same attempt. A rejected close can be retried while the handle remains open. Pending opens also retain ownership until they settle and the handle is actually closed. Only confirmed closure releases ownership. The UI retains failed cleanup sessions by browser device object across remounts and finishes cleanup before opening a replacement session.

This is real browser `open`, `sendReport`, `inputreport`, `close` communication code. Automated protocol tests use synthetic devices and do not expand hardware acceptance. The Logitech paths and the controls added on 2026-09-08/09 remain physically unverified unless a narrower record says otherwise. KO-ONE has separate scoped hardware evidence, described below.

`registry.ts` routes KO-ONE `373e:006a` to `koone-wired-config` and `373e:006b` to `koone-receiver-config`, both using target 2. Configuration writes require firmware bytes `01 07 01 0e 00 6a` and profile 1. Both connections offer independent active-stage selection, individual DPI-stage edits and polling changes. Both transports additionally expose successfully read LOD, debounce, Motion Sync, angle snapping, angle tuning, sleep, six DPI colors, ripple/competitive/wheel groups, 26 source-defined fixed actions, and keyboard bindings from the official modal's 93 ordinary usages with modifier choices 0/1/2/4/8. Unknown button records remain preserved, and at least one left-click assignment must remain. The native button proof is limited to physical button 4 action 4→5→4; the extended actions and keyboard pairs have source and synthetic evidence only. Native write/readback/restore records and limited browser tests are documented in [KO-ONE live validation](../../docs/reverse-engineering/koone-live-debug.md), with the extended action scope in [KO-ONE button actions](../../docs/reverse-engineering/koone-button-actions.md). [Receiver stage selection and inactive-stage editing](../../docs/reverse-engineering/koone-receiver-dpi-stages.md) use separate source-defined commands with complete preflight and readback; their added receiver regression coverage uses synthetic transport, with no new receiver hardware capture. Receiver extended controls and three-slot device macros are implemented from KO-ONE’s own SDK; they require actual complete replies. Macro storage edits also require every profile’s button references. Bound contents can be replaced explicitly; deletion requires unbinding first. See [receiver controls and macros](../../docs/reverse-engineering/koone-receiver-controls-macros.md). This does not establish every value or power-cycle persistence. Historical profile-0 reads remain read-only.

## Additional local configuration adapters — 2026-09-08

The adapters below now have bounded settings writes in the local runtime. Registry admission requires the exact candidate identity and validated HID descriptor; a catalog match alone never creates capabilities. Adapters publish `experimental-device` or `experimental-volatile` according to their persistence scope and retain `hardwareVerified:false`. Official-source analysis and synthetic transport tests establish implementation evidence, not physical acceptance of these brands. These additions have not been deployed. Settings writes may persist; disconnect is not an undo operation, and power-cycle persistence remains untested.

| Runtime | Exact scope | Writable settings and main limits |
| --- | --- | --- |
| `compx-page-config` | 29 classic LAMZU endpoints across 11 models and 20 WLMOUSE wired / dedicated 8K endpoints | Current/individual X/Y DPI, active stage, independent X/Y mode and full DPI table, polling, LOD, debounce, Motion Sync, angle snapping, angle tuning, sleep, six-slot colors and ripple control; profile 1–3 and model-specific bounds; receiver writes verify the attached mouse. Shared 1K/HUAN paths excluded. [Evidence and IDs](../../docs/reverse-engineering/compx-write-support.md) |
| `finalmouse-xpanel-config` | `361d:0100/0300/0301/0310/0311` | Current DPI 400–12800 by 100, polling, LOD 1/2 mm, Motion Sync and Bhop direction/window. Receiver `0100` exposes off/battery/white LED modes; `0300/0301` expose off/battery/RGB/TMR-DS plus independent RGB. All four SLX endpoints expose left/right Mechanical/Analog and per-side 0.01–0.40 mm actuation derived from the side's actual MSP; MSP and hysteresis are preserved. Wired SLX does not probe receiver lighting. No stored DPI-stage controls. [DPI/polling and stage evidence](../../docs/reverse-engineering/finalmouse-razer-write-support.md), [advanced, LED and TMR controls](../../docs/reverse-engineering/finalmouse-advanced-controls.md) |
| `razer-viper-v4-config` | Viper V4 Pro `1532:00e5/00e6` | Current/individual X/Y DPI 100–50000 by 1, active stage and polling; preserves other stages. Smart Tracking height exposes Low/Medium/High only when current sensor state is enabled, lift mode is Universal Lift Cutoff and height is known; it preserves eight opaque calibration bytes and does not enable or change mode. Exact captured descriptor and reply checks. [Shared family](../../docs/reverse-engineering/razer-family-controls.md), [Smart Height](../../docs/reverse-engineering/razer-product229-web-smart-height.md) |
| `pulsar-vmouse-config` | eS Xlite `3710:9604/5602` | Six controls: current/individual DPI 50–42000 by 1, active stage, polling, LOD 0.7/0.8/1/1.2/1.4 mm and Motion Sync. Each stage preserves independent Y or updates bound X/Y together; Motion Sync preserves sensor mode. Unknown advanced values stay hidden and are preserved by other writes. [DPI/stage evidence](../../docs/reverse-engineering/pulsar-ninjutso-write-support.md), [advanced controls](../../docs/reverse-engineering/pulsar-advanced-controls.md) |
| `ninjutso-sora-v2` | Nine endpoints: `1915:ae11`–`ae16`, `ae1c/ae8c/ae8a` | Current/individual DPI 100–26000/30000 by 50, active stage, connection-specific polling, LOD, Motion Sync and Low/Medium/High Slam-Click levels. Confirmed 3950/8K mouse IDs AE14–AE16 and their AE8A receiver expose nominal 0.7/1/2 mm; older AE11–AE13 and AE1C/AE8C retain Low/Medium levels. Nonzero disabled slots disable DPI writes but retain the independent active-stage command. Repeated GETs cannot establish unknown reply echo fields or authenticate freshness. [DPI/stage evidence](../../docs/reverse-engineering/pulsar-ninjutso-write-support.md), [LOD units and advanced controls](../../docs/reverse-engineering/ninjutso-advanced-controls.md) |
| `atk-eeprom-config` / `vgn-eeprom-config` | Generated ATK USB and CID/MID allowlist; VGN F2 Master `3554:fb56/fb57` | Current/individual DPI, active stage, polling, LOD, Motion Sync, angle snapping and sleep; ATK and VGN expose their own discrete debounce choices; mapped VGN identities also expose ripple control. New controls require known internal identities and interpretable current values. Restricted EEPROM rows, byte-exact preservation, stale snapshot checks and receiver identity verification. ATK sleep verifies both coupled rows. [Evidence](../../docs/reverse-engineering/atk-vgn-write-support.md) |
| `endgame-op1-config` | OP1 8k `3367:1964`, XM2 8k v2 `3367:1980` | Explicit stored-stage DPI edits, polling and Motion Sync. OP1 LOD is 1/2 mm; XM2 LOD is 0.7–1.7 mm in ordinary mode and 1/2 mm in Glass Mode. Unknown mode/code hides LOD and remains preserved. No current-stage observation, current-DPI setter or stage switching. OP1 uses 50–26000 by 50; XM2 v2 uses 10–10000 by 10 and 10050–30000 by 50. Glass Mode disables polling/Motion Sync; OP1 Motion Sync and 8K are mutually exclusive. [Evidence](../../docs/reverse-engineering/endgame-write-support.md) |
| `keychron-m6-config` | M6 wired `3434:d060`; Link-KM Type C `3434:d029` FFC1/0001 with exactly one active `3434:d060` from B5/03 | Current/individual five-stage DPI 100–26000 by 50, active-stage selection, device-reported polling table and sleep 1–240 minutes. B4 status and direct B5/B6 sleep GET must agree. Raw sleep 0/255 hides only sleep while remaining preserved by other writes. Paired identity brackets each receiver status read; full readback preserves all configuration bytes except identified battery/charging telemetry. [Evidence](../../docs/reverse-engineering/keychron-m6-write-support.md) |
| `compx-page-config` (GW_056 branch) | HTX Ultra/GW_056 `33e4:5608` wired and `33e4:5617` receiver, Feature report 0 | Seven-stage X/Y DPI and count, active stage, performance/sensor/power groups, seven DPI colors, lighting, 32 fixed actions including 16 source-defined consumer actions, plus 101 finite keyboard usages with independent 0–15 modifier mask. Exact firmware reply `00 00 09 04 56 08` additionally opens three macro slots with typed events, binding, replacement and reference-repairing deletion. Other firmware receives no macro commands. [Controls](../../docs/shared-device-controls.md), [macro lifecycle](../../docs/reverse-engineering/gwolves-gw056-macro-lifecycle.md) |
| `gwolves-htx-config` | HTX Ultra wired `33e4:5618` only | Individual X/Y DPI stages 50–26000 by 50, reported active stage and polling; full EEPROM preservation and independent readback. Shared `3854` receiver excluded due incompatible model layouts. This is a separate protocol from GW_056 `5608/5617`. [Evidence](../../docs/reverse-engineering/gwolves-write-support.md) |
| `steelseries-rival3` | Rival 3 wired `1038:1824`, firmware 0.81, exact FFC0/0001 report-0 interface | Current/individual DPI entries 200–8500 by 100, active-stage selection and polling; preserve complete table/count/DCPI; firmware-proven GET14 avoids the incorrect GET04 declaration. [Evidence](../../docs/reverse-engineering/steelseries-round2.md) |
| `keychron-nape-pro` | Nape Pro `3434:0440`; D026 receiver only with exactly one active 3434:0440 B2 slot; FF60/0061 report 0 | Current/selected stored DPI 400–4000 by 50, active-stage selection and transport-specific polling; preserve other stages, transport, layer, orientation and receiver identity. Public one-based stage numbers become zero-based wire indices; setters require independent GETs, not a SET ACK. [Evidence](../../docs/reverse-engineering/keychron-atk-vgn-round2.md) |
| `glorious-eternal-config` | Model O Eternal `3794:a000`; FF01/0001 Feature4 519-byte and FF00/0001 Feature5 5-byte channels on one HIDDevice or interfaces returned by one physical-device chooser action | Explicit stored profiles 1–3, individual stored DPI stages (50–10000 by 50; 10100–12000 by 100) and polling. Full 123-byte record preservation and repeated complete Feature4 readback. No active-profile query; restored device lists are never grouped by name or USB IDs. [Runtime and evidence](../../docs/reverse-engineering/glorious-eternal-runtime.md) |

| `razer-mouse-config` | 62 classic model endpoints in the candidate table | Independent current DPI and polling; stored stages appear only after a valid table GET. Mouse Feature0 is permitted by Chromium. [Browser correction and command path](../../docs/reverse-engineering/razer-family-controls.md) |
| `ksnake-x11-config` | X11 USB `a8a4:2255`, receiver `a8a5:2255` | Current/stored DPI, active stage, connection-specific polling, LOD and finite button actions. [Implementation](../../docs/reverse-engineering/ksnake-x11-implementation-20260909.md) |
| `zaunkoenig-m2k-m3k-config` | M2K `0483:a3cf`, M3K `0483:a462` | DPI, polling, model-specific LOD, angle snapping and button swapping, preserving unrelated bits and verifying with an independent GET. [Implementation](../../docs/reverse-engineering/zaunkoenig.md) |

`dpiStageControls` represents editable stored values without claiming an active stage. The UI must apply each actual stage ID, show no invented current stage and validate explicit `values` before falling back to a uniform `step`. Ordinary `dpi` controls refer to a device-reported current value. All setting operations require consent and independent readback. Stale edits require another explicit read, with reconnection where the driver has ended its session; failed verification never publishes an assumed setting or automatically retries a SET.

`liftOffDistance.current` is the last confirmed device setting and `options` lists the admitted public values. Without `levels`, these values and `setLiftOffDistance(value)` use source-supported manufacturer-nominal millimeters. With `levels`, they use firmware level codes mapped to confirmed names such as `ultra-low`, `low` or `medium`; no generic code-to-millimeter conversion is implied. Unknown codes do not authorize a LOD write and remain preserved during other setting changes. The shared selector keeps its draft separately from the “Device setting” readback label, updates that label only after a confirmed read, and clears current-device presentation on disconnect. Neither numeric labels nor readback measure the physical lift-off height.

For Ninjutso's admitted 3950/8K branch, raw 0/1/2 maps to nominal 0.7/1/2 mm by combining the official 8K specification with the ordered NinjaForce level labels. This is a documented cross-source inference. Older 3395 devices retain raw 1=Low and 2=Medium because their model-specific millimeter mapping remains unestablished. The replacement model's specification is not applied to them.

Finalmouse's initial LOD and Motion Sync probes may downgrade a missing or malformed reply only after its send has completed; failed or hanging sends still end the session, and established capabilities use strict subsequent GETs. Motion Sync is hidden at 8K, where the official client says it has no effect. Once this session has observed 8K, that rate remains selectable at lower rates only when stored Motion Sync is not enabled. If the current rate is already 8K with the stored bit enabled, the current option is retained so the shared controls can lower polling while preserving that bit. No sleep setter is inferred from the separate Tournament Scroll timeout command.

Finalmouse receiver LED and SLX TMR capabilities use the same displayed-snapshot, preflight and independent-readback rules. RGB is published only after custom-color mode and a valid three-byte color reply. Per-side TMR actuation is published only for an analog side with valid threshold and MSP; the adapter never substitutes the vendor UI's temporary 700 µm fallback.

Legacy CompX access outside the new configuration scope remains separate. KO-ONE's dedicated routes retain priority and their scoped hardware evidence. Historical read-only research documents remain snapshots of earlier work; the write-support documents above describe the new scope.

The [second official-driver review](../../docs/reverse-engineering/brand-round2-2026-09-08.md) records an earlier native/web download snapshot. Glorious and MCHOSE now have runtime adapters; Attack Shark remains research-only. EEPROM16 edits now capture the displayed snapshot at invocation so queued refreshes cannot authorize an old user action.

The remaining sections describe the Logitech implementation, including the newer `2202` path.

## Enabled candidate identities

Logitech USB `046d:c084`, `046d:c092`, and `046d:c09d` retain the existing G102/G103/G203 names and wired labels. Unknown PIDs under VID `046d` may also attempt protocol discovery when the descriptor exposes exactly one bidirectional vendor `ff00:0002` channel with report `0x11` and 19-byte payloads. A model name or catalog row is not the capability boundary.

Discovery requires a correlated Root echo, HID++ major 2 through 4, and a dynamically resolved supported DPI feature: `2201` version 0/1 or `2202` version 0. The runtime also resolves `8060`/`8061` independently. `2201` requires one sensor and valid limits plus current/default DPI. `2202` reads sensor count, capabilities, separately paged X/Y ranges, the actual LOD list and complete current/default parameters for sensor 0. Root or polling replies alone are insufficient for discovery endpoints. Unknown endpoints remain `connection:unknown` and `hardwareVerified:false`; the code does not infer a physical cable. Explicit Bluetooth indicators are excluded. Reviewed receivers now probe slots1–6 and require a single supported mouse with actual identity; reviewed USB mouse transports may use an administrative `ff` endpoint with a slot1 fallback. Other unknown endpoints retain the target-`ff` discovery path. See [current receiver and USB routing](../../docs/reverse-engineering/logitech-receiver-runtime-20260909.md). See [protocol discovery](../../docs/reverse-engineering/protocol-discovery.md) and [HID++ extended DPI](../../docs/reverse-engineering/hidpp-extended-dpi.md) for the exact boundaries.

## Implemented commands

| Feature | Function | Purpose |
| --- | --- | --- |
| ROOT `0000` | `10`, `00` | Protocol and dynamic feature lookup |
| DPI `2201`, versions 0 and 1 | `00`, `10`, `20` | Sensor count, advertised DPI list/range, current/default DPI |
| DPI `2201` | `30` | Current sensor DPI, big-endian 16-bit value |
| DPI `2202`, version 0 | `00`, `10`, `20`, `40`, `50` | Sensor count, capability flags, paged per-axis ranges, actual LOD list and complete current/default X/Y/LOD parameters |
| DPI `2202`, version 0 | `60` | One complete sensor-0 X/Y/LOD write; ordinary scalar DPI changes X while preserving supported Y and LOD |
| Rate `8060`, version 0 | `00`, `10`, `20` | Interval bitmask, current interval, set interval |
| Rate `8061`, version 0 | `10`, `20`, `30` | Advertised extended-rate bitmap, current rate index, set rate index |
| Mode `8100` | `10`, `20`, `40` | Select software/onboard mode, read mode and saved active profile |

WebHID report ID `0x11` is supplied separately from the 19-byte payload. If the same device additionally exposes `ff00:0001` with output report `0x10` and 6-byte payloads, the original direct path prefers these short requests for functions fitting three parameter bytes; reviewed receiver/USB routing uses long requests. Replies independently accept the long channel or a separately validated short input channel. A short response is never accepted just because a short request was sent. The payload has the selected device address, dynamically discovered feature index, function nibble plus nonzero software ID, and up to 16 parameter bytes. Software IDs 1 and 8 are skipped to avoid the kernel and libratbag defaults. Feature8060 uses millisecond intervals and exposes advertised1/2/4/8ms values. Feature8061 uses a rate index and exposes the advertised subset of125–8000Hz.

Each write requires explicit consent, refreshes the baseline, bounds the value against that baseline, sends one current-value command, and checks a fresh readback. No automatic retry or rollback follows a mismatch. A failure can occur after a command reached hardware, so reconnect and recheck the value. The new routed path exposes software/onboard mode selection and enters software mode for live slot-based edits when required. It does not write onboard profile memory, flash firmware, reset hardware, pair receivers, read movement or keystrokes, or persist raw reports. Settings may be temporary and may be changed again by vendor software or onboard modes.

Commands and complete write/readback transactions are serialized. Replies must match the device object, report ID, payload size, device address, feature and rotating software ID. Timeouts, cancellation, malformed correlated responses and physical disconnect permanently close the session. An already-open object is not taken over. Browser/OS permission failures remain errors and never trigger a desktop bypass.

## HID++ evidence and source boundary

The original 0x2201/0x8060 commands, base HID++ framing and candidate device IDs were independently implemented from these MIT-licensed primary sources at commit `b8d4d3ca1f4d6b23c664ffee2888b8eb669bee21`:

* [DPI, rate and feature commands](https://github.com/libratbag/libratbag/blob/b8d4d3ca1f4d6b23c664ffee2888b8eb669bee21/src/hidpp20.c)
* [Message lengths and report IDs](https://github.com/libratbag/libratbag/blob/b8d4d3ca1f4d6b23c664ffee2888b8eb669bee21/src/hidpp-generic.h)
* [Exact G102/G103/G203 product IDs](https://github.com/libratbag/libratbag/blob/b8d4d3ca1f4d6b23c664ffee2888b8eb669bee21/data/devices/logitech-g102-g203.device)
* [Upstream license](https://github.com/libratbag/libratbag/blob/b8d4d3ca1f4d6b23c664ffee2888b8eb669bee21/COPYING)
* [Chrome WebHID interface and permission model](https://developer.chrome.com/docs/capabilities/hid)

The 0x2202 extension has a separate evidence chain from official G HUB native code and UI resources: [extended DPI contract](../../docs/reverse-engineering/hidpp-extended-dpi.md) and [native source extraction](../../docs/reverse-engineering/ghub-followup-20260909.md). Protocol facts were implemented independently; vendor binaries and complete resources remain in the ignored research archive.

No OpenMouse, unlicensed `mouse-protocol`, or GPL implementation was copied into this HID++ implementation. Its test vectors are constructed from the documented packet fields. They demonstrate software behavior and are not USB captures or proof of hardware compatibility.

Run `node --test tests/hid-*.test.mjs`. Physical acceptance needs desktop Chrome or Edge, an HTTPS or localhost page, an exact allowed USB device, a matching descriptor and exclusive access after other mouse configuration tools are closed. Linux permissions or OS-reserved interfaces may still prevent communication.

## Mainstream additions — 2026-09-09

That batch reached 19 mouse families and 371 unique USB candidates, adding 102 candidates: 62 Pulsar cMouse, 26 MCHOSE M HUB, 13 Logitech transport endpoints and one Corsair NIGHTSWORD. Identity/feature GETs decide controls after selection. These counts do not establish distinct model totals or physical validation. See [scope, source facts and validation](../../docs/reverse-engineering/mainstream-recheck-20260909.md), [Logitech routing](../../docs/reverse-engineering/logitech-receiver-runtime-20260909.md), and [Pulsar layouts](../../docs/reverse-engineering/pulsar-cmouse-20260909.md).

## EloShapes other-brand additions — 2026-09-09

That batch reached 22 runtime families and 378 unique USB candidates. This batch adds ASUS ROG Keris / Gladius II Origin (three wired endpoints), ROCCAT Kone EMP (one) and Rapoo VT_nrf54L (three). They use the common DPI-stage/polling controls, preserve other settings and independently read back writes. Keris has no active-stage setter; all seven endpoints remain experimental and have no new physical acceptance. See [scope, official driver routes and validation](../../docs/reverse-engineering/eloshapes-other-brands-20260909.md).

## Web-driver batch — 2026-09-09

The registry now has 25 runtime families and 402 unique USB candidates. Valkyrie M5/M5 Lite/M5 Pro adds three wired endpoints, Scyrox adds two wired and three receiver transports, and Darmoshark adds sixteen wired endpoints with dms/dms_v2 configuration layouts. All use the common controls and independent readback; actual identities and configurations determine the write scope. See [implementation and validation](../../docs/reverse-engineering/web-brand-batch-20260909.md).

## Shared session core and the I/O trace

[`core/`](core/) holds the lifecycle every family session shares: ownership and bounded open ([`session.ts`](core/session.ts)), the serial queue, bounded I/O, cancellable vendor delays, request/reply correlation, state publication and the write entry point with its phase events and write gate ([`write-gate.ts`](core/write-gate.ts)). Errors carry a code ([`device-error.ts`](core/device-error.ts)); the UI turns the code into zh/en text ([`error-text.ts`](core/error-text.ts)) and shows the English message under the technical details. All 31 registered families run on the core. Each moved in its own commit, and every protocol byte, retry count and delay value stayed in the family file.

`MouseSessionOptions.hidApi` is still typed `HidApi`, although the core only needs the narrower `HidHost` (the `disconnect` listener). The core reads its own `SessionOptions`, which accepts a `HidHost`. Widening `MouseSessionOptions.hidApi` alone fails the type check in ten places: nine registered families declare their own options type with `hidApi?: HidApi` (CompX, Endgame, Finalmouse, G-Wolves, Keychron M6, Nape, Pulsar vMouse, Razer and SteelSeries), so their registry entries stop matching, and the unregistered Glorious V2 Pro session stores `options.hidApi` in a `HidApi` field. Widen those together with it.

### How a family session is built

A family session extends `HidSession` and keeps only protocol code: its matcher, requests, byte layouts, retry counts, delays and readback comparisons. Incott ([`incott-session.ts`](incott-session.ts)) is the worked example: one Feature report channel, polled reads and writes confirmed by an independent readback. Condensed:

```ts
class Session extends HidSession<DeviceRuntimeState, Snapshot> implements MouseSession {
  constructor(device: HidTransport, private match: RuntimeAdapterMatch, options: MouseSessionOptions) {
    const timeoutMs = options.timeoutMs ?? 1800;  // the family checks its own timing before super()
    if (!Number.isInteger(timeoutMs) || timeoutMs < 20 || timeoutMs > 10000) throw new Error('Invalid Incott timeout.');
    super(device, options, { label: 'Incott', timeoutMs, text: {
      timeout: 'Incott transport timed out. Reconnect to inspect the result.', /* and three more */
    } });
  }
  protected identityHolds() { return matchIncottAdapter(this.device)?.productId === this.match.productId; }

  private async query(packet: Uint8Array<ArrayBuffer>) {  // protocol code reaches the device only through io() and sleep()
    /* one receiveFeatureReport(9) through this.io() to drain a stale reply */
    await this.io(() => this.device.sendFeatureReport!(9, packet));
    await this.sleep(packet[0] === 0x8f ? 30 : 10);
    /* up to three receiveFeatureReport(9) polls through this.io(), sleep(10) between them, sleep(80) after */
  }

  connect() {
    return this.enqueue(async () => {
      if (this.owned) throw new Error('Incott session is already connected.');
      await this.open();
      return this.publish(await this.stable());  // publish() builds the state and returns this.showState(state, snapshot)
    });
  }

  private change(target: WriteTarget, change: Change, consent?: { confirm: true }) {
    try { this.check(); } catch (error) { return Promise.reject(error); }  // Incott checked before consent
    return this.writeSetting(target, consent, () => {
      if (!this.shown || this.refreshRequired) throw this.fail('stale', 'Refresh Incott settings before editing.', { keepSession: true });
      const shown = structuredClone(this.shown), request = structuredClone(change);
      plan(shown, request);  // validation: a throw here sends nothing
      return async () => {   // the body, run in the queue
        let before = await this.stable();  /* and two stale checks */
        for (const [index, write] of plan(before, request).entries()) {
          await this.sending(async () => {
            await this.io(() => this.device.sendFeatureReport!(9, write.packet));
            await this.sleep(200);
          });
          const after = await this.verifying(() => this.stable());
          if (!same(write.expected, after, request.kind)) {
            throw this.fail('readback-mismatch', `Incott write ${index + 1}/...`, { keepSession: true, refresh: true });
          }
          before = after;
        }
        return this.publish(before);
      };
    });
  }
  setPollingRate(value: number, consent?: { confirm: true }) {
    return this.change({ setting: 'pollingRate' }, { kind: 'rate', value }, consent);
  }
}

export function createIncottSession(device: HidDevice, options: MouseSessionOptions = {}): MouseSession {
  const match = matchIncottAdapter(device), feature = requireTransport(device, ['feature']);
  if (!match || !feature) throw new Error('Unsupported Incott configuration interface.');
  return new Session(feature, match, options);
}
```

What the base class does for those calls:

- `check()` throws when the session has ended, reads are not confirmed (`confirmRead`), `identityHolds()` is false, or another session took the device.
- `enqueue(work)` runs `work` after everything queued before it, behind a `check()`. An error ends the session, unless it was thrown with `keepSession: true`; then `refresh: true` sets `refreshRequired`.
- `open()` claims the device in one owner map shared by every family (`busy-elsewhere` when another session holds it or it is already open) and opens it within the timeout.
- `io(op)` starts one device call in a microtask after `check()` and races it against the timeout and the end of the session. A timeout ends the session before it rejects, unless the call passes an `optional()` that returns true at the deadline; then the session stays open (no family passes one today). A rejection from the device is rethrown unchanged. `check()` runs again after the call, unless `checkAfterIo` is false.
- `sleep(ms)` schedules exactly one `setTimeout(ms)`, 0 ms included; ending the session interrupts it.
- `request(spec)` is for families that read replies from input reports: it arms the timer and registers the request before `send()`, gives each input report to `accept()`, and asks `onTimeout(sent)` at the deadline.
- `showState(state, shown)` keeps clones, clears `refreshRequired`, dispatches `statechange` and returns a clone.
- `writeSetting(target, consent, prepare)` checks consent, runs `prepare()` (validation that returns the body) and refuses a read-only state; a refusal sends nothing and emits no event. Then the body runs in the queue after a `checking` event.
- `sending(fn)` is the write gate: it refuses when there is no shown state, when it is read-only, or when it lacks the setting or item (`writeRefusal()` in [`write-gate.ts`](core/write-gate.ts)). Otherwise it marks the write as sent, so a later error says the device may have changed, and emits `sending`. `verifying(fn)` emits `verifying`.
- `cancel()` and `disconnect()` end the session. Ending happens once: it clears the state, rejects a pending request, removes the listeners, dispatches `disconnect` and closes the device through [`hid-close.ts`](hid-close.ts).

`SessionConfig` has `label`, `timeoutMs` and `text` for every family. The other fields keep a behavior some families had before the core:

| Field | Effect | Families |
| --- | --- | --- |
| `input: 'construct'` | One `inputreport` listener from construction, for `request()` | ASUS, AULA, Darmoshark, EEPROM16, Finalmouse, G-Wolves, HID++, Keychron M6, K-snake, Nape, Pulsar cMouse, Scyrox |
| `input: 'open'` | The listener is added when `open()` starts | SteelSeries, Aerox |
| `unsolicitedInput: 'end'` | An input report with no request waiting ends the session (`protocol`); the default ignores it | SteelSeries, Aerox |
| `openBeforeDeadline: true` | `device.open()` is called first and the open deadline armed after it | Pulsar cMouse, HID++ |
| `readOnlyBeforeQueue: false` | `writeSetting()` does not refuse a read-only state before the queue; the family refuses it after its fresh read, and `sending()` still refuses it | Scyrox |
| `checkAfterIo: false` | No `check()` after each `io()`: Pwnage checked only before each device call, and its write catches would keep an identity change found after one | Pwnage |
| `disconnectDetail` | The `disconnect` event carries `{reason, error}` instead of the error | HID++, Endgame profile |
| `readConsent: false` | Reads need no `confirmRead` | HID++ |
| `queueErrors: 'keep'` | A queue error never ends the session; the family's own `try/catch` blocks call `end()` | HID++ |
| `endOnIdentityChange: true` | An identity change ends the session wherever `check()` finds it, not only in the queue | HID++ |

Errors. A throw site uses `this.fail(code, message, init)` with the message it had before the core, byte for byte, because tests pin it; the user sees the catalog text for the code. In the queue an error ends the session by default; `keepSession: true` keeps it, and `refresh: true` also sets `refreshRequired`. The core only clears that flag, in `showState()`: a family that needs a read before the next write checks it itself, as Incott's `prepare()` does. Any other error leaves the queue as `transport` when the device rejected the call, or as `unclassified`. `access-denied` is Razer's: when the browser refuses `open()` on macOS (`isRazerMacAccessError()` in [`razer-access.ts`](razer-access.ts)), the headline gives the Input Monitoring steps in zh or en and the browser's message stays in the details. Any other open failure is `transport` ([`hid-razer-open-access.test.mjs`](../../tests/hid-razer-open-access.test.mjs)).

`session-coverage.mjs` and the trace scripts know only the families `registry.ts` imports a `create*Session` from (`session-text.mjs` takes a file path and works on any session). A family is named after its module without `-session` (`incott-session.ts` is `incott`; HID++ in `runtime.ts` is `hidpp`), and the recorder runs only the test files that load such a module, `registry.ts` or `lib/hid.ts`. So an unregistered session, such as Glorious V2 Pro, is registered in a commit of its own first, and the base is recorded from that commit. Registered and moved in one commit, it has no calls in the base recorded as below, and the diff fails with `no-coverage`. A brand-new family has no base to diff against: its tests and the `session-coverage.mjs` list are its only proof, and later diffs need a base that already registers it.

Checklist for moving a family onto the core, or changing one that runs on it:

1. `node scripts/session-coverage.mjs <family>` lists the code in the family file that no test runs, mapped back to the `.ts` lines. The trace cannot vouch for those paths; name the write paths among them in the PR. (`node --test --experimental-test-coverage` reports nothing for these files, because vite evaluates them from strings.)
2. `node scripts/session-text.mjs lib/protocols/<family>-session.ts` prints the `SessionConfig.text` that keeps the family's infrastructure messages byte for byte. Messages it cannot place stay in the family file.
3. Delete what the core does: ownership fields, the unplug listener, end and close, bounded I/O, delays, the queue, the open race, `cancel()`/`disconnect()`, and the report-method checks (now `requireTransport()`). The identity check becomes `identityHolds()`, publishing becomes `showState()`, consent becomes `writeSetting()`, each `emitWritePhase()` becomes `sending()` or `verifying()` at the same place, and the family's error classes become `this.fail(code, same text, {keepSession, refresh})` as its old catch handled them.
4. Change nothing else: no protocol byte, retry count, delay value or test expectation.
5. Run the family's tests with `node --test $(node scripts/io-trace-record.mjs --list --family <family>)`, then `node --test tests/hid-core-*.test.mjs` and `npx tsc --noEmit --incremental false`, then record and diff the trace with `--family <family>` as below.

### Proving the device I/O did not change

A change to a family must not change what reaches the device. The I/O trace proves it: it records, per test, every device call (method, report id, bytes) and the delays scheduled by `lib/protocols/` code, then compares two recordings.

```
node scripts/io-trace-record.mjs /tmp/trace/base --root <checkout of the base commit, with node_modules>
node scripts/io-trace-record.mjs /tmp/trace/head
node scripts/io-trace-diff.mjs /tmp/trace/base /tmp/trace/head

# for one family, record and compare only its test files
node scripts/io-trace-record.mjs /tmp/trace/head-incott --family incott
node scripts/io-trace-diff.mjs /tmp/trace/base /tmp/trace/head-incott --family incott
```

`--root` runs the other checkout's tests with this checkout's recorder, so both sides come from one recorder. The diff must be empty, or every difference must have its own entry in [`scripts/io-trace-allow.json`](../../scripts/io-trace-allow.json): the file, the test, the kind, the detail the diff prints for it (without the two spaces in front of each line; the report prints every difference, allowed or not), and a reason. A `timers` difference is the timer ms in one gap on one device (before its first device event, between two, or after its last), and every other gap that changed is a difference of its own. A `calls` difference is one device whose device events differ; since the events after the first difference no longer line up, its detail names that event and ends with a digest of the device's whole base and head stream (events, bytes and timers), so its entry allows those two streams and nothing else on that device. Either way, a second change in the same test still fails. An entry that allows nothing is stale and fails the run; remove it once its difference is gone. With `--family`, only entries for the tests that run compared are checked for staleness. The entries today all name one case: a test calls `disconnect()` after its session already ended (during a write, or during `connect()` for AULA), and on the head the close that ending started has already finished, so `disconnect()` schedules one more close deadline ([`hid-close.ts`](hid-close.ts)) and makes no device call.

These fail the diff and cannot be allowed: a test that loses all of its device calls, a test file that leaves no trace on the head while the base recorded calls in it (a crash at import, for example), and a registered family with no recorded calls. The recorder writes `io-trace-manifest.json` next to the traces; with `--family`, the diff skips only base tests from files outside that manifest, so record the head with the recorder, not with the preload alone. The trace only covers paths some test runs; the UI tests that bundle a session with `vite build` (Nape UI and DOM) are not traced.

Devices are numbered in the order a test creates their first session. A test that creates sessions from two loops running at once can therefore number the same devices differently from run to run (hid-compx's classic performance test swaps two of them on some runs). When a test differs device by device, the diff pairs every base device with a head device whose stream is identical (vendor and product ids, calls, bytes, order and timers) and prints the pairing instead of a difference. A changed byte, call or timer leaves no such pairing and fails as usual, and so does a stream that moved to a device with other ids, so do not allow-list a renumbering. The recorder writes the ids into each create event. The diff refuses to compare a base recorded before it did with a newer head, so record such a base again.
