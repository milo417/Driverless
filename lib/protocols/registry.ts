import type { HidDevice } from '../hid';
import { createMouseSession as createHidppSession, type MouseSession, type MouseSessionOptions, type RuntimeAdapterMatch } from './runtime';
import { matchRuntimeAdapter as matchHidppAdapter } from './hidpp-match';
import { createCompxSession } from './compx-session';
import { matchCompxAdapter } from './compx-match';
import { createFinalmouseSession } from './finalmouse-session';
import { matchFinalmouseAdapter } from './finalmouse-match';
import { createRazerSession } from './razer-session';
import { matchRazerAdapter } from './razer-match';
import { createPulsarVSession } from './pulsar-vmouse-session';
import { matchPulsarVAdapter } from './pulsar-vmouse-match';
import { createKooneSession } from './koone-session';
import { matchKooneAdapter } from './koone-match';
import { createNinjutsoSession } from './ninjutso-session';
import { matchNinjutsoAdapter } from './ninjutso-match';
import { createEeprom16Session } from './eeprom16-session';
import { matchEeprom16Adapter } from './eeprom16-match';
import { createEndgameSession } from './endgame-session';
import { matchEndgameAdapter } from './endgame-match';
import { createEndgameProfileSession } from './endgame-profile-session';
import { matchEndgameProfileAdapter } from './endgame-profile-match';
import { createKeychronSession } from './keychron-session';
import { matchKeychronAdapter } from './keychron-match';
import { createGwolvesSession } from './gwolves-session';
import { matchGwolvesAdapter } from './gwolves-match';
import { createSteelSeriesSession } from './steelseries-session';
import { matchSteelSeriesAdapter } from './steelseries-match';
import { createSteelSeriesAerox3Session } from './steelseries-aerox-session';
import { matchSteelSeriesAerox3Adapter } from './steelseries-aerox-match';
import { createSteelSeriesPrimeMiniSession } from './steelseries-prime-mini-session';
import { matchSteelSeriesPrimeMiniAdapter } from './steelseries-prime-mini-match';
import { createSteelSeriesRival5Session } from './steelseries-rival5-session';
import { matchSteelSeriesRival5Adapter } from './steelseries-rival5-match';
import { createSteelSeriesRival5Destiny2Session } from './steelseries-rival5-destiny2-session';
import { matchSteelSeriesRival5Destiny2Adapter } from './steelseries-rival5-destiny2-match';
import { createSteelSeriesRival3Gen2Session } from './steelseries-rival3-gen2-session';
import { matchSteelSeriesRival3Gen2Adapter } from './steelseries-rival3-gen2-match';
import { createSteelSeriesPrimeWiredSession } from './steelseries-prime-wired-session';
import { matchSteelSeriesPrimeWiredAdapter } from './steelseries-prime-wired-match';
import { createSteelSeriesPrimePlusSession } from './steelseries-prime-plus-session';
import { matchSteelSeriesPrimePlusAdapter } from './steelseries-prime-plus-match';
import { createSteelSeriesRival310Session } from './steelseries-rival310-session';
import { matchSteelSeriesRival310Adapter } from './steelseries-rival310-match';
import { createSteelSeriesSensei310Session } from './steelseries-sensei310-session';
import { matchSteelSeriesSensei310Adapter } from './steelseries-sensei310-match';
import { createSteelSeriesSenseiTenSession } from './steelseries-sensei-ten-session';
import { matchSteelSeriesSenseiTenAdapter } from './steelseries-sensei-ten-match';
import { createSteelSeriesAerox5Session } from './steelseries-aerox5-session';
import { matchSteelSeriesAerox5Adapter } from './steelseries-aerox5-match';
import { createSteelSeriesRival600Session } from './steelseries-rival600-session';
import { matchSteelSeriesRival600Adapter } from './steelseries-rival600-match';
import { createSteelSeriesPrimeWirelessSession } from './steelseries-prime-wireless-session';
import { matchSteelSeriesPrimeWirelessAdapter } from './steelseries-prime-wireless-match';
import { createSteelSeriesAerox9WirelessSession } from './steelseries-aerox9-wireless-session';
import { matchSteelSeriesAerox9WirelessAdapter } from './steelseries-aerox9-wireless-match';
import { createSteelSeriesAerox9WirelessWeSession } from './steelseries-aerox9-wireless-we-session';
import { matchSteelSeriesAerox9WirelessWeAdapter } from './steelseries-aerox9-wireless-we-match';
import { createSteelSeriesAerox5WirelessSession } from './steelseries-aerox5-wireless-session';
import { matchSteelSeriesAerox5WirelessAdapter } from './steelseries-aerox5-wireless-match';
import { createSteelSeriesAerox5WirelessDiablo4Session } from './steelseries-aerox5-wireless-diablo4-session';
import { matchSteelSeriesAerox5WirelessDiablo4Adapter } from './steelseries-aerox5-wireless-diablo4-match';
import { createSteelSeriesAerox5WirelessDestiny2Session } from './steelseries-aerox5-wireless-destiny2-session';
import { matchSteelSeriesAerox5WirelessDestiny2Adapter } from './steelseries-aerox5-wireless-destiny2-match';
import { createSteelSeriesAerox3WirelessSession } from './steelseries-aerox3-wireless-session';
import { matchSteelSeriesAerox3WirelessAdapter } from './steelseries-aerox3-wireless-match';
import { createSteelSeriesAerox3WirelessDleSession } from './steelseries-aerox3-wireless-dle-session';
import { matchSteelSeriesAerox3WirelessDleAdapter } from './steelseries-aerox3-wireless-dle-match';
import { createSteelSeriesPrimeMiniWirelessSession } from './steelseries-prime-mini-wireless-session';
import { matchSteelSeriesPrimeMiniWirelessAdapter } from './steelseries-prime-mini-wireless-match';
import { createSteelSeriesAerox3WirelessGen2Session } from './steelseries-aerox3-wireless-gen2-session';
import { matchSteelSeriesAerox3WirelessGen2Adapter } from './steelseries-aerox3-wireless-gen2-match';
import { createNapeSession } from './nape-session';
import { matchNapeAdapter } from './nape-match';
import { createGloriousSession } from './glorious-session';
import { matchGloriousAdapter, groupGloriousChooserSelection } from './glorious-match';
import { createGloriousV2ProInfoSession } from './glorious-v2pro-session';
import { matchGloriousV2ProInfo } from './glorious-v2pro-match';
import { createWallhackInfoSession } from './wallhack-info-session';
import { matchWallhackInfoAdapter } from './wallhack-info-match';
import { createModdoNativeSession } from './moddomouse-native-session';
import { matchModdoNativeAdapter } from './moddomouse-native-match';
import { createInzoneInfoSession } from './inzone-info-session';
import { matchInzoneInfoAdapter } from './inzone-info-match';
import { createBequietInfoSession } from './bequiet-info-session';
import { matchBequietInfoAdapter } from './bequiet-info-match';
import { createDellMs3220InfoSession } from './dell-ms3220-info-session';
import { matchDellMs3220InfoAdapter } from './dell-ms3220-info-match';
import { createHtmSession } from './gwolves-htm-session';
import { groupHtmChooserSelection, matchHtmAdapter } from './gwolves-htm-match';
import { createZaunkoenigSession } from './zaunkoenig-session';
import { matchZaunkoenigAdapter } from './zaunkoenig-match';
import { createKsnakeSession } from './ksnake-session';
import { matchKsnakeAdapter } from './ksnake-match';
import { createCorsairSession } from './corsair-session';
import { matchCorsairAdapter } from './corsair-match';
import { createMchoseSession } from './mchose-session';
import { matchMchoseAdapter } from './mchose-match';
import { createPulsarCSession } from './pulsar-cmouse-session';
import { matchPulsarCAdapter } from './pulsar-cmouse-match';
import { createRapooSession } from './rapoo-session';
import { matchRapooAdapter } from './rapoo-match';
import { createAsusSession } from './asus-session';
import { matchAsusAdapter } from './asus-match';
import { createRoccatSession } from './roccat-session';
import { matchRoccatAdapter } from './roccat-match';
import { createValkyrieSession } from './valkyrie-session';
import { matchValkyrieAdapter } from './valkyrie-match';
import { createScyroxSession } from './scyrox-session';
import { matchScyroxAdapter } from './scyrox-match';
import { createDarmosharkSession } from './darmoshark-session';
import { matchDarmosharkAdapter } from './darmoshark-match';
import { createIncottSession } from './incott-session';
import { matchIncottAdapter } from './incott-match';
import { createPwnageSession } from './pwnage-session';
import { matchPwnageAdapter } from './pwnage-match';
import { createAulaSession } from './aula-session';
import { matchAulaAdapter } from './aula-match';

