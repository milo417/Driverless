export class PwnageMemoryDevice extends EventTarget {
  vendorId = 0x3662;
  productId = 0x2001;
  productName = 'Synthetic StormBreaker V2';
  opened = false;
  closes = 0;
  sends = [];
  collections = [
    {
      usagePage: 0xff00,
      usage: 1,
      children: [],
      inputReports: [],
      outputReports: [],
      featureReports: [{ reportId: 0, items: [{ reportSize: 8, reportCount: 64 }] }]
    }
  ];
  profile = 0;
  maximumDpi = 36000;
  lightSleepSupported = false;
  profiles = Array.from({ length: 5 }, () => ({
    motion: 1,
    sleep: 30,
    light: 30,
    rate: 1,
    lod: 1,
    angle: 0,
    ripple: 0,
    stages: [
      { x: 400, y: 500 },
      { x: 800, y: 900 }
    ],
    active: 0,
    colors: [
      { r: 255, g: 0, b: 0 },
      { r: 0, g: 255, b: 0 }
    ],
    buttons: Array.from({ length: 5 }, (_, i) => ({ kind: 1, data: [i + 1], reserved: 0, tail: [] }))
  }));
  unsupported = new Set();
  ignoreWrites = false;
  async open() {
    await this.onOpen?.();
    this.opened = true;
  }
  async close() {
    await this.onClose?.();
    this.closes++;
    this.opened = false;
  }
  writes() {
    return this.sends.filter(bytes => bytes[5] < 0x80);
  }
  async sendFeatureReport(id, bytes) {
    if (id !== 0 || bytes.length !== 64 || !this.opened)
      throw new Error('Invalid synthetic transport request.');
    const b = Uint8Array.from(bytes);
    this.sends.push(b);
    this.pending = b;
    if ((await this.onSend?.(b)) === false) return;
    if (b[5] >= 0x80 || this.ignoreWrites) return;
    const value = this.profiles[b[6] - 1];
    if (!value) throw new Error('Unknown synthetic profile.');
    if (b[4] === 0 && b[5] === 7) value.sleep = (b[7] << 8) | b[8];
    else if (b[4] === 0 && b[5] === 22) value.light = (b[7] << 8) | b[8];
    else if (b[4] === 1 && b[5] === 9) value.motion = b[7];
    else if (b[4] === 1 && b[5] === 0) value.rate = b[7];
    else if (b[4] === 1 && b[5] === 8) value.lod = b[7];
    else if (b[4] === 1 && b[5] === 4) value.angle = b[7];
    else if (b[4] === 1 && b[5] === 10) value.ripple = b[7];
    else if (b[4] === 1 && b[5] === 1) {
      const view = new DataView(b.buffer);
      value.stages = Array.from({ length: b[7] }, (_, i) => ({
        x: view.getUint16(8 + 4 * i),
        y: view.getUint16(10 + 4 * i)
      }));
    } else if (b[4] === 1 && b[5] === 2) value.active = b[7] - 1;
    else if (b[4] === 2 && b[5] === 1)
      value.colors = Array.from({ length: (b[3] - 1) / 3 }, (_, i) => ({
        r: b[7 + 3 * i],
        g: b[8 + 3 * i],
        b: b[9 + 3 * i]
      }));
    else if (b[4] === 3 && b[5] === 0)
      value.buttons[b[7] - 1] = { kind: b[9], data: [...b.slice(11, 11 + b[10])], reserved: b[8], tail: [] };
    else throw new Error('Unknown synthetic setting.');
    this.onWrite?.(b);
  }
  async receiveFeatureReport(id) {
    if (id !== 0) throw new Error('Invalid synthetic report ID.');
    const q = this.pending,
      custom = await this.onRead?.(q);
    if (custom) return custom;
    const b = new Uint8Array(64);
    b.set([0xa1, 0, 2, q[3], q[4], q[5]]);
    if (this.unsupported.has(q[5]) || this.unsupported.has(`${q[4]}:${q[5]}`)) b[0] = 0xa2;
    if (q[4] === 0 && q[5] === 0x85) b[6] = this.profile + 1;
    else if (q[4] === 1 && q[5] === 0x8c) {
      b[6] = this.maximumDpi & 255;
      b[7] = this.maximumDpi >>> 8;
    } else {
      b[6] = q[6];
      const value = this.profiles[q[6] - 1];
      if (q[4] === 0 && [7, 0x87].includes(q[5])) {
        b[7] = value.sleep >>> 8;
        b[8] = value.sleep & 255;
      } else if (q[4] === 0 && [22, 0x96].includes(q[5])) {
        b[7] = value.light >>> 8;
        b[8] = value.light & 255;
        if (!this.lightSleepSupported) b[0] = 0xa2;
      } else if (q[4] === 1 && [9, 0x89].includes(q[5])) b[7] = value.motion;
      else if (q[4] === 1 && [0, 0x80].includes(q[5])) b[7] = value.rate;
      else if (q[4] === 1 && [8, 0x88].includes(q[5])) b[7] = value.lod;
      else if (q[4] === 1 && [4, 0x84].includes(q[5])) b[7] = value.angle;
      else if (q[4] === 1 && [10, 0x8a].includes(q[5])) b[7] = value.ripple;
      else if (q[4] === 1 && [1, 0x81].includes(q[5])) {
        b[3] = 2 + 4 * value.stages.length;
        b[7] = value.stages.length;
        const view = new DataView(b.buffer);
        value.stages.forEach((s, i) => {
          view.setUint16(8 + 4 * i, s.x);
          view.setUint16(10 + 4 * i, s.y);
        });
      } else if (q[4] === 1 && [2, 0x82].includes(q[5])) b[7] = value.active + 1;
      else if (q[4] === 2 && [1, 0x81].includes(q[5])) {
        b[3] = 1 + 3 * value.colors.length;
        value.colors.forEach((c, i) => b.set([c.r, c.g, c.b], 7 + 3 * i));
      } else if (q[4] === 3 && [0, 0x80].includes(q[5])) {
        const record = value.buttons[q[7] - 1];
        b[3] = 5 + record.data.length;
        b[7] = q[7];
        b[8] = record.reserved;
        b[9] = record.kind;
        b[10] = record.data.length;
        b.set(record.data, 11);
        b.set(record.tail, 11 + record.data.length);
      } else throw new Error('Unknown synthetic query.');
    }
    this.transform?.(b, q);
    const backing = new Uint8Array(80).fill(0x55);
    backing.set(b, 7);
    return new DataView(backing.buffer, 7, 64);
  }
}
