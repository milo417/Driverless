// Independent synthetic oracle transcribed from original Rival 3 Gen 2 firmware
// 1.1.6 +e57ff6a1 native callbacks. No production imports or hardware capture.
export const fixtureKind = 'source-derived synthetic Rival 3 Gen 2 transport; not a hardware capture';
const report = count => ({ reportId: 0, items: [{ reportSize: 8, reportCount: count }] });
export const rival3Gen2Channel = () => ({ usagePage: 0xffc0, usage: 1, children: [], inputReports: [report(64)], outputReports: [report(64)], featureReports: [report(514)] });
const frame = (...prefix) => { const bytes = new Uint8Array(64); bytes.set(prefix); return bytes; };
export class Rival3Gen2Device extends EventTarget {
  vendorId = 0x1038;
  productId = 0x1870;
  productName = 'Synthetic wired SteelSeries Rival 3 Gen 2';
  collections = [rival3Gen2Channel()];
  firmware = '1.1.6 +e57ff6a1';
  opened = false;
  openCalls = 0;
  closeCalls = 0;
  count = 3;
  active = 1;
  units = [8, 18, 18, 36, 36, 73, 255, 0, 0, 254];
  poll = 1;
  // Native 2A/AA handlers copy 30 physical + 10 wheel bytes, including opaque tails.
  mapping = Array.from({ length: 8 }, (_, index) => [index < 5 ? index + 1 : [0x30, 0x31, 0x32][index - 5], 0x80 + index, 0x90 + index, 0xa0 + index, 0xb0 + index]).flat();
  persistedMapping = [...this.mapping];
  sent = [];
  ignoreSettings = new Set();
  ignoreSave = false;
  saveCalls = 0;
  persisted = this.snapshot();
  snapshot() { return { count: this.count, active: this.active, units: [...this.units], poll: this.poll }; }
  async open() { this.openCalls++; await this.onOpen?.(); this.opened = true; }
  async close() { this.closeCalls++; await this.onClose?.(); this.opened = false; }
  emitReply(bytes, reportId = 0, device = this) {
    const storage = new Uint8Array(bytes.length + 8); storage.set(bytes, 4);
    this.dispatchEvent(Object.assign(new Event('inputreport'), { device, reportId, data: new DataView(storage.buffer, 4, bytes.length) }));
  }
  async sendReport(id, data) {
    if (!this.opened || id !== 0 || data.length !== 64) throw new Error('Fixture requires open output report 0, exactly 64 payload bytes.');
    const request = Uint8Array.from(data), command = request[0];
    const used = command === 0x2a ? 41 : command === 0x34 ? 13 : [0xb3, 0x2e, 0x2b].includes(command) ? 2 : 1;
    if (request.subarray(used).some(byte => byte !== 0)) throw new Error('Fixture rejects nonzero request padding.');
    if (command === 0xb3 && request[1] > 4) throw new Error('XY slot query index must be 0..4.');
    this.sent.push(request);
    if (await this.onSend?.(request) === false) return;
    const reply = frame(command);
    switch (command) {
      case 0xaa: reply.set(this.mapping, 1); break;
      case 0x2a: if (!this.ignoreSettings.has(command)) this.mapping = [...request.slice(1, 41)]; break;
      case 0x90: reply.set(new TextEncoder().encode(this.firmware), 1); break;
      case 0xb4: reply.set([this.count, this.active, ...this.units], 1); break;
      case 0xb3: reply.set([Number(request[1] < this.count), ...this.units.slice(request[1] * 2, request[1] * 2 + 2)], 1); break;
      case 0xad: reply.set([this.count, this.active, ...this.units.filter((_, index) => index % 2 === 0)], 1); break;
      case 0xae: reply[1] = this.active; break;
      case 0xab: reply[1] = this.poll; break;
      case 0x34:
        if (!this.ignoreSettings.has(command) && request[1] >= 1 && request[1] <= 5 && request[2] < request[1]) {
          this.count = request[1]; this.active = request[2]; this.units = [...request.slice(3, 13)];
        }
        break;
      case 0x2e: if (!this.ignoreSettings.has(command) && request[1] < this.count) this.active = request[1]; break;
      case 0x2b: if (!this.ignoreSettings.has(command) && request[1] >= 1 && request[1] <= 4) this.poll = request[1]; break;
      case 0x11: this.saveCalls++; if (!this.ignoreSave) { this.persisted = this.snapshot(); this.persistedMapping = [...this.mapping]; } break;
      default: throw new Error(`Fixture rejects unsupported command ${command.toString(16)}.`);
    }
    if (await this.onReply?.(reply, request) === false) return;
    this.emitReply(reply);
  }
  writes() { return this.sent.filter(bytes => [0x2a, 0x34, 0x2e, 0x2b, 0x11].includes(bytes[0])); }
}
