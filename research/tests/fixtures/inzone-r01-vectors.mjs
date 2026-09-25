// Independently derived examples, never hardware captures.
export const evidence = {
  sourceSha256: '08a7f4f6e49b3cc3179ad3d096ae51b4c01c134d5aaa14836ca3197ef8116e86',
  source: 'main.b792e1a8.js',
  kind: 'manual-source-derivation-not-device-capture',
  derivations: {
    frame: 'eo.toUint8Array: 64 bytes; command,index,packet,length at 0..3; data at 4.',
    dpi800: 'Gl: (800-50)/50=15 => 0f 00. Profile 2 => packet 20.',
    dpi1600: 'Gl: (1600-50)/50=31 => 1f 00.',
    dpi30000: 'Gl: (30000-50)/50=599=0x0257 => 57 02.',
    rate: 'qt codes 0,1,2,3,4 correspond to 500,1000,2000,4000,8000 Hz.',
    button: 'zl: button,type,00,00,package,modifier,key => 03 40 00 00 01 03 04.',
    save: 'tc/nc/ic: index50 parts0/1/2 carry 10/5/15 bytes.',
    name: 'jo/Wo: header count3, three 4-byte UTF-8 slots for P, U+00E9, U+732B; length is slot count.',
    ack: 'so verifies EC AC with length2; zo recognizes EC FA error-code with length3.',
  },
};

export const hex = {
  getInfo: 'a0 00 00 00',
  getSettingsP2: 'a0 05 20 00',
  getTypesP2: 'a0 07 20 00',
  getBindingsP2: 'a0 06 20 00',
  getDefaultsP2: 'a0 08 20 00',
  getNameP2: 'a0 02 20 00',
  dpi800P2: '20 07 20 02 0f 00',
  dpi1600P2: '20 07 20 02 1f 00',
  dpi30000P4: '20 07 40 02 57 02',
  rate8000P3: '20 10 30 01 04',
  rate1000P2: '20 10 20 01 01',
  lodP2: '20 03 20 01 02',
  snapP2: '20 06 20 01 01',
  motionP2: '20 08 20 01 00',
  ledP2: '20 05 20 04 64 11 22 33',
  selectP4: '20 00 00 01 04',
  enable13: '20 01 00 01 05',
  buttonP2: '20 09 20 07 03 40 00 00 01 03 04',
  defaultButtonP2: '20 09 20 07 01 ff 00 00 ff ff ff',
  saveSettingsP2: '20 50 20 0a 04 01 02 0f 00 01 64 11 22 33',
  saveTypesP2: '20 50 21 05 ff 40 40 00 ff',
  saveBindingsP2: '20 50 22 0f 00 01 7a 01 05 04 02 e2 00 ff 34 12 00 05 7b',
  nameHeaderP2: '20 02 20 01 03',
  namePartP2: '20 02 21 03 50 00 00 00 c3 a9 00 00 e7 8c ab 00',
  infoReply: 'a0 00 00 12 ae 0f 4c 05 01 02 03 04 05 06 07 08 09 0a 0b 0c 02 00',
  enabledReply: 'a0 01 00 01 0f',
  settingsReply: 'a0 05 20 0a 04 01 02 0f 00 01 64 11 22 33',
  previewReply: 'a0 05 20 0a 01 01 02 1f 00 01 64 11 22 33',
  typesReply: 'a0 07 20 05 ff 40 40 00 ff',
  bindingsReply: 'a0 06 20 0f 00 01 7a 01 05 04 02 e2 00 ff 34 12 00 05 7b',
  defaultsReply: 'a0 08 20 0f 00 01 a1 00 02 a2 00 03 a3 00 04 a4 00 05 a5',
  nameHeaderReply: 'a0 02 20 01 03',
  namePartReply: 'a0 02 21 03 50 00 00 00 c3 a9 00 00 e7 8c ab 00',
  wirelessReply: 'a0 03 00 01 cc',
  batteryReply: 'a0 04 00 01 03',
  chargeReply: 'a0 09 00 01 01',
  dpiAck: '20 07 20 02 ec ac',
  rateAck: '20 10 20 02 ec ac',
  dpiError: '20 07 20 03 ec fa 04',
  profileNotification: '99 00 00 01 03',
  rfDisconnectNotification: '99 01 00 01 00',
};

export function frame(value) {
  const compact = value.replace(/\s/g, '');
  if (!/^(?:[0-9a-f]{2})*$/i.test(compact) || compact.length > 128) throw new Error('Invalid fixture hex');
  return new Uint8Array(Buffer.from(compact.padEnd(128, '0'), 'hex'));
}

export function vector(name) {
  if (!(name in hex)) throw new Error(`Unknown vector ${name}`);
  return frame(hex[name]);
}

export function payload(name) {
  const report = vector(name);
  return report.slice(4, 4 + report[3]);
}
