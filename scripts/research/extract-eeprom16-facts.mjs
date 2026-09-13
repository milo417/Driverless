import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import ts from 'typescript';

// Parse the downloaded source as data; never import or execute vendor JavaScript.
const root = path.resolve(import.meta.dirname, '../..');
const sourceRoot = path.resolve(process.argv[2] ?? path.join(root, '.mouselab-local/protocol-extraction-20260908/eeprom-refresh'));
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const specifications = {
  atk: {file:'atk.js', sha256:'41835541a8a1ea564aedb71268746304c70aefb40cfd9eb40826f56b4230a7a4', url:'https://bpcdn.atkgear.com/hub-v3/production/3.2.24/static/index-DepLl9Z8.js'},
  vgn: {file:'vgn.js', sha256:'482cbdbd6066d752b009547d0c29a7bdcc12740073f82a9c63cc20c28be2ff2d', url:'https://hub.vgnlab.com/assets/index-LRMymwW9.js'},
};
const sources = {};
for (const [brand, spec] of Object.entries(specifications)) {
  const raw = fs.readFileSync(path.join(sourceRoot, spec.file));
  if (sha(raw) !== spec.sha256) throw new Error(`${brand}: downloaded source hash differs from reviewed version.`);
  sources[brand] = {...spec, bytes:raw.length, text:raw.toString('utf8')};
}
const source = ts.createSourceFile('atk.js', sources.atk.text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const property = (node, name) => node?.properties?.find(item => item.name?.getText(source) === name)?.initializer;
const integer = node => node && ts.isNumericLiteral(node) ? Number(node.text) : undefined;
const sensors = new Set(['PAW3395','PAW3395Ultra','PAW3950','PAW3950DM','PAW3950Ultra']);
const identities = []; const receivers = []; const anchors = [];
const evidence = (brand, id, start, end) => {
  const text = sources[brand].text;
  const byteStart = Buffer.byteLength(text.slice(0, start));
  const byteEnd = Buffer.byteLength(text.slice(0, end));
  anchors.push({id, brand, byteStart, byteEnd, sha256:sha(text.slice(start, end))});
};
function visit(node) {
  if (ts.isObjectLiteralExpression(node) && property(node, 'controller')?.getText(source) === 'q5t') {
    const filters = property(node, 'filters');
    if (filters && ts.isArrayLiteralExpression(filters)) for (const filter of filters.elements) {
      const custom = property(filter, 'custom');
      if (!custom) continue;
      const name = property(custom, 'name')?.text;
      const vendorId = integer(property(filter, 'vendorId'));
      const productId = integer(property(filter, 'productId'));
      const usagePage = integer(property(filter, 'usagePage'));
      const usage = integer(property(filter, 'usage'));
      if (![0x373b,0x3554].includes(vendorId) || !Number.isInteger(productId) || usagePage !== 0xff04 || usage !== 2 || !name) continue;
      const receiver = property(filter, 'receiver')?.getText(source) === '!0';
      const sensor = property(custom, 'sensor')?.getText(source).split('.').at(-1);
      const identity = property(custom, 'mouseCidMid')?.text;
      // R1 has live-settings/persistent-write differences even when its EEPROM
      // framing matches. Its admission requires a separate implementation.
      if (!receiver && (!sensors.has(sensor) || !/^\d+,\d+$/.test(identity ?? '') || /^VXE R1\b/i.test(name))) continue;
      const id = `atk-filter-${vendorId.toString(16)}-${productId.toString(16)}-${identity ?? 'receiver'}`;
      evidence('atk', id, filter.getStart(source), filter.end);
      if (receiver) receivers.push({vendorId,productId,model:`ATK / VXE ${name.trim()}`,connection:'receiver',evidenceId:id});
      else identities.push({vendorId,productId,model:name,sensor,cid:Number(identity.split(',')[0]),mid:Number(identity.split(',')[1]),evidenceId:id});
    }
  }
  if (ts.isVariableDeclaration(node) && ['A3t','I5t','r5t','R5t','pqt'].includes(node.name.getText(source))) evidence('atk', `atk-${node.name.getText(source)}`, node.getStart(source), node.end);
  if (ts.isClassDeclaration(node) && ['t5t','e5t','Y3t','Lqt','D5t','q5t'].includes(node.name?.text)) evidence('atk', `atk-${node.name.text}`, node.getStart(source), node.end);
  if (ts.isFunctionDeclaration(node) && ['V5t','G5t'].includes(node.name?.text)) evidence('atk', `atk-${node.name.text}`, node.getStart(source), node.end);
  ts.forEachChild(node, visit);
}
visit(source);
for (const [id, startAnchor, endAnchor] of [
  ['vgn-read','async readDeviceFlash(e,n){','getReportRate(){'],
  ['vgn-write','async setDeviceEepromArray(e,n){','async writeMouseFlash(e){'],
  ['vgn-scalar','async setDeviceEepromValue(e,n){','async setDeviceEnterPairMode(){'],
  ['vgn-dpi','dpiToEepromValue(e){','async setDpiXYValue(e,n,i){'],
  ['vgn-checksum','getCrc(e){','async sendCommand(e){'],
  ['vgn-online','async getDeviceOnline(){','async getDeviceBattery(){'],
  ['vgn-fixed-profile','case ui.GetCurrentConfig:this.deviceInfo.supportChangeProfile=!1','default:'],
]) {
  const text = sources.vgn.text; const start = text.indexOf(startAnchor); const end = text.indexOf(endAnchor, start);
  if (start < 0 || end < start) throw new Error(`Missing reviewed source anchor ${id}`);
  evidence('vgn', id, start, end);
}
const uniqueReceivers = [...new Map(receivers.map(row => [`${row.vendorId}:${row.productId}`, row])).values()];
const groups = new Map();
for (const row of identities) {
  const key = `${row.vendorId}:${row.productId}`;
  if (!groups.has(key)) groups.set(key, {vendorId:row.vendorId, productId:row.productId, model:row.model, connection:'wired', identityKeys:[]});
  const group = groups.get(key); const identity = `${row.cid},${row.mid}`;
  if (!group.identityKeys.includes(identity)) group.identityKeys.push(identity);
  if (group.model !== row.model) group.model = 'ATK / VXE shared mouse identity';
}
const allIdentities = [...new Map(identities.map(row => [`${row.cid},${row.mid}`, row])).values()];
const candidates = [...groups.values(), ...uniqueReceivers.map(row => ({vendorId:row.vendorId,productId:row.productId,model:row.model,connection:'receiver',identityKeys:allIdentities.map(identity => `${identity.cid},${identity.mid}`)}))];
const facts = {
  schemaVersion:1,
  method:'Static TypeScript AST and exact byte spans from official, hash-pinned JavaScript; sources are never executed.',
  hardwareVerified:false,
  sources:Object.fromEntries(Object.entries(sources).map(([key,{text:_text,...value}]) => [key,value])),
  protocol:{reportId:8,payloadBytes:16,checksumTotal:85,readCommand:8,writeCommand:7,addressEndian:'big',dataOffset:5,maxDataBytes:10,identityCommand:16,handshakeCommand:1,profileCommand:14,onlineCommand:3,dpiAddress:12,dpiStageBytes:4,systemAddress:0,vgnFixedProfileStatus:1,atkAdditionalWiredModes:{6:2000,7:4000},receiverOnlineDataOffset:0,receiverRfIdDataOffsets:[1,2,3]},
  identities,receivers:uniqueReceivers,anchors,
  limits:['Only the five explicitly decoded ATK sensor formats are admitted. VXE R1 is excluded because live and persistent settings differ.','Receiver USB identity alone cannot enable controls: an attached CID/MID from the admitted identity table must be read.','No bootloader, firmware, pairing, profile switch, macro or arbitrary address write API is exposed.','VGN scope is Dragonfly F2 Master transport 3554:fb56/fb57; only 50–26000 DPI is offered.'],
};
const output = path.join(root,'research/protocol-extraction/eeprom16');fs.mkdirSync(output,{recursive:true});
fs.writeFileSync(path.join(output,'source-facts.json'),JSON.stringify(facts,null,2)+'\n');
const code = `// Generated protocol identity facts from the official ATK 3.2.24 bundle.\n// Regenerate: node scripts/research/extract-eeprom16-facts.mjs\n// Source hashes and byte spans: research/protocol-extraction/eeprom16/source-facts.json\nexport type AtkEepromSensor = 'PAW3395' | 'PAW3395Ultra' | 'PAW3950' | 'PAW3950DM' | 'PAW3950Ultra';\nexport interface AtkEepromIdentity {vendorId:number; productId:number; model:string; sensor:AtkEepromSensor; cid:number; mid:number; evidenceId:string}\nexport const ATK_EEPROM_IDENTITIES:readonly AtkEepromIdentity[] = ${JSON.stringify(allIdentities,null,2)};\nexport interface AtkEepromCandidate {vendorId:number; productId:number; model:string; connection:'wired' | 'receiver'; identityKeys:readonly string[]}\nexport const ATK_EEPROM_CANDIDATES:readonly AtkEepromCandidate[] = ${JSON.stringify(candidates,null,2)};\n`;
fs.writeFileSync(path.join(root,'lib/protocols/atk-eeprom-candidates.ts'), code);
console.log(JSON.stringify({identities:allIdentities.length,usbCandidates:candidates.length,receivers:uniqueReceivers.length,anchors:anchors.length}));
