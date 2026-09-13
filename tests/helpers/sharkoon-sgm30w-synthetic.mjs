import { readFileSync } from 'node:fs';

export const fixture = JSON.parse(readFileSync(new URL('../fixtures/sharkoon-sgm30w-source.json', import.meta.url), 'utf8'));
let nextEndpoint = 0;

export class Sgm30wSyntheticDevice {
  mode = 'synthetic-only';
  endpointKey = `sharkoon-synthetic-${++nextEndpoint}`;
  descriptor = { ...fixture.descriptor };
  image = Uint8Array.from(fixture.image);
  identity = [0x31, 0x42, 0x53];
  firmware = [0x12, 0x34];
  profile = 1;
  active = 1;
  calls = [];
  hook = null;

  describe() { return { ...this.descriptor }; }

  reply(call) {
    const request = call.request;
    const frame = new Uint8Array(17);
    frame[0] = 8;
    frame[1] = request[1];
    frame[2] = 0x99;
    frame[3] = 0xaa;
    frame[4] = 0xbb;
    frame[5] = 0xcc;
    frame[16] = 0xee;
    if (request[1] === 8) {
      const address = (request[3] << 8) | request[4];
      frame.set(this.image.slice(address, address + request[5]), 6);
    } else if (request[1] === 1) frame.set(this.identity, 10);
    else if (request[1] === 0x12) frame.set(this.firmware, 6);
    else if (request[1] === 0x0e) frame[6] = this.profile;
    else if (request[1] === 3) frame[6] = this.active;
    else throw new Error('synthetic-device-rejects-non-read');
    return { endpointKey: this.endpointKey, requestId: call.requestId, frame };
  }

  async exchange(request, requestId, signal) {
    const call = { request: request.slice(), requestId, signal };
    this.calls.push(call);
    const override = this.hook ? await this.hook(call, this) : undefined;
    return override === undefined ? this.reply(call) : override;
  }
}

export const tick = () => new Promise(resolve => setImmediate(resolve));

export function deferFirst(device) {
  let release;
  device.hook = (call, current) => {
    if (current.calls.length !== 1) return undefined;
    return new Promise(resolve => { release = () => resolve(current.reply(call)); });
  };
  return async () => {
    while (!release) await tick();
    release();
    await tick();
  };
}
