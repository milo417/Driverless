import { STEELSERIES_DPI_CODES, STEELSERIES_POLLING } from './steelseries-candidates';
/** A value in an already-framed Rival 3 reply that this build cannot interpret. */
export interface SteelSeriesReadIssue {
  field: 'stage-count' | 'active-stage' | 'dpi-code' | 'polling-code';
  /** One-based stage number when the issue belongs to a single stage. */
  stage?: number;
  /** The bytes as received. Never replaced by a default. */
  raw: number[];
  reason: string;
}
export interface SteelSeriesConfig {
  table: Uint8Array;
  /** null when the stored code names no rate this build will state. */
  pollingCode: number | null;
  dcpi: readonly number[];
  /** False when the stage table must be withheld whole rather than shown partly. */
  stagesUsable: boolean;
  /** Empty on a clean read. Non-empty means the device is published read-only. */
  issues: SteelSeriesReadIssue[];
}
export function steelSeriesCommand(command: number, ...parameters: number[]): Uint8Array<ArrayBuffer> {
  if (
    parameters.length > 31 ||
    [command, ...parameters].some(value => !Number.isInteger(value) || value < 0 || value > 255)
  )
    throw new Error('Invalid SteelSeries command bytes.');
  const bytes = new Uint8Array(32);
  bytes.set([command, ...parameters]);
  return bytes;
}
export function steelSeriesInput(view: DataView): Uint8Array {
  if (!(view instanceof DataView) || view.byteLength !== 32)
    throw new Error('Invalid SteelSeries input report length.');
  return new Uint8Array(view.buffer, view.byteOffset, view.byteLength).slice();
}
/**
 * Tolerant read of the 1B DPI-table reply.
 *
 * The evidence here is the device's own firmware, not a configurator: file offsets in
 * firmware-rival-3-0x51.bin, SHA256 1e99964eea4b933a1e6673b9e9f9f25e44106785244f8560ac60
 * 5574b5052883. Its 1B handler at 0x1230 is nine instructions long and reads, in full:
 *
 *   ldrb r2,[r5,#1] / cmp r2,#0 / beq   check the REQUEST's byte 1 only
 *   strb r3,[r4]                        reply[0] = the 1B echo
 *   ldrb r2,[r3,#0xe]  / adds r2,#1 / strb r2,[r4,#2]    count,  +1
 *   ldrb r2,[r3,#0xf]  / adds r2,#1 / strb r2,[r4,#3]    active, +1
 *   ldrb r2,[r3,#0x10..0x14]        / strb r2,[r4,#4..8] five DPI codes, verbatim
 *   b 0xe8c                             send
 *
 * It validates nothing about the values it sends. Its 0B setter at 0x1108 does: the count
 * and the active index must each be <= 5, and only then are they stored as value-1. The
 * five DPI codes are stored raw there too, with no check at all. So the 1-5 bounds are the
 * firmware's own rule applied on writes, and the DPI-code table is entirely this build's.
 * Evidence: audits/steelseries-rival3/AUDIT.json.
 *
 * Length, the 1B command echo, byte 1 and the trailing zero padding stay fatal: they are
 * what says this reply is the one that was asked for.
 */
export function readSteelSeriesTable(bytes: Uint8Array): {
  table: Uint8Array;
  stagesUsable: boolean;
  issues: SteelSeriesReadIssue[];
} {
  if (bytes.length !== 32 || bytes[0] !== 0x1b || bytes[1] !== 0 || bytes.slice(9).some(Boolean))
    throw new Error('Invalid SteelSeries DPI table reply.');
  const issues: SteelSeriesReadIssue[] = [];
  if (bytes[2] < 1 || bytes[2] > 5)
    issues.push({
      field: 'stage-count',
      raw: [bytes[2]],
      reason: `stage count ${bytes[2]} is outside the 1-5 the firmware's own setter accepts; the raw byte is preserved and no stage table is published`
    });
  else if (bytes[3] < 1 || bytes[3] > bytes[2])
    issues.push({
      field: 'active-stage',
      raw: [bytes[3], bytes[2]],
      reason: `active stage ${bytes[3]} does not index the ${bytes[2]} stages this reply carries; the raw byte is preserved and is not used as an index`
    });
  for (let i = 0; i < 5; i++)
    if (!STEELSERIES_DPI_CODES.includes(bytes[4 + i]) && !(i >= bytes[2] && bytes[4 + i] === 0)) {
      issues.push({
        field: 'dpi-code',
        stage: i + 1,
        raw: [bytes[4 + i]],
        reason: `stage ${i + 1} reports DPI code ${bytes[4 + i]}, which is not in the reviewed table; the raw code is preserved and no DPI is assumed`
      });
    }
  return { table: bytes.slice(), stagesUsable: issues.length === 0, issues };
}
/** Strict contract for every write path, expressed on the tolerant reader. Messages unchanged. */
export function decodeSteelSeriesTable(bytes: Uint8Array): Uint8Array {
  const reading = readSteelSeriesTable(bytes);
  const first = reading.issues[0];
  if (first && first.field !== 'dpi-code') throw new Error('Invalid SteelSeries DPI table reply.'); // value: stage count and active index are values, split out of the length and header checks in readSteelSeriesTable
  if (first) throw new Error('Unknown SteelSeries DPI encoding.');
  return reading.table;
}
/**
 * The 14 polling query at firmware offset 0x1168 maps the stored RAM byte through
 * `cmp #2 / cmp #4 / cmp #8` and, for anything else, branches to the send path with the
 * reply buffer still zero-initialised. So a zero here is the firmware saying it could not
 * name its own stored value - which is a reading to report, not a reply to discard.
 */
