import { ScyroxSettingsDevice } from './scyrox-settings-device.mjs';

export class ScyroxColorDevice extends ScyroxSettingsDevice {
  constructor(options) {
    super(options);
    for (let index = 0; index < 8; index++) this.color(index, 17 + index, 34 + index, 51 + index);
    this.scalar(82, 0);
  }
  color(index, r, g, b) {
    this.memory.set([r, g, b, (85 - r - g - b) & 255], 44 + index * 4);
  }
}
