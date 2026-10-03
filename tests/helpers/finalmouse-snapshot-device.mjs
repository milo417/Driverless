// Literal XPanel responses, independent of product codecs.
export class FinalmouseSnapshotDevice extends EventTarget {
  vendorId = 0x361d;
  productId;
  productName = 'Synthetic XPanel';
  opened = false;
  io = [];
  dpi = 1600;
  rate = 4000;
  lod = 1;
  motion = 0;
  bhop = 0;
  window = 5;
  led = 1;
  color = [12, 34, 56];
  click = [1, 1];
  actuation = [630, 630, 15, 15];
  msp = [700, 700];
  firmware = '8.0.3';
  constructor(pid = 0x0300) {
    super();
    this.productId = pid;
    this.ulx = pid === 0x0100;
    this.receiver = pid < 0x0310;
    this.output = this.ulx ? 4 : 1;
    this.input = this.ulx ? 5 : 2;
    this.collections = [
      {
        usagePage: 0xff00,
        usage: 1,
        children: [],
        featureReports: [],
        inputReports: [{ reportId: this.input, items: [{ reportSize: 8, reportCount: 63 }] }],
        outputReports: [{ reportId: this.output, items: [{ reportSize: 8, reportCount: 63 }] }]
      }
    ];
  }
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  writes() {
    return this.io.filter(q => q[2] > 0);
  }
  lastRead() {
    return this.ulx ? 20 : this.receiver ? 54 : 55;
  }
  emit(command, body) {
    const raw = new Uint8Array(72);
    raw.set([body.length + 2, command | 0x80, body.length, ...body], 5);
    this.dispatchEvent(
      Object.assign(new Event('inputreport'), {
        device: this,
        reportId: this.input,
        data: new DataView(raw.buffer, 5, 63)
      })
    );
  }
  async sendReport(id, data) {
    const q = Uint8Array.from(data);
    if (!this.opened || id !== this.output || q.length !== 63 || q[0] !== q[2] + 2)
      throw Error('Invalid XPanel frame');
    this.io.push(q);
    if ((await this.onSend?.(q)) === false) return;
    const cmd = q[1] & 127,
      u16 = value => [value & 255, (value >>> 8) & 255];
    if (q[2]) {
      if (cmd === 16 && q[2] === 2) this.dpi = q[3] | (q[4] << 8);
      else if (cmd === 17 && q[2] === 2) this.rate = q[3] | (q[4] << 8);
      else throw Error('Unmodeled fixture SET');
    }
    const values = {
      38: [255, 0, 0],
      3: u16(this.dpi),
      4: u16(this.rate),
      16: u16(this.dpi),
      17: u16(this.rate),
      21: [this.lod],
      18: [this.motion],
      23: [this.bhop],
      24: [this.window],
      20: [this.led],
      54: this.color,
      31: this.click,
      53: this.actuation.flatMap(u16),
      55: this.msp.flatMap(u16),
      12: [...new TextEncoder().encode(this.firmware), 0]
    };
    if (!values[cmd]) throw Error('Unmodeled fixture GET');
    this.emit(cmd, values[cmd]);
  }
}
