// Independent oracle for retained moddoHUB main.js/firmware.js GET/SET layouts.
// No production codec imports; source-derived synthetic traffic, not a device capture.
export const fixtureKind = 'source-derived synthetic Moddo transport; not a hardware capture';
const feature = (reportId, reportCount) => ({ reportId, items: [{ reportSize: 8, reportCount }] });
export const moddoNativeChannel = (usage = 1) => ({
  usagePage: 0x00ff, usage, children: [], inputReports: [], outputReports: [],
  featureReports: [feature(2, 11), feature(3, 23), feature(10, 128), feature(13, 15)],
});

export class ModdoNativeButtonsDevice extends EventTarget {
  vendorId = 0x2fe3;
  productId = 1;
  productName = 'Synthetic moddo USB candidate';
  collections = [moddoNativeChannel()];
  opened = false;
  openCalls = 0;
  closeCalls = 0;
  events = [];
  ackOnly = false;
  reports = new Map([
    // rx 1.2.3.4, mouse 1.6.7.8; little-endian a0020102/a0010304;
    // minimum boards 1/2, big-endian pair ID12345678, awake flag0.
    [3, Uint8Array.from([1, 2, 3, 4, 1, 6, 7, 8, 2, 1, 2, 160, 4, 3, 1, 160, 1, 2, 18, 52, 86, 120, 0])],
    // polling1000Hz, LOD1mm, DPI1600/800, reserved flagsf8,
    // signed angle-2 degrees, deep sleep timeout30.
    [2, Uint8Array.from([232, 3, 1, 64, 6, 32, 3, 248, 254, 255, 30])],
    // Canonical mouse rows have zero modifier/usage pairs. Individual tests
    // install opaque pairs explicitly to prove that no editor rewrites them.
    [13, Uint8Array.from([0, 1, 2, 3, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])],
    [10, Uint8Array.from({ length: 128 }, (_, index) => (index * 37 + 11) & 255)],
  ]);
  async open() { this.openCalls++; await this.onOpen?.(); this.opened = true; }
  async close() { this.closeCalls++; await this.onClose?.(); this.opened = false; }
  async receiveFeatureReport(id) {
    if (!this.opened || !this.reports.has(id)) throw new Error('Fixture rejects unopened or unsupported Feature GET');
    this.events.push({ kind: 'get', id });
    await this.onRead?.(id, this);
    const source = this.reports.get(id), bytes = new Uint8Array(source.length + 1);
    bytes[0] = id; bytes.set(source, 1);
    const response = await this.onResponse?.(id, bytes, this) ?? bytes;
    // Poisoned backing bytes and offset view catch accidental buffer-wide reads.
    const storage = new Uint8Array(response.length + 9).fill(0xac); storage.set(response, 4);
    return new DataView(storage.buffer, 4, response.length);
  }
  async sendFeatureReport(id, payload) {
    const bytes = new Uint8Array(payload.buffer, payload.byteOffset, payload.byteLength).slice();
    if (!this.opened || ![2, 13].includes(id) || bytes.length !== (id === 2 ? 11 : 15)) throw new Error('Fixture requires exact unnumbered Feature2/13 payload');
    this.events.push({ kind: 'set', id, bytes });
    if (!this.ackOnly) this.reports.set(id, bytes.slice());
    await this.onWrite?.(id, bytes, this);
  }
  get writes() { return this.events.filter(event => event.kind === 'set'); }
  get reads() { return this.events.filter(event => event.kind === 'get'); }
}
