import { build } from 'esbuild';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { allowedEvidenceUrl, connectionOf, normalizeName, sha256, stableJson, textValue, uint16 } from './research-core.mjs';

export const COVERAGE_VERSION = 'driver-coverage-v1';
export const INPUT_PATHS = ['research/openmouse-live-observation.json', 'research/sources/openmouse-supported.json', 'data/upstream/openmouse-catalog.json', 'data/upstream/vendor-catalog.json'];
export const DEFAULT_REVIEW_PATH = 'research/protocol-extraction/openmouse/current-driver-reviews.json';
const STATUS = new Set(['Supported', 'Test Needed', 'Driver Needed', 'Unknown', 'Requested', 'Needs Bridge', 'PR pending', 'Quick Win', 'supported', 'likely', 'driver', 'unknown', 'pending', 'bridge', 'pr', 'quickwin', 'verified', 'unverified', 'not-stated']);
const REVIEW_HOSTS = new Set(['github.com', 'raw.githubusercontent.com', 'openmouse.app', 'www.logitechg.com', 'support.logi.com', 'www.razer.com', 'mysupport.razer.com', 'synapse.razer.com', 'www.keychron.com', 'launcher.keychron.com', 'www.pulsar.gg', 'support.pulsar.gg', 'bbb.pulsar.gg', 'lamzu.com', 'www.lamzu.net', 'www.ninjaforce.co', 'ninjutso.com', 'www.mouse.fit', 'zaunkoenig.co', 'www.endgamegear.com', 'endgamegear.com', 'www.gloriousgaming.com', 'www.corsair.com', 'steelseries.com', 'support.steelseries.com', 'hyperx.com', 'support.turtlebeach.com', 'xpanel.finalmouse.com']);
const MODEL_KEY = row => stableJson([normalizeName(row.brand), normalizeName(row.model)]);
const unique = values => [...new Map(values.map(value => [stableJson(value), value])).values()];
const usbKey = usb => `${uint16(usb.vendorId).toString(16).padStart(4, '0')}:${uint16(usb.productId).toString(16).padStart(4, '0')}`;
const object = value => value && typeof value === 'object' && !Array.isArray(value);

