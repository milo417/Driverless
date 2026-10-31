// Independent source-derived fixture: original firmware descriptor and literal GET 4/5/6/9 packets.
// No production codec imports; opaque example bytes are test choices, never device defaults.
import assert from 'node:assert/strict';

export const descriptor = () => ({usagePage: 0x000b, usage: 0, children: [], inputReports: [], outputReports: [],
  featureReports: [[4,2],[5,3],[6,40],[7,70],[8,1025],[9,5],[10,29],[12,3],[13,1025],[14,2],[15,5],[16,15],[17,2],[18,7],[26,1025],[27,1025],[28,2]].map(([reportId, reportCount]) => ({reportId, items: [{reportSize: 8, reportCount}]}))});
export function checksum(bytes) {
  const value = bytes.slice(0, -2).reduce((sum, byte) => sum + byte, 0);
  bytes[bytes.length - 2] = value & 255; bytes[bytes.length - 1] = value >> 8;
  return bytes;
}
export function fixture(profile = 2) {
  // Independent literal 41-byte stored configuration, with unequal stored axis bytes.
  return Uint8Array.from(checksum([6, 41, profile, 0, 6, 6, 31,
    3, 7, 15, 23, 31, 3, 9, 17, 23, 31, 2, 3, 0xa5, 1, 2, 3,
    30, 1, 2, 3, 30, 23, 45, 67, 30, 89, 123, 147, 30, 201, 210, 220, 0, 0]));
}
export function view(bytes) {
  const backing = new Uint8Array(bytes.length + 9); backing.fill(0xcc); backing.set(bytes, 4);
  return new DataView(backing.buffer, 4, bytes.length);
}
export class Device extends EventTarget {
  vendorId = 0x1e7d; productId = 0x2e24; productName = 'Synthetic Kone EMP'; collections = [descriptor()];
  opened = false; opens = 0; closes = 0; activeProfile = 2; selected = -1;
  reports = Array.from({length: 5}, (_, index) => fixture(index));
  io = []; writes = []; statuses = []; prefixed = true; settingsReads = 0; profileReads = 0; identityReads = 0; profileOpaque = 0xa5; firmware = Uint8Array.of(9, 6, 117, 0x42, 6, 1);
  async open() {this.opens++; if (this.onOpen) await this.onOpen(); this.opened = true;}
  async close() {this.closes++; if (this.failClose) {this.failClose--; throw new Error('Synthetic close failure');} this.opened = false;}
  async sendFeatureReport(id, payload) {
    assert.equal(this.opened, true);
    const data = [...new Uint8Array(payload.buffer ?? payload, payload.byteOffset ?? 0, payload.byteLength)];
    this.io.push({operation: 'send', id, data});
    if (id === 4) {
      assert.equal(data.length, 2); assert.equal(data[1], 0x80); assert.ok(data[0] <= 4);
      this.selected = data[0];
    } else {
      assert.equal(id, 6, 'Only read-bank selection and settings writes are allowed');
      assert.equal(data.length, 40, 'Numbered WebHID payload must exclude report ID');
      const raw = Uint8Array.from([id, ...data]);
      assert.deepEqual(raw.slice(-2), Uint8Array.from(checksum([...raw])).slice(-2));
      assert.equal(raw[1], 41); assert.ok(raw[2] <= 4);
      this.writes.push(raw);
      if (!this.ignoreWrites) this.reports[raw[2]] = raw.slice();
    }
    await this.onSend?.(id, data);
  }
  async receiveFeatureReport(id) {
    assert.equal(this.opened, true); this.io.push({operation: 'receive', id});
    let raw;
    if (id === 4) raw = Uint8Array.of(4, this.statuses.shift() ?? 1, 0);
    else if (id === 5) {this.profileReads++; raw = Uint8Array.of(5, 4, this.activeProfile, this.profileOpaque);}
    else if (id === 9) {this.identityReads++; raw = this.firmware.slice();}
    else {
      assert.equal(id, 6); assert.ok(this.selected >= 0); this.settingsReads++;
      raw = this.reports[this.selected].slice();
    }
    if (this.onRead) raw = await this.onRead(id, raw);
    return view(this.prefixed ? raw : raw.slice(1));
  }
}
