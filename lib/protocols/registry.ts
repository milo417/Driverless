import { getHid, type HidDevice } from '../hid';
import {
  createMouseSession as createHidppSession,
  matchRuntimeAdapter as matchHidppAdapter,
  type MouseSession,
  type MouseSessionOptions,
  type RuntimeAdapterMatch
} from './runtime';
import { createCompxSession, matchCompxAdapter } from './compx-session';
import { createFinalmouseSession, matchFinalmouseAdapter } from './finalmouse-session';
import { createRazerSession, matchRazerAdapter } from './razer-session';
import { createPulsarVSession, matchPulsarVAdapter } from './pulsar-vmouse-session';
import { createKooneSession, matchKooneAdapter } from './koone-session';
import { createNinjutsoSession, matchNinjutsoAdapter } from './ninjutso-session';
import { createEeprom16Session, matchEeprom16Adapter } from './eeprom16-session';
import { createEndgameSession, matchEndgameAdapter } from './endgame-session';
import { createEndgameProfileSession, matchEndgameProfileAdapter } from './endgame-profile-session';
import { createKeychronSession, matchKeychronAdapter } from './keychron-session';
import { createGwolvesSession, matchGwolvesAdapter } from './gwolves-session';
import { createSteelSeriesSession, matchSteelSeriesAdapter } from './steelseries-session';
import { createSteelSeriesAerox3Session, matchSteelSeriesAerox3Adapter } from './steelseries-aerox-session';
import { createNapeSession, matchNapeAdapter } from './nape-session';
import {
  createGloriousSession,
  matchGloriousAdapter,
  groupGloriousChooserSelection
} from './glorious-session';
import { createHtmSession, groupHtmChooserSelection, matchHtmAdapter } from './gwolves-htm-session';
import { createZaunkoenigSession, matchZaunkoenigAdapter } from './zaunkoenig-session';
import { createKsnakeSession, matchKsnakeAdapter } from './ksnake-session';
import { createCorsairSession, matchCorsairAdapter } from './corsair-session';
import { createMchoseSession, matchMchoseAdapter } from './mchose-session';
import { createPulsarCSession, matchPulsarCAdapter } from './pulsar-cmouse-session';
import { createRapooSession, matchRapooAdapter } from './rapoo-session';
import { createAsusSession, matchAsusAdapter } from './asus-session';
import { createRoccatSession, matchRoccatAdapter } from './roccat-session';
import { createValkyrieSession, matchValkyrieAdapter } from './valkyrie-session';
import { createScyroxSession, matchScyroxAdapter } from './scyrox-session';
import { createDarmosharkSession, matchDarmosharkAdapter } from './darmoshark-session';
import { createIncottSession, matchIncottAdapter } from './incott-session';
import { createPwnageSession, matchPwnageAdapter } from './pwnage-session';
import { createAulaSession, matchAulaAdapter } from './aula-session';

/** One driver serves all of its reviewed USB/model variants. Controls use the
 * common MouseSession contract; model differences belong inside that driver.
 * Matchers inspect IDs and descriptors only, never open a device or send I/O.
 */
export interface MouseDriverComponent {
  id: string;
  adapterIds: readonly string[];
  match: (device: HidDevice) => RuntimeAdapterMatch | null;
  create: (device: HidDevice, options: MouseSessionOptions) => MouseSession;
}
const driver = (
  id: string,
  adapterIds: string[],
  match: MouseDriverComponent['match'],
  create: MouseDriverComponent['create']
): MouseDriverComponent => Object.freeze({ id, adapterIds: Object.freeze(adapterIds), match, create });

export const MOUSE_DRIVERS: readonly MouseDriverComponent[] = Object.freeze([
  driver('valkyrie', ['valkyrie-m5-config'], matchValkyrieAdapter, createValkyrieSession),
  driver('scyrox', ['scyrox-config'], matchScyroxAdapter, createScyroxSession),
  driver('darmoshark', ['darmoshark-config'], matchDarmosharkAdapter, createDarmosharkSession),
  driver('incott', ['incott-gseries-config'], matchIncottAdapter, createIncottSession),
  driver('pwnage', ['pwnage-stormbreaker-v2'], matchPwnageAdapter, createPwnageSession),
  driver('aula', ['aula-native-eeprom'], matchAulaAdapter, createAulaSession),
  // KO-ONE has a narrower firmware-specific implementation of the CompX path.
  driver('koone', ['koone-wired-config', 'koone-receiver-config'], matchKooneAdapter, createKooneSession),
  driver(
    'hidpp',
    ['logitech-hidpp20-wired', 'logitech-hidpp20-discovered', 'logitech-hidpp20-receiver'],
    matchHidppAdapter,
    createHidppSession
  ),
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
  driver(
    'endgame-profile',
    ['endgame-profile-config'],
    matchEndgameProfileAdapter,
    createEndgameProfileSession
  ),
  driver('keychron-m6', ['keychron-m6-config'], matchKeychronAdapter, createKeychronSession),
  driver('gwolves', ['gwolves-htx-config'], matchGwolvesAdapter, createGwolvesSession),
  driver('gwolves-htm', ['gwolves-htm-readback'], matchHtmAdapter, createHtmSession),
  driver('steelseries', ['steelseries-rival3'], matchSteelSeriesAdapter, createSteelSeriesSession),
  driver(
    'steelseries-aerox3',
    ['steelseries-aerox3'],
    matchSteelSeriesAerox3Adapter,
    createSteelSeriesAerox3Session
  ),
  driver('keychron-nape', ['keychron-nape-pro'], matchNapeAdapter, createNapeSession),
  driver('glorious', ['glorious-eternal-config'], matchGloriousAdapter, createGloriousSession),
  driver('ksnake', ['ksnake-x11-config'], matchKsnakeAdapter, createKsnakeSession),
  driver('zaunkoenig', ['zaunkoenig-m2k-m3k-config'], matchZaunkoenigAdapter, createZaunkoenigSession)
]);

/** Apply only to one requestDevice() result, never the restored getDevices() list. */
export function prepareMouseChooserSelection(devices: readonly HidDevice[]): HidDevice[] {
  const grouped = groupGloriousChooserSelection(devices) ?? groupHtmChooserSelection(devices);
  return grouped ? [grouped, ...devices] : [...devices];
}

export function resolveMouseDriver(
  device: HidDevice
): { driver: MouseDriverComponent; match: RuntimeAdapterMatch } | null {
  if (
    !device ||
    ![device.vendorId, device.productId].every(id => Number.isInteger(id) && id >= 0 && id <= 0xffff)
  )
    return null;
  for (const driver of MOUSE_DRIVERS) {
    const match = driver.match(device);
    if (match) return { driver, match };
  }
  return null;
}

export function matchRuntimeAdapter(device: HidDevice): RuntimeAdapterMatch | null {
  return resolveMouseDriver(device)?.match ?? null;
}

/** The composition root: a session gets navigator.hid here, unless the caller passes its own hidApi. */
export function createMouseSession(device: HidDevice, options: MouseSessionOptions = {}): MouseSession {
  const resolved = resolveMouseDriver(device);
  if (!resolved) throw new Error('设备未匹配经过范围限制的适配器，仅允许提交描述信息。');
  return resolved.driver.create(device, { ...options, hidApi: options.hidApi ?? getHid() });
}
