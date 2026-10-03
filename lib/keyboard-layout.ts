export interface KeyboardKey {
  id: string;
  row: number;
  col: number;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation?: number;
}
export interface KeyboardLayout {
  kind: 'physical' | 'matrix';
  keys: KeyboardKey[];
  width: number;
  height: number;
  reason?: string;
}
export interface KeycodeOption {
  value: number;
  label: string;
  name: string;
  group: 'letters' | 'numbers' | 'navigation' | 'modifiers' | 'functions' | 'media';
}

export const KEYCODE_OPTIONS: KeycodeOption[] = [
  ...Array.from({ length: 26 }, (_, i) => ({
    value: 4 + i,
    label: String.fromCharCode(65 + i),
    name: `KC_${String.fromCharCode(65 + i)}`,
    group: 'letters' as const
  })),
  ...Array.from({ length: 10 }, (_, i) => ({
    value: 30 + i,
    label: String((i + 1) % 10),
    name: `KC_${(i + 1) % 10}`,
    group: 'numbers' as const
  })),
  ...[
    [45, '-', 'MINS'],
    [46, '=', 'EQL'],
    [47, '[', 'LBRC'],
    [48, ']', 'RBRC'],
    [49, '\\', 'BSLS'],
    [51, ';', 'SCLN'],
    [52, "'", 'QUOT'],
    [53, '`', 'GRV'],
    [54, ',', 'COMM'],
    [55, '.', 'DOT'],
    [56, '/', 'SLSH'],
    [0x0053, 'Num Lock', 'NUM_LOCK'],
    [0x0054, 'KP /', 'KP_SLASH'],
    [0x0055, 'KP *', 'KP_ASTERISK'],
    [0x0056, 'KP -', 'KP_MINUS'],
    [0x0057, 'KP +', 'KP_PLUS'],
    [0x0058, 'KP Enter', 'KP_ENTER'],
    [0x0059, 'KP 1', 'KP_1'],
    [0x005a, 'KP 2', 'KP_2'],
    [0x005b, 'KP 3', 'KP_3'],
    [0x005c, 'KP 4', 'KP_4'],
    [0x005d, 'KP 5', 'KP_5'],
    [0x005e, 'KP 6', 'KP_6'],
    [0x005f, 'KP 7', 'KP_7'],
    [0x0060, 'KP 8', 'KP_8'],
    [0x0061, 'KP 9', 'KP_9'],
    [0x0062, 'KP 0', 'KP_0'],
    [0x0063, 'KP .', 'KP_DOT'],
    [0x0067, 'KP =', 'KP_EQUAL']
  ].map(([value, label, name]) => ({
    value: Number(value),
    label: String(label),
    name: `KC_${name}`,
    group: 'numbers' as const
  })),
  ...[
    [40, 'Enter', 'ENT'],
    [41, 'Esc', 'ESC'],
    [42, 'Backspace', 'BSPC'],
    [43, 'Tab', 'TAB'],
    [44, 'Space', 'SPC'],
    [57, 'Caps', 'CAPS'],
    [0x0046, 'Print Screen', 'PRINT_SCREEN'],
    [0x0047, 'Scroll Lock', 'SCROLL_LOCK'],
    [0x0048, 'Pause', 'PAUSE'],
    [73, 'Insert', 'INS'],
    [74, 'Home', 'HOME'],
    [75, 'PgUp', 'PGUP'],
    [76, 'Delete', 'DEL'],
    [77, 'End', 'END'],
    [78, 'PgDn', 'PGDN'],
    [79, '→', 'RGHT'],
    [80, '←', 'LEFT'],
    [81, '↓', 'DOWN'],
    [82, '↑', 'UP']
  ].map(([value, label, name]) => ({
    value: Number(value),
    label: String(label),
    name: `KC_${name}`,
    group: 'navigation' as const
  })),
  ...[
    [224, 'Ctrl', 'LCTL'],
    [225, 'Shift', 'LSFT'],
    [226, 'Alt', 'LALT'],
    [227, 'Win / Cmd', 'LGUI'],
    [228, 'R Ctrl', 'RCTL'],
    [229, 'R Shift', 'RSFT'],
    [230, 'R Alt', 'RALT'],
    [231, 'R Win', 'RGUI']
  ].map(([value, label, name]) => ({
    value: Number(value),
    label: String(label),
    name: `KC_${name}`,
    group: 'modifiers' as const
  })),
  ...Array.from({ length: 12 }, (_, i) => ({
    value: 58 + i,
    label: `F${i + 1}`,
    name: `KC_F${i + 1}`,
    group: 'functions' as const
  })),
  ...Array.from({ length: 12 }, (_, i) => ({
    value: 0x0068 + i,
    label: `F${i + 13}`,
    name: `KC_F${i + 13}`,
    group: 'functions' as const
  })),
  ...[
    [0x00a8, 'Mute', 'AUDIO_MUTE'],
    [0x00a9, 'Volume +', 'AUDIO_VOL_UP'],
    [0x00aa, 'Volume −', 'AUDIO_VOL_DOWN'],
    [0x00ab, 'Next track', 'MEDIA_NEXT_TRACK'],
    [0x00ac, 'Previous track', 'MEDIA_PREV_TRACK'],
    [0x00ad, 'Media stop', 'MEDIA_STOP'],
    [0x00ae, 'Play / Pause', 'MEDIA_PLAY_PAUSE']
  ].map(([value, label, name]) => ({
    value: Number(value),
    label: String(label),
    name: `KC_${name}`,
    group: 'media' as const
  })),
  { value: 0, label: 'None', name: 'KC_NO', group: 'functions' },
  { value: 1, label: '▽', name: 'KC_TRNS', group: 'functions' }
];

