import { ScyroxSettingsDevice } from './scyrox-settings-device.mjs';

export class ScyroxTelemetryDevice extends ScyroxSettingsDevice {
  battery = [0, 1, 0x0e, 0x74];
  firmware = [2, 0x22];
  infoStatus = new Map();
  infoQueries = [];
  async sendReport(id, data) {
    const request = Uint8Array.from(data);
    if (![4, 18].includes(request[0])) return super.sendReport(id, data);
    if (
      !this.opened ||
      id !== 8 ||
      request.length !== 16 ||
      request.slice(1, 15).some(Boolean) ||
      (request.reduce((sum, value) => sum + value, 8) & 255) !== 85
    )
      throw Error('Invalid information request');
    this.io.push(request);
    this.infoQueries.push(request[0]);
    if ((await this.onInfo?.(request)) === false) return;
    const status = this.infoStatus.get(request[0]) ?? 0;
    const body = status ? [] : request[0] === 4 ? this.battery : this.firmware;
    const frame = new Uint8Array(16);
    frame.set([request[0], status, 0, 0, body.length]);
    frame.set(body, 5);
    frame[15] = (85 - 8 - frame.slice(0, 15).reduce((sum, value) => sum + value, 0)) & 255;
    this.emit(this.infoTransform ? this.infoTransform(frame, request) : frame);
  }
}
