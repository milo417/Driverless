/* Generated virtual WebHID device. No physical HID, USB driver, firmware execution, or network access. */
(() => {
// Independent protocol oracle for the reviewed Scyrox client. Deliberately
// imports no Driverless encoder, decoder, session, or unit-test fixture.
// It models the documented command subset; it is not firmware emulation.
const BYTE_COUNT = 16,
  REPORT_ID = 8,
  MEMORY_SIZE = 0x1b30;
const scalarAddresses = new Set([0, 4, 8, 10, 169, 171, 173, 175, 177, 181, 183, 185]);
const faultNames = new Set([
  'drop-response',
  'bad-checksum',
  'truncate-response',
  'wrong-report-id',
  'echo-without-store',
  'disconnect-after-write',
  'identity-after-write',
  'unrelated-byte-after-write',
  'transport-error',
  'delay-response'
]);
function integer(value, min, max, name) {
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(`Invalid virtual ${name}.`);
  return value;
}
function bytesOf(value) {
  if (ArrayBuffer.isView(value))
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength).slice();
  if (value instanceof ArrayBuffer) return new Uint8Array(value).slice();
  throw new Error('Virtual HID requires an ArrayBuffer or view.');
}
function fromHex(hex, length, name) {
  if (typeof hex !== 'string' || hex.length !== length * 2 || !/^[0-9a-f]*$/i.test(hex))
    throw new Error(`Invalid virtual ${name}.`);
  return Uint8Array.from(hex.match(/../g) || [], byte => parseInt(byte, 16));
}
function checkedBytes(value, length, name) {
  if (!Array.isArray(value) || value.length !== length) throw new Error(`Invalid virtual ${name}.`);
  return value.map(byte => integer(byte, 0, 255, name));
}
function reportDescriptor() {
  const reports = () => [{ reportId: REPORT_ID, items: [{ reportSize: 8, reportCount: BYTE_COUNT }] }];
  return [
    {
      usagePage: 0xff02,
      usage: 2,
      inputReports: reports(),
      outputReports: reports(),
      featureReports: [],
      children: []
    }
  ];
}
function packet(request, body, status = 0) {
  const result = new Uint8Array(BYTE_COUNT);
  result.set([request[0], status, request[2], request[3], body.length]);
  result.set(body, 5);
  let total = REPORT_ID;
  for (let i = 0; i < 15; i++) total += result[i];
  result[15] = (0x55 - total) & 255;
  return result;
}

class ScyroxVirtualDevice extends EventTarget {
  #memory = new Uint8Array(MEMORY_SIZE);
  #identity;
  #seed;
  #sensor;
  #faults = [];
  #trace = [];
  #timers = new Set();
  #generation = 0;
  #sequence = 0;
  #inFlight = false;
  #hid;
  #connected = true;
  #opened = false;
  productName = 'Scyrox virtual protocol device';
  opens = 0;
  closes = 0;
  oninputreport = null;
  driverPresent = false;
  constructor(seed, { delayMs = 1, dataViewOffset = 0 } = {}) {
    super();
    if (!seed || typeof seed !== 'object') throw new Error('Supply an explicit, attributed virtual seed.');
    if (!['3950', '3955'].includes(seed.sensor))
      throw new Error('Declare the virtual sensor layout explicitly.');
    this.#sensor = seed.sensor;
    this.#identity = {
      vendorId: integer(seed.vendorId, 0, 65535, 'VID'),
      productId: integer(seed.productId, 0, 65535, 'PID'),
      cid: integer(seed.cid, 0, 255, 'CID'),
      mid: integer(seed.mid, 0, 255, 'MID'),
      transport: integer(seed.transport, 0, 255, 'transport'),
      profile: integer(seed.profile, 0, 255, 'profile'),
      online: integer(seed.online, 0, 1, 'online'),
      rfid: checkedBytes(seed.rfid, 3, 'RF identity'),
      identityPrefix: checkedBytes(seed.identityPrefix, 4, 'identity prefix'),
      firmware: checkedBytes(seed.firmware, 2, 'firmware'),
      battery: checkedBytes(seed.battery, 4, 'battery')
    };
    this.#memory.set(fromHex(seed.configHex, 256, 'configuration'));
    if (seed.sensor === '3955') this.#memory.set(fromHex(seed.extendedHex, 48, 'extended DPI'), 0x1b00);
    else if (seed.extendedHex !== undefined)
      throw new Error('3950 virtual devices do not have the modeled 3955 DPI region.');
    this.#seed = structuredClone(seed);
    this.delayMs = integer(delayMs, 0, 1000, 'delay');
    this.dataViewOffset = integer(dataViewOffset, 0, 64, 'DataView offset');
    this.evidence = Object.freeze({
      basis: 'vendor-source-and-official-client',
      hardwareVerified: false,
      firmwareExecuted: false
    });
  }
  get vendorId() {
    return this.#identity.vendorId;
  }
  get productId() {
    return this.#identity.productId;
  }
  get collections() {
    return reportDescriptor();
  }
  get opened() {
    return this.#opened;
  }
  get connected() {
    return this.#connected;
  }
  get trace() {
    return structuredClone(this.#trace);
  }
  get writes() {
    return this.#trace.filter(row => row.kind === 'send' && row.bytes[0] === 7).map(row => [...row.bytes]);
  }
  snapshot() {
    return {
      identity: structuredClone(this.#identity),
      config: [...this.#memory.slice(0, 256)],
      extended: this.#sensor === '3955' ? [...this.#memory.slice(0x1b00)] : [],
      driverPresent: this.driverPresent
    };
  }
  seed() {
    return structuredClone(this.#seed);
  }
  memory() {
    return this.#memory.slice();
  }
  attach(hid) {
    this.#hid = hid;
  }
  #record(row) {
    if (this.#trace.length >= 50000) throw new Error('Virtual trace bound exceeded.');
    this.#trace.push({ sequence: this.#sequence++, ...row });
  }
  async open() {
    if (!this.#connected || this.#opened) throw new Error('Virtual device is disconnected or already open.');
    this.#opened = true;
    this.opens++;
    this.#record({ kind: 'open' });
  }
  async close() {
    this.#opened = false;
    this.closes++;
    this.#generation++;
    this.#inFlight = false;
    for (const timer of this.#timers) clearTimeout(timer);
    this.#timers.clear();
    this.#record({ kind: 'close' });
  }
  disconnect() {
    this.#connected = false;
    void this.close();
    const event = new Event('disconnect');
    Object.assign(event, { device: this });
    this.#hid?.dispatchEvent(event);
    this.#hid?.ondisconnect?.(event);
  }
  inject(fault) {
    if (!faultNames.has(fault?.kind)) throw new Error('Unknown virtual fault.');
    const copy = structuredClone(fault);
    if (copy.opcode !== undefined) integer(copy.opcode, 0, 255, 'fault opcode');
    if (copy.address !== undefined) integer(copy.address, 0, MEMORY_SIZE - 1, 'fault address');
    if (copy.kind === 'delay-response') integer(copy.delayMs, 0, 10000, 'fault delay');
    if (copy.afterWrite !== undefined && typeof copy.afterWrite !== 'boolean')
      throw new Error('Invalid virtual fault arming condition.');
    if (copy.afterWrite) copy.minimumWrites = this.writes.length + 1;
    this.#faults.push(copy);
  }
  mutateByte(address, value) {
    this.#memory[integer(address, 0, MEMORY_SIZE - 1, 'mutation address')] = integer(
      value,
      0,
      255,
      'mutation value'
    );
  }
  mutateIdentity(changes) {
    for (const [key, value] of Object.entries(changes)) {
      if (['cid', 'mid', 'transport', 'profile', 'online'].includes(key))
        this.#identity[key] = integer(value, 0, key === 'online' ? 1 : 255, key);
      else if (key === 'rfid') this.#identity.rfid = checkedBytes(value, 3, 'RF identity');
      else throw new Error('Unsupported virtual identity mutation.');
    }
  }
  #faultFor(request) {
    const address = request[2] * 256 + request[3];
    const index = this.#faults.findIndex(
      fault =>
        (!fault.afterWrite || this.writes.length >= fault.minimumWrites) &&
        (fault.opcode === undefined || fault.opcode === request[0]) &&
        (fault.address === undefined || fault.address === address)
    );
    return index < 0 ? undefined : this.#faults.splice(index, 1)[0];
  }
  #validate(request, reportId) {
    if (!this.#opened || !this.#connected) throw new Error('Virtual device is not open.');
    if (reportId !== REPORT_ID || request.length !== BYTE_COUNT)
      throw new Error('Wrong virtual report ID or byte length.');
    if (request[1] !== 0 || (request.reduce((sum, byte) => sum + byte, REPORT_ID) & 255) !== 0x55)
      throw new Error('Invalid virtual frame header or checksum.');
    if (request[4] > 10) throw new Error('Unsupported virtual body length or device category.');
    const opcode = request[0],
      length = request[4],
      address = request[2] * 256 + request[3];
    if (![7, 8].includes(opcode) && address !== 0) throw new Error('Reserved virtual address is nonzero.');
    const outboundLength = opcode === 8 ? 0 : length;
    if (request.slice(5 + outboundLength, 15).some(byte => byte !== 0))
      throw new Error('Nonzero reserved virtual payload bytes.');
    const expected = { 1: 8, 2: 1, 3: 0, 4: 0, 14: 0, 18: 0, 21: 0, 23: 0, 25: 0, 29: 0, 45: 0 };
    if (Object.hasOwn(expected, opcode) && length !== expected[opcode])
      throw new Error('Wrong virtual command payload length.');
    if (opcode === 8) {
      if (
        length < 1 ||
        !(
          (address < 256 && address + length <= 256) ||
          (this.#sensor === '3955' && address >= 0x1b00 && address + length <= MEMORY_SIZE)
        )
      )
        throw new Error('Virtual read range is not modeled for this sensor.');
    } else if (opcode === 7) {
      const scalar = scalarAddresses.has(address) && length === 2;
      const narrow =
        this.#sensor === '3950' && address >= 12 && address <= 40 && (address - 12) % 4 === 0 && length === 4;
      const wide =
        this.#sensor === '3955' &&
        address >= 0x1b00 &&
        address <= 0x1b2a &&
        (address - 0x1b00) % 6 === 0 &&
        length === 6;
      if (!scalar && !narrow && !wide) throw new Error('Virtual write range is not modeled.');
      if ((request.slice(5, 5 + length).reduce((sum, byte) => sum + byte, 0) & 255) !== 85)
        throw new Error('Invalid virtual setting checksum.');
    } else if (!Object.hasOwn(expected, opcode)) throw new Error(`Virtual opcode ${opcode} is not modeled.`);
  }
  #respond(request, fault) {
    const state = this.#identity,
      opcode = request[0],
      address = request[2] * 256 + request[3],
      length = request[4];
    if (opcode === 1)
      return packet(request, [...state.identityPrefix, state.cid, state.mid, state.transport, 0]);
    if (opcode === 2) {
      this.driverPresent = request[5] !== 0;
      return packet(request, [request[5]]);
    }
    if (opcode === 3) return packet(request, [state.online, ...state.rfid]);
    if (opcode === 4) return packet(request, state.battery);
    if (opcode === 14) return packet(request, [state.profile]);
    if ([18, 29].includes(opcode)) return packet(request, state.firmware);
    if ([21, 23, 25, 45].includes(opcode)) return packet(request, [], 1);
    if (opcode === 8) return packet(request, this.#memory.slice(address, address + length));
    if (fault?.kind !== 'echo-without-store') this.#memory.set(request.slice(5, 5 + length), address);
    if (fault?.kind === 'identity-after-write') state.rfid[0] ^= 1;
    if (fault?.kind === 'unrelated-byte-after-write') this.#memory[200] ^= 1;
    return packet(request, request.slice(5, 5 + length));
  }
  async sendReport(reportId, value) {
    const request = bytesOf(value);
    this.#validate(request, reportId);
    if (this.#inFlight) throw new Error('Concurrent virtual requests need explicit protocol correlation.');
    this.#record({ kind: 'send', reportId, bytes: [...request] });
    const fault = this.#faultFor(request);
    if (fault) this.#record({ kind: 'fault', fault });
    if (fault?.kind === 'transport-error') throw new Error('Injected virtual transport failure.');
    let response = this.#respond(request, fault);
    if (fault?.kind === 'disconnect-after-write') {
      this.disconnect();
      return;
    }
    if (fault?.kind === 'drop-response') return;
    if (fault?.kind === 'bad-checksum') response[15] ^= 1;
    if (fault?.kind === 'truncate-response') response = response.slice(0, 7);
    this.#inFlight = true;
    const generation = this.#generation;
    const timer = setTimeout(
      () => {
        this.#timers.delete(timer);
        this.#inFlight = false;
        if (!this.#opened || !this.#connected || generation !== this.#generation) return;
        const backing = new Uint8Array(response.length + this.dataViewOffset);
        backing.fill(0xcc);
        backing.set(response, this.dataViewOffset);
        const id = fault?.kind === 'wrong-report-id' ? 9 : REPORT_ID;
        this.#record({ kind: 'input', reportId: id, bytes: [...response] });
        const event = new Event('inputreport');
        Object.assign(event, {
          device: this,
          reportId: id,
          data: new DataView(backing.buffer, this.dataViewOffset, response.length)
        });
        this.dispatchEvent(event);
        try {
          Promise.resolve(this.oninputreport?.(event)).catch(error =>
            this.#record({ kind: 'client-error', message: String(error) })
          );
        } catch (error) {
          this.#record({ kind: 'client-error', message: String(error) });
        }
      },
      fault?.kind === 'delay-response' ? fault.delayMs : this.delayMs
    );
    this.#timers.add(timer);
  }
}

// Installs only a synthetic WebHID surface; never retains or calls native HID.
function installScyroxVirtualHid(device, target = globalThis.navigator) {
  if (!(device instanceof ScyroxVirtualDevice) || !target)
    throw new Error('A virtual device and navigator are required.');
  const hid = new EventTarget();
  let authorized = false;
  hid.requestDevice = async ({ filters = [] } = {}) => {
    const matches = filter =>
      ['vendorId', 'productId'].every(key => filter[key] === undefined || filter[key] === device[key]) &&
      (filter.usagePage === undefined || filter.usagePage === 0xff02) &&
      (filter.usage === undefined || filter.usage === 2);
    if (!device.connected || (filters.length && !filters.some(matches))) return [];
    authorized = true;
    return [device];
  };
  hid.getDevices = async () => (authorized && device.connected ? [device] : []);
  device.attach(hid);
  Object.defineProperty(target, 'hid', { configurable: true, value: hid });
  return hid;
}

const device = new ScyroxVirtualDevice({"schemaVersion":1,"basis":"explicit modeled state, decoded by actual official Scyrox UI; not a hardware dump","hardwareVerified":false,"sensor":"3950","vendorId":13652,"productId":62966,"cid":62,"mid":1,"transport":3,"profile":2,"online":1,"rfid":[66,83,100],"identityPrefix":[145,130,115,100],"firmware":[1,0],"battery":[99,0,15,160],"configHex":"015403520154dead00550154070700470f1300331f1f00170f0f00370f0f00370f0f00370f0f00370f0f0037ff000056ff000056ff000056ff000056ff000056ff000056ff000056ff0000560055005500550055000000000000000000000000010001530100025201000351010004500100054f0100064e0100074d0100084c0000000000000000000000000000000000000000000000000000000000000000005500000000000000084d0154064f0055005500550154064f0055000000550055000000000000000000000000000000000000000000000000000000000000000000550000000000000000000000000000000000000000000000000000000000","source":{"url":"https://www.scyrox.net/assets/index-DUfu8aky.js","localPath":".mouselab-local/eloshapes-other-brands-20260909/scyrox-app.js","sha256":"d560f4865814980807d4e2a58d6340474405c66b75626f572077ea370236532f"},"demoButtonRecords":[1,1,0,83,1,2,0,82,1,4,0,80,1,8,0,76,1,16,0,68,2,1,0,82],"demoButtonsBasis":"existing independent six-button/shortcut/macro conformance fixture; modeled, not hardware verified"});
const hid = installScyroxVirtualHid(device);
window.__driverlessFixture = {kind: 'independent-scyrox-virtual-hid', device, hid, actions: []};
window.DriverlessVirtualHid = {device, hid, snapshot: () => device.snapshot(), trace: () => device.trace, inject: fault => device.inject(fault), close: () => device.disconnect()};
const mark = () => {const label = document.createElement('div');label.textContent = 'VIRTUAL HID · Scyrox · no physical device';label.style.cssText='position:fixed;bottom:8px;left:8px;z-index:2147483647;padding:5px 9px;border:1px solid #e6be57;background:#191919;color:#ffe29a;font:12px monospace;pointer-events:none';document.body.append(label)};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mark,{once:true});else mark();
})();
