// Literal EMP wire layout; no production codecs.
export function finishRoccatRecord(bytes) {
  const sum = bytes.slice(0, 39).reduce((total, byte) => total + byte, 0);
  bytes[39] = sum & 255;
  bytes[40] = sum >>> 8;
  return bytes;
}
export class RoccatSettingsDevice extends EventTarget {
  vendorId = 0x1e7d;
  productId = 0x2e24;
  productName = 'Synthetic Kone EMP';
  opened = false;
  activeProfile = 2;
  selected = -1;
  io = [];
  writes = [];
  settingsReads = 0;
  profileReads = 0;
  prefixed = true;
  collections = [
    {
      usagePage: 0xff00,
      usage: 1,
      children: [],
      inputReports: [],
      outputReports: [],
      featureReports: [4, 5, 6].map(reportId => ({
        reportId,
        items: [{ reportSize: 8, reportCount: reportId === 6 ? 40 : 2 }]
      }))
    }
  ];
  reports = Array.from({ length: 5 }, (_, profile) =>
    finishRoccatRecord(
      Uint8Array.from([
        6,
        41,
        profile,
        0,
        6,
        6,
        31,
        3,
        7,
        15,
        23,
        31,
        3,
        9,
        17,
        23,
        31,
        2,
        3,
        0xa5,
        1,
        2,
        3,
        30,
        1,
        2,
        3,
        30,
        23,
        45,
        67,
        30,
        89,
        123,
        147,
        30,
        201,
        210,
        220,
        0,
        0
      ])
    )
  );
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  async sendFeatureReport(id, data) {
    if (!this.opened) throw Error('Closed synthetic device');
    const payload = Uint8Array.from(data);
    this.io.push({ kind: 'set', id, payload });
    if (id === 4 && payload.length === 2 && payload[1] === 128 && payload[0] < 5) this.selected = payload[0];
    else if (id === 6 && payload.length === 40) {
      const record = Uint8Array.from([6, ...payload]);
      if (record[1] !== 41 || record[2] > 4) throw Error('Invalid settings target');
      const check = finishRoccatRecord(record.slice());
      if (check[39] !== record[39] || check[40] !== record[40]) throw Error('Invalid settings checksum');
      this.writes.push(record);
      if (!this.ignoreWrites) this.reports[record[2]] = record.slice();
    } else throw Error('Unexpected report');
    await this.afterSet?.(id, payload);
  }
  async receiveFeatureReport(id) {
    if (!this.opened) throw Error('Closed synthetic device');
    this.io.push({ kind: 'get', id });
    let bytes;
    if (id === 4) bytes = Uint8Array.of(4, 1, 0);
    else if (id === 5) {
      this.profileReads++;
      bytes = Uint8Array.of(5, 3, this.activeProfile);
    } else if (id === 6 && this.selected >= 0) {
      this.settingsReads++;
      bytes = this.reports[this.selected].slice();
    } else throw Error('Unexpected feature read');
    this.afterGet?.(id, bytes);
    const raw = this.prefixed ? bytes : bytes.slice(1),
      backing = new Uint8Array(raw.length + 8);
    backing.fill(0xcc);
    backing.set(raw, 3);
    return new DataView(backing.buffer, 3, raw.length);
  }
}