// Bundle local, reviewed metadata only; vendor artifacts are never executed.
const metadataBuild = await build({entryPoints:[new URL('../lib/protocols/adapter-metadata.ts', import.meta.url).pathname], bundle:true, write:false, platform:'node', format:'esm', metafile:true});
const {ADAPTER_CANDIDATES} = await import(`data:text/javascript;base64,${Buffer.from(metadataBuild.outputFiles[0].text).toString('base64')}`);
export const ADAPTER_INPUT_PATHS = Object.keys(metadataBuild.metafile.inputs).sort();
export const ADAPTER_INPUTS = await Promise.all(ADAPTER_INPUT_PATHS.map(async file => ({path:file, sha256:sha256(await readFile(file))})));
const adapterRequirements = {
  'steelseries-aerox3-wireless-gen2':['steelseries-aerox3-wireless-gen2-session.ts','Ordinary Aerox 3 Wireless Gen 2 mouse USB1038:1892 only; exact sole childless FFC0/1 Input0/Output0 payload64 Feature0 payload512. Own reported1.1.6 and build literal; two13-query rounds only90/AB/AD/AC/AE/92, echoed identity logical32/64 with request31/63 kept zero, own zeroed64-byte reply scratch. Independent AD/AC/AE checks; direct nominal X/Y50..26000 step50, wired polling byte2 values2..5, cached battery separate status0..2 plus percent0..100; charging means own status1 label. Unknown axes retained independently, all raw fields retained; volatile battery excluded from settings equality. Native short terminal packets can retain request tail. No receiver/Bluetooth/other generation, Feature I/O, GET93 or settings writes; no freshness/atomicity/image authentication/hardware verification.'],
  'steelseries-aerox9-wireless':['steelseries-aerox9-wireless-session.ts','Ordinary Aerox 9 Wireless mouse USB 1038:185a only; exact sole childless FFC0/1 Input0/Output0 payload64 Feature0 payload512. Own reported1.2.4 and build literal at every bookend; two13-query rounds only90/AB/AD/AC/AE/92, with logical-body consistency and independent slot/active checks. Persistent64-byte reply tails retained as opaque history. Own180 nominal DPI pairs, polling0..3 and cached battery low1..21 with bit80 charging; unknowns remain unknown, volatile battery excluded from settings equality. Always sends full64; native successful host short packets can retain request tail and native application has no actual-length gate. Receiver1858, boot185b, WE, Feature I/O, GET93 sampling and all settings writes excluded. No freshness, atomicity, full-image authentication or hardware verification.'],
  'steelseries-aerox9-wireless-we':['steelseries-aerox9-wireless-we-session.ts','Aerox 9 Wireless WE mouse USB 1038:1876 only; exact sole childless FFC0/1 Input0/Output0 payload64 Feature0 payload512. Own reported1.5.2 and build literal at every bookend; two13-query rounds only90/AB/AD/AC/AE/92, with logical-body consistency and independent slot/active checks. Persistent64-byte reply tails retained as opaque history. Own180 nominal DPI pairs, polling0..3 and cached battery low1..21 with bit80 charging; unknowns remain unknown, volatile battery excluded from settings equality. Own normal1000ms settle/10ms spacing. Always sends full64; native successful host short packets can retain request tail and native application has no actual-length gate. Receiver1874/1875, boot1877, ordinary Aerox 9, Feature I/O, GET93 sampling and all settings writes excluded. No freshness, atomicity, full-image authentication or hardware verification.'],
  'steelseries-aerox5-wireless':['steelseries-aerox5-wireless-session.ts','Ordinary Aerox 5 Wireless mouse USB 1038:1854 only; exact sole childless FFC0/1 Input0/Output0 payload64 Feature0 payload512. Own reported1.11.4 and build literal at every bookend; two13-query rounds only90/AB/AD/AC/AE/92, with logical-body consistency and independent slot/active checks. Persistent64-byte reply tails retained as opaque history. Own180 nominal DPI pairs, polling0..3 and cached battery low1..21 with bit80 charging; unknowns remain unknown, volatile battery excluded from settings equality. Always sends full64; native successful host short packets can retain request tail and native application has no actual-length gate. Receiver1852/1853, boot1855, Feature I/O, unreviewed GETs (no own record13) and all settings writes excluded. No freshness, atomicity, full-image authentication or hardware verification.'],
  'steelseries-aerox5-wireless-diablo4':['steelseries-aerox5-wireless-diablo4-session.ts','Aerox 5 Wireless Diablo IV mouse USB 1038:1862 only; exact sole childless FFC0/1 Input0/Output0 payload64 Feature0 payload512. Own reported1.11.4 and build literal at every bookend; two13-query rounds only90/AB/AD/AC/AE/92, with logical-body consistency and independent slot/active checks. Persistent64-byte reply tails retained as opaque history. Own180 nominal DPI pairs, polling0..3 and cached battery low1..21 with bit80 charging; unknowns remain unknown, volatile battery excluded from settings equality. Always sends full64; native successful host short packets can retain request tail and native application has no actual-length gate. Receiver1860/1861, boot1863, ordinary1854 and other edition185e, Feature I/O, unreviewed GETs (no own record13) and all settings writes excluded. No freshness, atomicity, full-image authentication or hardware verification.'],
  'steelseries-aerox5-wireless-destiny2':['steelseries-aerox5-wireless-destiny2-session.ts','Aerox 5 Wireless Destiny 2 mouse USB 1038:185e only; exact sole childless FFC0/1 Input0/Output0 payload64 Feature0 payload512. Own reported1.11.4 and build literal at every bookend; two13-query rounds only90/AB/AD/AC/AE/92, with logical-body consistency and independent slot/active checks. Persistent64-byte reply tails retained as opaque history. Own180 nominal DPI pairs, polling0..3 and cached battery low1..21 with bit80 charging; unknowns remain unknown, volatile battery excluded from settings equality. Always sends full64; native successful host short packets can retain request tail and native application has no actual-length gate. Receiver185c/185d, boot185f, ordinary1854 and other edition1862, Feature I/O, unreviewed GETs (no own record13) and all settings writes excluded. No freshness, atomicity, full-image authentication or hardware verification.'],
  'steelseries-aerox3-wireless':['steelseries-aerox3-wireless-session.ts','Ordinary Aerox 3 Wireless mouse USB 1038:183a only; exact sole childless FFC0/1 Input0/Output0 payload64 Feature0 payload512. Own reported1.11.4 and build literal at every bookend; two13-query rounds only90/AB/AD/AC/AE/92, with logical-body consistency and independent slot/active checks. Persistent64-byte reply tails retained as opaque history. Own180 nominal DPI pairs, polling0..3 and cached battery low1..21 with bit80 charging; unknowns remain unknown, volatile battery excluded from settings equality. Always sends full64; native successful host short packets can retain request tail and native application has no actual-length gate. Receiver, boot183b, Gen2 and DLE, Feature I/O, unreviewed GETs (no own record13) and all settings writes excluded. No freshness, atomicity, full-image authentication or hardware verification.'],
  'steelseries-aerox3-wireless-dle':['steelseries-aerox3-wireless-dle-session.ts','Ordinary Aerox 3 Wireless DLE mouse USB 1038:187a only; exact sole childless FFC0/1 Input0/Output0 payload64 Feature0 payload512. Own reported1.14.1 and build literal at every bookend; two13-query rounds only90/AB/AD/AC/AE/92, with logical-body consistency and independent slot/active checks. Persistent64-byte reply tails retained as opaque history. Own180 nominal DPI pairs, polling0..3 and cached battery low1..21 with bit80 charging; unknowns remain unknown, volatile battery excluded from settings equality. Always sends full64; native successful host short packets can retain request tail and native application has no actual-length gate. Receiver1878/1879, boot187b and ordinary Aerox 3, Feature I/O, unreviewed GETs and all settings writes excluded. No freshness, atomicity, full-image authentication or hardware verification.'],
  'steelseries-prime-mini-wireless':['steelseries-prime-mini-wireless-session.ts','Ordinary Prime Mini Wireless mouse USB 1038:184a only; exact sole childless FFC0/1 Input0/Output0 payload64 Feature0 payload512. Own reported1.1.7 and build literal at every bookend; two13-query rounds only90/AB/AD/AC/AE/92, with logical-body consistency and independent slot/active checks. Persistent64-byte reply tails retained as opaque history. Own180 nominal DPI pairs, polling0..3 and cached battery low1..21 with bit80 charging; unknowns remain unknown, volatile battery excluded from settings equality. Always sends full64; native successful host short packets can retain request tail and native application has no actual-length gate. Receiver1848/1849, boot184b and wired Prime Mini, Feature I/O, GET93 sampling and all settings writes excluded. No freshness, atomicity, full-image authentication or hardware verification.'],
  'dell-ms3220-info':['dell-ms3220-info-session.ts','MS3220 wired413C:250E original DPeM1.6.3 metadata mapping; unique actual top-level FF01/1 Feature8 with31 payload bytes. Send identity01 followed by native10ms delay and require actual32-byte Feature reply including ID8,command1,signature at5..10. Compare two complete identities; publish raw firmware word only, retain capability and unknown bytes. Uncertain queries quarantine the HID object. No DPI,polling,battery or settings writes. Dynamic source-derived gate; no captured MS3220 descriptor or hardware verification.'],
  'incott-gseries-config':['incott-session.ts','Incott 093A:622C wired or 522C receiver; unique FF05/0001 Feature9 with 8-byte payload. Actual GET82 identity, receiver online state, active profile and repeated DPI/rate reads determine controls; unknown model or unavailable profile remains read-only. Ordinary receivers are limited to 1000 Hz unless identity establishes an 8K receiver. Preserve independent X/Y and stage colors, with independent identity/profile/settings readback after every write.'],
  'pwnage-stormbreaker-v2':['pwnage-session.ts','Pwnage 3662:2001..2008 exact wired/receiver pairs for StormBreaker V2, Max CF, Trinity and V3; unique vendor Feature0 with 64-byte payload. Correlated native replies and repeated active-profile/settings reads; DPI values require a valid maximum reply, optional sensor/button/power controls depend on actual readback and model. Preserve surrounding fields and independently reread profile/settings after edits; no firmware or battery reads.'],
  'aula-native-eeprom':['aula-session.ts','AULA native EEPROM: exact USB, CID132/MID/type and profile gates. Independently read complete260 bytes; F511/F5D5/FB36 reviewed six identity lanes add symmetric base DPI100..26000 by100, stored stages and active stage. FB35 and V3 SE remain outside DPI scope. Polling and original sensor controls retain independent readback; known-byte masks must also match.'],
  'gwolves-htm-readback':['gwolves-htm-session.ts','Legacy HTM 258A:0027 or 33E4:6101/6102 wired only; separate top-level FF00/0001 Feature5 payload5 and Feature6 payload519 channels, present on one device or grouped only from one chooser selection. Repeated active-profile1..3 and complete500-byte profile reads; sensor-valid DPI and polling telemetry only. Write-target association is unverified; all settings/button/macro writes remain unavailable.'],
  'steelseries-rival5':['steelseries-rival5-session.ts','Rival 5 wired 1038:183C only; sole childless FFC0/0001 collection with Input0/Output0 payload64 and Feature0 payload512. Exact firmware 1.0.16 +344d4866, native AB/AC/AD/AE reads and original 180-entry DPI table. Preserve five raw DPI slots and all 55 mapping bytes. Native AA/2A enables only known basic mouse actions on B1–B5 with a last-primary guard; B6–B9, wheels and auxiliary bytes remain preserved. Each snapshot rechecks full firmware identity; independent whole-setting readback before SET, before SAVE and after SAVE. Hardware/persistence unverified.'],
  'steelseries-rival5-destiny2':['steelseries-rival5-destiny2-session.ts','Rival 5 Destiny 2 wired 1038:183E only; sole childless FFC0/1 Input0/Output0 payload64 Feature0 payload512. Full reported label1.0.16 +344d4866; only90/AB/AD/AC0..4/AE, two10-query rounds, exact echoed zero padding and cross-GET consistency. Own180 scalar nominal CPI pairs, poll1..4; unknown values preserved. No AA, battery, Feature I/O, SET/SAVE or other writers. Boot183F and ordinary183C excluded. Native positive short transfer tails remain possible; no physical freshness or hardware verification.'],
  'steelseries-rival3-gen2':['steelseries-rival3-gen2-session.ts','Rival 3 Gen 2 wired 1038:1870 only; sole childless FFC0/0001 collection with Input0/Output0 payload64 and Feature0 payload514. Exact firmware 1.1.6 +e57ff6a1; native B4/B3 X/Y with AD/AE/AB cross-checks and original 84-entry DPI table. Preserve all raw slots, independent readback before SET, before SAVE and after SAVE. AA independently reads complete40B mapping in every settings snapshot. First-five known mouse actions edit only their opcode, retaining all auxiliary/bottom/wheel bytes; no last-primary deletion. Hardware/persistence unverified.'],
  'steelseries-prime-plus':['steelseries-prime-plus-session.ts','Prime+ wired1038:182C only, original firmware1.0.16+c4f2004; FFC0/1 Input0/Output0 payload64 Feature0 payload642. Independent native evidence and complete firmware/settings snapshots before SET, before SAVE and after SAVE. Complete linked 1–5-stage tables retain the active index and disabled raw words; no OLED/LOD/button or hardware claim.'],
  'steelseries-rival310':['steelseries-rival310-session.ts','Rival310 wired1038:1720 only, reported revision1.36; FFC0/1 Input0/Output0 payload64 Feature0 payload262. Read-only firmware, active stage and original-source nominal DPI100..12000/poll125..1000Hz via ordinary high-bit GETs. Unknown raw codes stay unknown. Independent stored-slot/active cross-checks, dynamic RGB excluded from stable comparison. No memory reads, SET/SAVE or hardware measurement claim.'],
  'steelseries-sensei-ten':['steelseries-sensei-ten-session.ts','Sensei Ten wired 1038:1832 only, reported0.11; sole childless FFC0/1 Input0/Output0 payload64 Feature0 payload262. Only ordinary90/D5/D4 GETs, full firmware bookends and two stable raw snapshots. All five factors and enable mask preserved; own nominal factor50 and polling1..4 mapping, unknown values stay unknown. No FF notification setup, memory reads, SET/SAVE or measurement claim. Hardware unverified.'],
  'steelseries-aerox5':['steelseries-aerox5-session.ts','Aerox5 wired1038:1850 only, full reported1.0.1 +local; sole childless FFC0/1 Input0/Output0 payload64 Feature0 payload514. Two full90/AD/AC0..4/AE/AB cycles with firmware bookends; original own180-entry nominal CPI dictionary and1..4 polling mapping. Unknown codes stay unknown. +local cannot authenticate image identity; no SET/SAVE, mode setup, button writes or measurement claim. Hardware unverified.'],
  'steelseries-prime-wireless':['steelseries-prime-wireless-session.ts','Ordinary Prime Wireless mouse USB 1038:1842 only; exact sole childless FFC0/1 Input0/Output0 payload64 Feature0 payload512. Both own version1.1.7 and build literal checked at every bookend; two13-query rounds of only90/AB/AD/AC/AE/92 with settings logical-body consistency. GET92 cached status is volatile and excluded from settings equality; low1..21 maps nominal0..100 in5percent steps, bit80 charging, unknowns retained without defaults. GET93 active sampling excluded. Persistent raw64 tails retained, not zero padding or settings bytes. Own180 nominal DPI pairs and polling0..3 only; unknown values stay raw. Receiver1840, boot, Feature, E1 and all settings writes excluded. Matching delayed logical replies remain indistinguishable; no physical freshness, atomicity, full-image authentication or hardware verification.'],
  'steelseries-rival600':['steelseries-rival600-session.ts','Ordinary Rival600 wired1038:1724 only; reported2.52, sole childless FFC0/1 Input0/Output0 payload32 Feature0 payload578. Only normal10/16/14 all-zero-padded requests, firmware bookends and two complete stable raw snapshots. Exposes known active1/2 and nominal polling1..4 only. GET12/13 can allocate actual configuration records and are excluded; no DPI, Feature I/O or settings writes. One-byte active/poll replies have no echo and overlap; repeated consistency is not physical freshness or image authentication. Hardware unverified.'],
  'steelseries-sensei310':['steelseries-sensei310-session.ts','Sensei310 wired1038:1722 only, reported revision1.36; FFC0/1 Input0/Output0 payload64 Feature0 payload262. Read-only firmware, active stage and original-source nominal DPI100..12000/poll125..1000Hz via ordinary high-bit GETs. Unknown raw codes stay unknown. Independent stored-slot/active cross-checks, dynamic RGB excluded from stable comparison. No memory reads, SET/SAVE or hardware measurement claim.'],
  'steelseries-prime-wired':['steelseries-prime-wired-session.ts','Regular Prime wired 1038:182E only; sole childless FFC0/0001 collection with Input0/Output0 payload64 and Feature0 payload642. Exact firmware 1.0.15+4244c08. Distinct native E1/D3/E6/DD reads with no opcode echo; DPI/active SETs emit no reply. Independent whole-setting snapshots before SET, before SAVE and after SAVE; no hardware/persistence claim.'],
  'steelseries-prime-mini':['steelseries-prime-mini-session.ts','Prime Mini wired 1038:184D only; sole childless FFC0/0001 collection with Input0/Output0 payload64 and Feature0 payload514. Exact full firmware 1.0.11 +b30061bc; native AB/AC/AD/AE reads, all five raw DPI slots preserved. One field SET, independent live readback, SAVE and independent readback; no hardware or power-cycle persistence claim.'],
  'steelseries-aerox3':['steelseries-aerox-session.ts','Aerox 3 wired 1038:1836 only; sole childless FFC0/0001 collection with Input0/Output0 payload64 and Feature0 payload514. Firmware reply must exactly identify 1.0.22 +1922679c. Repeated complete DPI/polling/button/brightness/reactive reads; one field SET, independent live readback, SAVE and independent complete readback. Reactive RGB component order and nonvolatile persistence are not established.'],
  'endgame-profile-config':['endgame-profile-session.ts','XM1r 3367:1903, OP1 3367:1906 and OP1 RGB 3367:1905 wired only; unique FFA1/00A5 Feature report0 with 64-byte payload. Read active-profile page headers and preserve complete six-page configuration. Write pages1,2,3,4,6,0 once each, then independently read the complete profile twice; partial failures terminate without retries.'],
  'valkyrie-m5-config':['valkyrie-session.ts','M5/M5 Lite/M5 Pro 374A:A321/A318/A328 wired only; unique FFFF usage2 Feature0 64-byte channel. Actual 8F runtime model and 82 profile queries; repeated full eight-slot DPI/color reads, six-slot write scope only when slots7/8 are empty, model-specific rates and optional sensor fields. Preserve independent Y and colors; one SET followed by independent identity/profile/settings readback.'],
  'scyrox-config':['scyrox-session.ts','Scyrox 3554:F5F4/F5F7/F517 receivers or F5F6/F515 wired transports; unique vendor report8 16-byte input/output channel. Actual CID62 and reviewed MID select 3950/3955 layouts; receiver operations confirm the connected mouse. Full preserved configuration and independent post-write readback.'],
  'darmoshark-config':['darmoshark-session.ts','Official Darmoshark product definitions bind reviewed wired 1915 USB PIDs; actual power replies select dms/dms_v2 layout. Unique FF0A usage1 report0 64-byte input/output channel, outgoing checksum and actual device rate limit. Preserve complete configuration and independently reread after writes; receiver forwarding and firmware update routes are excluded.'],
  'asus-wired-config':['asus-session.ts','Wired Keris 0B05:195C or Gladius II Origin 1877/18CD; original HAL primary FF01/1 predicate for all three IDs; live Input0/Output0 64-byte channel (report ID0 is a narrower runtime scope, not a vendor constant). Source-defined model ranges, actual current profile, complete repeated settings GETs, one field SET and SAVE then independent readback; no receiver or inferred SETTINGS_V2 family.'],
  'roccat-kone-emp-config':['roccat-session.ts','Kone EMP 1E7D:2E24, original firmware 1.17 only; top-level 000B/0000 Feature root with all 17 original report capacities, including Feature5 payload3 and Feature9 payload5. Complete identity and opaque profile bytes are pinned or compared across repeated snapshots. Feature4 selects a read bank; Feature6 writes one preserved checksummed record followed by independent full identity/profile/settings readback. Second axis bytes are preserved without a physical Y claim; hardware remains unverified.'],
  'rapoo-vt-config':['rapoo-session.ts','VT_nrf54L wired 24AE:4610/4611/4612; unique FF00/000E Output6 and Feature8 channel. Source-defined EEPROM replies, repeated current-profile/settings reads, scoped field writes and independent readback after each write; receivers and other Rapoo protocol families are excluded.'],
  'corsair-nxp-config':['corsair-session.ts','NIGHTSWORD 1B1C:1B5C; unique FFC2 usage4 Feature0 with 64-byte capacity; correlated independent GETs confirm identity, enabled stages, RGB and raw optional fields. Live writes preserve independent Y and RGB; Sniper and USB-reenumerating polling writes are not exposed.'],
  'mchose-mhub-config':['mchose-session.ts','M HUB 3837/5253 FF01 usage1 Feature11 capacity20..64 and Feature12 capacity64; actual GET06 model/link identity and repeated GET67 configuration determine controls. Preserve complete63-byte settings and independent Y; unknown models remain read-only.'],
  'pulsar-cmouse-config':['pulsar-cmouse-session.ts','Official Pulsar3710 cMouse USB candidate with report8 input/output; actual CID/MID identity chooses x1/3950/3955 data format and connection. Repeated checksummed configuration reads and independent post-write readback; no firmware allowlist.'],
  'logitech-hidpp20-receiver':['runtime.ts','Reviewed receiver USB transport and HID++ input/output channel; probe paired slots1..6, require one supported active sensor, confirm live device identity and feature support. Live edits verify attached mouse/settings; no onboard sector writes.'],
  'logitech-hidpp20-discovered':['runtime.ts','Reviewed cable USB transport or HID++ descriptor discovery; discover actual protocol address, mouse identity and sensor features. Device-returned DPI/rate capabilities determine available controls.'],
  'ksnake-x11-config':['ksnake-session.ts','X11 USB A8A4:2255 or receiver A8A5:2255; unique FF01:0010 Input0 56–64-byte and Output0 64-byte channel; repeated valid configuration GETs, source-defined write layout and independent readback, without a firmware allowlist or invented header echo.'],
  'zaunkoenig-m2k-m3k-config':['zaunkoenig-session.ts','M2K 0483:A3CF or M3K 0483:A462; unique vendor FF00 Feature2 firmware and Feature3 configuration roles, valid declared byte lengths when present, parawizard new v0.8 firmware and stable model-valid configuration word; isolated field writes preserve the other bits and require independent complete-word readback.'],
  'logitech-hidpp20-wired':['runtime.ts','Unique FF00/0002 input/output report 11 with 19 payload bytes; discover supported features.'],
  'koone-wired-config':['koone-session.ts','Unique FFFF/0000 feature report 0 with 64 bytes; target 2; writes require a six-byte firmware reply ending in model marker 00,106 and profile 1, not one fixed version; DPI table and stage writes require at most five stages. Stock Hyper and independent X/Y controls require valid setting replies.'],
  'koone-receiver-config':['koone-session.ts','Unique FFFF/0000 feature report 0 with 64 bytes; target 2; writes require a six-byte firmware reply ending in model marker 00,106 and profile 1, not one fixed version; DPI table and stage writes require at most five stages. Stock Hyper and independent X/Y controls require valid setting replies.'],
  'compx-page-config':['compx-session.ts','Unique vendor-page feature report 0 with 64 bytes; INCA requires FFFF/0000; receiver companion identity and independent readback required.'],
  'finalmouse-xpanel-config':['finalmouse-session.ts','Unique vendor collection; ULX output/input 4/5, SLX FF00 output/input 1/2, each 63 bytes.'],
  'razer-viper-v4-config':['razer-session.ts','Known V4 identity; Feature0 configuration transport with correlated 90-byte replies and captured V4 command profile.'],
  'razer-mouse-config':['razer-session.ts','Known model command profile; declared 90-byte Feature0 on Mouse, Consumer or vendor collection, or a sole Mouse interface confirmed through actual configuration GETs. Chromium permits Mouse Feature reports; a stored DPI table is optional.'],
  'pulsar-vmouse-config':['pulsar-vmouse-session.ts','Unique FF05/0001 feature report 14 with 63 bytes; reply must identify mouse PID 9604.'],
  'ninjutso-sora-v2':['ninjutso-session.ts','Unique shared vendor collection with feature 5/31 bytes and feature 4/73 or 703 bytes; validate reply identity.'],
  'atk-eeprom-config':['eeprom16-session.ts','Unique FF02 or FF04 usage 2 input/output report 8 with 16 bytes; validate internal model identity, online receiver identity and checksum.'],
  'vgn-eeprom-config':['eeprom16-session.ts','Unique FF02 or FF04 usage 2 input/output report 8 with 16 bytes; validate internal model identity, online receiver identity and checksum.'],
  'endgame-op1-config':['endgame-session.ts','Unique top-level FF01/0002; feature A0 with 1040 bytes and A1 with 63 bytes; reject conflicting report IDs; stored DPI stages only, no inferred active stage. Only original3367:1964/1980 add canonical type0 mouse actions and type2 keyboard bindings on first five physical buttons: 94 explicit round-trip usages, modifier mask0..15, zero reserved word; preserve record+6 and full1024 bytes, retain a known primary, full stable preflight and twice independent readback. Exact two PIDs also allow known physical Left/Right Multiclick0..25/GX F1/F0 and Slamclick bit0 edits with full preservation; XM2 filter gate is observed body114===1, OP1 Slam flags only0/1/16/17. Same pair supports canonical Angle Snapping and Motion Jitter Filter; OP1 additionally Ripple Control. OP1 jitter accepts only flags0/1/16/17; XM2 masks bit4 across all current bytes. Other three PIDs expose no button, click, or these sensor controls.'],
  'keychron-m6-config':['keychron-session.ts','Unique FFC1/0001 collection; B3 output/B4 input each 63 bytes, B5 output 20..63 bytes, B6 input wired 1..63 or receiver 17..63 bytes; B5 sends the evidenced 20-byte payload; D029 receiver B5/03 must identify exactly one active 3434:D060 before and after each B4 status; full identity/settings snapshots bind writes.'],
  'gwolves-htx-config':['gwolves-session.ts','HTX Ultra wired 33E4:5618 only; unique FF02 input/output report 8 with 16-byte payload; checksummed EEPROM readback required; shared 3854 receiver excluded.'],
  'steelseries-rival3':['steelseries-session.ts','Rival 3 wired 1038:1824 only; sole childless FFC0/0001 collection with report 0 input/output 32 bytes and feature 514 bytes; firmware must be 51 00; firmware-proven GET14, complete DPI/DCPI preflight and independent readback.'],
  'keychron-nape-pro':['nape-session.ts','Nape Pro 3434:0440 or D026 receiver only; unique FF60/0061 report 0 input/output 32 bytes; receiver B2 must identify exactly one active 3434:0440; compare complete layer/orientation/DPI/polling snapshots and preserve the other transport polling exponent.'],
  'moddomouse-config':['moddomouse-native-session.ts','Original moddoHUB USB hints2FE3:0001/0002; unique00FF/1or2 Feature2/3/10/13 lengths11/23/128/15. ActualA001 mouse and optionalA002 receiver identity with complete repeated snapshots. Conservative1.x write policy: X/Y DPI, polling,LOD,angle,axis transforms. Full mapping/unknown-byte preservation; known mouse-action rows among five physical buttons use Feature13 full15B preserving edits; same-action no-op;93 explicitly qualified keyboard usages and all8 modifier bits, canonical row/last-primary guards, opaque rows preserved. Sleep Timeout0..255minutes(0off) gated to mouse1.x>=1.2.0, only configbyte10 patched. Expansion maps preserved. No firmware/pairing writes. Connection roles and hardware persistence unverified.'],
  'bequiet-info':['bequiet-info-session.ts','Direct Dark Perk Ergo/Sym373F:0003/0005; sole childlessFF00/1 Input0/Output0 64B, no Feature. Anonymous session0 DEVICE_INFO3/1, BATTERY9/1, DEVICE_INFO3/1 cycle. StrictCRC/header/request correlation and three fresh nonwrapping IDs; exact8B model/revision/MCU/1.34.0 identity twice with unknown padding preserved. Cached battery0..100 only, unknown levels and raw charging enum preserved without charging boolean. Alternate-mode echo rejected. No session lease, mode switch, settings reads or writes. Original embedded descriptor/native evidence; hardware unverified.'],
  'sony-inzone-info':['inzone-info-session.ts','Wired054C:0FAE only; original native FF00 and web Input0/Output0 payload64, unique top-level channel; collection usage is not invented. Double actualA0/00 identity reads validate USB tuple,three raw firmware fields,profile andSKU. No receiver,battery percent,settings or mode commands; source-derived gate without hardware descriptor capture.'],
  'wallhack-info':['wallhack-info-session.ts','M-0013879:1110, FF1C/0092 Report4 Input/Output63 source-derived gate. DirectA3/BC read-only actual identity, matrix8 and full57/40/53 firmware tuple; repeated complete images. No fastmode, settings writes or current-DPI/polling assumptions; connection unknown and no hardware evidence.'],
  'glorious-v2pro-info':['glorious-v2pro-session.ts','Eleven original CORE MouseV2Pro cable endpoints, unique FFFF/0000 unnumbered Feature64. Firmware and battery reads only, known battery replies cannot become firmware; no DPI/polling/configuration writes, receivers or bootloaders. Firmware reply opcode correlation remains unproven; hardware unverified.'],
  'glorious-eternal-config':['glorious-session.ts','Model O Eternal 3794:A000 only; unique FF01/0001 Feature4 519-byte and FF00/0001 Feature5 5-byte channels on one HIDDevice or interfaces returned together by a single physical-device chooser action; explicitly selected stored profiles 1–3, complete record preservation and independent readback; no active-profile query or grouping of restored devices by name/VID/PID.'],
};
export const LOCAL_ADAPTERS = ADAPTER_CANDIDATES.map(candidate => {
  const requirement = adapterRequirements[candidate.adapterId];
  if (!requirement) throw new Error(`Missing coverage descriptor scope: ${candidate.adapterId}`);
  return {adapterId:candidate.adapterId, vendorId:candidate.vendorId, productId:candidate.productId, connection:candidate.connection, mode:candidate.writeMode, sourcePath:`lib/protocols/${requirement[0]}`, requiredDescriptor:requirement[1]};
});

