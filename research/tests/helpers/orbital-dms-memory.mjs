// Independent synthetic firmware model. No vendor code or HID.
const defaults = [0x0100f000, 0x0100f100, 0x0100f200, 0x0100f400, 0x0100f300, 0x07000300];

export function orbitalEndpoint(productId = 0x080c, source = "linux-0.6.2") {
  return { source, key: "orbital-synthetic-001", generation: 1, firmwareTag: "synthetic-unverified",
    vendorId: 0x1915, productId, usagePage: 0xff0a, usage: 1, reportId: 0, reportBytes: 64 };
}

function fill(seed = 0) {
  return Uint8Array.from({ length: 64 }, (_, index) => index < 4 ? 0 : (index * 17 + seed + 13) & 255);
}

function put16(bytes, offset, value) { bytes[offset] = value & 255; bytes[offset + 1] = value >>> 8; }
function put32(bytes, offset, value) { bytes.set([value >>> 24, value >>> 16, value >>> 8, value].map(x => x & 255), offset); }
function copyProfile(profile) {
  return { base: profile.base.slice(), system: profile.system?.slice() ?? null,
    buttons: profile.buttons.map(bytes => bytes.slice()), mouseLight: profile.mouseLight.map(bytes => bytes.slice()) };
}

function profileState(v2, seed) {
  const base = fill(seed);
  if (v2) {
    base.set([0, 1, 1, 0, 0, 7, 3, 1, 254, 1, 191], 4);
  } else {
    base[4] = 0x2d; base[5] = 3; base[6] = 0xbf; base[7] = 1;
    base[43] = 1; base[44] = 254;
    put16(base, 50, 777); put16(base, 52, 300); base[54] = 4;
  }
  [400, 800, 1600, 3200, 4800].forEach((value, index) => {
    const offset = (v2 ? 15 : 8) + index * 4;
    put16(base, offset, value); put16(base, offset + 2, value + 50);
  });
  const system = v2 ? fill(seed + 3) : null;
  if (system) system.set([44, 1, 9, 3, 3, 4, 0, 2, 1, 7, 0, 9, 2, 3, 165, 4], 4);
  const buttons = defaults.map((value, index) => {
    const bytes = fill(seed + index);
    bytes[4] = index; put32(bytes, 5, value);
    return bytes;
  });
  const mouseLight = [fill(seed + 21), fill(seed + 22)];
  mouseLight[0][6] = 0;
  return { base, system, buttons, mouseLight };
}

export class OrbitalMemoryTransport {
  mode = "synthetic";
  endpoint;
  profile = 0;
  pairedProductId = 0x080c;
  battery = 72;
  sent = [];
  writes = [];
  saves = 0;
  listeners = new Set();
  hook = null;
  profiles;
  committed;
  receiverLight = fill(5);

  constructor(endpoint = orbitalEndpoint()) {
    this.endpoint = { ...endpoint };
    this.profiles = Array.from({ length: 5 }, (_, index) => profileState(this.v2, index));
    this.committed = this.profiles.map(copyProfile);
    this.receiverLight[4] = 0; this.receiverLight[5] = 128;
  }
  get v2() { return [0x080b, 0x080c].includes(this.endpoint.productId); }
  get state() { return this.profiles[this.profile]; }
  identity() { return { ...this.endpoint }; }
  subscribe(listener) { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  emit(reportId, bytes) { for (const listener of this.listeners) listener(reportId, bytes.slice()); }
  powerCycle() { this.profiles = this.committed.map(copyProfile); }

  response(request, body = new Uint8Array(64), length = 0x81) {
    const bytes = body.slice();
    bytes.set([request[0], request[1], length, request[3]], 0);
    bytes[63] = (161 - bytes.subarray(0, 63).reduce((sum, value) => sum + value, 0)) & 255;
    return bytes;
  }

  async send(reportId, packet) {
    if (reportId !== 0 || packet.length !== 64 || (packet.reduce((a, b) => a + b, 0) & 255) !== 161) {
      throw new Error("Invalid synthetic output frame");
    }
    const bytes = packet.slice();
    this.sent.push(bytes);
    const fault = this.hook?.(bytes, this) ?? {};
    if (fault.failBefore) throw new Error(fault.failBefore);
    const group = bytes[0] & 0x3f;
    const command = bytes[3];
    let response;
    let write = false;
    if (group === 1 && command === 1) {
      const body = fill(4);
      if (this.v2) {
        body[10] = 0; body[11] = this.battery; body[12] = this.profile;
        if (!(bytes[0] & 0x40) && this.endpoint.productId === 0x080b) {
          put16(body, 6, 0x1915); put16(body, 8, this.pairedProductId);
        }
      } else { body[5] = 0; body[6] = this.battery; body[7] = this.profile; }
      response = this.response(bytes, body, this.v2 ? 0x98 : 0x8e);
    } else if (group === 4 && command === 1) {
      response = this.response(bytes, this.state.base, this.v2 ? 0xbc : 0xb5);
    } else if (group === 4 && command === 3 && this.v2) {
      response = this.response(bytes, this.state.system, 0x90);
    } else if (group === 3 && command === 3) {
      response = this.response(bytes, this.state.buttons[bytes[4]], 0x88);
    } else if (group === 0 && command === 7) {
      if (bytes[0] & 0x40) throw new Error("Receiver read was routed to mouse");
      response = this.response(bytes, this.receiverLight, 0x83);
    } else if (group === 5 && command === 1 && this.v2) {
      response = this.response(bytes, this.state.mouseLight[bytes[1]], 0xbc);
    } else if (group === 10 && command === 1) {
      this.saves++;
      if (!fault.ignoreWrite) this.committed = this.profiles.map(copyProfile);
      response = this.response(bytes);
    } else {
      write = true;
      this.writes.push(bytes);
      if (!fault.ignoreWrite) {
        if (group === 4 && command === 2) this.state.base.set(bytes.slice(4, 63), 4);
        else if (group === 4 && command === 4 && this.v2) this.state.system.set(bytes.slice(4, 20), 4);
        else if (group === 4 && command === 4 && !this.v2) this.state.base[5] = bytes[4];
        else if (group === 4 && command === 10 && !this.v2) {
          this.state.base[4] = bytes[4]; this.state.base[43] = bytes[5]; this.state.base[44] = bytes[6];
        } else if (group === 4 && command === 14 && !this.v2) this.state.base.set(bytes.slice(4, 9), 50);
        else if (group === 3 && command === 4) this.state.buttons[bytes[4]].set(bytes.slice(5, 9), 5);
        else if (group === 0 && command === 6) {
          if (bytes[0] & 0x40) throw new Error("Receiver write was routed to mouse");
          this.receiverLight.set(bytes.slice(4, 6), 4);
        } else throw new Error(`Unimplemented synthetic operation ${group}:${command}`);
      }
      response = this.response(bytes);
    }
    fault.afterEffect?.(this, write);
    if (!fault.drop) {
      for (const noise of fault.noise ?? []) this.emit(noise.reportId, noise.bytes);
      this.emit(fault.reportId ?? 0, fault.transform ? fault.transform(response) : response);
    }
    if (fault.failAfter) throw new Error(fault.failAfter);
  }
}
