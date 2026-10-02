import assert from 'node:assert/strict';

export const DARMOSHARK_BATCH_MODELS = [
  [0x072d, 'M3 Pro'],
  [0x073c, 'M3XS Pro'],
  [0x0736, 'M3XS'],
  [0x073a, 'M3 Pro Max'],
  [0x0740, 'M3S Max'],
  [0x073e, 'M3 Micro Pro'],
  [0x0733, 'M2'],
  [0x073f, 'M2 Pro'],
  [0x073d, 'M5 Pro'],
  [0x0749, 'M5 Air'],
  [0x0737, 'M5'],
  [0x0722, 'M3S Pro'],
  [0x0744, 'N7'],
  [0x0745, 'N7 Max'],
  [0x0735, 'N5'],
  [0x0738, 'M3 Micro']
];
const put16 = (bytes, offset, value) => {
  bytes[offset] = value & 255;
  bytes[offset + 1] = value >>> 8;
};
const report = () => ({ reportId: 0, items: [{ reportSize: 8, reportCount: 64 }] });
function bank(variant, index) {
  const v2 = variant === 'dms_v2',
    sensor = new Uint8Array(64),
    system = new Uint8Array(64);
  sensor.fill(0x50 + index);
  sensor.set([4, 0, v2 ? 0xbc : 0xb5, 1]);
  system.fill(0x60 + index);
  system.set([4, 0, 0x90, 3]);
  if (v2) {
    sensor.set([0, 1, 1, 1, 0, 0, 0, 1, 0, 1, 7], 4);
    put16(system, 4, 300);
    put16(system, 6, 600);
    system.set([3, 8, 1, 1, 0, 1, 0, 2, 3, 4, 1, 2], 8);
  } else {
    sensor.set([0x7c, 3, 7, 1], 4);
    sensor[43] = 1;
    sensor[44] = 0;
    put16(sensor, 50, 600);
    put16(sensor, 52, 300);
    sensor[54] = 8;
  }
  [
    [400 + index * 50, 400 + index * 50],
    [800 + index * 100, 1600 + index * 100],
    [1600, 1600],
    [0, 0],
    [0, 0]
  ].forEach(([x, y], i) => {
    put16(sensor, (v2 ? 15 : 8) + 4 * i, x);
    put16(sensor, (v2 ? 15 : 8) + 4 * i + 2, y);
  });
  const buttons = [
    Uint8Array.of(1, 0, 240, 0),
    Uint8Array.of(1, 0, 241, 0),
    Uint8Array.of(1, 0, 242, 0),
    Uint8Array.of(1, 0, 244, 0),
    Uint8Array.of(1, 0, 243, 0),
    new Uint8Array(4),
    new Uint8Array(4),
    Uint8Array.of(1, 0, 248, 1),
    Uint8Array.of(1, 0, 248, 255)
  ];
  const macros = new Uint8Array(54);
  put16(macros, 0, 52);
  put16(macros, 2, 52);
  macros[4] = 1;
  macros[7] = 4;
  macros[8] = 65 + index;
  put16(macros, 44, 2);
  macros.set([1, 4, 5, 0, 129, 4, 7, 0], 46);
  const lightPages = [new Uint8Array(64), new Uint8Array(64)];
  lightPages.forEach((p, i) => {
    p.fill(0x30 + index + i, 4, 63);
    p.set([5, i, 0xbc, 1]);
  });
  lightPages[0][6] = index % 4;
  return { sensor, system, buttons, macros, lightPages };
}

