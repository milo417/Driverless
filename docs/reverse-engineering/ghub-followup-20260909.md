# G HUB official update follow-up — 2026-09-09

The bootstrapper-only acquisition gap is closed. Static analysis of the official bootstrapper recovered the production update URL, and the official server returned both update manifests plus eight selected depots. The core depot contains the native `lghub_agent.exe`, Electron `app.asar`, device/receiver definitions, and localization. These are new source artifacts for the next protocol-analysis pass; this follow-up does **not** establish any new mouse wire command or justify enabling new hardware writes.

The bounded follow-up ran on 2026-09-09, starting at 06:42 UTC. No Logitech executable, installer, service or driver was run or installed. No HID device was opened. No Fable request was made. All downloads followed literal or statically assembled URLs from the bootstrapper or official manifests; no guessed path scan was used.

## Source chain

The original official installer is `packages/logitech-ghub.exe`, 70,346,392 bytes, SHA-256 `4b2f9903b27c8434afcd52fe65845632fcae47cc50432fb6b3b1637144e811e1`, from [Logitech's installer URL](https://download01.logi.com/web/ftp/pub/techsupport/gaming/lghub_installer.exe). The inner setup PE was carved at outer-file offset 708524, length 69,620,376, SHA-256 `87d97975479de0274129d096d98b7f62a54d552b616b28f6ae1e13b8b6dfe00a`. The embedded native `logi_installer_shared.dll` PE was carved at outer-file offset 8089361, length 7,027,200, SHA-256 `730c23e9c30c5690d33aa5e157cdd8904ded7adea7e3dd816704dd018b6fe80e`. See extraction records (`.mouselab-local/native-drivers-20260909/ghub-followup/extraction.json`, local only).

The native URL builder at VA `0x1800faa40` joins the configured server, literal `pipeline/v2/update`, product, OS and channel with `/`. The OS getter at `0x180200680` returns `win`; default getters `0x18009ec20` and `0x18009ec60`, called by the configuration constructor at `0x18009e1f0`, return `ghub13` and `public`. The production server literal is at `0x18048a6f0`. `0x1800fac80` appends `/update.json`; `0x1800fb200` calls the same prefix builder and appends `/details.json`. Saved disassembly: prefix and update builders (`.mouselab-local/native-drivers-20260909/ghub-followup/url-builders.txt`, local only), default constructor (`.mouselab-local/native-drivers-20260909/ghub-followup/product-channel-constructor.txt`, local only), details builder (`.mouselab-local/native-drivers-20260909/ghub-followup/details-builder.txt`, local only).

- [update.json](https://updates.ghub.logitechg.com/pipeline/v2/update/ghub13/win/public/update.json): HTTP 200 at 06:49:08 UTC, 190 bytes, SHA-256 `e86c09d914efa550ad877566a392ec90c56da73e5b9e1db1aa39e52346e7301f`.
- [details.json](https://updates.ghub.logitechg.com/pipeline/v2/update/ghub13/win/public/details.json): HTTP 200 at 06:49:49 UTC, 1,106,793 bytes, SHA-256 `d13de547c368aef8defbc0436de39daba1dc4d7e11cee9f1417e312b1b9af595`.

Both identify app `ghub13`, platform `win`, channel `public`, version `2026.5.939708`, build `824196`, branch `staging/2026_5`, last modified `2026-08-11T14:36:47Z`. The details manifest lists 757 depots; the complete metadata index is `.mouselab-local/native-drivers-20260909/ghub-followup/depot-index.json` (local only). The branch text is manifest metadata, not evidence that the requested channel was staging.

The server root itself returned 403, while the derived nested manifest paths returned 200. `https://pipeline.logitech.io` timed out during connection after 10 seconds; this is recorded as no response body, not a zero-byte downloaded artifact. No alternate host was needed.

## Acquired depots

Every row below returned HTTP 200, exactly matched the manifest size, and had SHA-256 equal to the manifest's `mac` string. This verifies downloaded-byte consistency; no independent cryptographic signature validation was performed.

| Depot | Bytes | Extracted files | SHA-256 |
| --- | ---: | ---: | --- |
| `core_assets` | 21,728,942 | 279 | `b43578d835cb885ad75ddefc23b5b3df3ba43cd678e226ec98d8967b0b964176` |
| `driver_hid_mouse` | 1,857,003 | 6 | `3126e9042fa04cf1790f74d2c21767bb567bfbf76d57cc0df4089c70a5ec633a` |
| `pro_mouse_hero` | 1,684,183 | 4 | `6fc47722a17e2c2afd7704c669cbe69f12eefb13d7d4b438796ef735a3a5c6cf` |
| `pro_wireless_mouse_depot` | 7,520,683 | 20 | `7ffa362c5d1421ece21617b218382d8d18004e0428dfa254820ed18e018566e1` |
| `pro_x_wireless_mouse` | 17,726,905 | 10 | `49130fa5e45c123fd99b34b6959f97755f6a940c73e0bdfbc8d70f240f2ef4d6` |
| `gl_resources` | 3,656,715 | 42 | `8c67585a4a9192c4d7249dc89763990b6baba94ac026b438790301b599e22bcf` |
| `gl` | 14,642,896 | 3 | `1f47cdfabb88a6d5ec48b430cafc830b294739b1003136c5d76849b08bedbcbd` |
| `core` | 323,998,395 | 501 | `9005c3f8e5f04e2f9d5de7bd97cbc1d986c506b7a3ff5fb5778704c5b9cabe3f` |

The depot format in these eight samples is a four-byte marker `10 01 17 20`, a little-endian uint32 JSON-header length, a JSON `files` array, then one little-endian uint32 length and payload per file. The offline unpacker rejected absolute/traversal paths, checked each payload length and required complete consumption of every archive. It did not apply executable file modes or run payloads. Unpacker (`.mouselab-local/native-drivers-20260909/ghub-followup/unpack-depots.py`, local only), per-file offsets and hashes (`.mouselab-local/native-drivers-20260909/ghub-followup/unpacked-file-index.json`, local only), requests, parent URLs, response headers and timestamps (`.mouselab-local/native-drivers-20260909/ghub-followup/download-records.json`, local only), download checks (`.mouselab-local/native-drivers-20260909/ghub-followup/download-verification.json`, local only).

## Useful mouse sources and current limits

The core archive supplies `unpacked/core/LGHUB/lghub_agent.exe` (89,707,672 bytes), a 64-bit PE with the PDB path `C:\builds\kragle\lego\build\x64\logi\backend\Release\lghub_agent.pdb`. ASCII scanning found HID++ feature names, native HID APIs, mouse sensitivity and onboard-profile route strings. These are navigation candidates, not proof of an individual command's framing, parameters or acknowledgement. PE metadata (`.mouselab-local/native-drivers-20260909/ghub-followup/agent-pe-info.json`, local only), string candidates with file offsets (`.mouselab-local/native-drivers-20260909/ghub-followup/agent-mouse-string-candidates.json`, local only).

`unpacked/core/LGHUB/resources/app.asar` is 14,629,942 bytes and contains 250 indexed entries. Its extracted `app.min.js` is 6,981,503 bytes, SHA-256 `c8166820472cc608058b6b6d1425719fd436114f3b3126f4ead9259a87fb746e`; `main.js` is 814,662 bytes, SHA-256 `50f54b44e6e7235b2a2866ef498c74e38ad77d41d4ac99032dec037b40deb89f`; `preload.bundle.js` is 11,373 bytes, SHA-256 `e17250fa6cc8ec9690ff3340baf4aaff591497e321992755f3225ec95ca86c36`. ASAR table (`.mouselab-local/native-drivers-20260909/ghub-followup/app-asar-index.json`, local only), extracted offsets and hashes (`.mouselab-local/native-drivers-20260909/ghub-followup/unpacked-asar-index.json`, local only), mouse UI candidate excerpts (`.mouselab-local/native-drivers-20260909/ghub-followup/app-mouse-string-candidates.json`, local only). The UI bundle contains `MouseSensitivity`, `advancedDpiTable`, `reportRate`, asymmetric-DPI and onboard-profile references; their native call paths remain to be traced.

The plaintext device catalogs yielded 28 `type: MOUSE` records with source hashes and full model capability objects in `.mouselab-local/native-drivers-20260909/ghub-followup/mouse-device-catalog.json` (local only). Another 65 files under `core/data/devices` have `.json` names but do not parse as plaintext JSON; their byte prefixes and sizes are recorded in `.mouselab-local/native-drivers-20260909/ghub-followup/device-catalog-non-json.json` (local only). No contents or models were inferred for those files.

For the `pro_x_wireless_mouse` model, the readable catalog explicitly names `PRO X SUPERLIGHT` and lists battery status, onboard mode, LS2 receiver pairing, chargepad compatibility, five DPI-indicator colors, and base/G input layers. The separately downloaded PRO X mouse depot contains resources and defaults. Its `default_configurations.json` specifies DPI entries 400/800/1600/3200/6400, active/default/shift index 4, `advancedEnabled: false`, per-entry `asymmetric: false`, and report-rate default 1000. These are application defaults, **not** verified device limits, wire encodings, nor evidence about SUPERLIGHT 2 or other models.

`driver_hid_mouse` contains filter `.sys`, `.inf`, `.cat`, a co-installer DLL and manifest. The three named PRO mouse depots mainly contain image/resource metadata, button assignments, battery curves and defaults. The native transport candidate is the acquired core agent. The `gl` dependency supplies `lghub_gl.exe` and its crash handler; no mouse transport claim is made for it.

A subsequent bounded pass can trace the UI sensitivity/onboard RPCs into the native agent and establish device-specific frames, model/firmware gates, reply parsing and readback behavior. No source or test code in the application was changed by this acquisition task.

## Static UI → RPC follow-up (completed 2026-09-09, before 07:15 UTC)

This pass used only the already acquired files. It parsed and formatted JavaScript with the repository's Babel libraries, extracted exact original UTF-8 byte spans, and disassembled selected native addresses. No application code was evaluated, no socket/HID operation was performed, and no further download was made. Machine-readable route and container facts (`.mouselab-local/native-drivers-20260909/ghub-followup/mouse-rpc-followup-facts.json`, local only) and original-byte source index (`.mouselab-local/native-drivers-20260909/ghub-followup/rpc-source-index.json`, local only) provide the reproducible inputs. The index links formatted excerpts to parent SHA-256, start/end bytes and raw-slice SHA-256; formatting is only a reading aid.

### The 65 nonplaintext files

All 65 are the same **key-referenced individual-resource container**, not ordinary JSON with a text prefix:

| Offset | Field verified in all 65 files |
| ---: | --- |
| 0 | Four bytes `21 05 21 20`, little-endian marker `0x20210521` |
| 4 | Little-endian uint32 header length, 130 |
| 8 | Exactly 130 bytes of valid JSON with `key-id` and `file-sha` |
| 138 | Little-endian uint32 payload length |
| 142 | Exactly that many payload bytes, ending at EOF |

There are 64 distinct key IDs. None has a `compression` header field, and none of the payload SHA-256 values equals its header's `file-sha`. That mismatch does not establish what `file-sha` covers. Per-file header, offsets, hashes and complete-consumption checks (`.mouselab-local/native-drivers-20260909/ghub-followup/device-container-index.json`, local only).

The native agent explicitly compares this marker at VA `0x14208d1cc`; the same routine distinguishes the depot/capsule markers `0x20170110` and `0x20210506`. The caller around `0x1420d63ba` dispatches this individual-resource marker to the parser at `0x1420d6bd0`. That parser reads `key-id` at `0x1420d6e3c`/`0x1420d6ea1`, requires a SHA field, and separately looks for optional `compression` at `0x1420d769c`/`0x1420d76f8`. Marker dispatch (`.mouselab-local/native-drivers-20260909/ghub-followup/container-native-disassembly.txt`, local only), header parser (`.mouselab-local/native-drivers-20260909/ghub-followup/container-decode-function.txt`, local only).

The acquired agent also contains `pipeline_file_storage::_load_keys`, missing-key-download diagnostics, and AES-related routines. Those strings do not prove which cipher or compression, if any, applies to these particular payloads. No successful offline decode was established and no key material for these resources was identified in this pass. The precise next step is tracing the parser's key-provider call at `0x1420d70c0` onward and the resulting resource stream, then validating decoded bytes against the documented SHA semantics. The 65 files remain undecoded; no model names or capabilities were inferred from their payloads.

### Advanced DPI edits and preset selection

The advanced DPI canvas is `A0e`, backed by hook `CCe` in `app.min.js`. Its change handler maintains:

```text
mouseSettings = {
  advancedDpiTable: {
    advancedEnabled, defaultIndex, shiftIndex,
    entries: { "1": entry, "2": entry, ... }
  },
  reportRate: { value, wirelessRate? },
  correctionId?
}
entry = { dpi?, dpiX?, dpiY?, asymmetric?, disabled?, lod? }
```

UI arrays are converted to one-based object keys. Active/default/shift UI indexes are converted with `+1` where the handler starts with a zero-based canvas index. Wired report-rate edits set `reportRate.value`; wireless edits set `reportRate.wirelessRate`. DPI ranges and steps come from the current device's `advancedDpiCapabilities`/`dpiCapabilities`, rather than a universal hardcoded range. Optional entry fields reflect the selected mode and device; this is the UI data shape, not a device packet.

For an existing custom preset, the verified chain is `A0e.Ye → CCe.updateMouseSettingsCard → EZ → SET_CARD handler Zfe → Spe → Use(SET, "/card", fullCard)`. For a new preset, `CCe.addMouseSettingsCard → gZ → CREATE_MOUSE_SETTINGS_ADVANCED_CARD` first calls `SET /card` with a card whose ID has been removed, then uses `response.payload.id` for its assignment. The new-preset handler chooses unified assignment when the feature flag and the device's `MouseSensitivity` configuration are present; otherwise it updates a legacy `/assignment` or `/card`.

Selecting a preset or active DPI index in unified mode uses `CCe → Uge → Oge → SET_UNIFIED_PROFILES_ASSIGNMENTS → SET /unified_profiles/assignments`. The body is:

```text
{
  configurations: [{
    header: {
      type: "MouseSensitivity",
      address: <individual-mode signature>,
      version: <existing header version, fallback "1.0">
    },
    assignments: {
      <activityId>: {
        activityId: <same id>,
        settings: { presetId: <preset id>, activeDpiIndex: <index> },
        isBaseline: <activity id equals all-zero UUID>,
        isDisabled: false
      }
    }
  }]
}
```

`Mge` and `Gge` also support a full local-settings configuration: `settings.activeDpiIndex` plus `settings.localSettings.advancedDpiTable` and `reportRate`. `Gge` converts legacy DPI levels into one-based entries. Preset storage and preset assignment are distinct native RPC operations. Neither demonstrates a HID write by itself.

### Onboard RPCs

`{id}` below is the current device ID used to replace `%(id)s`. These are local agent routes, not HTTP endpoints.

| User action | Verb and route | Payload / response behavior |
| --- | --- | --- |
| Read slot list | `GET` and `SUBSCRIBE /onboard_profiles/{id}/profiles` | `payload` updates the onboard-profile state; initial reads are gated by onboard-mode capability. |
| Toggle onboard mode | `SET /onboard_profiles/{id}/onboard_mode` | `{ mode: "HOST" \| "ONBOARD" }`; GET/SUBSCRIBE also maintain current mode. |
| Select onboard slot | `SET /onboard_profiles/{id}/active_profile` | `{ onboardSlotId }`; SET callback then GETs the same route and applies its payload. |
| Copy application profile to slot | `SET /onboard_profiles/{id}/profile` | `{ onboardSlotId, profileId }` |
| Enable/disable slot | `SET /onboard_profiles/{id}/enable_profile` or `/disable_profile` | `{ onboardSlotId }`; UI eligibility uses the device's slot capabilities/current state. |
| Persist current DPI settings | `SET /onboard_profiles/{id}/dpi_save_oob` | Complete selected preset's `mouseSettings`; its `advancedDpiTable.defaultIndex` is aligned with the active DPI index before sending. Callback reports success only for `result.code === "SUCCESS"`. |
| Newer iprofile mode | `SET /iprofile/{id}/onboard_state` | `{ state: "ACTIVE", type: <requested mode>, profileId: <id or empty string>, profileName }`; success is followed by profile-list/state updates. |
| Newer iprofile storage | `SET /iprofile/{id}/onboard_profile/store` | `{ profileId, activateProfile: <boolean>, profileName }` |

`EDIT_ONBOARD_PROFILE` also forwards its payload to `SET /onboard_profiles/{id}/edit_profile`, but this pass did not establish its complete caller payload schema. The legacy and newer iprofile paths must remain separate until their model gates are established. SET callback/readback behavior above is source behavior; it was not tested against a running agent or mouse.

### Electron and native boundary

The renderer's `v$` is a `g$` client using `globalThis.electronNet`. It serializes `{ msgId: <incrementing decimal string>, verb, path, payload? }`; normal replies resolve the matching one-shot message callback, while broadcasts without `result` use the subscribed path. `Use`, the Promise wrapper, logs non-success replies and resolves the full reply instead of rejecting it automatically.

Preload forwards `electronNet.send` through Electron IPC channel `SOCKET_SEND`. Main-process handler `f5` calls the `fP` socket client's `send`; `fP` uses Node `net.createConnection` with Windows named pipe `\\.\pipe\e0c10619-60c9-5414-a4e8-5d9e19d4dedc` (the source also has a `/tmp/` platform branch). It waits for backend readiness before ordinary GHUB sends.

Main's protobuf route registry `fg` does not match the mouse/card/unified/onboard routes above, so these take its JSON path. For `N` UTF-8 JSON bytes, `fR.writeMessagePacket` writes:

```text
u32le(N + 12) | u32le(4) | ASCII "json" | u32le(N) | N JSON bytes
```

The first length excludes its own four bytes. This is **local agent IPC framing**, not USB/HID framing. Other registered routes may use `protobuf`; the code's alternate framing must not be generalized to these mouse routes.

The native name literal `MouseSensitivity` is at VA `0x143873080`. Static initializer `0x140d48ab0` copies it into the global string object at `0x144d01da0`; getter `0x141fe8a60` returns that type name. The adjacent, explicitly named `MouseSensitivity::SetActiveDpiIndex` implementation starts at `0x141fe8a90`: it checks configuration version `1.0.0`, accesses the `activeDpiIndex` property, calls its property setter at `0x141fe8280`, and notifies through `0x141fe1d00`. This is a concrete next entry into native configuration propagation, with no claim that it directly sends to hardware. Verified disassembly (`.mouselab-local/native-drivers-20260909/ghub-followup/native-sensitivity-factory-candidate.txt`, local only), name initialization (`.mouselab-local/native-drivers-20260909/ghub-followup/native-sensitivity-entry-disassembly.txt`, local only), native address candidates (`.mouselab-local/native-drivers-20260909/ghub-followup/native-route-entrypoints.json`, local only).

Next analysis can follow that change notification into the model-specific sensitivity implementation and separately follow `dpi_save_oob` into onboard serialization. The native binary contains route strings and many duplicated static string initializers; raw string references alone are not handler identifications. No production feature was added and no wire-command gap was marked complete.

## Bounded key-source follow-up (2026-09-09, 07:10 UTC)

This pass selected the individual-resource `key-id` source path. It used the existing native executable and extracted files only. It established the cache filename, entry schema, and remote-content construction boundary; it did not obtain resource key values or decode any of the 65 `binary.json` payloads. Machine-readable addresses, hashes, and remaining gaps are in `.mouselab-local/native-drivers-20260909/ghub-followup/key-source-followup-facts.json` (local only).

### Local key storage

`logi::pipeline::pipeline_file_storage::_load_keys` starts at VA `0x1420aa720`. It takes the path object referenced by storage member `+0x08`, joins `keys.json`, and calls the JSON/protobuf reader at `0x1420d1700` from `0x1420aa7e1`. On success, `0x1420aa984` calls `_add_keys` at `0x1420a9160`. The absolute runtime storage directory remains unresolved; this is not evidence of a particular Windows profile path. Load disassembly (`.mouselab-local/native-drivers-20260909/ghub-followup/key-storage-load-function.txt`, local only).

`_add_keys` iterates the parsed entry array and maintains a map at storage offset `+0x1a8`. It hashes each entry's name, finds an existing entry, and skips the update when the incoming 64-bit timestamp is older (`0x1420a924d` / `0x1420a9251`). Otherwise it copies the entry into the map through `0x142434800` at `0x1420a9435`. The entry member offsets agree with the `Key` descriptor below. `_save_keys` at `0x1420ac810` serializes the stored entries and joins the same base directory with `keys.json`. Add disassembly (`.mouselab-local/native-drivers-20260909/ghub-followup/key-storage-add-function.txt`, local only), save disassembly (`.mouselab-local/native-drivers-20260909/ghub-followup/key-content-save-functions.txt`, local only).

### Embedded schema and remote boundary

The executable contains a serialized descriptor for `logi/common_protocol/updates.proto`, package `logi.protocol.updates`, at file offset `63006064`, length `6047` bytes. The extracted bytes match the executable exactly; SHA-256 is `ab84e56288ec248c96714d72256a56c6ad292b130ddaaf131acbc465eb092a21`. Decoded descriptor (`.mouselab-local/native-drivers-20260909/ghub-followup/updates-descriptor.json`, local only), original descriptor bytes (`.mouselab-local/native-drivers-20260909/ghub-followup/updates-descriptor.bin`, local only), reproducible extractor (`.mouselab-local/native-drivers-20260909/ghub-followup/extract-updates-descriptor.py`, local only).

| Message | Fields (protobuf names and field numbers) |
| --- | --- |
| `Key` | `string name = 1`, `uint32 version = 2`, `uint64 last_modified = 3`, `string key = 4` |
| `AccessGroup` | `string access_group = 1`, `uint64 last_modified = 2`, `repeated Key keys = 3` |
| `AccessTimestamp` | `uint64 last_modified = 1` |

The actual native string-building functions at `0x1420d0650` and `0x1420d1170` concatenate a configured base, `/pipeline/v2/access/`, a caller-supplied group string, and respectively `/content.json` or `/iat.json`. The content builder is called from `0x1420c0775` while iterating a group-string collection. This proves URL construction code, not successful access or returned content. No request to either endpoint was made. Boundary disassembly (`.mouselab-local/native-drivers-20260909/ghub-followup/key-source-boundary-functions.txt`, local only), caller evidence (`.mouselab-local/native-drivers-20260909/ghub-followup/key-provider-call-boundaries.txt`, local only), address index (`.mouselab-local/native-drivers-20260909/ghub-followup/native-key-entrypoints.json`, local only).

The existing build `details.json` artifact `804efeb1d3b0d04d.body` has a top-level `keys` field containing only `{ "accessGroup": "20d0dda2-4c0c-4f5a-98d0-f9cf0819544b" }`. That field is a group reference, not the `Key` records. Across all 865 files in the existing unpacked-file index, there are no files named `keys.json`, `groups.json`, `pipeline.json`, or `settings.json`. Obtaining matching key records would require additional material beyond this pass's existing-file scope.

### Explicit stopping boundary

The resource parser already passes header `key-id` to a provider virtual method at vtable offset `+0x10` (`0x1420d70d6`). This pass did not fully join that concrete provider implementation to the file-storage name lookup. A version-1 protection-stream constructor at `0x1420d9230` and its wrapper at `0x1420b8b50` were also located; their presence does not establish a complete decoder, nor the cipher and key derivation used by every individual resource. The full cache-to-provider-to-resource chain and the actual corresponding key values remain missing.

The useful continuation now needs matching local runtime cache or remote content material, plus the remaining provider binding. Under the current scope this is the stopping point. No new download, vendor process, HID interaction, Fable inspection, or production-code change was performed; no model protocol claim was upgraded.

Stopped at **2026-09-09T07:18:35.134067+00:00** (before the 07:22 UTC hard stop). Final artifact validation (`.mouselab-local/native-drivers-20260909/ghub-followup/key-source-validation.json`, local only).

## 第四轮：官方资源解码与 0x2202 原生合约（12:28 UTC 起）

这轮得到可用于实现的 2202 静态合约：官方 G HUB 原生函数覆盖 sensor count、能力、独立 X/Y 范围、LOD 列表、整组 GET/SET 及 ACK。官方 UI 与本地语言包进一步确认 **LOD 1=低、2=中、3=高**。此前文档的两个主要冲突——LOD 编码与不支持轴的写值——已有独立官方来源；默认模式零值语义仍未确认。没有访问 HID，也没有运行厂商程序或改写生产代码。

新机器证据：[ghub-round4-2202-native-20260909.json](../../research/artifacts/ghub-round4-2202-native-20260909.json)。其中 20 个函数各附原始机器码文件偏移、长度与 SHA-256，3 个 UI/语言片段附原文件和切片 SHA。原始文件和反编译输出保存在忽略目录 `.mouselab-local/native-drivers-20260909/ghub-round4-1228/`（仅本地）。原生父文件为 G HUB 2026.5.939708 / build 824196 的 `lghub_agent.exe`，SHA-256 `7a3813b91c52fffd746f98081a8dae7f230b3855342e4d11c712cc6d31768ae2`。反编译 C 只用于导航；下列字节布局已对照对应汇编。

### 官方资源解码

按上一轮确定的 pipeline accessGroup 和原生 URL 构造规则，请求官方 `content.json` 得到 83 条 version=1 Key。原有 65 个加密资源中，52 个命中 key 并解码，通过资源头声明的明文 SHA-256，再成功解析 JSON；另外 13 个缺 key，未猜测内容。随后仅下载 PRO X SUPERLIGHT 2 的官方设备 depot，17 个内部文件全部通过声明 SHA。模型身份与解码参数见 [ghub-round4-resource-decode-20260909.json](../../research/artifacts/ghub-round4-resource-decode-20260909.json)。

IV 派生是 `PBKDF2-HMAC-SHA512(password=文件 SHA 的 ASCII 十六进制文本, salt=Key.name 的 UTF-8 UUID, iterations=1000, dklen=32)`；数据是 AES-128-GCM，key 为 `base64(Key.key)` 的 16 字节。此实现与 native 使用的 update 流程一致；样本链没有做 GCM tag 验证，因此接收条件明确为**明文 SHA 完全相符**。解密后的第三方完整资源与 key 均留在本地忽略目录。设备 JSON 的 `dpiVersion=2` 不是 HID++ Root 回复的 feature version。

### 发现、能力与参数

下表的偏移都从函数 payload 起算，排除 report ID 和三个 HID++ 头字节；`Fn6` 表示函数号 6，高半字节为 `0x60`，低半字节仍由现有 HID++ 层填 software ID。

| 函数 | 请求 payload | 回复和校验 | 原生入口 VA |
| --- | --- | --- | --- |
| Root Fn0 | `22 02` | index@0、type flags@1、feature version@2 | `0x14185fa40` / parser `0x141862fc0` |
| 2202 Fn0 | 空 | 至少 1 字节，sensor count@0 | `0x141a035b0` |
| Fn1 | sensor | 至少 3 字节；echo sensor；LOD 选项数量@1，能力位@2 | `0x141a03700` |
| Fn2 | sensor, axis, page | 前 3 字节逐一 echo；后续为连续 BE16 范围流 | `0x141a038d0` |
| Fn3 | sensor, axis | 前 2 字节 echo；后续 BE16 离散值，遇 0000 结束 | `0x141a03bc0` |
| Fn4 | sensor | echo sensor；随后 Fn1 所报数量的 LOD 原始字节；每项 ≤3 | `0x141a03dd0` |
| Fn5 | sensor | 至少 10 字节；echo sensor，布局如下 | `0x141a03fc0` |
| Fn6 | sensor, Xhi, Xlo, Yhi, Ylo, LOD | ACK 的 payload[0] 必须等于 sensor | `0x141a041c0` |

Fn1 的 flags bit0 是 independent Y / asymmetric，bit1 是 LOD，bit2 是 tuning；bit3 被解码为布尔值，但本轮未确定语义。bit0–2 的含义同时由 `0x141ce9c60` 向 protobuf `Dpi.Info.supports_asymmetric/supports_lod/supports_tuning` 的赋值确认。应读取真实 sensor count；不能继续沿用“假定单 sensor”的旧实现假设。

| Fn5 回复字段 | payload 偏移 / 长度 |
| --- | --- |
| 当前 X / 默认 X | 1 / 2、3 / 2，BE16 |
| 当前 Y / 默认 Y | 5 / 2、7 / 2，BE16 |
| 原始 LOD | 9 / 1 |

Root 动态发现和 native 2202 注册入口已连通：`0x1407657f0` 将 feature `0x2202` 与工厂 `0x141a05450` 注册到协议枚举 3。`0x141b83610` 明确把 3 格式化为 **HID++ 2.0**；这里的 3 不能当 feature version 3。已读 Fn0–7 没有按 feature version 分支，注册代码也没有版本白名单。实现应保存设备返回的 version，按实际能力和成功回复约束操作；本证据不构造版本白名单，也不声称已验证所有未来版本。

### 范围与 LOD 的冲突裁决

Fn2 使用 axis 0=X、1=Y，page 从 0 逐页增加。必须验证回复 sensor、axis、page 三个 echo。三个 echo 之后的字节作为连续流解析，BE16 word 可以跨页；`0000` 结束。**本版 G HUB 的 step marker 条件是高字节恰为 `E0`，步长取低 8 位**，准确指令在 `0x141a03a55`。其他 word 被当作 DPI 边界。高层 `0x141ce9360` 将相邻边界与对应 step 组合为 range，X/Y 分别查询。它没有证明旧资料里“任何高三位 111 都是 marker、低 13 位为 step”的更广编码。

native 对回复长度的检查偏弱，且 8 位 page 计数器可以回绕；这些都不应照抄。解析器应限制页数与展开数量，拒绝缺 terminator、无效/零 step、边界不完整、回声不符和截断数据，不返回半份范围。

LOD 官方链如下：UI 下拉项原始值 `[3,2,1]`，标签键由 `raw-1` 拼接；`en-US.yaml` 将 `_VALUE_0/1/2` 分别标为 Low/Medium/High，中文语言包也分别为低/中/高。UI 选中值直接传给 advanced table 的 `lod`，native `0x141ceb7a0` 再把状态 LOD 直接装入 Fn6 参数，未减一。UI 源码位置为原有 app.min.js.pretty.js:134382（`.mouselab-local/native-drivers-20260909/ghub-followup/unpacked-asar/app.min.js.pretty.js#L134382`，仅本地），精确原文件切片在新事实 JSON 中。

因此适用本合约的标签是 **1=低、2=中、3=高**。Fn4 仍应作为设备实际支持集合，用户可写选项取其与 `{1,2,3}` 的交集。raw 0 没有对应的用户档位标签，不能显示为低；也不能仅凭 raw 0 判定 LOD 不支持。

### 整组写入与尚未确认的零值

native Fn6 先获取 Fn1：不支持 independent Y 时强制写 `Y=0000`，不支持 LOD 时强制写 `LOD=00`；支持时传入调用者提供的字段。此规则解决了前轮 Solaar/OpenMouse 对禁用轴是否填零的差异。X/Y 是 BE16，payload 共 6 字节，**不携带默认 X/Y**。公共 Request `0x141b613b0` 因包长超过 7 将 report `0x10` 提升为 `0x11`，其 header 仍使用动态 feature index、software ID 和现有 provider 路径。

高层 `Feature2202ExtendedAdjustableDPI::apply` 在 `0x141ceb7a0` 将 protobuf state 的 X/Y/LOD 装入 packed 参数，调用 secondary vtable+0x38（Fn6），随后调用 +0x40（Fn7 ShowDpiStatus）。Fn7 是指示器状态操作；这条路径不证明持久化，也没有在 Fn6 内进行模式切换。实现普通 DPI/LOD 修改不必复制 Fn7。

Fn6 native ACK 只检查 sensor，不能当作整组确认。拟接入时应先 Fn1/Fn5 获取能力与当前原始值，保留其他启用字段；在 Fn6 ACK 后额外 Fn5 回读 X/Y/LOD 以及默认 X/Y，任何不符立即报告失败，禁止切 host mode、扫描 receiver slot 或写 profile 兜底。已解析的 device index 必须由现有连接层提供；通用 builder 中的 FF 不证明有线或蓝牙物理运输。

**启用轴的 raw DPI=0 语义仍缺证据**：这轮证明 GET 的原始值和默认字段位置，却没有证明把 0000 写回可保持某种默认模式。不要擅自用 default 数值替换 raw0 后宣称无损保留。当前可审阅的实现范围应拒绝未确认的启用轴零值状态；禁用轴填零是上文单独有证据的规则。没有硬件回读记录，所有状态保持 `hardwareVerified=false`。

### 第四轮生产接入

静态合约交付后，任务授权转为在现有 HID++ session 中接入 2202。接入初期仅选择 version 0，并保留独立协商的 2201/8060 路径；下列测试计数记录的是当时的验收。当前实现已移至 [hidpp-session.ts](../../lib/protocols/hidpp-session.ts)，按实际能力与回复合约判断 2202，不再使用 version 0 白名单。现行范围与限制见 [hidpp-extended-dpi.md](hidpp-extended-dpi.md) 和 [hidpp-extended-codec.ts](../../lib/protocols/hidpp-extended-codec.ts)。

新增能力包括 sensor 0 的独立 X/Y 设置组、标量 X 写入时保留 Y、Fn4 实际支持的 1/2/3 LOD 标签、完整 setter 与独立 Fn5 整组回读。启用原始字段为零时连接和原始 telemetry 保留，整组写控件与方法拒绝未确认的状态。新代码不增加模式/profile/receiver 操作，不将 FF 当物理运输证据。

[HID runtime 测试](../../tests/hid-runtime.test.mjs) 61/61 通过，其中 14 个新场景覆盖 2202 范围分页与错误路径、字段保留、默认值改变、草稿隔离和回读失败。TypeScript 全仓检查与修改文件 ESLint 通过。测试为合成夹具，不是硬件验证。

### 下一项按键追踪：PRO X SUPERLIGHT 2

[有限来源链](../../research/artifacts/ghub-next-control-trace-20260909.json)已将确切型号资源连到 SUPERLIGHT 2 depot、五个可视按键槽以及基础/G 两层 `InputConfiguration` 默认记录。UI 的 `kge/jge/Oge` 更新所选层与 input assignment，经 `SET /unified_profiles/assignments` 送往本地代理。这是配置 RPC，没有把它当作 HID 帧。

原生侧已定位 `InputManagerMouse` 构造、`InputPresetWorkerMouseButtons` 入口及 `IFeature8110MouseButtonSpy` 的工厂/RTTI 查询。注册入口明确将 `0x8110` 归于协议枚举 3（HID++ 2.0）。[独立核验](../../research/artifacts/ghub-next-control-root-verification-20260909.json)检查 40 个原件/字节切片哈希、7 条实际直接调用及两层十条默认绑定。

仍未连接 unified-assignment handler 到该原生配置实例，没有此型号实际发现 `0x8110` 的硬件回复，也未证明 macro ID 到持久化 HID setter 的映射。以下追加本轮后续查明的映射与事件语义；不能据现有名称推断 `1B04` 或 `8100` 的可写合约。本项仅新增来源事实，没有改变运行时或测试。

### 本体直接追踪与实际 Fable 对比

用户要求停止固定 skill 流程后，本体亲自追踪 `0x1411d0000` 的 UUID 解码器，在读取 Fable 答复前[封存结论](../../research/artifacts/codex-direct-buttons-precomparison-20260909.json)。五个默认 `macroId` 中，第 10 字节为 2，跳转表将其送到鼠标动作分支，第 11 字节为 1–5，分别命中明确的主键、次键、中键、后退、前进标签；`0x141493860` 仅在该鼠标动作结构下把按钮字节写入映射表。此前“默认 ID 仍不透明”的记录被这一有限解码结果推进，不扩展为任意 ID 的接受规则。

[事件执行链](../../research/artifacts/ghub-button-execution-trace-20260909.json)与[41 项独立字节/调用检查](../../research/artifacts/ghub-button-execution-root-verification-20260909.json)还确认：`0x8110` 的 Fn3 读取 16 字节表，Fn4 发送 16 字节表；事件函数 0 的至少 8 字节回调向量以前两字节 BE16 生成状态。表项为零时，主机进入监听器分发，相关 worker 可构造 `/macro/playback` 请求。按住键保留原映射，松开后可补发目标项。Fn4 原生实现只检查回复长度，不比较表内容，不能把它当作独立读回确认。

实际 Fable 5.1 已完成对选定原始反汇编和官方配置的独立解释；与本体核心判断一致。对比后，本体补验跳转表、虚表和事件入口，并收窄它对“固件抑制原生输出”和“持久化偏向否定”的推断。完整[比较、原文和模型记录](../../research/notes/audit/direct-fable-comparison-20260909/README.md)独立保存，首次自动切换到其他模型的尝试已停止且未采用其分析。

当前结论是设备映射表与主机宏请求并存；仍未证明实际型号的 feature 支持、最终宏执行器或断电保存。下一步优先闭合普通按键的读取、单项映射、回读及按下/释放处理，宏与持久化分别追踪。没有据此开放生产写入。
