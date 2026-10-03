import { KEYCODE_OPTIONS, keycodeLabel, type KeyboardLayout } from '@/lib/keyboard-layout';

export const KEYBOARD_ASSIGNMENT_PAGE_SIZE = 100;

export interface KeyboardAssignment {
  layer: number;
  row: number;
  col: number;
  value: number;
  label: string;
  hex: string;
  displayed: boolean;
}

/** Searches stored values only: transparent positions do not inherit another layer's value. */
export function findKeyboardAssignments(keymap: number[][][], layout: KeyboardLayout, query: string) {
  const text = query.trim().toLowerCase();
  const matches: KeyboardAssignment[] = [];
  if (!text) return { status: 'empty' as const, total: 0, matches };
  const hexadecimal = text.startsWith('0x');
  if (hexadecimal && !/^0x[0-9a-f]{1,4}$/.test(text))
    return { status: 'invalid-hex' as const, total: 0, matches };
  const value = hexadecimal ? Number.parseInt(text.slice(2), 16) : null;
  const basicValues = new Set(
    KEYCODE_OPTIONS.filter(option => `${option.label} ${option.name}`.toLowerCase().includes(text)).map(
      option => option.value
    )
  );
  const displayed = new Set(layout.keys.map(key => `${key.row},${key.col}`));
  let total = 0;
  keymap.forEach((matrix, layer) =>
    matrix.forEach((codes, row) =>
      codes.forEach((code, col) => {
        if (hexadecimal ? code !== value : !basicValues.has(code)) return;
        total++;
        matches.push({
          layer,
          row,
          col,
          value: code,
          label: keycodeLabel(code),
          hex: `0x${code.toString(16).toUpperCase().padStart(4, '0')}`,
          displayed: displayed.has(`${row},${col}`)
        });
      })
    )
  );
  return { status: 'searched' as const, total, matches };
}
