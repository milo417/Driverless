/** Encoding context belongs to the current readback, never a saved file or retained draft. */
export interface KeyboardReadbackLabelContext {
  adapterId: string;
  layerCount: number;
  vial?: { protocolVersion: number };
}

/** Display interpretation only; this does not establish firmware behavior or active layers. */
export function vial6LayerAction(
  value: number | undefined,
  context?: KeyboardReadbackLabelContext | null
): { label: string; hex: string; action: 'momentary' | 'toggle'; layer: number } | null {
  if (
    value === undefined ||
    !Number.isInteger(value) ||
    context?.adapterId !== 'vial-keyboard' ||
    context.vial?.protocolVersion !== 6 ||
    !Number.isInteger(context.layerCount) ||
    context.layerCount < 1
  )
    return null;

  // Independently expressed Vial 6 encoding facts; adjacent layer operations are not admitted.
  const action =
    value >= 0x5220 && value <= 0x523f ? 'momentary' : value >= 0x5260 && value <= 0x527f ? 'toggle' : null;
  if (!action) return null;
  const layer = value & 0x1f;
  if (layer >= context.layerCount) return null;
  return {
    label: `${action === 'momentary' ? 'MO' : 'TG'}(${layer})`,
    hex: `0x${value.toString(16).toUpperCase().padStart(4, '0')}`,
    action,
    layer
  };
}
