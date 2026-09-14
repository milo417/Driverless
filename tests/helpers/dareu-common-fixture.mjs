export const SYNTHETIC_DAREU_IDENTITY = Object.freeze({
  deviceType: 0, fwType: 0, pid: 0xeeee, firmware: 0x1234,
  targetId: 0, wirelessFlag: 0, connectionEpoch: 'synthetic-epoch-1',
});

const clone = value => structuredClone(value);

export class DareuCommonMemory {
  constructor(keyIds = [1, 2, 3]) {
    this.identity = clone(SYNTHETIC_DAREU_IDENTITY);
    this.profileId = 1;
    this.trace = [];
    this.rows = new Map();
    this.before = undefined;
    this.after = undefined;
    for (const profile of [1, 2]) {
      for (const key of keyIds) {
        for (const layer of [0, 1]) {
          this.setRaw(profile, key, layer, layer === 0
            ? { FunctionId: 1, FunctonData: [((key - 1) % 5) + 1, 0, 0, 0, 0] }
            : { FunctionId: 0xd0, FunctonData: [0xa1, key, layer, 0xb2, 0xc3] });
        }
      }
    }
    this.transport = Object.freeze({ scope: 'synthetic-only', exchange: request => this.exchange(request) });
  }

  setRaw(profile, key, layer, raw) {
    this.rows.set(`${profile}:${key}:${layer}`, clone(raw));
  }

  getRaw(profile, key, layer) {
    return clone(this.rows.get(`${profile}:${key}:${layer}`));
  }

  async exchange(request) {
    this.trace.push({ operation: request.operation, profileId: request.profileId,
      keyId: request.keyId, layer: request.layer });
    await this.before?.(request, this.trace.length);
    let value;
    if (request.operation === 'identity') value = clone(this.identity);
    else if (request.operation === 'active-profile') value = this.profileId;
    else if (request.operation === 'button-assignment') value = this.getRaw(request.profileId, request.keyId, request.layer);
    else throw Error('No writes or other operations exist in this fixture');
    const reply = { kind: 'independent-get-result', syntheticTag: request.syntheticTag,
      operation: request.operation, profileId: request.profileId, keyId: request.keyId,
      layer: request.layer, value };
    return (await this.after?.(reply, request, this.trace.length)) ?? reply;
  }

  pauseNext(operation = 'identity') {
    let release;
    let entered;
    const held = new Promise(resolve => { release = resolve; });
    const paused = new Promise(resolve => { entered = resolve; });
    let used = false;
    this.before = async request => {
      if (!used && request.operation === operation) {
        used = true;
        entered();
        await held;
      }
    };
    return { paused, release };
  }
}