function strictKeys(value, keys, label) {
  if (!object(value) || Object.keys(value).some(key => !keys.includes(key)) || keys.some(key => !(key in value))) throw new Error(`Invalid ${label} fields`);
}

function reviewUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port && REVIEW_HOSTS.has(url.hostname) && !/\/(?:zh|zh-cn|zh-hans)(?:\/|$)/i.test(url.pathname);
  } catch { return false; }
}

export function validateReviews(document, rows, artifactBytes = new Map()) {
  strictKeys(document, ['schemaVersion', 'kind', 'reviews'], 'review document');
  if (document.schemaVersion !== 1 || document.kind !== 'driver-coverage-review' || !Array.isArray(document.reviews) || document.reviews.length > 10000) throw new Error('Invalid review document');
  const byId = new Map(rows.map(row => [row.id, row]));
  const ids = new Set();
  for (const review of document.reviews) {
    strictKeys(review, ['id', 'stage', 'outcome', 'source', 'models', 'observedAt', 'notes'], 'review');
    if (!/^[a-z0-9][a-z0-9-]{0,100}$/.test(review.id) || ids.has(review.id)) throw new Error('Invalid or duplicate review ID');
    ids.add(review.id);
    if (!['source-located', 'artifact-inspected', 'protocol-reviewed', 'blocked'].includes(review.stage)) throw new Error('Invalid review stage');
    if (!['candidate', 'requires-native-bridge', 'not-enough-evidence', 'source-unavailable'].includes(review.outcome)) throw new Error('Invalid review outcome');
    if (!Number.isFinite(Date.parse(review.observedAt))) throw new Error('Invalid review timestamp');
    textValue(review.notes, 2000);
    strictKeys(review.source, ['kind', 'url', 'language', 'sha256', 'localPath'], 'review source');
    if (!['official-web-driver', 'official-offline-driver', 'official-support', 'upstream-protocol'].includes(review.source.kind) || review.source.language !== 'en' || !reviewUrl(review.source.url)) throw new Error('Review source is outside the reviewed English source policy');
    const inspected = ['artifact-inspected', 'protocol-reviewed'].includes(review.stage);
    if (inspected) {
      const relative = review.source.localPath;
      if (typeof relative !== 'string' || !/^research\/artifacts\/[a-zA-Z0-9_./-]+$/.test(relative) || relative.split('/').some(part => part === '..') || !/^[a-f0-9]{64}$/.test(review.source.sha256)) throw new Error('Inspected review requires a local artifact and SHA256');
      const bytes = artifactBytes.get(relative);
      if (!bytes || sha256(bytes) !== review.source.sha256) throw new Error('Reviewed artifact is unavailable or its hash differs');
    } else if (review.source.sha256 !== null || review.source.localPath !== null) throw new Error('Uninspected review cannot claim downloaded bytes');
    if (!Array.isArray(review.models) || !review.models.length || review.models.length > 10000) throw new Error('Review requires explicit source rows');
    const modelIds = new Set();
    for (const model of review.models) {
      strictKeys(model, ['sourceRowId', 'brand', 'model', 'locator'], 'review model');
      const row = byId.get(model.sourceRowId);
      if (!row || row.brand !== model.brand || row.model !== model.model || modelIds.has(model.sourceRowId)) throw new Error('Review model must exactly identify one retained source row');
      modelIds.add(model.sourceRowId);
      textValue(model.locator, 500);
    }
  }
  return document.reviews;
}

