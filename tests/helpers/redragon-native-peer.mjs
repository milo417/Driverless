import { readFileSync } from 'node:fs';

export const nativeFixture = JSON.parse(readFileSync(new URL('../fixtures/redragon-native-r02.json', import.meta.url), 'utf8'));
export const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
export function deferred() {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
}

export function nativePeer(family = 'm814-pro', connection = 'usb') {
  const spec = nativeFixture.families[family];
  return {
    kind: 'synthetic', contextId: 'fixture-device-1', log: [], readCount: 0, writeCount: 0, profileCount: 0,
    profile: Uint8Array.of(0),
    raw: Uint8Array.from(nativeFixture.image), before: null, mapReply: null, writeMode: 'apply', ignoreAbort: false,
    identity: {
      family, vendorId: 0x3554, productId: connection === 'usb' ? spec.mousePid : spec.receiverPids[0],
      cid: 23, mid: spec.mid, connection, instance: 'synthetic-instance',
      firmware: 'fixture-firmware-not-an-allowlist', profile: 'synthetic-profile-0', online: true,
    },
    context() { return this.contextId; },
    async exchange(request, signal) {
      this.log.push({ ...request, frame: request.frame?.slice() });
      if (this.before) await this.before(request, this);
      if (signal.aborted && !this.ignoreAbort) throw signal.reason;
      let reply = { owner: request.owner, sequence: request.sequence, context: request.context, kind: request.kind };
      if (request.kind === 'host-identity') reply.identity = { ...this.identity };
      else {
        const b = request.frame;
        if (!b || b.length !== 17 || b[0] !== 8 || b.reduce((sum, n) => sum + n, 0) % 256 !== 0x55) {
          throw new Error('fixture-invalid-frame');
        }
        const address = b[3] * 256 + b[4], length = b[5];
        const profileRead = request.kind === 'read' && b[1] === 14;
        if (b[2] !== 0 || (profileRead ? address !== 0 || length !== 0 : length < 1 || length > 10 || address + length > 192)) {
          throw new Error('fixture-outside-range');
        }
        reply.frame = b.slice();
        if (request.kind === 'read') {
          if (profileRead) {
            this.profileCount++; reply.frame[5] = this.profile.length; reply.frame.set(this.profile, 6);
          } else {
            if (b[1] !== 8) throw new Error('fixture-wrong-read-command');
            this.readCount++; reply.frame.set(this.raw.slice(address, address + length), 6);
          }
          let sum = 0;
          for (let i = 0; i < 16; i++) sum += reply.frame[i];
          reply.frame[16] = (85 - sum) & 255;
        } else {
          if (b[1] !== 7 || length !== 2 || ![0, 4, 169].includes(address)
              || (b[6] + b[7]) % 256 !== 85) throw new Error('fixture-unexpected-write');
          this.writeCount++;
          if (this.writeMode === 'throw-before') throw new Error('fixture-write-error');
          if (this.writeMode !== 'ack-only') this.raw.set(b.slice(6, 8), address);
          if (this.writeMode === 'apply-then-throw') throw new Error('fixture-unknown-write-outcome');
          reply.kind = 'ack';
        }
      }
      return this.mapReply ? this.mapReply(reply, request, this) : reply;
    },
  };
}
