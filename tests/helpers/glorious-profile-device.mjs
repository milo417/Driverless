import assert from 'node:assert/strict';

// Literal test records; not hardware captures or production encoder output.
export class GloriousProfileDevice extends EventTarget {
  vendorId = 0x3794;
  productId = 0xa000;
  productName = 'Synthetic Eternal';
  opened = false;
  selected = 1;
  active = 3;
  sends = [];
  collections = [
    {
      usagePage: 0xff01,
      usage: 1,
      featureReports: [{ reportId: 4, items: [{ reportSize: 8, reportCount: 519 }] }],
      inputReports: [],
      outputReports: [],
      children: []
    },
    {
      usagePage: 0xff00,
      usage: 1,
      featureReports: [{ reportId: 5, items: [{ reportSize: 8, reportCount: 5 }] }],
      inputReports: [],
      outputReports: [],
      children: []
    }
  ];
  profiles = [1, 2, 3].map(profile => {
    const bytes = Uint8Array.from({ length: 519 }, (_, i) => (i * 13 + profile * 7) & 255);
    bytes[7] = 100;
    bytes[8] = 24;
    bytes[9] = profile + 1;
    bytes[10] = 0x26;
    bytes.set([0, 7, 15, 31, 199, 219], 12);
    return bytes;
  });
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  async sendFeatureReport(id, source) {
    assert.equal(this.opened, true);
    assert.equal(id, 5, 'Selecting an edit target must not write profile data');
    const data = Uint8Array.from(source);
    this.sends.push({ id, data });
    assert.equal(data.length, 5);
    assert.deepEqual([...data.slice(1)], [0, 0, 0, 0]);
    const profile = (data[0] - 1) / 16;
    assert.ok([1, 2, 3].includes(profile), 'Do not send the active-profile switch command');
    this.selected = profile;
  }
  async receiveFeatureReport(id) {
    assert.equal(id, 4);
    const data = this.profiles[this.selected - 1],
      buffer = new Uint8Array(data.length + 11);
    buffer.set(data, 5);
    return new DataView(buffer.buffer, 5, data.length);
  }
}