function baseRow(record, index, source, kind) {
  textValue(record.brand); textValue(record.model);
  if (!STATUS.has(record.upstreamStatus)) throw new Error('Unknown upstream status');
  const identifiers = (record.identifiers ?? []).map(identifier => ({ vendorId:uint16(identifier.vendorId), productId:uint16(identifier.productId), usagePage:identifier.usagePage ?? record.usagePage ?? record.capabilities?.usagePage ?? null, usage:identifier.usage ?? record.usage ?? record.capabilities?.usage ?? null }));
  for (const usb of identifiers) { if (usb.usagePage !== null) uint16(usb.usagePage); if (usb.usage !== null) uint16(usb.usage); }
  const revision = source.commit ?? sha256(source.observedAt ?? source.fetchedAt ?? stableJson(source.records)).slice(0, 16);
  const id = `${source.id}:${revision}:row-${index + 1}`;
  const sourceUrl = record.sourceUrl ?? (kind === 'static' ? `${source.sourceUrl}#L${record.line}` : source.sourceUrl);
  if (!allowedEvidenceUrl(sourceUrl)) throw new Error('An OpenMouse source row has an unapproved source URL');
  return {
    id, source:{ sourceId:source.id, recordId:record.id ?? null, rowIndex:index + 1, kind, url:sourceUrl, commit:source.commit ?? null, observedAt:source.observedAt ?? source.fetchedAt ?? null },
    brand:record.brand, model:record.model, declaredConnection:record.declaredConnection ?? record.capabilities?.declaredConnection ?? null,
    connection:connectionOf(record), connectionLabel:record.model, wirelessCapability:record.capabilities?.wireless ?? null,
    identifiers, knownProductIds:[...(record.pids ?? [])].map(uint16), identityKind:record.identityKind ?? 'label-only',
    protocolIdentity:record.protocolIdentity ?? record.capabilities?.protocolIdentity ?? record.capabilities?.cidMid ?? record.capabilities?.deviceId ?? null,
    upstreamStatus:record.upstreamStatus, upstreamClaimsSupport:['Supported', 'supported', 'verified'].includes(record.upstreamStatus),
    displayedVotes:kind === 'live' ? record.displayedVotes : null, protocolClues:record.protocol && record.protocol !== 'not-declared' ? [record.protocol] : [],
    inMouseScope:!(/keyboard/i.test(record.identityKind ?? '') || record.capabilities?.deviceType === 'keyboard'),
    relatedSourceRows:[], vendorSources:[], brandSourceLeads:[], localAdapterCandidates:[], reviewIds:[], reviewedSources:[], identityReview:[], investigationStage:'catalog-triaged',
    hardwareVerified:false, runtimeEnabledByCoverage:false, missingEvidence:[], nextAction:'',
  };
}

