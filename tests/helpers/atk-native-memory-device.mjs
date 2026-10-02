function requireValue(condition, message) {
  if (!condition) throw new Error(message);
}
function reply(q, data) {
  const b = new Uint8Array(16);
  b.set([q[0], 0, q[2], q[3], data.length, ...data]);
  b[15] = (85 - 8 - b.slice(0, 15).reduce((a, b) => a + b, 0)) & 255;
  return b;
}
export class AtkNativeMemoryDevice extends EventTarget {
  opened = false;
  sends = [];
  profile = 1;
  memory = new Uint8Array(256).fill(0xa5);
  transport = 2;
  collections = [
    {
      usagePage: 0xff04,
      usage: 2,
      children: [],
      featureReports: [],
      inputReports: [{ reportId: 8, items: [{ reportSize: 8, reportCount: 16 }] }],
      outputReports: [{ reportId: 8, items: [{ reportSize: 8, reportCount: 16 }] }]
    }
  ];
  constructor(row, vectors) {
    super();
    this.row = row;
    this.productName = row.model;
    this.vendorId = row.vendorId;
    this.productId = row.productId;
    this.cid = row.cid;
    this.mid = row.mid;
    this.memory.set([8, 77, 3, 82, 1, 84, 0, 85, 0, 85]);
    const v = vectors.find(v => v.sensor === row.sensor && v.x === 400);
    requireValue(v, 'Native initial DPI vector is missing.');
    for (let pair = 0; pair < 4; pair++) this.memory.set(v.frame.slice(5, 13), 12 + pair * 8);
  }
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  async sendReport(id, bytes) {
    requireValue(id === 8 && this.opened, 'Invalid memory transport request.');
    const q = Uint8Array.from(bytes);
    requireValue(q.length === 16 && (q.reduce((a, b) => a + b, 8) & 255) === 85, 'Invalid memory report.');
    this.sends.push(q);
    if (q[0] === 7) {
      if (!this.ignoreWrite) this.memory.set(q.slice(5, 5 + q[4]), (q[2] << 8) | q[3]);
      return;
    }
    const data =
      q[0] === 16
        ? [this.cid, this.mid, 0, 0, 0, 0, 1, 2, 3, 4]
        : q[0] === 1
          ? [...q.slice(5, 9), this.cid, this.mid, this.transport, 0]
          : q[0] === 14
            ? [this.profile]
            : q[0] === 8
              ? [...this.memory.slice((q[2] << 8) | q[3], ((q[2] << 8) | q[3]) + q[4])]
              : null;
    requireValue(data, 'No undeclared native family query.');
    const buffer = new Uint8Array(23);
    buffer.set(reply(q, data), 3);
    const event = new Event('inputreport');
    Object.assign(event, { device: this, reportId: 8, data: new DataView(buffer.buffer, 3, 16) });
    this.dispatchEvent(event);
  }
  writes() {
    return this.sends.filter(q => q[0] === 7);
  }
}