export function keycodeLabel(value: number | undefined): string {
  if (value === undefined) return '?';
  return (
    KEYCODE_OPTIONS.find(option => option.value === value)?.label ??
    `0x${value.toString(16).padStart(4, '0').toUpperCase()}`
  );
}

function validMatrix(matrix: { rows: number; cols: number }): void {
  if (
    !matrix ||
    !Number.isInteger(matrix.rows) ||
    !Number.isInteger(matrix.cols) ||
    matrix.rows < 1 ||
    matrix.rows > 32 ||
    matrix.cols < 1 ||
    matrix.cols > 32 ||
    matrix.rows * matrix.cols > 256
  )
    throw new Error('Invalid keyboard matrix.');
}

function matrixLayout(matrix: { rows: number; cols: number }, reason: string): KeyboardLayout {
  return {
    kind: 'matrix',
    width: matrix.cols,
    height: matrix.rows,
    reason,
    keys: Array.from({ length: matrix.rows * matrix.cols }, (_, i) => ({
      id: `${Math.floor(i / matrix.cols)},${i % matrix.cols}`,
      row: Math.floor(i / matrix.cols),
      col: i % matrix.cols,
      x: i % matrix.cols,
      y: Math.floor(i / matrix.cols),
      w: 1,
      h: 1
    }))
  };
}