function vendorReference(record, relationship) {
  return { recordId:record.id, brand:record.brand, model:record.model, relationship, url:record.sourceUrl, panelUrl:allowedEvidenceUrl(record.source?.panelUrl) ? record.source.panelUrl : null, artifactSha256:record.source?.artifactSha256 ?? null, declaredConnection:record.declaredConnection ?? null, identifiers:(record.identifiers ?? []).map(({vendorId, productId}) => ({vendorId, productId})), verification:'historical-vendor-declaration-not-model-verification' };
}

export function buildCoverage({ live, supported, catalog, vendor, inputs = [], reviewDocument = null, artifactBytes = new Map() }) {
  if ([live, supported, catalog, vendor].some(input => input.schemaVersion !== 1) || !Array.isArray(live.rows) || ![supported, catalog, vendor].every(input => Array.isArray(input.records))) throw new Error('Unsupported coverage inputs');
  const sources = [{...live, id:'openmouse-live-observation', kind:'live', records:live.rows}, {...supported, kind:'static'}, {...catalog, kind:'protocol-catalog'}];
  const rows = sources.flatMap(source => source.records.map((record, index) => baseRow(record, index, source, source.kind)));
  const labels = new Map();
  const usbRows = new Map();
  for (const row of rows) {
    if (/(?:firefox|browser please|add.*support|please.*support)/i.test(`${row.brand} ${row.model}`)) row.identityReview.push('possible-feature-request-needs-manual-classification');
    if (['glodious', 'razor'].includes(normalizeName(row.brand))) row.identityReview.push('unconfirmed-brand-spelling-do-not-autocorrect');
    const key = MODEL_KEY(row); labels.set(key, [...(labels.get(key) ?? []), row]);
    for (const usb of row.identifiers) { const key = usbKey(usb); usbRows.set(key, [...(usbRows.get(key) ?? []), row]); }
  }
  const permittedVendor = vendor.records.filter(record => allowedEvidenceUrl(record.sourceUrl));
  for (const row of rows) {
    const peers = labels.get(MODEL_KEY(row)).filter(peer => peer.id !== row.id);
    row.relatedSourceRows = peers.map(peer => ({ id:peer.id, relationship:'equal-label-only', connection:peer.connection, identityKind:peer.identityKind }));
    row.vendorSources = permittedVendor.filter(record => MODEL_KEY(record) === MODEL_KEY(row)).map(record => vendorReference(record, 'equal-label-only'));
    row.brandSourceLeads = unique(permittedVendor.filter(record => normalizeName(record.brand) === normalizeName(row.brand)).map(record => ({ url:record.source?.panelUrl && allowedEvidenceUrl(record.source.panelUrl) ? record.source.panelUrl : record.sourceUrl, scope:'brand-only-not-model-checked', kind:'official-web-driver' })));
    for (const usb of row.identifiers) {
      const candidate = LOCAL_ADAPTERS.find(adapter => adapter.vendorId === usb.vendorId && adapter.productId === usb.productId);
      if (candidate) row.localAdapterCandidates.push({...candidate, basis:'exact-source-row-vid-pid', descriptorValidated:false, firmwareValidated:false, modelIdentityValidated:false});
      const shared = usbRows.get(usbKey(usb)).filter(peer => MODEL_KEY(peer) !== MODEL_KEY(row));
      if (shared.length) row.missingEvidence.push('shared-usb-identity-needs-model-disambiguation');
    }
    if (!row.inMouseScope) {
      row.investigationStage = 'non-mouse-source-row-retained'; row.nextAction = 'Classify separately; this source row is preserved in total coverage.';
      continue;
    }
    if (!row.identifiers.length) row.missingEvidence.push('exact-vid-pid-not-established');
    if (row.identityReview.length) row.missingEvidence.push('form-entry-identity-needs-manual-review');
    if (row.connection === 'unknown') row.missingEvidence.push('connection-not-established');
    row.missingEvidence.push('descriptor-and-report-layout-not-hardware-verified', 'firmware-variant-not-hardware-verified', 'independent-readback-not-hardware-verified', 'pairing-protocol-not-implemented');
    if (!row.localAdapterCandidates.length) row.missingEvidence.push('local-exact-adapter-not-listed');
    if (!row.vendorSources.length) row.missingEvidence.push('official-model-driver-not-established');
    row.missingEvidence.push('per-model-download-and-inspection-not-recorded');
    row.missingEvidence = unique(row.missingEvidence);
    row.nextAction = row.localAdapterCandidates.length ? 'Obtain a consented descriptor; compare the exact report layout, then test the reviewed adapter read-only on this firmware.' : ['Needs Bridge', 'bridge'].includes(row.upstreamStatus) ? 'Check the model-specific native driver and OS HID restrictions; establish whether a local bridge is needed.' : row.identifiers.length ? 'Inspect the cited protocol and exact official driver; establish descriptor, packet framing and read-only replies before implementing.' : 'Find the exact official model page and driver; establish VID/PID, connection, firmware revision and HID collection before adaptation.';
    row.suggestedSearch = `${row.brand} ${row.model} official mouse driver download web configurator`;
  }
  const reviews = reviewDocument ? validateReviews(reviewDocument, rows, artifactBytes) : [];
  const stageOrder = ['catalog-triaged', 'blocked', 'source-located', 'artifact-inspected', 'protocol-reviewed'];
  for (const review of reviews) for (const model of review.models) {
    const row = rows.find(row => row.id === model.sourceRowId);
    row.reviewIds.push(review.id);
    row.reviewedSources.push({reviewId:review.id, stage:review.stage, kind:review.source.kind, url:review.source.url, sha256:review.source.sha256, locator:model.locator, outcome:review.outcome});
    if (row.inMouseScope && stageOrder.indexOf(review.stage) > stageOrder.indexOf(row.investigationStage)) row.investigationStage = review.stage;
    if (['artifact-inspected', 'protocol-reviewed'].includes(review.stage)) row.missingEvidence = row.missingEvidence.filter(value => value !== 'per-model-download-and-inspection-not-recorded');
    if (row.inMouseScope && !row.localAdapterCandidates.length) row.nextAction = row.identifiers.length ? 'Continue the scoped source review; resolve remaining packet semantics, obtain a consented descriptor and implement independent read-only queries.' : 'Use the scoped source review to establish this row’s VID/PID, connection, firmware and HID collection before adaptation.';
  }
  const brands = [...new Set(rows.map(row => normalizeName(row.brand)))].sort();
  const counts = {
    sourceRows:rows.length, mappedSourceRows:rows.length, omittedSourceRows:0, sources:Object.fromEntries(sources.map(source => [source.id, source.records.length])),
    distinctExactNormalizedLabels:labels.size, normalizedBrands:brands.length, nonMouseSourceRows:rows.filter(row => !row.inMouseScope).length,
    upstreamSupportClaimRows:rows.filter(row => row.upstreamClaimsSupport).length,
    localExactUsbCandidateRows:rows.filter(row => row.localAdapterCandidates.length).length,
    localAdapterUsbIdentities:LOCAL_ADAPTERS.length, rowsWithExactLabelVendorReferences:rows.filter(row => row.vendorSources.length).length,
    rowsWithBrandOnlySourceLeads:rows.filter(row => row.brandSourceLeads.length).length,
    excludedVendorPolicyRows:vendor.records.length - permittedVendor.length,
    reviewEntries:reviews.length, reviewedSourceRows:rows.filter(row => row.reviewIds.length).length,
    inspectedArtifactSourceRows:rows.filter(row => ['artifact-inspected', 'protocol-reviewed'].includes(row.investigationStage)).length,
    protocolReviewedSourceRows:rows.filter(row => row.investigationStage === 'protocol-reviewed').length,
    manualIdentityReviewRows:rows.filter(row => row.identityReview.length).length,
    unresolvedMouseSourceRows:rows.filter(row => row.inMouseScope && !row.hardwareVerified).length,
    hardwareVerifiedSourceRows:0, directlyUsableGuarantees:0,
  };
  const byBrand = brands.map(brand => {
    const group = rows.filter(row => normalizeName(row.brand) === brand);
    return {brand, sourceRows:group.length, exactLabels:new Set(group.map(MODEL_KEY)).size, upstreamSupportClaimRows:group.filter(row => row.upstreamClaimsSupport).length, localExactUsbCandidateRows:group.filter(row => row.localAdapterCandidates.length).length, reviewedSourceRows:group.filter(row => row.reviewIds.length).length, unresolvedMouseSourceRows:group.filter(row => row.inMouseScope).length};
  });
  return { schemaVersion:1, policyVersion:COVERAGE_VERSION, scope:'All retained OpenMouse source rows, including duplicates, spelling variants, connection variants and non-mouse exceptions. Catalog triage is not per-model driver download or hardware verification.', knownGaps:['This ledger uses the protocol catalog commit recorded in its inputs and row provenance. Catalog refresh and review-pointer migration do not establish per-model hardware support; shared transport and protocol reply identities remain distinct. The historical 340-row snapshot is preserved separately under research/protocol-extraction/openmouse/locked-catalog.'], safety:{hardwareWrites:false, pairingCommands:false, runtimePromotion:false, downloadedCodeExecution:false}, inputDigest:sha256(stableJson(inputs)), inputs, counts, byBrand, localAdapterManifest:LOCAL_ADAPTERS, reviews, rows };
}

