import { readFileSync } from 'node:fs';
import { WallhackMemory } from './wallhack-memory.mjs';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/wallhack-macros-r02.json', import.meta.url), 'utf8'));

export class WallhackMacroMemory extends WallhackMemory {
  constructor() {
    super();
    this.keys = Uint8Array.from(fixture.keys);
    this.macroStorage = new Uint8Array(544).fill(fixture.unclassifiedFill);
    this.macroStorage.set(fixture.index, 16);
    for (const block of fixture.blocks) this.macroStorage.set(block.bytes, block.address);
  }
  imageInput() {
    return { basic: this.basic.slice(), version: this.version.slice(), profile: this.area.slice(0, 1),
      keys: this.keys.slice(), index: this.macroStorage.slice(16, 24), arena: this.macroStorage.slice(32, 544) };
  }
  async exchange(reportId, request) {
    if (request[2] !== 0xac) return super.exchange(reportId, request);
    if (reportId !== 4 || request.length !== 63) throw new Error('Synthetic macro framing');
    const address = request[4] + request[5] * 256, length = request[3];
    this.events.push({ kind: 'exchange', command: 0xac, address, length, bytes: Array.from(request) });
    await this.beforeMacro?.(request, this);
    const data = new Uint8Array(63);
    data.set([0, 0, 172, length, address & 255, address >>> 8, 0]);
    data.set(this.macroStorage.slice(address, address + length), 7);
    return this.mapMacro?.({ reportId: 4, data }, request) ?? { reportId: 4, data };
  }
}