export function readSteelSeriesPolling(bytes: Uint8Array): {
  code: number | null;
  issue?: SteelSeriesReadIssue;
} {
  if (bytes.length !== 32 || bytes.slice(1).some(Boolean))
    throw new Error('Invalid SteelSeries polling reply.');
  if (bytes[0] < 1 || bytes[0] > 4)
    return {
      code: null,
      issue: {
        field: 'polling-code',
        raw: [bytes[0]],
        reason: `polling code ${bytes[0]} is not one of the four the firmware names; the raw code is preserved and no rate is assumed`
      }
    };
  return { code: bytes[0] };
}
export function steelSeriesDpi(code: number): number {
  const i = STEELSERIES_DPI_CODES.indexOf(code);
  if (i < 0) throw new Error('Unknown SteelSeries DPI code.');
  return 200 + i * 100;
}
export function steelSeriesDpiCode(value: number): number {
  if (!Number.isInteger(value) || value < 200 || value > 8500 || value % 100)
    throw new Error('Unsupported SteelSeries DPI.');
  return STEELSERIES_DPI_CODES[(value - 200) / 100];
}
export function sameSteelSeriesConfig(a: SteelSeriesConfig, b: SteelSeriesConfig): boolean {
  return (
    a.pollingCode === b.pollingCode &&
    a.table.length === b.table.length &&
    a.table.every((v, i) => v === b.table[i]) &&
    a.dcpi.length === b.dcpi.length &&
    a.dcpi.every((v, i) => v === b.dcpi[i])
  );
}
export function encodeSteelSeriesDpi(
  config: SteelSeriesConfig,
  stage: number,
  value: number
): { frame: Uint8Array<ArrayBuffer>; expected: SteelSeriesConfig } {
  if (!Number.isInteger(stage) || stage < 1 || stage > config.table[2])
    throw new Error('Unsupported SteelSeries DPI stage.');
  const table = decodeSteelSeriesTable(config.table);
  table[3 + stage] = steelSeriesDpiCode(value);
  const frame = new Uint8Array(32);
  frame.set(table);
  frame[0] = 0x0b;
  return {
    frame,
    expected: {
      table,
      pollingCode: config.pollingCode,
      dcpi: [...config.dcpi],
      stagesUsable: true,
      issues: []
    }
  };
}
/** Rival 3 0B carries the complete table; only its one-based active byte changes. */
export function encodeSteelSeriesActiveStage(
  config: SteelSeriesConfig,
  stage: number
): { frame: Uint8Array<ArrayBuffer>; expected: SteelSeriesConfig } {
  const table = decodeSteelSeriesTable(config.table);
  if (!Number.isInteger(stage) || stage < 1 || stage > table[2])
    throw new Error('Unsupported SteelSeries active DPI stage.');
  table[3] = stage;
  const frame = new Uint8Array(32);
  frame.set(table);
  frame[0] = 0x0b;
  return {
    frame,
    expected: {
      table,
      pollingCode: config.pollingCode,
      dcpi: [...config.dcpi],
      stagesUsable: true,
      issues: []
    }
  };
}
export function encodeSteelSeriesPolling(
  config: SteelSeriesConfig,
  value: number
): { frame: Uint8Array<ArrayBuffer>; expected: SteelSeriesConfig } {
  const code = STEELSERIES_POLLING.indexOf(value) + 1;
  if (code === 0) throw new Error('Unsupported SteelSeries polling rate.');
  return {
    frame: steelSeriesCommand(0x04, 0, code),
    expected: {
      table: config.table.slice(),
      pollingCode: code,
      dcpi: [...config.dcpi],
      stagesUsable: true,
      issues: []
    }
  };
}

/** Preserve disabled presets and the active selector when changing the table. */
export function encodeSteelSeriesDpiTable(
  config: SteelSeriesConfig,
  stages: readonly { x: number; y: number }[]
): { frame: Uint8Array<ArrayBuffer>; expected: SteelSeriesConfig } {
  const table = decodeSteelSeriesTable(config.table);
  if (!Array.isArray(stages) || stages.length < 1 || stages.length > 5 || table[3] > stages.length)
    throw new Error('Keep the active SteelSeries stage within the new table.');
  for (let index = 0; index < stages.length; index++) {
    const stage = stages[index];
    if (!stage || stage.x !== stage.y) throw new Error('SteelSeries Rival 3 requires linked DPI values.');
    table[4 + index] = steelSeriesDpiCode(stage.x);
  }
  table[2] = stages.length;
  const frame = Uint8Array.from(table);
  frame[0] = 0x0b;
  return {
    frame,
    expected: {
      table,
      pollingCode: config.pollingCode,
      dcpi: [...config.dcpi],
      stagesUsable: true,
      issues: []
    }
  };
}
