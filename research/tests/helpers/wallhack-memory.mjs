import { readFileSync } from 'node:fs';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/wallhack-r01.json', import.meta.url), 'utf8'));

export class WallhackMemory {
  constructor() {
    this.basic = Uint8Array.from(fixture.basic); this.version = Uint8Array.from(fixture.version);
    this.keys = Uint8Array.from(fixture.keys); this.area = new Uint8Array(120);
    this.customCurve = Uint8Array.from(fixture.customCurve);
    this.area[0] = fixture.profile; this.area[10] = fixture.pollingRank; this.area[12] = fixture.dpiRank;
    this.area.set(fixture.dpi, 77); this.area.set(fixture.settings, 104);
    this.events = []; this.staged = []; this.transaction = false; this.ackOnly = false;
  }
  async exchange(reportId, request) {
    if (reportId !== 4 || request.length !== 63) throw new Error('Fixture framing');
    const command = request[2], address = request[4] + request[5] * 256, length = request[3];
    this.events.push({ kind: 'exchange', command, address, length, bytes: Array.from(request) });
    await this.beforeExchange?.(request, this);
    if (command === this.failCommand) throw new Error('Synthetic transport failure');
    let payload = new Uint8Array(0);
    if (command === 0xa3) payload = this.basic.slice();
    else if (command === 0xbc) payload = this.version.slice();
    else if (command === 0xa4) payload = address === 670 ? this.customCurve.slice(0, length) : this.area.slice(address, address + length);
    else if (command === 0xa7) payload = this.keys.slice(address, address + length);
    else if (command === 0xa1) { this.transaction = true; this.staged = []; }
    else if (command === 0xa5 || command === 0xa8) {
      if (!this.transaction) throw new Error('Write outside synthetic transaction');
      payload = request.slice(7, 7 + length);
      this.staged.push({ command, address, payload: payload.slice() });
    } else if (command === 0xa2) {
      if (!this.transaction) throw new Error('No synthetic transaction');
      if (!this.ackOnly) for (const entry of this.staged) {
        const target = entry.command === 0xa8 ? this.keys : entry.address === 670 ? this.customCurve : this.area;
        target.set(entry.payload, entry.address === 670 ? 0 : entry.address);
      }
      this.transaction = false; this.staged = [];
      await this.afterCommit?.(this);
    } else throw new Error(`Excluded fixture command ${command}`);
    const data = new Uint8Array(63);
    data.set([0, 0, command, payload.length, address & 255, address >>> 8, 0]);
    data.set(payload, 7);
    return this.mapResponse?.({ reportId: 4, data }, request) ?? { reportId: 4, data };
  }
  async settle(milliseconds) { this.events.push({ kind: 'settle', milliseconds }); }
  get writes() { return this.events.filter(event => [0xa1, 0xa2, 0xa5, 0xa8].includes(event.command)); }
}
