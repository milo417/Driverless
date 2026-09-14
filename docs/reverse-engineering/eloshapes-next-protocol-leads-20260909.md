# Valkyrie and Incott: fresh official protocol leads

Date: 2026-09-09. Scope: read-only inspection of current public vendor JavaScript. Downloaded source was treated as text; no vendor module was imported or executed, no HID device was opened, and no runtime support was added by this investigation.

## Outcome

Valkyrie M5, M5 Lite, and M5 Pro have a concrete shared WebHID protocol suitable for the next bounded implementation. Incott also exposes actual WebHID commands, but its inspected driver does not establish a complete device-backed DPI value readback path. Neither finding is hardware validation.

## Valkyrie

The [current application](https://vkhub.valkyrie.com.cn/js/index.a72343d0.js) contains both a native localhost bridge and a separate WebHID implementation. The connection manager defaults to `hidConnectMethod="web"`; `vV` calls `sendFeatureReport`, `receiveFeatureReport`, and `sendReport` on the browser HID device. The existence of the native bridge therefore does not make a native helper mandatory for this USB path.

The mouse factory lazy-loads [0e6106a9.js](https://vkhub.valkyrie.com.cn/js/0e6106a9.js). Its model-name map resolves these declarations to small subclasses of [CommonMSCH585](https://vkhub.valkyrie.com.cn/js/54f33508.js):

| Declaration | Runtime ID | USB VID:PID | Model module |
| --- | --- | --- | --- |
| VK M5 | 2914 | `374a:a321` | [3476358e.js](https://vkhub.valkyrie.com.cn/js/3476358e.js) |
| VK M5 Lite | 3090 | `374a:a318` | [c6f861b0.js](https://vkhub.valkyrie.com.cn/js/c6f861b0.js) |
| VK M5 Pro | 3395 | `374a:a328` | [e1fedabf.js](https://vkhub.valkyrie.com.cn/js/e1fedabf.js) |
| VK M5 Pro, screen protocol | 3572 | `374a:a328` | [813096a0.js](https://vkhub.valkyrie.com.cn/js/813096a0.js) |

All four subclasses inherit the common DPI and report-rate methods unchanged. Their USB chooser declarations use usage page `ffff`, usage `2`, interface `2`, with the default feature report `0` and 64-byte body. The common discovery query is command `8f`, with the model ID read as little-endian u32 at reply offset 1. Both Pro declarations share a USB PID, so runtime identity matters. Model declarations specify six visible DPI stages; the common wire format has eight slots. M5 is PAW3395, 50–26000 DPI; Lite is PAW3311, 50–24000 DPI; the inspected Pro declarations are PAW3950, 50–42000 DPI. Step size is 50. Declaration limits must remain separate from raw wire values.

| Operation | Source command and fields |
| --- | --- |
| Read active profile | `82`; reply byte 1 is profile |
| Read DPI | `90 profile`; reply byte 2 is active stage; eight X u16 LE values at 8–23, Y at 24–39, RGB triplets at 40–63 |
| Set DPI table | `10 profile active count`; same X/Y/RGB positions in a 64-byte body |
| Read report rate | `88`; rate code at reply byte 1 |
| Set report rate | `08 code` |
| Report-rate code | 125→8, 250→4, 500→2, 1000→1, 2000→132, 4000→130, 8000→129 |

`vC.___encodeCmd` pads to at least nine bytes and sets byte 7 to `255 - (sum(bytes[0..6]) & 255)` for these commands. The USB wrapper pads the feature body to 64 bytes. The base class supplies a 10 ms send/read delay and a further vendor delay after SET; these delays are source behavior, not proof of completion. The vendor setter checks whether all stage RGB values are zero before sending; an independent implementation should read and preserve the existing RGB/unused-stage data. It must not create a default table from the product declaration.

The common GET DPI decoder does not explicitly check the reply command, count, profile echo, or checksum. A local session still needs bounded response validation, profile/identity binding, preservation of the full live table, and independent post-SET GET verification. Receiver routing is a separate dongle state machine (`EV`, including target selection); this inspection does not authorize treating receivers as identical to USB mice. Super/Ultra/MAX use other model modules and were not traced to the same methods in this bounded pass.

Reproducible locations in the original app, using zero-based Unicode character offsets: WebHID `vV` 1568413; default feature framing near 1570105; runtime model resolver `Wd` 1574801; `vC` 1584094; checksum/send/read around 1588500; USB chooser M5/Lite/Pro around 1061076–1061267. In CommonMSCH585: rate encoding 1545, current-profile GET 2988, rate SET 6100 / GET 6261, DPI SET 7955 / GET 8406.

## Incott

The [current mouse page](https://incott.net/mouse/) loads [chunk-v1013.js](https://incott.net/mouse/js/chunk-v1013.js) and [public-v106.js](https://incott.net/mouse/js/public-v106.js). Static Unicode decoding, numeric XOR folding, and reversal of literal strings reveal real transport functions. `getChannel(1,null)` is `sendFeatureReport`; `getChannel(1,2)` is `receiveFeatureReport`; both use report ID `9`. Ordinary configuration commands have eight payload bytes. The UI selects VID `093a`, wired PID `622c` or receiver PID `522c`, usage page `ff05`, usage `1`. Extra macro payloads use `sendReport`; they are a different path.

The main `CBAccess` class contains these concrete entries:

| Method | Recovered behavior |
| --- | --- |
| `readDps()` | GET `8f`; requires product-family byte 1 equal to 1; byte 2 maps to G23/G24/G29/G23V2/FM23/Ghero; receiver/sensor fields depend on connection |
| `readDif()` | GET `83`; extracts active stage and stage count |
| `readKEY(index)` | GET `86 index`; validates index and reads u32 key data |
| `readProfileIndex()` | Calls `readKEY(9)` |
| `setResolution(index,x,y)` | SET `02 index xLo xHi 00 00 00 flag`; same-axis flag 0, split X flag 1 followed by Y flag 2 |
| `setDif(active,count)` | SET `03 count active 00 00 00 00 00` |
| `setRte(hz)` | SET `01 code 00 00 00 00 00 00`, codes indexed by `[1000,500,250,125,8000,4000,2000]` |

The numeric DPI values passed to SET are sensor-dependent hardware values: [gvarG23-v102.js](https://incott.net/mouse/js/gvarG23-v102.js) supplies `getHwForDpi`, so they must not be assumed to be literal CPI values.

Two gaps prevent calling this a complete read/modify/readback protocol. First, no DPI X/Y value-table GET was found in the inspected `CBAccess` class; it reads active stage/count while the UI loads substantial profile data from localStorage or defaults. Second, `fromData(89)` flows through a generic `readData` that checks the command at incoming offset 1 and then strips only the leading report byte, while `readInfo` treats result byte 0 as battery/status. That apparent inconsistency needs a captured reply or another corroborating path. The source's generic SET wrapper also retries sends up to three times and equates transport success with success; those behaviors should not be copied as verified writes.

The useful next scope is to recover actual configuration GET/readback frames and the exact status framing, then implement a narrow session. The official page's ability to change settings does not establish that every displayed field was read from the device.

## Evidence files

Original source snapshots and SHA-256 records are under `.mouselab-local/eloshapes-other-brands-20260909/`. Existing `fresh-browser-artifacts.json` records the app/chunk downloads; `valkyrie-protocol-fetches.json` records the additional lazy-loaded modules; `incott-extra-fetches.json` records the additional public helpers. `incott-chunk-static-text.js` is a text-only inspection derivative, not executable input. Its offsets differ from the original obfuscated file.

Key SHA-256 values: Valkyrie app `8f7ce688bbc38d767608e44050ffbb25e4498dd3202318714864530b05488d8d`; CommonMSCH585 `75e727d663293b6f86d5dea0b47094e00d0dca2e3e9988dc1874cdb8619e8ca6`; Incott chunk `80acfa3e286b69b414d42721d39fd67713a83b2be0dc9aab32bc4afb69db478d`; Incott public helpers `9e1a1802a66e921a8e0eb9d6169f988cf5a10ccf5620c34b61d1653d1589428f`.
