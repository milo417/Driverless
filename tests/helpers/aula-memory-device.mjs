const assert = {
  equal(actual, expected) {
    if (!Object.is(actual, expected))
      throw new Error(`Memory device expected ${expected}, received ${actual}.`);
  },
  ok(value) {
    if (!value) throw new Error('Memory device assertion failed.');
  },
  deepEqual(actual, expected) {
    if (JSON.stringify(actual) !== JSON.stringify(expected))
      throw new Error('Memory device byte arrays differ.');
  },
  fail(message) {
    throw new Error(message);
  }
};

export const aulaReport = () => ({ reportId: 8, items: [{ reportSize: 8, reportCount: 16 }] });
export const aulaCollection = () => ({
  usagePage: 0xff02,
  usage: 2,
  children: [],
  inputReports: [aulaReport()],
  outputReports: [aulaReport()],
  featureReports: []
});
export function aulaFrame(command, data = [], address = 0, status = 0) {
  const frame = new Uint8Array(16);
  frame.set([command, status, address >> 8, address & 255, data.length, ...data]);
  let sum = 8;
  for (let i = 0; i < 15; i++) sum += frame[i];
  frame[15] = (85 - sum) & 255;
  return frame;
}
export class AulaMemoryDevice extends EventTarget {
  vendorId = 0x3554;
  productId = 62737;
  productName = 'Synthetic AULA';
  collections = [aulaCollection()];
  opened = false;
  closes = 0;
  mid = 5;
  type = 2;
  profile = 0;
  online = true;
  sends = [];
  ignoreWrite = false;
  failedPages = new Set();
  failedProfile = false;
  flash = Uint8Array.from({ length: 260 }, (_, i) => (i * 13 + 7) & 255);
  constructor() {
    super();
    for (const [address, value] of [
      [0, 8],
      [10, 1],
      [169, 8],
      [171, 1],
      [173, 3],
      [175, 0],
      [177, 0],
      [185, 0]
    ])
      this.scalar(address, value);
  }
  scalar(address, value) {
    this.flash[address] = value;
    this.flash[address + 1] = (85 - value) & 255;
  }
  async open() {
    this.opened = true;
    await this.onOpen?.();
  }
  async close() {
    this.closes++;
    if (this.onClose) await this.onClose();
    this.opened = false;
  }
  emit(frame) {
    const backing = new Uint8Array(frame.length + 7);
    backing.set(frame, 3);
    const event = new Event('inputreport');
    Object.assign(event, { device: this, reportId: 8, data: new DataView(backing.buffer, 3, frame.length) });
    this.dispatchEvent(event);
  }
  writes() {
    return this.sends.filter(frame => frame[0] === 7);
  }
  async sendReport(id, bytes) {
    assert.equal(id, 8);
    assert.equal(bytes.length, 16);
    assert.equal(this.opened, true);
    const q = Uint8Array.from(bytes);
    assert.equal((8 + q.reduce((a, b) => a + b, 0)) & 255, 85);
    this.sends.push(q);
    if ((await this.onSend?.(q)) === false) return;
    const address = (q[2] << 8) | q[3];
    let data,
      status = 0;
    if (q[0] === 1) {
      assert.deepEqual([...q.slice(4, 9)], [8, 211, 49, 94, 112]);
      data = [0, 0, 0, 0, 132, this.mid, this.type, 0];
    } else if (q[0] === 14) {
      data = [this.profile];
      if (this.failedProfile) status = 1;
    } else if (q[0] === 3) data = [Number(this.online), 0x31, 0x32, 0x33];
    else if (q[0] === 8) {
      assert.equal(q[4], 10);
      assert.equal(address % 10, 0);
      assert.ok(address <= 250);
      data = this.flash.slice(address, address + 10);
      if (this.failedPages.has(address)) status = 1;
    } else if (q[0] === 7) {
      assert.equal(q[4], 2);
      assert.ok([0, 4, 10, 169, 171, 173, 175, 177, 185].includes(address));
      assert.equal((q[5] + q[6]) & 255, 85);
      if (!this.ignoreWrite) this.flash.set(q.slice(5, 7), address);
      await this.afterWrite?.(q);
      data = q.slice(5, 7);
    } else assert.fail(`Unexpected AULA opcode ${q[0]}`);
    const frame = aulaFrame(q[0], data, address, status);
    const changed = await this.transform?.(frame, q);
    if (changed === null) return;
    this.emit(changed ?? frame);
  }
}
