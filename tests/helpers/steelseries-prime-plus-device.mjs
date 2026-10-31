// Independent synthetic oracle: original wired Prime+ 1.0.16+c4f2004 dispatcher/handlers,
// documented in docs/reverse-engineering/steelseries-prime-plus-20261021.md.
// Plus-only source anchors: table at0800f278, E1 GET0800735c,61 SET08007800,
// D3 GET08007490, firmware GET0800b9e4, dispatcher0800c090/0800c616.
// It imports no production codec. No device capture or hardware execution.
export const fixtureKind = 'source-derived synthetic Prime+ transport; not a hardware capture';
const report = count => ({ reportId: 0, items: [{ reportSize: 8, reportCount: count }] });
export const primePlusChannel = () => ({ usagePage: 0xffc0, usage: 1, children: [], inputReports: [report(64)], outputReports: [report(64)], featureReports: [report(642)] });
const frame = (...prefix) => { const bytes = new Uint8Array(64); bytes.set(prefix); return bytes; };
const tableInto = (bytes, units) => units.forEach((value, index) => { bytes[2 + index * 2] = value & 255; bytes[3 + index * 2] = value >>> 8; });
const read16 = (bytes, offset) => bytes[offset] | (bytes[offset + 1] << 8);

export class PrimePlusDevice extends EventTarget {
  vendorId = 0x1038;
  productId = 0x182c;
  productName = 'Synthetic wired SteelSeries Prime+';
  collections = [primePlusChannel()];
  firmware = '1.0.16+c4f2004';
  opened = false;
  openCalls = 0;
  closeCalls = 0;
  count = 3;
  active = 1;
  units = [8, 16, 32, 0xbeef, 0];
  poll = 1;
  sent = [];
  ignoreSettings = new Set();
  ignoreSave = false;
  saveCalls = 0;
  persisted = this.snapshot();
  snapshot() { return { count: this.count, active: this.active, units: [...this.units], poll: this.poll }; }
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
    const used = command === 0x61 ? 13 : [0x90, 0xd3, 0x66, 0x5d].includes(command) ? 2 : 1;
    if (request.subarray(used).some(byte => byte !== 0)) throw new Error('Fixture rejects nonzero request padding.');
    if (command === 0x90 && request[1] !== 0) throw new Error('Full firmware build query requires selector 0.');
    if (command === 0xd3 && request[1] > 4) throw new Error('Single-slot query requires native zero-based index 0..4.');
    this.sent.push(request);
    if (await this.onSend?.(request) === false) return;
    const reply = frame();
    switch (command) {
      case 0x90: reply.set(new TextEncoder().encode(this.firmware), 0); break;
      case 0xe1: reply[0] = this.count; reply[1] = this.active; tableInto(reply, this.units); break;
      case 0xd3: reply[0] = Number(request[1] < this.count); reply[1] = this.units[request[1]] & 255; reply[2] = this.units[request[1]] >>> 8; break;
      case 0xe6: reply[0] = this.active; break;
      case 0xdd: reply[0] = this.poll; break;
      case 0x61:
        // Native batch handler has no response; acceptance requires later independent reads.
        if (!this.ignoreSettings.has(command) && request[1] >= 1 && request[1] <= 5 && request[2] < request[1]) {
          this.count = request[1]; this.active = request[2]; this.units = Array.from({ length: 5 }, (_, index) => read16(request, 3 + index * 2));
        }
        break;
      case 0x66:
        if (!this.ignoreSettings.has(command) && request[1] < this.count) this.active = request[1];
        break;
      case 0x5d:
        if (!this.ignoreSettings.has(command) && request[1] >= 1 && request[1] <= 4) this.poll = request[1];
        break;
      case 0x59:
        this.saveCalls++;
        if (!this.ignoreSave) this.persisted = this.snapshot();
        break;
      default: throw new Error(`Fixture rejects unsupported command ${command.toString(16)}.`);
    }
    if ([0x61, 0x66].includes(command)) return;
    if (await this.onReply?.(reply, request) === false) return;
    this.emitReply(reply);
  }
  writes() { return this.sent.filter(bytes => [0x61, 0x66, 0x5d, 0x59].includes(bytes[0])); }
}
