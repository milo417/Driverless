import { readFileSync } from 'node:fs';

export const fixture = JSON.parse(readFileSync(new URL('../fixtures/hyperx-legacy-wireless-r01.json', import.meta.url), 'utf8'));
export const bytes = (hex) => Uint8Array.from(Buffer.from(hex, 'hex'));
export const full = (prefix) => {
  const result = new Uint8Array(65);
  result.set(prefix);
  return result;
};

export class HyperxLabFixturePort {
  profile = bytes(fixture.profile);
  firmware = bytes(fixture.firmware);
  productColor = bytes(fixture.productColor);
  calls = [];
  queryCount = 0;
  sendCount = 0;
  pending = null;
  persist = true;
  queryHook = null;
  sendHook = null;
  settleHook = null;

  async query(request) {
    this.queryCount++;
    this.calls.push({ type: 'query', request: request.slice() });
    if (this.queryHook) {
      const result = await this.queryHook(request, this.queryCount);
      if (result !== undefined) return result;
    }
    if (request.length !== 65 || request[0] !== 0 || request[1] !== 0x50) throw new Error('Unknown fixture query');
    const page = { 0: this.firmware, 3: this.profile, 4: this.productColor }[request[2]];
    if (!page) throw new Error('Unknown fixture page');
    return page.slice();
  }

  async send(request) {
    this.sendCount++;
    this.calls.push({ type: 'send', request: request.slice() });
    if (this.sendHook) await this.sendHook(request, this.sendCount);
    if (request[1] === 0xd3 && request[2] === 3) {
      this.pending = { stage: request[3], rgb: request.slice(5, 8) };
    } else if (request[1] === 0xde && request[2] === 3) {
      if (this.persist && this.pending) this.profile.set(this.pending.rgb, 20 + this.pending.stage * 3);
      this.pending = null;
    } else {
      throw new Error('Unknown fixture write');
    }
  }

  async settle(milliseconds) {
    this.calls.push({ type: 'settle', milliseconds });
    if (this.settleHook) await this.settleHook(milliseconds);
  }
}
