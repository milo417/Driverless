const channel = () => ({
  usagePage: 0xff60,
  usage: 0x61,
  children: [],
  featureReports: [],
  inputReports: [{ reportId: 0, items: [{ reportSize: 8, reportCount: 32 }] }],
  outputReports: [{ reportId: 0, items: [{ reportSize: 8, reportCount: 32 }] }]
});

// Wire layer IDs are 1–8; only this fake's dense memory rows subtract one.
// Device memory is independent of the production codec and returned UI state.
export class NapeBindingsDevice extends EventTarget {
  vendorId = 0x3434;
  productId = 0x0440;
  productName = 'Nape bindings memory device';
  collections = [channel()];
  opened = false;
  closeCount = 0;
  sent = [];
  mutations = [];
  firmware = '1.3.0';
  layer = 1;
  layerCount = 3;
  stages = [400, 800, 1600];
  active = 1;
  usb = 3;
  rf = 2;
  usbMask = 0x78;
  rfMask = 0x7f;
  slots = [
    { vid: 0x3434, pid: 0x0440, status: 1 },
    { vid: 0, pid: 0, status: 0 },
    { vid: 0, pid: 0, status: 0 }
  ];
  gestures = [0x1204, 217, 218, 0];
  tapHold = [[0x41, 0x42]];
  combos = [[0x99, 0x88]];
  drop = new Set();
  ignoreWrites = false;
  onSend;
  afterWrite;
  replyTransform;
  ackTransform;

  constructor({ receiver = false, layers = 3 } = {}) {
    super();
    if (receiver) this.productId = 0xd026;
    this.layerCount = layers;
    this.layerAngles = Array.from({ length: layers }, (_, i) => i % 8);
    this.keymaps = Array.from({ length: layers }, (_, i) => [211, 212, 209, 210, 0x6a01 + i, 0, 0x55aa + i]);
    this.encoders = Array.from({ length: layers }, () => [217, 218]);
  }
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
    this.closeCount++;
  }
  memory() {
    return structuredClone({
      keymaps: this.keymaps,
      encoders: this.encoders,
      gestures: this.gestures,
      tapHold: this.tapHold,
      combos: this.combos
    });
  }
  emit(bytes) {
    const backing = new Uint8Array(bytes.length + 12);
    backing.set(bytes, 6);
    const event = new Event('inputreport');
    Object.assign(event, { device: this, reportId: 0, data: new DataView(backing.buffer, 6, bytes.length) });
    this.dispatchEvent(event);
  }
  async sendReport(id, data) {
    if (id !== 0 || data.length !== 32) throw new Error('Unexpected Nape packet envelope');
    const p = Uint8Array.from(data);
    this.sent.push(p);
    if ((await this.onSend?.(p)) === false) return;
    const b = new Uint8Array(32);
    b[0] = p[0];
    b[1] = p[1];
    const addressedLayer =
      p[0] === 0x12
        ? ((p[1] << 8) | p[2]) / 14
        : [0x05, 0x14, 0x15].includes(p[0])
          ? p[1]
          : p[0] === 0xa7 && [0x2d, 0x38, 0x39].includes(p[1])
            ? p[2]
            : undefined;
    if (
      addressedLayer !== undefined &&
      (!Number.isInteger(addressedLayer) || addressedLayer < 1 || addressedLayer > this.layerCount)
    )
      throw new Error('Invalid wire layer address');
    let domain = 'core',
      write = false,
      ack = true;
    if (p[0] === 0xa1) b.set(new TextEncoder().encode(this.firmware), 1);
    else if (p[0] === 0x11) b[1] = this.layerCount;
    else if (p[0] === 0xa3) b[1] = this.layer;
    else if (p[0] === 0xb2)
      this.slots.forEach((s, i) =>
        b.set([s.vid & 255, s.vid >> 8, s.pid & 255, s.pid >> 8, s.status], 2 + i * 5)
      );
    else if (p[0] === 0x12) {
      domain = 'buttons';
      const offset = (p[1] << 8) | p[2];
      if (offset % 14 || p[3] !== 14 || !this.keymaps[offset / 14 - 1])
        throw new Error('Invalid keymap address');
      b.set(p.slice(1, 4), 1);
      this.keymaps[offset / 14 - 1].forEach((v, i) => b.set([v >> 8, v & 255], 4 + i * 2));
    } else if (p[0] === 0x14) {
      domain = 'encoder';
      b.set(p.slice(1, 4), 1);
      const value = this.encoders[p[1] - 1][p[3]];
      b.set([value >> 8, value & 255], 4);
    } else if (p[0] === 0x05) {
      write = true;
      b.set(p.slice(1), 1);
      if (p[2] !== 0 || p[3] > 5) throw new Error('Invalid physical button address');
      if (!this.ignoreWrites) this.keymaps[p[1] - 1][p[3]] = (p[4] << 8) | p[5];
    } else if (p[0] === 0x15) {
      write = true;
      b.set(p.slice(1), 1);
      if (p[2] !== 0 || p[3] > 1) throw new Error('Invalid encoder address');
      if (!this.ignoreWrites) this.encoders[p[1] - 1][p[3]] = (p[4] << 8) | p[5];
    } else if (p[0] === 0xa7) {
      switch (p[1]) {
        case 0x20:
          b[2] = this.layerAngles[this.layer - 1];
          break;
        case 0x38:
          b[2] = this.layerAngles[p[2] - 1];
          break;
        case 0x3c:
          b[2] = this.stages.length;
          break;
        case 0x21:
          b[2] = this.active;
          break;
        case 0x24:
          b[2] = this.stages[p[2]] & 255;
          b[3] = this.stages[p[2]] >> 8;
          break;
        case 0x0d:
          b[5] = this.usbMask;
          b[6] = this.usb;
          b[10] = this.rfMask;
          b[11] = this.rf;
          break;
        case 0x2a:
          domain = 'gestures';
          this.gestures.forEach((v, i) => b.set([v & 255, v >> 8], 2 + i * 2));
          break;
        case 0x29:
          write = true;
          if (!this.ignoreWrites)
            this.gestures = Array.from({ length: 4 }, (_, i) => p[2 + i * 2] | (p[3 + i * 2] << 8));
          break;
        case 0x2d:
          write = true;
          if (!this.ignoreWrites) this.layer = p[2];
          break;
        case 0x39:
          write = true;
          ack = false;
          if (!this.ignoreWrites) this.layerAngles[p[2] - 1] = p[3];
          break;
        case 0x22:
          write = true;
          ack = false;
          if (!this.ignoreWrites) this.active = p[2];
          break;
        case 0x23:
          write = true;
          ack = false;
          if (!this.ignoreWrites) this.stages[p[2]] = p[3] | (p[4] << 8);
          break;
        case 0x0e:
          write = true;
          ack = false;
          if (!this.ignoreWrites) {
            this.usb = p[2];
            this.rf = p[3];
          }
          break;
        default:
          throw new Error(`Unmodeled Nape subcommand ${p[1]}`);
      }
    } else throw new Error(`Unmodeled Nape command ${p[0]}`);
    if (write) {
      this.mutations.push(p);
      await this.afterWrite?.(p);
      if (!ack) return;
      const reply = this.ackTransform ? this.ackTransform(b, p) : b;
      if (reply) this.emit(reply);
    } else if (!this.drop.has(domain)) {
      const reply = this.replyTransform ? this.replyTransform(b, p) : b;
      if (reply) this.emit(reply);
    }
  }
}