/** One driver serves all of its reviewed USB/model variants. Controls use the
 * common MouseSession contract; model differences belong inside that driver.
 * Matchers inspect IDs and descriptors only, never open a device or send I/O.
 */
export interface MouseDriverComponent {
  id:string;
  adapterIds:readonly string[];
  match:(device:HidDevice)=>RuntimeAdapterMatch | null;
  create:(device:HidDevice, options:MouseSessionOptions)=>MouseSession;
}
const driver = (id:string, adapterIds:string[], match:MouseDriverComponent['match'], create:MouseDriverComponent['create']):MouseDriverComponent =>
  Object.freeze({id, adapterIds:Object.freeze(adapterIds), match, create});

export const MOUSE_DRIVERS:readonly MouseDriverComponent[] = Object.freeze([
  driver('valkyrie', ['valkyrie-m5-config'], matchValkyrieAdapter, createValkyrieSession),
  driver('scyrox', ['scyrox-config'], matchScyroxAdapter, createScyroxSession),
  driver('darmoshark', ['darmoshark-config'], matchDarmosharkAdapter, createDarmosharkSession),
  driver('incott', ['incott-gseries-config'], matchIncottAdapter, createIncottSession),
  driver('pwnage', ['pwnage-stormbreaker-v2'], matchPwnageAdapter, createPwnageSession),
  driver('aula', ['aula-native-eeprom'], matchAulaAdapter, createAulaSession),
  // KO-ONE has a narrower firmware-specific implementation of the CompX path.
  driver('koone', ['koone-wired-config', 'koone-receiver-config'], matchKooneAdapter, createKooneSession),
  driver('hidpp', ['logitech-hidpp20-wired', 'logitech-hidpp20-discovered', 'logitech-hidpp20-receiver'], matchHidppAdapter, createHidppSession),
  driver('compx', ['compx-page-config', 'compx-page-readonly'], matchCompxAdapter, createCompxSession),
  driver('finalmouse', ['finalmouse-xpanel-config'], matchFinalmouseAdapter, createFinalmouseSession),
  driver('razer', ['razer-viper-v4-config', 'razer-mouse-config'], matchRazerAdapter, createRazerSession),
  driver('pulsar', ['pulsar-vmouse-config'], matchPulsarVAdapter, createPulsarVSession),
  driver('pulsar-cmouse', ['pulsar-cmouse-config'], matchPulsarCAdapter, createPulsarCSession),
  driver('mchose', ['mchose-mhub-config'], matchMchoseAdapter, createMchoseSession),
  driver('corsair', ['corsair-nxp-config'], matchCorsairAdapter, createCorsairSession),
  driver('rapoo', ['rapoo-vt-config'], matchRapooAdapter, createRapooSession),
  driver('asus', ['asus-wired-config'], matchAsusAdapter, createAsusSession),
  driver('roccat', ['roccat-kone-emp-config'], matchRoccatAdapter, createRoccatSession),
  driver('ninjutso', ['ninjutso-sora-v2'], matchNinjutsoAdapter, createNinjutsoSession),
  driver('eeprom16', ['atk-eeprom-config', 'vgn-eeprom-config'], matchEeprom16Adapter, createEeprom16Session),
  driver('endgame', ['endgame-op1-config'], matchEndgameAdapter, createEndgameSession),
  driver('endgame-profile', ['endgame-profile-config'], matchEndgameProfileAdapter, createEndgameProfileSession),
  driver('keychron-m6', ['keychron-m6-config'], matchKeychronAdapter, createKeychronSession),
  driver('gwolves', ['gwolves-htx-config'], matchGwolvesAdapter, createGwolvesSession),
  driver('gwolves-htm', ['gwolves-htm-readback'], matchHtmAdapter, createHtmSession),
  driver('steelseries', ['steelseries-rival3'], matchSteelSeriesAdapter, createSteelSeriesSession),
  driver('steelseries-aerox3', ['steelseries-aerox3'], matchSteelSeriesAerox3Adapter, createSteelSeriesAerox3Session),
  driver('steelseries-prime-mini', ['steelseries-prime-mini'], matchSteelSeriesPrimeMiniAdapter, createSteelSeriesPrimeMiniSession),
  driver('steelseries-rival5', ['steelseries-rival5'], matchSteelSeriesRival5Adapter, createSteelSeriesRival5Session),
  driver('steelseries-rival5-destiny2', ['steelseries-rival5-destiny2'], matchSteelSeriesRival5Destiny2Adapter, createSteelSeriesRival5Destiny2Session),
  driver('steelseries-rival3-gen2', ['steelseries-rival3-gen2'], matchSteelSeriesRival3Gen2Adapter, createSteelSeriesRival3Gen2Session),
  driver('steelseries-prime-wired', ['steelseries-prime-wired'], matchSteelSeriesPrimeWiredAdapter, createSteelSeriesPrimeWiredSession),
  driver('steelseries-prime-plus', ['steelseries-prime-plus'], matchSteelSeriesPrimePlusAdapter, createSteelSeriesPrimePlusSession),
  driver('steelseries-rival310', ['steelseries-rival310'], matchSteelSeriesRival310Adapter, createSteelSeriesRival310Session),
  driver('steelseries-sensei310', ['steelseries-sensei310'], matchSteelSeriesSensei310Adapter, createSteelSeriesSensei310Session),
  driver('steelseries-sensei-ten', ['steelseries-sensei-ten'], matchSteelSeriesSenseiTenAdapter, createSteelSeriesSenseiTenSession),
  driver('steelseries-aerox5', ['steelseries-aerox5'], matchSteelSeriesAerox5Adapter, createSteelSeriesAerox5Session),
  driver('steelseries-rival600', ['steelseries-rival600'], matchSteelSeriesRival600Adapter, createSteelSeriesRival600Session),
  driver('steelseries-prime-wireless', ['steelseries-prime-wireless'], matchSteelSeriesPrimeWirelessAdapter, createSteelSeriesPrimeWirelessSession),
  driver('steelseries-aerox9-wireless', ['steelseries-aerox9-wireless'], matchSteelSeriesAerox9WirelessAdapter, createSteelSeriesAerox9WirelessSession),
  driver('steelseries-aerox9-wireless-we', ['steelseries-aerox9-wireless-we'], matchSteelSeriesAerox9WirelessWeAdapter, createSteelSeriesAerox9WirelessWeSession),
  driver('steelseries-aerox5-wireless', ['steelseries-aerox5-wireless'], matchSteelSeriesAerox5WirelessAdapter, createSteelSeriesAerox5WirelessSession),
  driver('steelseries-aerox5-wireless-diablo4', ['steelseries-aerox5-wireless-diablo4'], matchSteelSeriesAerox5WirelessDiablo4Adapter, createSteelSeriesAerox5WirelessDiablo4Session),
  driver('steelseries-aerox5-wireless-destiny2', ['steelseries-aerox5-wireless-destiny2'], matchSteelSeriesAerox5WirelessDestiny2Adapter, createSteelSeriesAerox5WirelessDestiny2Session),
  driver('steelseries-aerox3-wireless', ['steelseries-aerox3-wireless'], matchSteelSeriesAerox3WirelessAdapter, createSteelSeriesAerox3WirelessSession),
  driver('steelseries-aerox3-wireless-dle', ['steelseries-aerox3-wireless-dle'], matchSteelSeriesAerox3WirelessDleAdapter, createSteelSeriesAerox3WirelessDleSession),
  driver('steelseries-prime-mini-wireless', ['steelseries-prime-mini-wireless'], matchSteelSeriesPrimeMiniWirelessAdapter, createSteelSeriesPrimeMiniWirelessSession),
  driver('steelseries-aerox3-wireless-gen2', ['steelseries-aerox3-wireless-gen2'], matchSteelSeriesAerox3WirelessGen2Adapter, createSteelSeriesAerox3WirelessGen2Session),
  driver('keychron-nape', ['keychron-nape-pro'], matchNapeAdapter, createNapeSession),
  driver('glorious', ['glorious-eternal-config'], matchGloriousAdapter, createGloriousSession),
  driver('glorious-v2pro-info', ['glorious-v2pro-info'], matchGloriousV2ProInfo, createGloriousV2ProInfoSession),
  driver('wallhack-info', ['wallhack-info'], matchWallhackInfoAdapter, createWallhackInfoSession),
  driver('moddomouse-config', ['moddomouse-config'], matchModdoNativeAdapter, createModdoNativeSession),
  driver('sony-inzone-info', ['sony-inzone-info'], matchInzoneInfoAdapter, createInzoneInfoSession),
  driver('bequiet-info', ['bequiet-info'], matchBequietInfoAdapter, createBequietInfoSession),
  driver('dell-ms3220-info', ['dell-ms3220-info'], matchDellMs3220InfoAdapter, createDellMs3220InfoSession),
  driver('ksnake', ['ksnake-x11-config'], matchKsnakeAdapter, createKsnakeSession),
  driver('zaunkoenig', ['zaunkoenig-m2k-m3k-config'], matchZaunkoenigAdapter, createZaunkoenigSession),
]);

/** Apply only to one requestDevice() result, never the restored getDevices() list. */
export function prepareMouseChooserSelection(devices:readonly HidDevice[]):HidDevice[] {
  const grouped=groupGloriousChooserSelection(devices)??groupHtmChooserSelection(devices);
  return grouped ? [grouped,...devices] : [...devices];
}

export function resolveMouseDriver(device:HidDevice):{driver:MouseDriverComponent; match:RuntimeAdapterMatch} | null {
  if (!device || ![device.vendorId, device.productId].every(id => Number.isInteger(id) && id >= 0 && id <= 0xffff)) return null;
  for (const driver of MOUSE_DRIVERS) {
    const match = driver.match(device);
    if (match) return {driver, match};
  }
  return null;
}

export function matchRuntimeAdapter(device:HidDevice):RuntimeAdapterMatch | null {
  return resolveMouseDriver(device)?.match ?? null;
}

export function createMouseSession(device:HidDevice, options:MouseSessionOptions = {}):MouseSession {
  const resolved = resolveMouseDriver(device);
  if (!resolved) throw new Error('设备未匹配经过范围限制的适配器，仅允许提交描述信息。');
  return resolved.driver.create(device, options);
}
