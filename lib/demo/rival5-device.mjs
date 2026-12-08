// Independent synthetic oracle: native Rival 5 1.0.16 dispatcher/handlers,
// documented in docs/reverse-engineering/steelseries-rival5-20261021.md.
// It imports no production codec. No device capture or hardware execution.
export const fixtureKind = 'source-derived synthetic Rival 5 transport; not a hardware capture';
const report = count => ({ reportId: 0, items: [{ reportSize: 8, reportCount: count }] });
export const rival5Channel = () => ({ usagePage: 0xffc0, usage: 1, children: [], inputReports: [report(64)], outputReports: [report(64)], featureReports: [report(512)] });
const frame = (...prefix) => { const bytes = new Uint8Array(64); bytes.set(prefix); return bytes; };

export class Rival5Device extends EventTarget {
  vendorId = 0x1038;
  productId = 0x183c;
  productName = 'Synthetic wired SteelSeries Rival 5';
  collections = [rival5Channel()];
  firmware = '1.0.16 +344d4866';
  opened = false;
  openCalls = 0;
  closeCalls = 0;
  count = 3;
  active = 1;
  codes = [4, 9, 18, 0xff, 1];
  poll = 1;
  // Own native55-byte layout: nine physical +two wheel records, independent opaque params.
  buttons = Uint8Array.from([
    1, 91, 92, 93, 94, 2, 81, 82, 83, 84, 3, 71, 72, 73, 74,
    4, 61, 62, 63, 64, 5, 51, 52, 53, 54,
    0x51, 0x3a, 41, 42, 43, 0x51, 0x3b, 31, 32, 33, 0x51, 0x3c, 21, 22, 23,
    0x30, 11, 12, 13, 14, 0x31, 1, 2, 3, 4, 0x32, 5, 6, 7, 8,
  ]);
  sent = [];
  ignoreSettings = new Set();
  ignoreSave = false;
  saveCalls = 0;
  persisted = this.snapshot();
  snapshot() { return { count: this.count, active: this.active, codes: [...this.codes], poll: this.poll, buttons: [...this.buttons] }; }
  async open() { this.openCalls++; await this.onOpen?.(); this.opened = true; }
  async close() { this.closeCalls++; await this.onClose?.(); this.opened = false; }
  emitReply(bytes, reportId = 0, device = this) {
    // Deliberately offset DataView: consumers must respect byteOffset/byteLength.
    const storage = new Uint8Array(bytes.length + 8); storage.set(bytes, 4);
    this.dispatchEvent(Object.assign(new Event('inputreport'), { device, reportId, data: new DataView(storage.buffer, 4, bytes.length) }));
  }
  async sendReport(id, data) {
    if (!this.opened || id !== 0 || data.length !== 64) throw new Error('Fixture requires open output report 0, exactly 64 payload bytes.');
    const request = Uint8Array.from(data), command = request[0];
    const used = command === 0x2a ? 56 : command === 0x2d ? 8 : [0xac, 0x2e, 0x2b].includes(command) ? 2 : 1;
    if (request.subarray(used).some(byte => byte !== 0)) throw new Error('Fixture rejects nonzero request padding.');
    if (command === 0xac && request[1] > 4) throw new Error('Single-slot query requires native zero-based index 0..4.');
    this.sent.push(request);
    if (await this.onSend?.(request) === false) return;
    const reply = frame(command);
    switch (command) {
      case 0xaa: reply.set(this.buttons, 1); break;
      case 0x2a:
        if (!this.ignoreSettings.has(command)) this.buttons = request.slice(1, 56);
        break;
      case 0x90: reply.set(new TextEncoder().encode(this.firmware), 1); break;
      case 0xad: reply[1] = this.count; reply[2] = this.active; reply.set(this.codes, 3); break;
      case 0xac: reply[1] = Number(request[1] < this.count); reply[2] = this.codes[request[1]]; break;
      case 0xae: reply[1] = this.active; break;
      case 0xab: reply[1] = this.poll; break;
      case 0x2d:
        // Native batch handler ignores bad count/active but still sends [2d,0].
        if (!this.ignoreSettings.has(command) && request[1] >= 1 && request[1] <= 5 && request[2] < request[1]) {
          this.count = request[1]; this.active = request[2]; this.codes = Array.from(request.slice(3, 8));
        }
        break;
      case 0x2e:
        if (!this.ignoreSettings.has(command) && request[1] < this.count) this.active = request[1];
        break;
      case 0x2b:
        if (!this.ignoreSettings.has(command) && request[1] >= 1 && request[1] <= 4) this.poll = request[1];
        break;
      case 0x11:
        this.saveCalls++;
        if (!this.ignoreSave) this.persisted = this.snapshot();
        break;
      default: throw new Error(`Fixture rejects unsupported command ${command.toString(16)}.`);
    }
    if (await this.onReply?.(reply, request) === false) return;
    this.emitReply(reply);
  }
  writes() { return this.sent.filter(bytes => [0x2a, 0x2d, 0x2e, 0x2b, 0x11].includes(bytes[0])); }
}
