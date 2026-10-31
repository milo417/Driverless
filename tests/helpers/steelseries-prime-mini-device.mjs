// Independent synthetic oracle: native Prime Mini 1.0.11 dispatcher/handlers,
// documented in docs/reverse-engineering/steelseries-firmware-mining-20261014.md.
// It imports no production codec. No device capture or hardware execution.
export const fixtureKind = 'source-derived synthetic Prime Mini transport; not a hardware capture';
const report = count => ({ reportId: 0, items: [{ reportSize: 8, reportCount: count }] });
export const primeMiniChannel = () => ({ usagePage: 0xffc0, usage: 1, children: [], inputReports: [report(64)], outputReports: [report(64)], featureReports: [report(514)] });
const frame = (...prefix) => { const bytes = new Uint8Array(64); bytes.set(prefix); return bytes; };
const tableInto = (bytes, units) => units.forEach((value, index) => { bytes[3 + index * 2] = value & 255; bytes[4 + index * 2] = value >>> 8; });
const read16 = (bytes, offset) => bytes[offset] | (bytes[offset + 1] << 8);

export class PrimeMiniDevice extends EventTarget {
  vendorId = 0x1038;
  productId = 0x184d;
  productName = 'Synthetic wired SteelSeries Prime Mini';
  collections = [primeMiniChannel()];
  firmware = '1.0.11 +b30061bc';
  opened = false;
  openCalls = 0;
  closeCalls = 0;
  count = 3;
  active = 1;
  units = [8, 16, 32, 0xbeef, 0];
  poll = 1;
  buttons = Uint8Array.from([1, 9, 8, 7, 6, 2, 5, 4, 3, 2, 3, 1, 2, 3, 4, 4, 8, 7, 6, 5, 5, 4, 3, 2, 1, 0x30, 0xa1, 0xb2, 0xc3, 0xd4, 0x31, 11, 12, 13, 14, 0x32, 15, 16, 17, 18]);
  sent = [];
  ignoreSettings = new Set();
  ignoreSave = false;
  saveCalls = 0;
  persisted = this.snapshot();
  snapshot() { return { count: this.count, active: this.active, units: [...this.units], poll: this.poll, buttons: [...this.buttons] }; }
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
    const used = command === 0x2a ? 41 : command === 0x2d ? 13 : [0x90, 0xac, 0x2e, 0x2b].includes(command) ? 2 : 1;
    if (request.subarray(used).some(byte => byte !== 0)) throw new Error('Fixture rejects nonzero request padding.');
    if (command === 0x90 && request[1] !== 1) throw new Error('Full firmware build query requires selector 1.');
    if (command === 0xac && request[1] > 4) throw new Error('Single-slot query requires native zero-based index 0..4.');
    this.sent.push(request);
    if (await this.onSend?.(request) === false) return;
    const reply = frame(command);
    switch (command) {
      case 0x90: reply.set(new TextEncoder().encode(this.firmware), 1); break;
      case 0xaa: reply.set(this.buttons, 1); break;
      case 0x2a: if (!this.ignoreSettings.has(command)) this.buttons = request.slice(1, 41); break;
      case 0xad: reply[1] = this.count; reply[2] = this.active; tableInto(reply, this.units); break;
      case 0xac: reply[1] = Number(request[1] < this.count); reply[2] = this.units[request[1]] & 255; reply[3] = this.units[request[1]] >>> 8; break;
      case 0xae: reply[1] = this.active; break;
      case 0xab: reply[1] = this.poll; break;
      case 0x2d:
        // Native batch handler ignores bad count/active but still sends [2d,0].
        if (!this.ignoreSettings.has(command) && request[1] >= 1 && request[1] <= 5 && request[2] < request[1]) {
          this.count = request[1]; this.active = request[2]; this.units = Array.from({ length: 5 }, (_, index) => read16(request, 3 + index * 2));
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