const cell = value => String(value ?? '').replace(/\|/g, '\\|').replace(/[\r\n]/g, ' ').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export function coverageMarkdown(report) {
  const out = ['# Driver coverage ledger', '', 'Every retained OpenMouse snapshot row is included. Rows from different snapshots overlap and must not be added together as a unique model count.', '', `Source rows: **${report.counts.sourceRows}**. Mapped: **${report.counts.mappedSourceRows}**. Omitted: **${report.counts.omittedSourceRows}**. Exact normalized labels: **${report.counts.distinctExactNormalizedLabels}**.`, '', `Rows with local exact VID/PID candidates: **${report.counts.localExactUsbCandidateRows}**. Explicit source review entries: **${report.counts.reviewEntries}**, covering **${report.counts.reviewedSourceRows}** source rows. Rows with imported inspected artifact bytes: **${report.counts.inspectedArtifactSourceRows}**. Unresolved mouse rows: **${report.counts.unresolvedMouseSourceRows}**. Hardware-verified rows: **0**.`, '', '未逐型号下载核验。This is complete snapshot catalog coverage; inspection evidence is counted separately. Upstream supported status, an equal label, a brand download page, and a matching VID/PID do not establish a working Driverless adapter. No native pairing support is claimed.', '', ...report.knownGaps.map(gap => `Known coverage gap: ${gap}`), '', 'The JSON ledger includes exact source pointers, USB declarations, connection distinctions, unresolved evidence, official source leads, review IDs and next actions for each row. The default sidecar records actual source research with explicit model and variant scope. Its notes retain download hashes and static-analysis limits; source-located entries do not claim original vendor bytes are included or hardware is verified.', '', '## Brands', '', '| Brand | Source rows | Exact labels | Upstream support claims | Local USB candidate rows | Reviewed | Unresolved mouse rows |', '| --- | ---: | ---: | ---: | ---: | ---: | ---: |'];
  for (const b of report.byBrand) out.push(`| ${cell(b.brand)} | ${b.sourceRows} | ${b.exactLabels} | ${b.upstreamSupportClaimRows} | ${b.localExactUsbCandidateRows} | ${b.reviewedSourceRows} | ${b.unresolvedMouseSourceRows} |`);
  out.push('', '## Every source row', '', '| Source row | Brand | Model as listed | Connection declaration | Upstream status | Local exact USB candidate | Official source relation | Inspection stage | Next action |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const row of report.rows) {
    const adapter = row.localAdapterCandidates.map(candidate => `${usbKey(candidate)} ${candidate.adapterId} (${candidate.mode}; descriptor pending)`).join('; ') || 'None';
    const official = row.reviewedSources.length ? `[Scoped source review](${row.reviewedSources[0].url})` : row.vendorSources.length ? `${row.vendorSources.length} equal-label vendor declarations` : row.brandSourceLeads.length ? `${row.brandSourceLeads.length} brand leads only` : 'Unresolved';
    out.push(`| [${cell(row.id)}](${row.source.url}) | ${cell(row.brand)} | ${cell(row.model)} | ${cell(row.declaredConnection ?? row.connection)} | ${cell(row.upstreamStatus)} | ${cell(adapter)} | ${official} | ${row.investigationStage} | ${cell(row.nextAction)} |`);
  }
  return out.join('\n') + '\n';
}

