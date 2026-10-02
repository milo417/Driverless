import type { EepromDpiFormat } from './eeprom16-codec';
import { isNativeEepromSensor } from './atk-native-eeprom-data';

/** Pinned vendor UI/controller tables, not inferred from USB names. */
export function eepromControlProfile(family: 'atk' | 'vgn', sensor: EepromDpiFormat, identity: string) {
  if (isNativeEepromSensor(sensor))
    return {
      advancedControlsKnown: false,
      lod: [] as [number, number][],
      debounce: [] as number[],
      sleepSeconds: [] as number[],
      ripple: false,
      sensorModes: [] as number[]
    };
  let lod: [number, number][] = [];
  if (family === 'atk') {
    lod =
      sensor === 'PAW3950Ultra'
        ? Array.from({ length: 11 }, (_, i) => [(i + 7) / 10, i + 1])
        : [
            [1, 1],
            [2, 2]
          ];
    if (sensor === 'PAW3950' || sensor === 'PAW3950DM') lod.unshift([0.7, 3]);
  } else {
    const [cid, mid] = identity.split(',').map(Number);
    if ([109, 118].includes(cid)) {
      if (
        [1, 2, 3, 6, 7, 8, 21, 22, 23, 24, 32, 33, 34, 35, 38, 39, 40, 41, 42, 46, 48, 56, 75, 76].includes(
          mid
        )
      )
        lod = [
          [0.7, 3],
          [1, 1],
          [2, 2]
        ];
      else if (
        [
          4, 5, 9, 10, 11, 12, 17, 18, 19, 20, 25, 26, 27, 28, 29, 30, 31, 36, 37, 43, 44, 45, 47, 55
        ].includes(mid)
      )
        lod = [
          [1, 1],
          [2, 2]
        ];
    }
  }
  // The VGN source's explicit CID/MID sensor branches are the admission
  // evidence for all new controls. A shared USB endpoint alone is insufficient.
  const advancedControlsKnown = family === 'atk' || lod.length > 0;
  const noZero = ['1,6', '1,15', '1,37', '1,38', '2,132'].includes(identity);
  // Pinned jm-provider UI options; retain the exact internal-identity gate.
  const debounce =
    family === 'atk'
      ? noZero
        ? [1, 2, 4, 8, 15, 20]
        : [0, 1, 2, 4, 8, 15, 20]
      : advancedControlsKnown
        ? [0, 1, 2, 4, 8, 10, 15, 20]
        : [];
  const sleepSeconds =
    family === 'atk'
      ? [30, 60, 120, 180, 300, 1200, 1500, 1800]
      : advancedControlsKnown
        ? [10, 30, 60, 120, 300, 600, 900]
        : [];
  // Official Compx performance UI admits MAX unconditionally for CID 1.
  // Other CIDs require an external firmware table not admitted by this adapter.
  const sensorModes = family === 'atk' ? (identity.split(',')[0] === '1' ? [0, 1, 2] : [0, 1]) : [];
  return { advancedControlsKnown, lod, debounce, sleepSeconds, ripple: advancedControlsKnown, sensorModes };
}
