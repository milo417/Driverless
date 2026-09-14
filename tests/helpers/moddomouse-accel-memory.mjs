import { readFileSync } from 'node:fs';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/moddomouse-accel-r02.json', import.meta.url), 'utf8'));

export class ModdoAccelMemory {
  connection = { generation: 'fixture-connection-1', vendorId: 0x2fe3, usagePage: 0xff, usage: 1 };
  reports = new Map([[3, Uint8Array.from(fixture.identity)], [15, Uint8Array.from(fixture.acceleration)]]);
  events = [];

  async readFeature(id) {
    if (![3, 15].includes(id)) throw new Error('Fixture forbids this report');
    this.events.push({ kind: 'get', id });
    await this.onRead?.(id, this);
    const payload = this.reports.get(id), frame = Uint8Array.of(id, ...payload);
    return this.mapResponse ? this.mapResponse(id, frame) : frame;
  }

  async writeFeature(id) {
    this.events.push({ kind: 'forbidden-set', id });
    throw new Error('No acceleration SET is authorized');
  }
}
