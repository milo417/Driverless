import { FinalmouseSnapshotDevice } from './finalmouse-snapshot-device.mjs';

export class FinalmouseIndicatorDevice extends FinalmouseSnapshotDevice {
  indicatorReply = 'known';
  ignoreIndicatorWrite = false;
  constructor(pid = 0x0300) {
    super(pid);
    this.onSend = request => {
      if ((request[1] & 127) !== 20) return;
      if (request[2] === 1) {
        if (!this.ignoreIndicatorWrite) this.led = request[3];
        this.afterIndicatorWrite?.();
        this.emit(20, [this.led]);
        return false;
      }
      this.beforeIndicatorRead?.();
      if (this.indicatorReply === 'missing') return false;
      if (this.indicatorReply === 'malformed') {
        this.emit(20, [1, 0]);
        return false;
      }
    };
  }
}
