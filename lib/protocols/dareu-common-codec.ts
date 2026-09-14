// Common API records only. These are not HID frames.
export type DareuMouseButton = 'left' | 'right' | 'middle' | 'backward' | 'forward';
export const DAREU_MOUSE_BUTTON_CODES = Object.freeze({
  left: 1, right: 2, middle: 3, backward: 4, forward: 5,
} as const);

export class DareuCommonError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = 'DareuCommonError';
  }
}

export interface DareuAssignment {
  readonly functionId: number;
  readonly data: readonly number[];
  readonly meaning: Readonly<
    { kind: 'mouse-button'; button: DareuMouseButton } |
    { kind: 'disabled' } |
    { kind: 'opaque' }
  >;
}

export interface DareuCommonApiAssignment {
  readonly FunctionId: number;
  readonly FunctonData: readonly number[];
}

function byte(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 255;
}

function fiveBytes(value: unknown): readonly number[] {
  if (!(Array.isArray(value) || value instanceof Uint8Array) || value.length !== 5) {
    throw new DareuCommonError('LOGICAL_LENGTH', 'Only the five-byte common API subset is interpreted');
  }
  const result: number[] = [];
  for (let index = 0; index < 5; index++) {
    const item: unknown = value[index];
    if (!Object.hasOwn(value, index) || !byte(item)) {
      throw new DareuCommonError('LOGICAL_BYTE', 'Dense byte data required');
    }
    result.push(item);
  }
  return Object.freeze(result);
}

export function decodeDareuCommonAssignment(value: unknown): DareuAssignment {
  if (!value || typeof value !== 'object') throw new DareuCommonError('LOGICAL_RECORD', 'Assignment required');
  const input = value as Record<string, unknown>;
  const functionId = input.FunctionId;
  if (!Object.hasOwn(input, 'FunctionId') || !Object.hasOwn(input, 'FunctonData') || !byte(functionId)) {
    throw new DareuCommonError('LOGICAL_RECORD', 'Invalid common API assignment');
  }
  const data = fiveBytes(input.FunctonData);
  let meaning: DareuAssignment['meaning'] = Object.freeze({ kind: 'opaque' });
  if (functionId === 0 && data.every(value => value === 0)) {
    meaning = Object.freeze({ kind: 'disabled' });
  } else if (functionId === 1 && data.slice(1).every(value => value === 0)) {
    const button = (Object.keys(DAREU_MOUSE_BUTTON_CODES) as DareuMouseButton[])
      .find(key => DAREU_MOUSE_BUTTON_CODES[key] === data[0]);
    if (button) meaning = Object.freeze({ kind: 'mouse-button', button });
  }
  return Object.freeze({ functionId, data, meaning });
}

export function encodeDareuCommonAssignment(value: DareuAssignment): DareuCommonApiAssignment {
  const checked = decodeDareuCommonAssignment({ FunctionId: value.functionId, FunctonData: value.data });
  return Object.freeze({ FunctionId: checked.functionId, FunctonData: checked.data });
}

export function previewDareuMouseRemap(value: DareuAssignment, button: DareuMouseButton): DareuAssignment {
  if (!Object.hasOwn(DAREU_MOUSE_BUTTON_CODES, button)) {
    throw new DareuCommonError('BUTTON', 'Unknown ordinary mouse button');
  }
  const before = decodeDareuCommonAssignment(encodeDareuCommonAssignment(value));
  if (before.meaning.kind !== 'mouse-button') {
    throw new DareuCommonError('OPAQUE_BASELINE', 'Only an existing canonical mouse-button record may be previewed');
  }
  const data = [...before.data];
  data[0] = DAREU_MOUSE_BUTTON_CODES[button];
  return decodeDareuCommonAssignment({ FunctionId: before.functionId, FunctonData: data });
}

export function equalDareuAssignments(a: DareuAssignment, b: DareuAssignment): boolean {
  return a.functionId === b.functionId && a.data.length === b.data.length &&
    a.data.every((value, index) => value === b.data[index]);
}