function keyCorners(key: KeyboardKey, inset = 0): { x: number; y: number }[] {
  const angle = ((key.rotation ?? 0) * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return [
    [inset, inset],
    [key.w - inset, inset],
    [key.w - inset, key.h - inset],
    [inset, key.h - inset]
  ].map(([x, y]) => ({ x: key.x + x * cos - y * sin, y: key.y + x * sin + y * cos }));
}

function keysOverlap(a: KeyboardKey, b: KeyboardKey): boolean {
  // Rotated KLE footprints may meet slightly; the rendered keycap has an inset gap.
  const inset = a.rotation || b.rotation ? 0.02 : 0;
  const corners = [keyCorners(a, inset), keyCorners(b, inset)];
  for (const polygon of corners)
    for (let i = 0; i < 2; i++) {
      const dx = polygon[i + 1].x - polygon[i].x;
      const dy = polygon[i + 1].y - polygon[i].y;
      const length = Math.hypot(dx, dy);
      const projections = corners.map(points => points.map(point => (-dy * point.x + dx * point.y) / length));
      if (
        Math.min(Math.max(...projections[0]), Math.max(...projections[1])) -
          Math.max(Math.min(...projections[0]), Math.min(...projections[1])) <=
        0.001
      )
        return false;
    }
  return true;
}

export function parseKeyboardLayout(input: unknown, matrix: { rows: number; cols: number }): KeyboardLayout {
  validMatrix(matrix);
  const source =
    input && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  const layouts =
    source.layouts && typeof source.layouts === 'object' && !Array.isArray(source.layouts)
      ? (source.layouts as Record<string, unknown>)
      : {};
  const rows = layouts.keymap;
  if (!Array.isArray(rows) || !rows.length) return matrixLayout(matrix, 'No physical layout was provided.');
  try {
    if (
      rows.length > 64 ||
      (layouts.labels !== undefined && (!Array.isArray(layouts.labels) || layouts.labels.length > 0))
    )
      throw new Error('Layout options need a dedicated renderer.');
    const keys: KeyboardKey[] = [];
    const occupied = new Set<string>();
    let y = 0;
    let rotation = 0;
    let rx = 0;
    let ry = 0;
    for (const row of rows) {
      if (!Array.isArray(row) || !row.length || row.length > 512) throw new Error('Unsupported layout row.');
      let x = rx;
      let w = 1;
      let h = 1;
      for (const [index, item] of row.entries()) {
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          const properties = item as Record<string, unknown>;
          if (
            Object.keys(properties).some(
              key =>
                !['x', 'y', 'w', 'h', 'r', 'rx', 'ry', 'c', 't', 'a', 'f', 'f2', 'fa', 'p', 'n'].includes(key)
            )
          )
            throw new Error('Alternate shapes and layout options are not rendered.');
          for (const name of ['x', 'y', 'w', 'h', 'rx', 'ry', 'r'])
            if (
              properties[name] !== undefined &&
              (typeof properties[name] !== 'number' ||
                !Number.isFinite(properties[name]) ||
                Math.abs(properties[name] as number) > (name === 'r' ? 180 : 32))
            )
              throw new Error('Invalid key geometry.');
          if (['r', 'rx', 'ry'].some(name => properties[name] !== undefined) && index !== 0)
            throw new Error('Rotation clusters must start a row.');
          // KLE resets both coordinates when either rotation origin changes.
          if (properties.r !== undefined) rotation = properties.r as number;
          if (properties.rx !== undefined) {
            rx = properties.rx as number;
            x = rx;
            y = ry;
          }
          if (properties.ry !== undefined) {
            ry = properties.ry as number;
            x = rx;
            y = ry;
          }
          x += (properties.x as number | undefined) ?? 0;
          y += (properties.y as number | undefined) ?? 0;
          w = (properties.w as number | undefined) ?? w;
          h = (properties.h as number | undefined) ?? h;
          continue;
        }
        // A coordinate followed by blank legends is safe; encoder/variant legends are not ordinary keys.
        if (typeof item !== 'string' || !/^\d{1,2},\d{1,2}\n*$/.test(item))
          throw new Error('Layout labels must identify one matrix position.');
        const [r, c] = item.trimEnd().split(',').map(Number);
        const id = `${r},${c}`;
        if (
          r >= matrix.rows ||
          c >= matrix.cols ||
          occupied.has(id) ||
          w < 0.25 ||
          w > 8 ||
          h < 0.25 ||
          h > 3 ||
          Math.abs(x) > 64 ||
          Math.abs(y) > 64
        )
          throw new Error('Ambiguous or out-of-range key position.');
        const angle = (rotation * Math.PI) / 180;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const key: KeyboardKey = {
          id,
          row: r,
          col: c,
          x: rx + (x - rx) * cos - (y - ry) * sin,
          y: ry + (x - rx) * sin + (y - ry) * cos,
          w,
          h,
          ...(rotation ? { rotation } : {})
        };
        const overlap = keys.find(other => keysOverlap(key, other));
        if (overlap) throw new Error(`Overlapping physical keys: ${overlap.id} and ${key.id}.`);
        keys.push(key);
        occupied.add(id);
        x += w;
        w = 1;
        h = 1;
        if (keys.length > 256) throw new Error('Too many physical keys.');
      }
      y += 1;
    }
    if (!keys.length) throw new Error('The physical layout contains no keys.');
    const corners = keys.flatMap(key => keyCorners(key));
    const minX = Math.min(...corners.map(point => point.x));
    const minY = Math.min(...corners.map(point => point.y));
    const width = Math.max(...corners.map(point => point.x)) - minX;
    const height = Math.max(...corners.map(point => point.y)) - minY;
    if (width > 64 || height > 64) throw new Error('The physical layout exceeds the display limits.');
    return {
      kind: 'physical',
      width,
      height,
      keys: keys.map(key => ({ ...key, x: key.x - minX, y: key.y - minY }))
    };
  } catch (error) {
    return matrixLayout(matrix, error instanceof Error ? error.message : 'Unsupported physical layout.');
  }
}

const demoRows = [
  [41, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 45, 46, 42],
  [43, 20, 26, 8, 21, 23, 28, 24, 12, 18, 19, 47, 48, 49],
  [57, 4, 22, 7, 9, 10, 11, 13, 14, 15, 51, 52, 40],
  [225, 29, 27, 6, 25, 5, 17, 16, 54, 55, 56, 229],
  [224, 227, 226, 44, 230, 231, 1, 228]
];
const demoWidths = [
  [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2],
  [1.5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1.5],
  [1.75, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2.25],
  [2.25, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2.75],
  [1.25, 1.25, 1.25, 6.25, 1.25, 1.25, 1.25, 1.25]
];
export const DEMO_KEYBOARD_DEFINITION = {
  name: '60% local demo',
  vendorId: 0,
  productId: 0,
  matrix: { rows: 5, cols: 14 },
  layouts: { keymap: demoWidths.map((row, r) => row.flatMap((w, c) => [{ w }, `${r},${c}`])) }
};

export function createDemoKeymap(): number[][][] {
  return Array.from({ length: 4 }, (_, layer) =>
    Array.from({ length: 5 }, (_, row) =>
      Array.from({ length: 14 }, (_, col) => (layer === 0 ? (demoRows[row][col] ?? 0) : 1))
    )
  );
}
