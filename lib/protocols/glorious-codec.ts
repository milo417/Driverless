/** Explicit stored-profile data from official CORE 2.1.21.
 * The block helpers alone do not grant runtime eligibility. The live session
 * adds exact descriptor checks, transport framing and complete readback.
 * Block offsets are relative to the 123-byte body, not a HID report.
 */
export const GLORIOUS_ETERNAL_PROFILE_BYTES = 123;
export type GloriousEternalResearchChange =
  { kind: 'dpi-stage'; stage: number; dpi: number } | { kind: 'polling'; hz: number };
const POLLING = [125, 250, 500, 1000] as const;

/** The vendor's bundled Eternal capability data caps DPI here (glorious-core-round2.md). */
export const GLORIOUS_ETERNAL_DPI_CEILING = 12000;
export function gloriousEternalDpiCode(dpi: number): number {
  if (!Number.isInteger(dpi) || dpi < 50 || dpi > 12000 || dpi % (dpi <= 10000 ? 50 : 100))
    throw new Error('Unsupported Eternal DPI.');
  return dpi <= 10000 ? dpi / 50 - 1 : (dpi - 10100) / 100 + 200;
}

/** A value in an already-framed Eternal profile block that this build cannot interpret. */
export interface GloriousReadIssue {
  field: 'stage-metadata' | 'polling-code' | 'dpi';
  stage?: number;
  offset: number;
  raw: number[];
  reason: string;
  strictMessage: string;
}
/**
 * Tolerant read of a stored Eternal profile.
 *
 * The 123-byte length and the record identity stay fatal. The three value conditions are
 * collected, on the strength of a decisive fact: **Glorious CORE 2.1.21 has no read path
 * for this record at all.** Its app source contains the write formula
 * `outBuffer[8 + 5 + i] = DpiValue` exactly once and no inverse anywhere — none of the six
 * JS files above 20 KB converts a DPI code back to a DPI value — and
 * MouseOEternalDeviceHandler.handleDeviceMessage only handles the 0x07/0x83 profile
 * notification and the 0x07/0x53 shortcut key. So every read-side limit here is this
 * build's own invention: the vendor imposes none, because it never reads.
 * audits/glorious/AUDIT.json.
 *
 * Layout: count and selectedStage share block[3] (low and high nibble), DPI codes sit at
 * the constant block[5 + i] and colors at block[21 + 3i]. The count bounds a loop over
 * fixed offsets and moves nothing.
 */
export function readGloriousEternalResearchBlock(block: Uint8Array) {
  if (!(block instanceof Uint8Array) || block.length !== GLORIOUS_ETERNAL_PROFILE_BYTES)
    throw new Error('Eternal profile block must contain exactly 123 bytes.');
  const issues: GloriousReadIssue[] = [];
  const count = block[3] & 15;
  const selectedStage = block[3] >>> 4;
  const metadataUsable = count >= 1 && count <= 6 && selectedStage >= 1 && selectedStage <= count;
  if (!metadataUsable)
    issues.push({
      field: 'stage-metadata',
      offset: 3,
      raw: [block[3]],
      strictMessage: 'Invalid Eternal stage metadata.',
      reason: `byte 3 declares ${count} stages with stage ${selectedStage} selected, outside the 1-6 and 1-${count} this build reads; the two nibbles are read together, so neither is trusted alone`
    });
  const pollingUsable = block[2] >= 1 && block[2] <= 4;
  if (!pollingUsable)
    issues.push({
      field: 'polling-code',
      offset: 2,
      raw: [block[2]],
      strictMessage: 'Unsupported Eternal polling code.',
      reason: `polling code ${block[2]} is not one of the four this build reads; the raw code is preserved and no rate is assumed`
    });
  const stages = metadataUsable
    ? Array.from({ length: count }, (_, index) => {
        const code = block[5 + index];
        const dpi = code < 200 ? (code + 1) * 50 : (code - 200) * 100 + 10100;
        // The inverse formula produces whole 50s below 10000 and whole 100s above, so the only
        // condition gloriousEternalDpiCode can still fail on here is the 12000 ceiling, which
        // comes from the vendor's capability data — an editor bound, not a read rejection.
        if (dpi > GLORIOUS_ETERNAL_DPI_CEILING)
          issues.push({
            field: 'dpi',
            stage: index + 1,
            offset: 5 + index,
            raw: [code],
            strictMessage: 'Unsupported Eternal DPI.',
            reason: `stage ${index + 1} code ${code} computes ${dpi}, above the ${GLORIOUS_ETERNAL_DPI_CEILING} this build reads; the raw code is preserved and the table is withheld whole`
          });
        return { stage: index + 1, dpi, color: Array.from(block.subarray(21 + index * 3, 24 + index * 3)) };
      })
    : [];
  const usable = !issues.length;
  return {
    bytes: Uint8Array.from(block),
    stages: usable ? stages : [],
    selectedStage,
    pollingHz: pollingUsable ? POLLING[block[2] - 1] : undefined,
    issues,
    runtimeEligible: false as const
  };
}
/**
 * Strict entry built on the tolerant reader: throws on the first issue, one message per
 * field. `field` is annotated with the branches this function covers, so widening
 * GloriousReadIssue['field'] stops compiling here.
 */
