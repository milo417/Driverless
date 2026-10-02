// Synthetic EEPROM device, independent of production codecs.
const finish = bytes => {
  bytes[15] = (85 - 8 - bytes.slice(0, 15).reduce((sum, value) => sum + value, 0)) & 255;
  return bytes;
};
export class ScyroxSettingsDevice extends EventTarget {
  vendorId = 0x3554;
  productId;
  productName = 'Synthetic Scyrox settings';
  opened = false;
  closes = 0;
  cid = 62;
  mid;
  sensor;
  transport;
  profile = 2;
  rfid = [42, 53, 64];
  online = 1;
  io = [];
  memory = new Uint8Array(0x1b30);
  constructor({ mid = 1, sensor = '3950', receiver = true, fixedProfile = false } = {}) {
    super();
    this.mid = mid;
    this.sensor = sensor;
    this.fixedProfile = fixedProfile;
    this.productId = receiver ? 0xf5f4 : 0xf5f6;
    this.transport = receiver ? 5 : 3;
    const reports = () => [{ reportId: 8, items: [{ reportSize: 8, reportCount: 16 }] }];
    this.collections = [
      {
        usagePage: 0xff02,
        usage: 2,
        inputReports: reports(),
        outputReports: reports(),
        featureReports: [],
        children: []
      }
    ];
    this.memory.fill(0xa5);
    for (const [address, value] of [
      [0, 1],
      [2, 3],
      [4, 1],
      [8, 0],
      [10, 1],
      [169, 8],
      [171, 1],
      [173, 6],
      [175, 0],
      [177, 0],
      [181, 1],
      [183, 6],
      [185, 0],
      [189, 0],
      [191, 0],
      [225, 0]
    ])
      this.scalar(address, value);
    this.memory.set([1, 1, 0, 83, 1, 2, 0, 82, 1, 4, 0, 80, 1, 8, 0, 76, 1, 16, 0, 68, 2, 1, 0, 82], 96);
    this.memory.fill(0, 256, 448);
    this.memory.fill(0, 768, 768 + 6 * 384);
    for (let index = 0; index < 8; index++) this.dpi(index, 400 * (index + 1), 450 * (index + 1));
  }
  scalar(address, value) {
    this.memory.set([value, (85 - value) & 255], address);
  }
  dpi(index, x, y) {
    const wide = this.sensor === '3955',
      a = x / (wide ? 1 : 50) - 1,
      b = y / (wide ? 1 : 50) - 1;
    const record = wide
      ? [a & 255, a >> 8, b & 255, b >> 8, 0, 0]
      : [a & 255, b & 255, ((a >> 8) << 2) | ((b >> 8) << 6), 0];
    record[record.length - 1] = (85 - record.reduce((sum, value) => sum + value, 0)) & 255;
    this.memory.set(record, (wide ? 0x1b00 : 12) + index * record.length);
  }
  async open() {
    this.opened = true;
  }
  async close() {
    this.closes++;
    this.opened = false;
  }
  emit(frame) {
    const backing = new Uint8Array(frame.length + 9);
    backing.fill(0xcc);
    backing.set(frame, 4);
    this.dispatchEvent(
      Object.assign(new Event('inputreport'), {
        device: this,
        reportId: 8,
        data: new DataView(backing.buffer, 4, frame.length)
      })
    );
  }
  async sendReport(id, data) {
    const request = Uint8Array.from(data);
    if (
      !this.opened ||
      id !== 8 ||
      request.length !== 16 ||
      (request.reduce((sum, value) => sum + value, 8) & 255) !== 85
    )
      throw Error('Invalid fixture frame');
    this.io.push(request);
    if ((await this.onSend?.(request)) === false) return;
    const address = request[2] * 256 + request[3];
    let body,
      status = 0;
    if (request[0] === 7) {
      if (!this.ignoreWrite) this.memory.set(request.slice(5, 5 + request[4]), address);
      await this.afterWrite?.(request);
      body = request.slice(5, 5 + request[4]);
    } else if (request[0] === 8) {
      await this.beforeRead?.(request);
      body = this.memory.slice(address, address + request[4]);
    } else if (request[0] === 1) body = [0x91, 0x82, 0x73, 0x64, this.cid, this.mid, this.transport, 0];
    else if (request[0] === 3) body = [this.online, ...this.rfid];
    else if (request[0] === 4) body = [67, 0, 0x0e, 0x74];
    else if (request[0] === 18) body = [2, 0x22];
    else if (request[0] === 14) {
      body = this.fixedProfile ? [] : [this.profile];
      status = this.fixedProfile ? 1 : 0;
    } else throw Error('Unexpected fixture opcode');
    const reply = new Uint8Array(16);
    reply.set([request[0], status, request[2], request[3], body.length]);
    reply.set(body, 5);
    this.emit(finish(reply));
  }
  writes() {
    return this.io.filter(request => request[0] === 7);
  }
}
