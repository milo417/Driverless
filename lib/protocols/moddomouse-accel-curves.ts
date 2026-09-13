import { MODDO_ACCEL_SOURCE_SHA256 } from './moddomouse-accel-codec.ts';

export type ModdoAccelMode = 0 | 1 | 2 | 3 | 5 | 6;
export type ModdoAccelPreviewState = {
  curveId: number; p0: number; p1: number; p2: number; p3: number; sensitivity: number;
};
type Param = { key: 'p0' | 'p1' | 'p2' | 'p3'; label: string; min: number; max: number; step: number; default: number; unit: string };
const param = (key: Param['key'], label: string, min: number, max: number, step: number, value: number, unit: string): Param =>
  ({ key, label, min, max, step, default: value, unit });
const specs: Record<ModdoAccelMode, Param[]> = {
  0: [],
  1: [param('p0', 'Acceleration', 0, 4, 0.01, 0.1, 'slope in counts/ms domain'), param('p1', 'Offset', 0, 50, 0.5, 0, 'counts/ms'), param('p2', 'Cap', 1, 16, 0.1, 4, 'multiplier')],
  2: [param('p0', 'Decay', 0.001, 2, 0.001, 0.05, 'decay in counts/ms domain'), param('p1', 'Offset', 0, 50, 0.5, 0, 'counts/ms'), param('p2', 'Limit', 1, 16, 0.1, 3, 'multiplier')],
  3: [param('p0', 'Acceleration', 0, 4, 0.01, 0.05, 'scale in counts/ms domain'), param('p1', 'Exponent', 1, 4, 0.05, 2, 'dimensionless'), param('p2', 'Offset', 0, 50, 0.5, 0, 'counts/ms'), param('p3', 'Cap', 1, 16, 0.1, 4, 'multiplier')],
  5: [param('p0', 'Smooth', 0, 1, 0.01, 0.1, 'dimensionless'), param('p1', 'Threshold', 0, 50, 0.5, 5, 'counts/ms'), param('p2', 'Limit', 1, 16, 0.05, 1.5, 'multiplier')],
  6: [param('p0', 'Exponent', 0.001, 1, 0.001, 0.05, 'dimensionless'), param('p1', 'Cap', 0, 16, 0.05, 0, 'gain ceiling; zero disables'), param('p2', 'Offset', 0, 16, 0.05, 0, 'gain floor; zero disables')],
};

export function moddoAccelUiSpecs(mode: number): Param[] {
  if (!Number.isInteger(mode) || !Object.hasOwn(specs, mode)) throw new Error('moddoMOUSE: unknown or reserved acceleration mode');
  return specs[mode as ModdoAccelMode].map(p => ({ ...p }));
}

// These defaults are only a web UI preview seed.
export function moddoAccelUiDefaults(mode: number): ModdoAccelPreviewState {
  const state: ModdoAccelPreviewState = { curveId: mode, p0: 0.1, p1: 0, p2: 4, p3: 2, sensitivity: 1 };
  for (const p of moddoAccelUiSpecs(mode)) state[p.key] = p.default;
  return state;
}

function inRange(value: number, min: number, max: number) {
  if (!Number.isFinite(value) || value < min || value > max) throw new Error('moddoMOUSE: value outside web preview range');
}

export function previewModdoAccelCurve(state: ModdoAccelPreviewState, speed: number) {
  const params = moddoAccelUiSpecs(state.curveId);
  inRange(speed, 0, 200);
  inRange(state.sensitivity, 0.1, 5);
  for (const p of params) inRange(state[p.key], p.min, p.max);
  const { p0, p1, p2, p3 } = state;
  let multiplier = 1;
  switch (state.curveId) {
    case 1:
      multiplier = Math.min(1 + p0 * Math.max(0, speed - p1), p2);
      break;
    case 2:
      multiplier = 1 + (p2 - 1) * (1 - Math.exp(-p0 * Math.max(0, speed - p1)));
      break;
    case 3:
      multiplier = Math.min(1 + Math.pow(p0 * Math.max(0, speed - p2), p1), p3);
      break;
    case 5:
      if (speed <= 0 || p2 <= 1) break;
      if (p0 < 1e-4) {
        multiplier = speed <= p1 ? 1 : 1 + ((p2 - 1) * (speed - p1)) / speed;
      } else {
        const band = Math.max(p0 * 0.3 * (p1 + 1), 1e-4);
        const softplus = (x: number) => Math.max(x, 0) + (Math.abs(x) > 30 ? 0 : Math.log1p(Math.exp(-Math.abs(x))));
        multiplier = (speed + (p2 - 1) * band * (softplus((speed - p1) / band) - softplus(-p1 / band))) / speed;
      }
      break;
    case 6: {
      if (p1 <= 0 && p2 <= 0) {
        multiplier = Math.pow(Math.max(speed, 1e-6), p0);
      } else if (speed <= 1e-6) {
        multiplier = p2 > 0 ? p2 : 1;
      } else {
        const exponent = 1 + p0;
        const low = p2 > 0 ? Math.pow(p2 / exponent, 1 / p0) : 0;
        const high = p1 > 0 ? Math.pow(p1 / exponent, 1 / p0) : Infinity;
        if (speed <= low) multiplier = p2;
        else if (speed >= high) multiplier = p1 - (((p1 * high - p2 * low) * p0) / exponent) / speed;
        else multiplier = (p2 > 0 ? (p2 * low * p0) / exponent : 0) / speed + Math.pow(speed, p0);
      }
      break;
    }
  }
  if (!Number.isFinite(multiplier)) throw new Error('moddoMOUSE: nonfinite web curve result');
  if (state.curveId !== 6) multiplier = Math.max(1, multiplier);
  return {
    multiplier, effectiveMultiplier: multiplier * state.sensitivity,
    speedCountsPerMs: speed, sourceSha256: MODDO_ACCEL_SOURCE_SHA256,
    verification: 'offline-web-formula' as const, arithmetic: 'javascript-float64' as const,
    hardwareBehaviorVerified: false as const, dampingApplied: false as const,
  };
}
