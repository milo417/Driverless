import { readFileSync } from 'node:fs';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/moddomouse-r01.json', import.meta.url), 'utf8'));

export class ModdoMemory {
  constructor() {
    const pattern = fixture.expansionPattern;
    this.reports = new Map([
      [3, Uint8Array.from(fixture.identity)], [2, Uint8Array.from(fixture.config)],
      [13, Uint8Array.from(fixture.clicks)],
      [10, Uint8Array.from({ length: pattern.length }, (_, i) => (i * pattern.multiplier + pattern.addend) & 255)],
    ]);
    this.events = []; this.ackOnly = false;
  }
  async readFeature(id) {
    this.events.push({ kind: 'get', id });
    await this.onRead?.(id, this);
    const source = this.reports.get(id), bytes = new Uint8Array(source.length + 1);
    bytes[0] = id; bytes.set(source, 1);
    return this.mapResponse?.(id, bytes) ?? bytes;
  }
  async writeFeature(id, payload) {
    if (![2, 10, 13].includes(id)) throw new Error('Excluded write in fixture');
    this.events.push({ kind: 'set', id, bytes: Array.from(payload) });
    if (!this.ackOnly) this.reports.set(id, payload.slice());
    await this.onWrite?.(id, payload, this);
  }
  get writes() { return this.events.filter(event => event.kind === 'set'); }
}
