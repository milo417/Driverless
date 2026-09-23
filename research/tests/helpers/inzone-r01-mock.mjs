import { vector } from '../fixtures/inzone-r01-vectors.mjs';

export const defaultResponses = {
  a0000000: ['infoReply'], a0010000: ['enabledReply'], a0052000: ['settingsReply'],
  a0072000: ['typesReply'], a0062000: ['bindingsReply'], a0082000: ['defaultsReply'],
  a0022000: ['nameHeaderReply', 'namePartReply'], a0030000: ['wirelessReply'],
  a0040000: ['batteryReply'], a0090000: ['chargeReply'],
};

export class SyntheticTransport {
  reports = new Set();
  disconnects = new Set();
  sent = [];
  signals = [];
  active = 0;
  maximumActive = 0;
  constructor(responder) { this.responder = responder; }
  onReport(listener) { this.reports.add(listener); return () => this.reports.delete(listener); }
  onDisconnect(listener) { this.disconnects.add(listener); return () => this.disconnects.delete(listener); }
  emit(bytes) { for (const listener of [...this.reports]) listener(bytes); }
  disconnect() { for (const listener of [...this.disconnects]) listener(); }
  async send(reportId, bytes, signal) {
    if (reportId !== 0 || bytes.length !== 64) throw new Error('Unexpected report envelope');
    this.sent.push(bytes.slice());
    this.signals.push(signal);
    this.active++;
    this.maximumActive = Math.max(this.maximumActive, this.active);
    try {
      if (this.responder) await this.responder(bytes.slice(), this, signal);
      else {
        const responses = defaultResponses[Buffer.from(bytes.slice(0, 4)).toString('hex')];
        if (!responses) throw new Error('No independent response fixture for request');
        for (const response of responses) this.emit(vector(response));
      }
    } finally { this.active--; }
  }
}

export const options = {
  mode: 'unregistered-experiment', vendorId: 0x054c, productId: 0x0faf,
  timeoutMs: 1000, minimumIntervalMs: 0,
};
