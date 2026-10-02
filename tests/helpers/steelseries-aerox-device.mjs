export const fixtureKind = 'synthetic transport; literal source-derived layouts; not a hardware capture';
const report = count => ({ reportId: 0, items: [{ reportSize: 8, reportCount: count }] });
export const aeroxChannel = () => ({
  usagePage: 0xffc0,
  usage: 1,
  children: [],
  inputReports: [report(64)],
  outputReports: [report(64)],
  featureReports: [report(514)]
});

export class AeroxDevice extends EventTarget {
  vendorId = 0x1038;
  productId = 0x1836;
  productName = 'SteelSeries Aerox 3 (synthetic)';
  collections = [aeroxChannel()];
  opened = false;
  openCalls = 0;
  closeCalls = 0;
  firmware = '1.0.22 +1922679c';
  count = 3;
  active = 1;
  codes = [8, 18, 36, 245, 0];
  poll = 1;
  brightness = 60;
  buttonBytes = Uint8Array.from([1, 2, 3, 4, 5, 48, 49, 50].flatMap(code => [code, 0, 0, 0, 0]));
  get opaqueButtons() {
    return Array.from({ length: 8 }, (_, index) => this.buttonBytes[index * 5]);
  }
  lightingEffect = [7, 19, 31];
  reactiveBytes = Uint8Array.from([0, 0, 11, 22, 33]);
  defaultLighting = 1;
  reactiveIncrement = 15;
  sent = [];
  ignoreSettings = new Set();
  ignoreSave = false;
  saveCalls = 0;
  persisted = this.snapshot();
  snapshot() {
    return {
      table: { count: this.count, active: this.active, codes: [...this.codes] },
      pollingCode: this.poll,
      brightness: this.brightness,
      buttons: this.buttonBytes.slice(),
      reactive: this.reactiveBytes.slice()
    };
  }
  async open() {
    this.openCalls++;
    await this.onOpen?.();
    this.opened = true;
  }
  async close() {
    this.closeCalls++;
    await this.onClose?.();
    this.opened = false;
  }
  emitReply(bytes, reportId = 0) {
    const storage = new Uint8Array(bytes.length + 8);
    storage.set(bytes, 4);
    this.dispatchEvent(
      Object.assign(new Event('inputreport'), {
        device: this,
        reportId,
        data: new DataView(storage.buffer, 4, bytes.length)
      })
    );
  }
  async sendReport(id, data) {
    if (id !== 0 || data.length !== 64 || !this.opened)
      throw new Error('Fixture expected an open 64-byte report-0 transport.');
    const request = Uint8Array.from(data);
    this.sent.push(request);
    if ((await this.onSend?.(request)) === false) return;
    const reply = new Uint8Array(64);
    reply[0] = request[0];
    switch (request[0]) {
      case 0x90:
        reply.set(new TextEncoder().encode(this.firmware), 1);
        break;
      case 0xad:
        reply.set([this.count, this.active, ...this.codes], 1);
        break;
      case 0xac:
        reply.set([Number(request[1] < this.count), this.codes[request[1]]], 1);
        break;
      case 0xae:
        reply[1] = this.active;
        break;
      case 0xab:
        reply[1] = this.poll;
        break;
      case 0xa3:
        reply[1] = this.brightness;
        break;
      case 0xaa:
        reply.set(this.buttonBytes, 1);
        break;
      case 0xa6:
        reply.set(this.reactiveBytes, 1);
        break;
      case 0x26:
        if (!this.ignoreSettings.has(0x26) && request[1] <= 1)
          this.reactiveBytes = Uint8Array.from([
            request[1],
            Number(request[2] !== 0),
            ...request.slice(3, 6)
          ]);
        break;
      case 0x2a:
        if (!this.ignoreSettings.has(0x2a)) this.buttonBytes = request.slice(1, 41);
        break;
      case 0x2d:
        if (!this.ignoreSettings.has(0x2d) && request[1] >= 1 && request[1] <= 5 && request[2] < request[1]) {
          this.count = request[1];
          this.active = request[2];
          this.codes = [...request.slice(3, 8)];
        }
        break;
      case 0x2b:
        if (!this.ignoreSettings.has(0x2b) && request[1] >= 1 && request[1] <= 4) this.poll = request[1];
        break;
      case 0x23:
        if (!this.ignoreSettings.has(0x23) && request[1] <= 100) this.brightness = request[1];
        break;
      case 0x11:
        this.saveCalls++;
        if (!this.ignoreSave) this.persisted = this.snapshot();
        break;
      default:
        throw new Error(`Unimplemented fixture command: ${request[0].toString(16)}`);
    }
    if ((await this.onReply?.(reply, request)) === false) return;
    this.emitReply(reply);
  }
  writes() {
    return this.sent.filter(frame => [0x2d, 0x2b, 0x23, 0x2a, 0x26, 0x11].includes(frame[0]));
  }
}
