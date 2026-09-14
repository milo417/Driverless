import assert from 'node:assert/strict';
import {ScyroxSettingsDevice, SCYROX_SETTINGS_CASES} from './scyrox-settings-device.mjs';

export {SCYROX_SETTINGS_CASES};
// Literal native/Web setting records, never production-encoded.
export class ScyroxEffectsDevice extends ScyroxSettingsDevice {
  constructor(options = {}) {
    super(options);
    this.memory.set([1, 84, 128, 213, 3, 82, 0, 85], 76);
  }
  async sendReport(id, data) {
    const address = data[2] * 256 + data[3];
    if (data[0] === 7 && address >= 76 && address < 84) {
      assert.ok([76, 78, 80, 82].includes(address));
      assert.equal(data[4], 2);
      assert.equal((data[5] + data[6]) & 255, 85);
    }
    return super.sendReport(id, data);
  }
}
