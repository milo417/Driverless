# Brand driver source inventory

Checked on 2026-09-07. The accompanying `research/artifacts/brand-driver-sources.json` contains 19 brand records, including ROCCAT/Turtle Beach aliases and separate VGN/VXE entries. Thirteen records describe a browser configuration route or lead. These counts describe source coverage, not supported hardware.

This inventory used English international vendor pages and primary source repositories. It downloaded no installer or driver bundle and established no new protocol implementation. Actual file analysis belongs in the separate artifact manifests. Domestic-domain links were recorded only as excluded destinations when an English vendor page pointed to them.

| Brand | Official starting point | Distribution and unresolved boundary |
| --- | --- | --- |
| Logitech | [G HUB](https://www.logitechg.com/en-us/software/ghub) | Shared desktop suite; exact gaming mouse and receiver support remain separate. |
| SteelSeries | [Engine](https://steelseries.com/gg/engine) | GG desktop suite; [legacy products](https://support.steelseries.com/hc/en-us/articles/10710796259853-Where-can-I-find-the-software-for-my-old-SteelSeries-device) may require older packages. |
| Corsair | [Downloads](https://www.corsair.com/us/en/s/downloads), [Web Hub list](https://help.corsair.com/hc/en-us/articles/41336737122961-Corsair-Web-Hub) | iCUE plus a limited browser-supported model list. |
| ASUS | [Gear Link](https://gearlink.asus.com/en), [Gear downloads](https://www.asus.com/us/support/faq/1053019/) | Browser configuration, optional Companion functions and product-specific desktop packages. |
| HyperX | [NGENUITY](https://hyperx.com/pages/ngenuity) | Current and Legacy Windows suites have different compatibility lists. |
| ROCCAT / Turtle Beach | [Downloads](https://support.turtlebeach.com/s/downloads) | Swarm and Swarm II with device modules; migration scope matters. |
| Cooler Master | [MasterPlus+](https://www.coolermaster.com/en-global/masterplus.html) | Windows suite; no mouse browser driver established in this pass. |
| G-Wolves | [Wired downloads](https://shop.g-wolves.com/pages/download), [HTR 8K](https://shop.g-wolves.com/pages/g-wolves-htr-8k-wireless-mouse) | Model-specific software and firmware; official 8K guidance links to mouse.xyz and mouse.wiki. |
| Attack Shark | [Download catalog](https://attackshark.com/pages/driver-download), [X3 PRO](https://attackshark.com/products/attack-shark-x3pro-8k-mouse) | Per-model desktop downloads and web links; exact qmk.top route remains unresolved. |
| ATK | [HUB](https://www.atk.store/pages/atk-hub), [web guide](https://www.atk.store/blogs/news/atk-v-hub-web-version-instructions) | Current store embeds desktop.atkgear.com; older documentation names hub.atk.pro. |
| AJAZZ | [Official download entry](https://ajazzbrand.com/pages/drives), [AJ159 variant page](https://ajazzstore.com/blogs/software/ajazz-aj159-series-driver) | Manufacturer and branded-store routes are distinguished. AJ159 variants have separate packages; Pro/APEX share an online link. |
| MCHOSE | [International HUB page](https://www.mchose.store/pages/mchose-hub) | Shared HUB plus legacy packages. Domestic web destination was excluded from inspection. |
| WLMouse | [Model downloads](https://www.wlmouse.com/pages/download) | Newer mice link to gm.wlmouse.gg; Beast X 4K retains a distinct desktop entry. |
| Ninjutso | [Downloads](https://ninjutso.com/pages/download) | Sora generations and NinjaForce updater are separate. The web endpoint remains unresolved. |
| VGN | [VGN HUB](https://vgnlab.com/pages/vgn-hub), [web hub](https://hub.vgnlab.com/) | International desktop and web routes; retain exact Dragonfly generation. |
| VXE | [R1 product](https://www.atk.store/products/vxe-dragonfly-r1-series-wireless-mouse), [official web guide](https://www.atk.store/blogs/news/atk-v-hub-web-version-instructions) | R1 Pro is demonstrated in the historical guide; current model mapping still requires review. |
| Scyrox | [Downloads](https://scyrox.com/pages/download), [S-Center](https://www.scyrox.net/) | Browser hub and model updaters; domestic desktop destination was not visited. |
| Keychron | [Launcher](https://launcher.keychron.com/), [Engine guide](https://www.keychron.com/pages/learn-more-how-to-use-keychron-mouse-software) | Browser, desktop and legacy routes coexist; mouse and keyboard commands must remain distinct. |
| Redragon | [Software catalog](https://redragonshop.com/pages/software) | Exact model/variant Windows packages. A mouse web driver was not established. |

## Findings that change implementation priorities

CORSAIR's official Web Hub list includes SCIMITAR SE, SABRE V2 PRO WIRELESS variants and NIGHTSWORD v2 WIRELESS SD. Their public browser app is a more focused research target than a blanket assumption about the whole iCUE ecosystem. The list itself does not supply HID commands. [Official supported devices](https://help.corsair.com/hc/en-us/articles/41336737122961-Corsair-Web-Hub).

ASUS Gear Link has a documented Companion expansion and downloadable firmware tools. Therefore, a browser-visible function may still depend on a desktop component. Harpe Ace Aim Lab Edition recognition also depends on the OMNI receiver specification. Keep these requirements in each model record. [Gear Link FAQ](https://www.asus.com/ca-en/support/faq/1054795/).

The ATK guide describes browser authorization and captions a HID chooser containing a VXE NordicMouse Dongle, followed by Dragonfly R1 Pro settings. This establishes a useful historical browser-HID lead. It does not establish current device filters or packet layouts. [Official ATK guide](https://www.atk.store/blogs/news/atk-v-hub-web-version-instructions).

Ninjutso explicitly describes connecting Sora V2 by cable and pairing its SnappyFire 8K receiver through NinjaForce Settings after the required firmware updates. Scyrox documents a pairing mode in S-Center. These are concrete flows to investigate once exact receiver identities are known; neither flow has been implemented from this inventory. [Ninjutso receiver instructions](https://ninjutso.com/products/snappyfire-8k-receiver), [Scyrox FAQ](https://scyrox.com/pages/faq).

Keychron's M6 product page advertises browser configuration, while its legacy M1 driver explicitly applies only to the wired M1. Sharing the Launcher brand or an M-series name does not establish a common mouse protocol. [M6](https://www.keychron.com/products/keychron-m6-wireless-mouse), [M1 wired driver](https://www.keychron.com/pages/m1-mouse-driver).

## Reusable research paths

[libratbag](https://github.com/libratbag/libratbag) provides per-device definitions and vendor-specific backends, including HID++ and several Logitech, SteelSeries and Roccat families. [Solaar](https://github.com/pwr-Solaar/Solaar) documents multiple Logitech receiver families and device-management behavior. [ckb-next](https://github.com/ckb-next/ckb-next) is a primary source reference for selected Corsair mice. Their model support must be checked at a pinned revision before borrowing protocol facts.

For every next artifact, keep the official page URL, direct artifact URL, version, SHA256 and file size. Run the [local inspection tool](tooling.md), then review the actual report encoding and response validation. Shared brand names, sensors, receiver labels or web hosting domains provide search leads only. The inventory deliberately keeps `downloaded`, `reverseEngineered`, `hardwareVerified` and `writeEnabled` false.