async function main(args) {
  let check = false; let reviewPath = DEFAULT_REVIEW_PATH; let outDir = 'research/generated';
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--check') check = true;
    else if (args[i] === '--reviews' && args[i + 1]) reviewPath = args[++i];
    else if (args[i] === '--out' && args[i + 1]) outDir = args[++i];
    else throw new Error(`Unknown argument: ${args[i]}`);
  }
  const buffers = await Promise.all(INPUT_PATHS.map(file => readFile(file)));
  const [live, supported, catalog, vendor] = buffers.map(buffer => JSON.parse(buffer));
  const inputs = [...INPUT_PATHS.map((file, index) => ({path:file, sha256:sha256(buffers[index])})), ...ADAPTER_INPUTS];
  let reviewDocument = null; const artifactBytes = new Map();
  if (reviewPath) {
    const bytes = await readFile(reviewPath); reviewDocument = JSON.parse(bytes); inputs.push({path:reviewPath, sha256:sha256(bytes)});
    for (const review of reviewDocument.reviews ?? []) if (review.source?.localPath) {
      const file = review.source.localPath;
      if (!/^research\/artifacts\/[a-zA-Z0-9_./-]+$/.test(file) || file.split('/').some(part => part === '..')) throw new Error('Invalid review artifact path');
      artifactBytes.set(file, await readFile(file));
    }
  }
  const report = buildCoverage({live, supported, catalog, vendor, inputs, reviewDocument, artifactBytes});
  const files = {'driver-coverage.json':stableJson(report), 'DRIVER-COVERAGE.md':coverageMarkdown(report)};
  if (!check) await mkdir(outDir, {recursive:true});
  for (const [filename, contents] of Object.entries(files)) {
    const target = path.join(outDir, filename);
    if (check) { if (await readFile(target, 'utf8') !== contents) throw new Error(`Coverage output is stale: ${target}`); }
    else await writeFile(target, contents);
  }
  console.log(JSON.stringify({check, ...report.counts}));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
