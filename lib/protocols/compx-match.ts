import { COMPX_DEVICES } from './adapter-metadata';
import { COMPX_CONFIG_CANDIDATES, type CompxConfigCandidate } from './compx-candidates';
import type { HidCollection, HidDevice, HidReport } from '../hid';
import { type CompxDialect } from './compx-codec';

export interface CompxAdapterMatch {
  adapterId:'compx-page-readonly' | 'compx-page-config'; model:string; vendorId:number; productId:number;
  connection:'wired' | 'receiver'; target:0 | 2; dialect:CompxDialect; hardwareVerified:false; evidence:string[];
  writeMode:'read-only' | 'experimental-device'; configuration?:CompxConfigCandidate;
}

export const SOURCE = 'https://github.com/OpenMouse-Project/mouse-protocol/blob/eb9de5d9574b626fbb40a445edeb4aeafbdfe2bf/';

export function bytes(report:HidReport):number {
  if (!Array.isArray(report.items) || !report.items.length || report.items.length > 64) return -1;
  let total = 0;
  for (const item of report.items) {
    if (!Number.isInteger(item.reportSize) || !Number.isInteger(item.reportCount) || item.reportSize < 1 || item.reportSize > 32 || item.reportCount < 1 || item.reportCount > 1024) return -1;
    total += item.reportSize * item.reportCount;
  }
  return total % 8 ? -1 : total / 8;
}

export function matchCompxAdapter(device:HidDevice):CompxAdapterMatch | null {
  if (!device || !Number.isInteger(device.vendorId) || !Number.isInteger(device.productId) || !Array.isArray(device.collections)) return null;
  const configuration = COMPX_CONFIG_CANDIDATES.find(item => item.vendorId === device.vendorId && item.productId === device.productId);
  const candidate = configuration ? [configuration.model, configuration.connection, configuration.target] as const : COMPX_DEVICES[`${device.vendorId.toString(16)}:${device.productId.toString(16)}`];
  if (!candidate || device.collections.some(collection => !collection)) return null;
  const pending:{collection:HidCollection; depth:number; protectedParent:boolean}[] = device.collections.map(collection => ({collection, depth:0, protectedParent:collection.usagePage < 0xff00}));
  let visited = 0; let valid = 0; let reports = 0;
  while (pending.length) {
    const {collection, depth, protectedParent} = pending.shift()!;
    if (++visited > 64 || depth > 8 || !collection || !Array.isArray(collection.featureReports)) return null;
    if (!Number.isInteger(collection.usagePage) || collection.usagePage < 0 || collection.usagePage > 65535 || !Number.isInteger(collection.usage) || collection.usage < 0 || collection.usage > 65535) return null;
    for (const report of collection.featureReports) {
      if (!report) return null;
      if (report.reportId !== 0) continue;
      reports++;
      const vendor = Number.isInteger(collection.usagePage) && collection.usagePage >= 0xff00 && collection.usagePage <= 0xffff;
      const knownDescriptor = configuration?.dialect==='gwolves' || device.vendorId === 0x37b0 || (device.vendorId === 0x373e && [0x006a,0x006b].includes(device.productId));
      const preciseUsage = !knownDescriptor || (collection.usagePage === 0xffff && collection.usage === 0);
      if (!protectedParent && vendor && preciseUsage && bytes(report) === 64) valid++;
    }
    if (Array.isArray(collection.children)) pending.push(...collection.children.map(child => ({collection:child, depth:depth + 1, protectedParent:protectedParent || collection.usagePage < 0xff00})));
  }
  if (valid !== 1 || reports !== 1) return null;
  const dialect:CompxDialect = configuration?.dialect ?? (device.vendorId === 0x373e && [0x006a,0x006b].includes(device.productId) ? 'koone-r11' : 'lamzu');
  return {adapterId:configuration ? 'compx-page-config' : 'compx-page-readonly', writeMode:configuration ? 'experimental-device' : 'read-only', ...(configuration ? {configuration} : {}), dialect, model:candidate[0], connection:candidate[1], target:candidate[2], vendorId:device.vendorId, productId:device.productId, hardwareVerified:false,
    evidence:configuration ? [configuration.dialect === 'gwolves' ? 'https://www.mouse.fit/Config/env-models.json' : configuration.dialect === 'wlmouse' ? 'https://gm.wlmouse.gg/Config/env-models.json' : 'https://www.lamzu.net/Config/env-models.json', '/docs/compatibility#docs-adapter-scope'] : [...(dialect === 'koone-r11' ? ['https://preludia.net/panel/', '/docs/compatibility#docs-ko-one'] : []), `${SOURCE}src/lamzu/index.ts`, `${SOURCE}src/drivers/lamzu/hid.ts`, `${SOURCE}docs/lamzu-inca-testing.md`]};
}
