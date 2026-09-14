# Razer browser access correction — 2026-09-09

The earlier claim that a Generic Desktop Mouse collection blocks its Feature reports was incorrect for Chromium. [Chromium changed this on 2023-05-03](https://github.com/chromium/chromium/commit/129b5c2d851cd10d7cac8a9c72d5191af40ebe11): Mouse input/output remain protected, while Feature reports can be accessed. The exception is present in independently fetched Chrome 120 and 130 tags and [current report policy](https://github.com/chromium/chromium/blob/0c382c678b8fd1e58d390fa5713b81be9851c569/services/device/public/cpp/hid/hid_report_utils.cc#L36). [Blink](https://github.com/chromium/chromium/blob/0c382c678b8fd1e58d390fa5713b81be9851c569/third_party/blink/renderer/modules/hid/hid_device.cc#L431) retains Feature metadata while hiding protected input/output reports. The WICG blocklist text still lists Mouse broadly; it does not accurately describe this Chromium exception.

The [live Synapse Web list](https://synapse.razer.com/dashboard/AvailableDevices.json) currently contains these mouse identities, all VID `1532`:

| Mouse | Wired / receiver PID | Official Web collection selection |
| --- | --- | --- |
| Viper V4 Pro | `00e5 / 00e6` | Consumer; existing public descriptor evidence |
| DeathAdder V4 Pro | `00be / 00bf` | Generic Desktop Mouse `0001:0002` |
| DeathAdder V4 Pro Carbon Fiber Edition | `00ef / 00f0` | Consumer page `000c` by the shared default |

The [dashboard](https://synapse.razer.com/dashboard/chunks/comp-AddDeviceTile.tsx-BC42gb90.js) builds filters from live PIDs and both usage pages `{12, 1}`. [Product 190](https://synapse.razer.com/products/190/static/js/main.ba7463e3.js) explicitly overrides its Web collection to Mouse; [product 239](https://synapse.razer.com/products/239/static/js/main.70a4f175.js) uses the Consumer default. Both choose the shared Protocol25 class and call browser Feature send/receive with default report ID 0. The full DeathAdder USB descriptors were not obtained. Carbon Fiber IDs are source evidence, not additional implemented protocol profiles.

[Razer announced DeathAdder V4 Pro Web support on August 26](https://www.razer.com/blog/razer-deathadder-v4-pro-now-supported-on-razer-synapse-web), requiring current firmware and a supported browser. The official claim includes macOS support without an additional driver; successful access remains dependent on the actual browser, OS permission and device firmware.

The [Chromium embedded HID blocklist](https://github.com/chromium/chromium/blob/0c382c678b8fd1e58d390fa5713b81be9851c569/services/device/public/cpp/hid/hid_blocklist.cc) has no Razer rule; dynamic policy can add rules. Windows [opens a device](https://github.com/chromium/chromium/blob/0c382c678b8fd1e58d390fa5713b81be9851c569/services/device/hid/hid_service_win.cc#L707) with read/write, read, then zero desired access, and uses separate Feature IOCTLs. A native bridge can use OS HID or USB control APIs where a browser cannot obtain access, but it is not inherently required for a Mouse Feature collection. [WebUSB](https://wicg.github.io/webusb/#check-the-validity-of-the-control-transfer-parameters) protects HID interface class 3 and rejects control transfers addressed to protected interfaces; changing the API name does not establish an alternate transport.

Driverless now treats all known Razer protocol IDs as conditional chooser candidates. Its matcher accepts a declared 90-byte Feature report 0 on Consumer, Mouse or vendor collections. A sole known Mouse interface whose OS view omits Feature metadata can attempt the ordinary protocol GET handshake; malformed or conflicting Feature declarations are rejected. Matching never reads mouse input or changes settings. Settings become available only after valid GET replies, and hardware verification remains false.

The [machine evidence](../../research/artifacts/razer-browser-access-official-20260909.json) records 15 independently hash-verified files and exact byte anchors. No hardware was contacted and no downloaded vendor code was executed.