export function decodeGloriousEternalResearchBlock(block: Uint8Array) {
  const reading = readGloriousEternalResearchBlock(block);
  const field: 'stage-metadata' | 'polling-code' | 'dpi' | undefined = reading.issues[0]?.field;
  if (field === 'stage-metadata') throw new Error('Invalid Eternal stage metadata.');
  if (field === 'polling-code') throw new Error('Unsupported Eternal polling code.');
  if (field === 'dpi') throw new Error('Unsupported Eternal DPI.');
  field satisfies undefined; // every branch above is required: deleting one stops compiling here
  return { ...reading, pollingHz: reading.pollingHz! };
}

/** Patches only a copied profile block. It does not encode a hardware write packet. */
export function patchGloriousEternalResearchBlock(
  block: Uint8Array,
  change: GloriousEternalResearchChange
): Uint8Array {
  const decoded = decodeGloriousEternalResearchBlock(block);
  const output = decoded.bytes;
  if (change?.kind === 'dpi-stage') {
    if (!Number.isInteger(change.stage) || change.stage < 1 || change.stage > decoded.stages.length)
      throw new Error('Invalid Eternal stage.');
    output[4 + change.stage] = gloriousEternalDpiCode(change.dpi);
  } else if (change?.kind === 'polling') {
    const code = POLLING.findIndex(hz => hz === change.hz);
    if (code < 0) throw new Error('Unsupported Eternal polling rate.');
    output[2] = code + 1;
  } else throw new Error('Unsupported Eternal research change.');
  return output;
}

export const GLORIOUS_ETERNAL_REPORT = { data: 4, query: 5, payloadBytes: 519, queryBytes: 5 } as const;
export const GLORIOUS_ETERNAL_PROFILES = [1, 2, 3] as const;
export const GLORIOUS_ETERNAL_DPI_VALUES = Array.from({ length: 220 }, (_, code) =>
  code < 200 ? (code + 1) * 50 : (code - 200) * 100 + 10100
);
export interface GloriousEternalSnapshot {
  profile: number;
  payload: Uint8Array;
  block: Uint8Array;
}

export function encodeGloriousEternalQuery(profile: number): Uint8Array<ArrayBuffer> {
  if (!(GLORIOUS_ETERNAL_PROFILES as readonly number[]).includes(profile))
    throw new Error('Unsupported Eternal stored profile.');
  return Uint8Array.of(profile * 16 + 1, 0, 0, 0, 0);
}

/** Native CORE strips report ID 4 before returning the profile data. WebHID
 * may include it on receive; exact lengths disambiguate those two conventions.
 * The source does not define response header/status semantics: retain them as
 * opaque bytes, rather than inventing an ACK or a profile echo.
 */
export function decodeGloriousEternalReport(view: DataView, profile: number): GloriousEternalSnapshot {
  encodeGloriousEternalQuery(profile);
  if (!(view instanceof DataView)) throw new Error('Invalid Eternal feature response.');
  let payload = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  if (payload.length === 520 && payload[0] === 4) payload = payload.subarray(1);
  else if (payload.length !== 519) throw new Error('Eternal feature response length or report ID mismatch.');
  const block = Uint8Array.from(payload.subarray(7, 130));
  // Tolerant on purpose: this call exists to reject a reply that is not a 123-byte profile
  // record, not to reject the values inside one. The session re-reads the block and decides
  // what to publish; the identity check below stays fatal.
  readGloriousEternalResearchBlock(block);
  // Constants written by the official performance builder; this is a reviewed
  // record-shape restriction, not an inferred transport status or firmware ID.
  if (block[0] !== 100 || block[1] !== 24) throw new Error('Unrecognized Eternal performance record.');
  return { profile, payload: Uint8Array.from(payload), block };
}

export function sameGloriousEternalSnapshot(a: GloriousEternalSnapshot, b: GloriousEternalSnapshot): boolean {
  return (
    a.profile === b.profile &&
    a.payload.length === b.payload.length &&
    a.payload.every((byte, index) => byte === b.payload[index])
  );
}

/** Send the source-defined 123-byte record with all unrelated body bytes intact.
 * Reserved outbound header/padding remain source-defined zeroes. Opaque receive
 * header/padding are retained separately and compared on independent readback.
 */
export function encodeGloriousEternalWrite(
  snapshot: GloriousEternalSnapshot,
  change: GloriousEternalResearchChange
): { frame: Uint8Array<ArrayBuffer>; expected: GloriousEternalSnapshot } {
  const query = encodeGloriousEternalQuery(snapshot.profile);
  const current = decodeGloriousEternalReport(
    new DataView(snapshot.payload.buffer, snapshot.payload.byteOffset, snapshot.payload.byteLength),
    snapshot.profile
  );
  const block = patchGloriousEternalResearchBlock(current.block, change);
  const frame = new Uint8Array(GLORIOUS_ETERNAL_REPORT.payloadBytes);
  frame[0] = query[0];
  frame[2] = GLORIOUS_ETERNAL_PROFILE_BYTES;
  frame.set(block, 7);
  const payload = Uint8Array.from(current.payload);
  payload.set(block, 7);
  return { frame, expected: { profile: snapshot.profile, payload, block } };
}
