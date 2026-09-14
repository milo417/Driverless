import { assertFnaticGen1Family, FnaticGen1Error, parseFnaticGen1Profile } from './fnatic-r01-gen1-codec.ts';
import type { FnaticGen1Family } from './fnatic-r01-gen1-codec.ts';

// Offline callback replay. Report identity must be supplied by the caller.
export class FnaticGen1ProfileAssembly {
  readonly family: FnaticGen1Family;
  readonly expectedReportId: number;
  #data = new Uint8Array(128);
  #received = 0;
  #state: 'collecting' | 'complete' | 'failed' = 'collecting';

  constructor(family: FnaticGen1Family, expectedReportId: number) {
    assertFnaticGen1Family(family);
    if (!Number.isInteger(expectedReportId) || expectedReportId < 0 || expectedReportId > 255) {
      throw new FnaticGen1Error('enum', 'An explicit byte-sized callback report ID is required');
    }
    this.family = family;
    this.expectedReportId = expectedReportId;
  }

  get state() { return this.#state; }
  get receivedBytes() { return this.#received; }

  #requireCollecting(): void {
    if (this.#state !== 'collecting') throw new FnaticGen1Error('state', 'Assembly is terminal');
  }

  #reject(code: 'length' | 'report-id' | 'overflow' | 'transport' | 'disconnected' | 'timeout', message: string): never {
    this.#state = 'failed';
    this.#data.fill(0);
    throw new FnaticGen1Error(code, message);
  }

  pushNativeCallback(report: Uint8Array): 'collecting' | 'complete' {
    this.#requireCollecting();
    if (!(report instanceof Uint8Array) || report.byteLength < 2) this.#reject('length', 'Callback has no data');
    if (report[0] !== this.expectedReportId) this.#reject('report-id', 'Callback report identity changed');
    const size = report.byteLength - 1;
    if (this.#received + size > 128) this.#reject('overflow', 'Callback would exceed the profile image');
    this.#data.set(report.subarray(1), this.#received);
    this.#received += size;
    if (this.#received === 128) {
      this.#state = 'complete';
      return 'complete';
    }
    return 'collecting';
  }

  abort(reason: 'transport' | 'disconnected' | 'timeout'): never {
    this.#requireCollecting();
    if (!['transport', 'disconnected', 'timeout'].includes(reason)) {
      this.#reject('transport', 'Unknown failure reason');
    }
    return this.#reject(reason, `Offline replay aborted: ${reason}`);
  }

  result() {
    if (this.#state !== 'complete') throw new FnaticGen1Error('incomplete', 'No complete profile image');
    return {
      ...parseFnaticGen1Profile(this.family, this.#data),
      sequenceVerified: false as const,
      semanticAckVerified: false as const,
    };
  }
}
