/** Only these comparison fields are trusted; unused export metadata is discarded. */
export type KeyboardSnapshot = {
  name: string;
  kind: 'via-keymap-readback' | 'vial-keymap-readback' | 'local-keyboard-demo';
  matrix: { rows: number; cols: number };
  layerCount: number;
  keymap: number[][][];
};

export const KEYBOARD_SNAPSHOT_MAX_BYTES = 4 * 1024 * 1024;

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function integer(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

export function parseKeyboardSnapshot(value: unknown): KeyboardSnapshot {
  if (!object(value) || value.schemaVersion !== 1)
    throw new Error('Comparison requires a version 1 keyboard snapshot.');
  const { kind, definition, layerCount, keymap } = value;
  if (kind !== 'via-keymap-readback' && kind !== 'vial-keymap-readback' && kind !== 'local-keyboard-demo')
    throw new Error('Unsupported keyboard snapshot file type.');
  if (
    !object(definition) ||
    typeof definition.name !== 'string' ||
    !definition.name.trim() ||
    definition.name.length > 120 ||
    !object(definition.matrix)
  )
    throw new Error('Snapshot definition requires a name and matrix.');
  const { rows, cols } = definition.matrix;
  if (!integer(rows, 1, 32) || !integer(cols, 1, 32) || rows * cols > 256)
    throw new Error('Snapshot matrix dimensions are outside the supported bounds.');
  if (!integer(layerCount, 1, 16) || !Array.isArray(keymap) || keymap.length !== layerCount)
    throw new Error('Snapshot layer count must match its keymap.');
  const copy: number[][][] = [];
  for (const layer of keymap) {
    if (!Array.isArray(layer) || layer.length !== rows)
      throw new Error('Snapshot keymap rows must match its matrix.');
    const copiedLayer: number[][] = [];
    for (const row of layer) {
      if (
        !Array.isArray(row) ||
        row.length !== cols ||
        !Array.from(row).every(code => integer(code, 0, 65535))
      )
        throw new Error('Snapshot keymap requires exact rows of unsigned 16-bit values.');
      copiedLayer.push([...row]);
    }
    copy.push(copiedLayer);
  }
  return { name: definition.name.trim(), kind, matrix: { rows, cols }, layerCount, keymap: copy };
}

export type KeyboardMatrix = Pick<KeyboardSnapshot, 'matrix' | 'layerCount' | 'keymap'>;
export type KeyboardSnapshotDifference = {
  layer: number;
  row: number;
  col: number;
  saved: number;
  readback: number;
};

/** Inputs have already been validated at their file/session boundaries. Geometry is irrelevant. */
export function compareKeyboardSnapshot(saved: KeyboardSnapshot, readback: KeyboardMatrix) {
  if (
    saved.layerCount !== readback.layerCount ||
    saved.matrix.rows !== readback.matrix.rows ||
    saved.matrix.cols !== readback.matrix.cols
  )
    return null;
  const differences: KeyboardSnapshotDifference[][] = Array.from({ length: saved.layerCount }, () => []);
  let count = 0;
  for (let layer = 0; layer < saved.layerCount; layer++)
    for (let row = 0; row < saved.matrix.rows; row++)
      for (let col = 0; col < saved.matrix.cols; col++) {
        const value = saved.keymap[layer][row][col];
        const current = readback.keymap[layer][row][col];
        if (value !== current) {
          differences[layer].push({ layer, row, col, saved: value, readback: current });
          count++;
        }
      }
  return { differences, count, total: saved.layerCount * saved.matrix.rows * saved.matrix.cols };
}