// Independent literal protocol fixture; no production encoder is used.
export class DarmosharkBatchDevice extends EventTarget {
  vendorId = 0x1915;
  productName = 'Synthetic Darmoshark batch';
  opened = false;
  selected = 2;
  rateCount = 6;
  sends = [];
  pendingSwitch = undefined;
  pendingSetting = undefined;
  pendingLight = undefined;
  pendingLightRecord = undefined;
  collections = [
    {
      usagePage: 0xff0a,
      usage: 1,
      inputReports: [report()],
      outputReports: [report()],
      featureReports: [],
      children: []
    }
  ];
  constructor(productId = 0x072d, variant = 'dms_v2') {
    super();
    this.productId = productId;
    this.variant = variant;
    this.banks = Array.from({ length: 5 }, (_, i) => bank(variant, i));
  }
  get current() {
    return this.banks[this.selected];
  }
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  emit(reply) {
    const buffer = new Uint8Array(reply.length + 8);
    buffer.set(reply, 3);
    this.dispatchEvent(
      Object.assign(new Event('inputreport'), {
        device: this,
        reportId: 0,
        data: new DataView(buffer.buffer, 3, reply.length)
      })
    );
  }
  power() {
    const p = new Uint8Array(64);
    p.set([1, 0, 0x98, 1]);
    if (this.variant === 'dms_v2') {
      p[4] = 1;
      p[5] = this.rateCount;
      put16(p, 6, this.vendorId);
      put16(p, 8, this.productId);
      p[10] = 0;
      p[11] = 72;
      p[12] = this.selected;
    } else {
      p[5] = 0;
      p[6] = 72;
      p[7] = this.selected;
      p[10] = this.rateCount;
    }
    return p;
  }
  async sendReport(id, data) {
    assert.equal(id, 0);
    assert.equal(this.opened, true);
    const q = Uint8Array.from(data);
    this.sends.push(q);
    assert.equal(q.length, 64);
    assert.equal(
      q.reduce((sum, v) => (sum + v) & 255, 0),
      0xa1
    );
    if (this.onRequest && (await this.onRequest(q)) === false) return;
    let r = new Uint8Array(64);
    r.set([q[0], q[1], 0x81, q[3]]);
    if (q[0] === 1 && q[3] === 1) r = this.power();
    else if (q[0] === 0 && q[3] === 0) r.set([0, 0, 0x81, 0, 0x11, 7, 0x15, 0x19, 6, 2]);
    else if (q[0] === 4 && q[3] === 1) r = this.current.sensor.slice();
    else if (q[0] === 4 && q[3] === 3) {
      assert.equal(this.variant, 'dms_v2');
      r = this.current.system.slice();
    } else if (q[0] === 3 && q[3] === 3) {
      r[4] = q[4];
      r.set(this.current.buttons[q[4]], 5);
    } else if (q[0] === 7 && q[3] === 1) {
      assert.equal(this.variant, 'dms_v2');
      r.set(this.current.macros.slice(q[1] * 59, (q[1] + 1) * 59), 4);
    } else if (q[0] === 5 && q[3] === 1) {
      assert.equal(this.variant, 'dms_v2');
      assert.ok(q[1] === 0 || q[1] === 1);
      assert.equal(q[2], 0x83);
      r = this.current.lightPages[q[1]].slice();
    } else if (q[0] === 5 && q[3] === 5) {
      assert.equal(this.variant, 'dms_v2');
      assert.equal(q[2], 0x82);
      assert.ok(q[4] < 4);
      assert.ok(q.slice(5, 63).every(v => v === 0));
      if (!this.ignoreLight) this.pendingLight = q[4];
    } else if (q[0] === 5 && q[3] === 4) {
      assert.equal(this.variant, 'dms_v2');
      assert.equal(q[2], 0x9d);
      assert.ok(q[4] < 3);
      assert.equal(q[5], 0);
      assert.equal(q[6], 7);
      assert.equal(q[9], 0);
      assert.equal(q[10], 0);
      assert.ok(q.slice(33, 63).every(v => v === 0));
      if (!this.ignoreLight) this.pendingLightRecord = { mode: q[4], bytes: q.slice(5, 33) };
    } else if (q[0] === 2) {
      assert.equal(q[2], 0x82);
      assert.equal(q[3], this.variant === 'dms' ? 1 : 2);
      assert.ok(q[4] < 5);
      assert.ok(q.slice(5, 63).every(v => v === 0));
      if (!this.ignoreSwitch) this.pendingSwitch = q[4];
    } else if (q[0] === 4 && [2, 4].includes(q[3])) {
      assert.equal(q[2], q[3] === 4 ? 0x90 : this.variant === 'dms_v2' ? 0xbc : 0xb5);
      if (!this.ignoreSetting)
        this.pendingSetting = { key: q[3] === 2 ? 'sensor' : 'system', bytes: q.slice(4, 63) };
    } else if (q[0] === 10 && q[3] === 1) {
      if (!this.ignoreSave) {
        if (this.pendingSwitch !== undefined) this.selected = this.pendingSwitch;
        if (this.pendingSetting) this.current[this.pendingSetting.key].set(this.pendingSetting.bytes, 4);
        if (this.pendingLight !== undefined) this.current.lightPages[0][6] = this.pendingLight;
        if (this.pendingLightRecord) {
          const { mode, bytes } = this.pendingLightRecord;
          this.current.lightPages[mode === 2 ? 1 : 0].set(bytes, mode === 0 ? 7 : mode === 1 ? 35 : 4);
        }
      }
      this.pendingSwitch = undefined;
      this.pendingSetting = undefined;
      this.pendingLight = undefined;
      this.pendingLightRecord = undefined;
      this.afterSave?.();
    } else assert.fail(`Unreviewed fixture operation ${q[0]}:${q[3]}`);
    if (this.onReply) r = await this.onReply(r, q);
    if (r) this.emit(r);
  }
  switches() {
    return this.sends.filter(q => q[0] === 2);
  }
  saves() {
    return this.sends.filter(q => q[0] === 10);
  }
  settingsWrites() {
    return this.sends.filter(q => q[0] === 4 && [2, 4].includes(q[3]));
  }
}
