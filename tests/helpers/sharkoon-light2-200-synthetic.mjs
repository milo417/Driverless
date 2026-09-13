let nextEndpoint = 0;
export const descriptor = Object.freeze({
  vendorId: 0x2ea8, productId: 0x2203, usagePage: 0xff00, usage: 1,
  inputReportBytes: 64, outputReportBytes: 64, collectionKey: 'synthetic-light2',
});

export function configurationFrames() {
  return [1, 2].map(part => {
    const frame = Uint8Array.from({ length: 64 }, (_, index) => (index * 29 + part * 47) & 255);
    frame.set([4, 0xa0, 1, 1, part, 0xbc]);
    return frame;
  });
}

export class Light2SyntheticDevice {
  mode = 'synthetic-only';
  endpointKey = `light2-synthetic-${++nextEndpoint}`;
  descriptor = { ...descriptor };
  frames = configurationFrames();
  version = [0x42, 0x17];
  calls = [];
  hook = null;

  describe() { return { ...this.descriptor }; }

  reply(call) {
    let frames;
    if (call.request[3] === 1) frames = this.frames.map(frame => frame.slice());
    else {
      const frame = new Uint8Array(64);
      frame.set([4, 0xa0, 1, 0, 0, ...this.version]);
      frames = [frame];
    }
    return { endpointKey: this.endpointKey, requestId: call.requestId, frames };
  }

  async exchange(request, requestId, signal) {
    const call = { request: request.slice(), requestId, signal };
    if (request.length !== 64 || request[0] !== 4 || request[1] !== 0xa0 || request[2] !== 1 ||
        ![0, 1].includes(request[3]) || request.slice(4).some(value => value !== 0)) throw new Error('non-read-request');
    this.calls.push(call);
    const overridden = this.hook ? await this.hook(call, this) : undefined;
    return overridden === undefined ? this.reply(call) : overridden;
  }
}

export const tick = () => new Promise(resolve => setImmediate(resolve));

export function deferFirst(device) {
  let resolveFirst;
  device.hook = (call, current) => current.calls.length === 1
    ? new Promise(resolve => { resolveFirst = () => resolve(current.reply(call)); }) : undefined;
  return async () => {
    while (!resolveFirst) await tick();
    resolveFirst();
    await tick();
  };
}
