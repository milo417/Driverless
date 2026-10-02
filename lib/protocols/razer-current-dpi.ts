import { RazerUnsupportedRead, razerChecksum } from './razer-codec';

// Independently encoded packet facts; see docs/reverse-engineering/razer-browser-access-upstream-20260909.md.
// Current DPI uses 04/85 and 04/05. It does not require or rewrite a DPI stage table.
export interface RazerCurrentDpiReply {
  status: 'busy' | 'ready';
  payload: Uint8Array;
  /** Present only for a successful GET. A SET acknowledgement is not a readback. */
  x?: number;
  y?: number;
  /** Fields read but not decoded. A non-empty list means x and y are absent on purpose. */
  issues?: string[];
}

function request(transaction: number, storage: number, command: 0x85 | 0x05): Uint8Array<ArrayBuffer> {
  if (!Number.isInteger(transaction) || transaction < 0 || transaction > 255)
    throw new Error('Invalid Razer DPI transaction.');
  if (storage !== 0 && storage !== 1) throw new Error('Invalid Razer DPI storage selector.');
  const frame = new Uint8Array(90);
  frame.set([0, transaction, 0, 0, 0, 7, 4, command, storage]);
  return frame;
}

export function encodeRazerCurrentDpiRead(transaction: number, storage = 1): Uint8Array<ArrayBuffer> {
  const frame = request(transaction, storage, 0x85);
  frame[88] = razerChecksum(frame);
  return frame;
}

export function encodeRazerCurrentDpiWrite(
  transaction: number,
  dpi: { x: number; y: number },
  storage = 1
): Uint8Array<ArrayBuffer> {
  if (!dpi || ![dpi.x, dpi.y].every(value => Number.isInteger(value) && value >= 1 && value <= 65535))
    throw new Error('Invalid Razer current DPI.');
  const frame = request(transaction, storage, 0x05);
  const view = new DataView(frame.buffer);
  view.setUint16(9, dpi.x);
  view.setUint16(11, dpi.y);
  frame[88] = razerChecksum(frame);
  return frame;
}

export function decodeRazerCurrentDpiReply(
  view: DataView,
  queryFrame: Uint8Array,
  dpiMax: number
): RazerCurrentDpiReply {
  if (!Number.isInteger(dpiMax) || dpiMax < 1 || dpiMax > 65535)
    throw new Error('Invalid Razer DPI ceiling.');
  if (
    !(queryFrame instanceof Uint8Array) ||
    queryFrame.length !== 90 ||
    queryFrame[0] !== 0 ||
    queryFrame[2] !== 0 ||
    queryFrame[3] !== 0 ||
    queryFrame[4] !== 0 ||
    queryFrame[5] !== 7 ||
    queryFrame[6] !== 4 ||
    ![0x85, 0x05].includes(queryFrame[7]) ||
    queryFrame[8] > 1 ||
    queryFrame[89] !== 0 ||
    queryFrame.subarray(13, 88).some(byte => byte !== 0) ||
    razerChecksum(queryFrame) !== queryFrame[88] ||
    (queryFrame[7] === 0x85 && queryFrame.subarray(9, 13).some(byte => byte !== 0))
  )
    throw new Error('Invalid Razer current DPI request.');
  if (!(view instanceof DataView) || view.byteLength !== 90)
    throw new Error('Razer feature replies must contain exactly 90 bytes.');
  const frame = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  if (razerChecksum(frame) !== frame[88]) throw new Error('Razer reply checksum mismatch.');
  if (
    frame[1] !== queryFrame[1] ||
    frame[2] !== 0 ||
    frame[3] !== 0 ||
    frame[4] !== 0 ||
    frame[6] !== 4 ||
    frame[7] !== queryFrame[7] ||
    frame[89] !== 0
  )
    throw new Error('Razer reply transaction or command mismatch.');
  if (frame[5] > 80) throw new Error('Invalid Razer reply payload size.');
  const payload = frame.slice(8, 8 + frame[5]);
  if (frame[0] === 1) return { status: 'busy', payload };
  if (frame[0] === 5) throw new RazerUnsupportedRead('The Razer device does not support this DPI command.');
  if (frame[0] === 4) throw new Error('The Razer mouse did not answer. The receiver may still be connected.');
  if (frame[0] !== 2)
    throw new Error('The Razer device rejected the command or returned an unknown DPI status.');
  if (frame[5] !== 7) throw new Error('Razer current DPI payload must contain exactly seven bytes.');
  // SET replies may acknowledge without echoing the requested axes. The caller must GET separately.
  if (queryFrame[7] === 0x05) return { status: 'ready', payload };
  const x = (payload[1] << 8) | payload[2];
  const y = (payload[3] << 8) | payload[4];
  // Firmware may answer with either store byte, including 0 for a request using 1.
  //
  // The razer-read-boundaries-v5 audit graded these three conditions separately.
  // The vendor's Protocol25 decoder reads classId and the three BE16 quantities
  // unconditionally: no value here selects an offset, so none of them can make a later
  // field be read from the wrong place. All three therefore report the field as unread
  // rather than discarding the reply, and none of them authorises a write:
  //   CURRENT-SELECTOR  an unbound storage selector is isolated, never assumed current
  //   CURRENT-ZERO      zero has no established device meaning, so it is not a value
  //   CURRENT-CEILING   the read ceiling is this build's static model bound, which the
  //                     audit says must not be conflated with the endpoint write range
  const issues: string[] = [];
  if (payload[0] > 1)
    issues.push(
      `storage selector ${payload[0]} is outside the bound 0/1 range; it is not assumed to be the current store`
    );
  if (x < 1 || y < 1)
    issues.push(
      `current DPI reported ${x},${y}; zero has no established device meaning and is not shown as a setting`
    );
  else if (x > dpiMax || y > dpiMax)
    issues.push(
      `current DPI ${x},${y} exceeds this build's ${dpiMax} ceiling for the model; no higher ceiling is inferred from it`
    );
  if (issues.length) return { status: 'ready', payload, issues };
  return { status: 'ready', payload, x, y };
}
