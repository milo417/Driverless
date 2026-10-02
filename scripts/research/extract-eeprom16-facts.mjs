import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { extractAtkDevices, readAppVersion } from './eeprom16-extract.mjs';

// Parse the downloaded source as data; never import or execute vendor JavaScript.
const root = path.resolve(import.meta.dirname, '../..');
const sourceRoot = path.resolve(
  process.argv[2] ?? path.join(root, '.mouselab-local/atk-refresh-20260913/generator-input')
);
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const specifications = {
  // Version proven by the product's own getAppVersion(), checked below, and by
  // the release path segment. Framework constants are never the app version:
  // Vue is 3.5.27 in both the 3.2.24 and the 3.2.25 bundle.
  atk: {
    file: 'atk.js',
    sha256: '9e597801d933b5956c58f044a3743caa9ecd975a93806cf8dd798be0da4a7ac3',
    url: 'https://bpcdn.atkgear.com/hub-v3/production/3.2.25/static/index-M8vylvoC.js',
    appVersion: '3.2.25'
  },
  vgn: {
    file: 'vgn.js',
    sha256: '482cbdbd6066d752b009547d0c29a7bdcc12740073f82a9c63cc20c28be2ff2d',
    url: 'https://hub.vgnlab.com/assets/index-LRMymwW9.js'
  }
};
const sources = {};
for (const [brand, spec] of Object.entries(specifications)) {
  const raw = fs.readFileSync(path.join(sourceRoot, spec.file));
  if (sha(raw) !== spec.sha256)
    throw new Error(`${brand}: downloaded source hash differs from reviewed version.`);
  sources[brand] = { ...spec, bytes: raw.length, text: raw.toString('utf8') };
}
const declaredVersion = readAppVersion(sources.atk.text);
if (declaredVersion !== specifications.atk.appVersion) {
  throw new Error(
    `atk: bundle reports ${declaredVersion ?? 'no'} app version, expected ${specifications.atk.appVersion}.`
  );
}
const { identities, receivers, anchors } = extractAtkDevices(sources.atk.text);
const evidence = (brand, id, start, end) => {
  const text = sources[brand].text;
  anchors.push({
    id,
    brand,
    byteStart: Buffer.byteLength(text.slice(0, start)),
    byteEnd: Buffer.byteLength(text.slice(0, end)),
    sha256: sha(text.slice(start, end))
  });
};
for (const [id, startAnchor, endAnchor] of [
  ['vgn-read', 'async readDeviceFlash(e,n){', 'getReportRate(){'],
  ['vgn-write', 'async setDeviceEepromArray(e,n){', 'async writeMouseFlash(e){'],
  ['vgn-scalar', 'async setDeviceEepromValue(e,n){', 'async setDeviceEnterPairMode(){'],
  ['vgn-dpi', 'dpiToEepromValue(e){', 'async setDpiXYValue(e,n,i){'],
  ['vgn-checksum', 'getCrc(e){', 'async sendCommand(e){'],
  ['vgn-online', 'async getDeviceOnline(){', 'async getDeviceBattery(){'],
  ['vgn-fixed-profile', 'case ui.GetCurrentConfig:this.deviceInfo.supportChangeProfile=!1', 'default:']
]) {
  const text = sources.vgn.text;
  const start = text.indexOf(startAnchor);
  const end = text.indexOf(endAnchor, start);
  if (start < 0 || end < start) throw new Error(`Missing reviewed source anchor ${id}`);
  evidence('vgn', id, start, end);
}
const uniqueReceivers = [
  ...new Map(receivers.map(row => [`${row.vendorId}:${row.productId}`, row])).values()
];
const groups = new Map();
for (const row of identities) {
  const key = `${row.vendorId}:${row.productId}`;
  if (!groups.has(key))
    groups.set(key, {
      vendorId: row.vendorId,
      productId: row.productId,
      model: row.model,
      connection: 'wired',
      identityKeys: []
    });
  const group = groups.get(key);
  const identity = `${row.cid},${row.mid}`;
  if (!group.identityKeys.includes(identity)) group.identityKeys.push(identity);
  if (group.model !== row.model) group.model = 'ATK / VXE shared mouse identity';
}
const allIdentities = [...new Map(identities.map(row => [`${row.cid},${row.mid}`, row])).values()];
const candidates = [
  ...groups.values(),
  ...uniqueReceivers.map(row => ({
    vendorId: row.vendorId,
    productId: row.productId,
    model: row.model,
    connection: 'receiver',
    identityKeys: allIdentities.map(identity => `${identity.cid},${identity.mid}`)
  }))
];
const facts = {
  schemaVersion: 1,
  method:
    'Static TypeScript AST and exact byte spans from official, hash-pinned JavaScript; sources are never executed.',
  hardwareVerified: false,
  sources: Object.fromEntries(
    Object.entries(sources).map(([key, { text, ...value }]) => {
      void text;
      return [key, value];
    })
  ),
  protocol: {
    reportId: 8,
    payloadBytes: 16,
    checksumTotal: 85,
    readCommand: 8,
    writeCommand: 7,
    addressEndian: 'big',
    dataOffset: 5,
    maxDataBytes: 10,
    identityCommand: 16,
    handshakeCommand: 1,
    profileCommand: 14,
    onlineCommand: 3,
    dpiAddress: 12,
    dpiStageBytes: 4,
    systemAddress: 0,
    vgnFixedProfileStatus: 1,
    atkAdditionalWiredModes: { 6: 2000, 7: 4000 },
    receiverOnlineDataOffset: 0,
    receiverRfIdDataOffsets: [1, 2, 3]
  },
  identities,
  receivers: uniqueReceivers,
  anchors,
  limits: [
    'Only the five explicitly decoded ATK sensor formats are admitted. VXE R1 is excluded because live and persistent settings differ.',
    'Receiver USB identity alone cannot enable controls: an attached CID/MID from the admitted identity table must be read.',
    'No bootloader, firmware, pairing, profile switch, macro or arbitrary address write API is exposed.',
    'VGN scope is Dragonfly F2 Master transport 3554:fb56/fb57; only 50–26000 DPI is offered.'
  ]
};
const output = path.join(root, 'research/protocol-extraction/eeprom16');
fs.mkdirSync(output, { recursive: true });
fs.writeFileSync(path.join(output, 'source-facts.json'), JSON.stringify(facts, null, 2) + '\n');
const code = `// Generated protocol identity facts from the official ATK ${specifications.atk.appVersion} bundle.\n// Regenerate: node scripts/research/extract-eeprom16-facts.mjs\n// Source hashes and byte spans: research/protocol-extraction/eeprom16/source-facts.json\nexport type AtkEepromSensor = 'PAW3395' | 'PAW3395Ultra' | 'PAW3950' | 'PAW3950DM' | 'PAW3950Ultra';\nexport interface AtkEepromIdentity {vendorId:number; productId:number; model:string; sensor:AtkEepromSensor; cid:number; mid:number; evidenceId:string}\nexport const ATK_EEPROM_IDENTITIES:readonly AtkEepromIdentity[] = ${JSON.stringify(allIdentities, null, 2)};\nexport interface AtkEepromCandidate {vendorId:number; productId:number; model:string; connection:'wired' | 'receiver'; identityKeys:readonly string[]}\nexport const ATK_EEPROM_CANDIDATES:readonly AtkEepromCandidate[] = ${JSON.stringify(candidates, null, 2)};\n`;
fs.writeFileSync(path.join(root, 'lib/protocols/atk-eeprom-candidates.ts'), code);
console.log(
  JSON.stringify({
    identities: allIdentities.length,
    usbCandidates: candidates.length,
    receivers: uniqueReceivers.length,
    anchors: anchors.length
  })
);
