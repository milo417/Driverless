/** Explicit stored-profile data from official CORE 2.1.21.
 * The block helpers alone do not grant runtime eligibility. The live session
 * adds exact descriptor checks, transport framing and complete readback.
 * Block offsets are relative to the 123-byte body, not a HID report.
 */
export const GLORIOUS_ETERNAL_PROFILE_BYTES = 123;
export type GloriousEternalResearchChange = {kind:'dpi-stage'; stage:number; dpi:number} | {kind:'polling'; hz:number};
const POLLING = [125, 250, 500, 1000] as const;

export function gloriousEternalDpiCode(dpi:number):number {
  if (!Number.isInteger(dpi) || dpi < 50 || dpi > 12000 || dpi % (dpi <= 10000 ? 50 : 100)) throw new Error('Unsupported Eternal DPI.');
  return dpi <= 10000 ? dpi / 50 - 1 : (dpi - 10100) / 100 + 200;
}

export function decodeGloriousEternalResearchBlock(block:Uint8Array) {
  if (!(block instanceof Uint8Array) || block.length !== GLORIOUS_ETERNAL_PROFILE_BYTES) throw new Error('Expected an explicit 123-byte Eternal profile block.');
  const count = block[3] & 15; const selectedStage = block[3] >>> 4;
  if (count < 1 || count > 6 || selectedStage < 1 || selectedStage > count) throw new Error('Invalid Eternal stage metadata.');
  if (block[2] < 1 || block[2] > 4) throw new Error('Unsupported Eternal polling code.');
  const stages = Array.from({length:count}, (_, index) => {
    const code = block[5 + index]; const dpi = code < 200 ? (code + 1) * 50 : (code - 200) * 100 + 10100;
    gloriousEternalDpiCode(dpi);
    return {stage:index + 1, dpi, color:Array.from(block.subarray(21 + index * 3, 24 + index * 3))};
  });
  return {bytes:Uint8Array.from(block), stages, selectedStage, pollingHz:POLLING[block[2] - 1], runtimeEligible:false as const};
}

/** Patches only a copied profile block. It does not encode a hardware write packet. */
export function patchGloriousEternalResearchBlock(block:Uint8Array, change:GloriousEternalResearchChange):Uint8Array {
  const decoded = decodeGloriousEternalResearchBlock(block); const output = decoded.bytes;
  if (change?.kind === 'dpi-stage') {
    if (!Number.isInteger(change.stage) || change.stage < 1 || change.stage > decoded.stages.length) throw new Error('Invalid Eternal stage.');
    output[4 + change.stage] = gloriousEternalDpiCode(change.dpi);
  } else if (change?.kind === 'polling') {
    const code = POLLING.findIndex(hz => hz === change.hz);
    if (code < 0) throw new Error('Unsupported Eternal polling rate.');
    output[2] = code + 1;
  } else throw new Error('Unsupported Eternal research change.');
  return output;
}

export const GLORIOUS_ETERNAL_REPORT = {data:4, query:5, payloadBytes:519, queryBytes:5} as const;
export const GLORIOUS_ETERNAL_PROFILES = [1,2,3] as const;
export const GLORIOUS_ETERNAL_DPI_VALUES = Array.from({length:220},(_,code)=>code<200?(code+1)*50:(code-200)*100+10100);
export interface GloriousEternalSnapshot {profile:number; payload:Uint8Array; block:Uint8Array}

export function encodeGloriousEternalQuery(profile:number):Uint8Array<ArrayBuffer> {
  if (!(GLORIOUS_ETERNAL_PROFILES as readonly number[]).includes(profile)) throw new Error('Unsupported Eternal stored profile.');
  return Uint8Array.of(profile*16+1,0,0,0,0);
}

/** Native CORE strips report ID 4 before returning the profile data. WebHID
 * may include it on receive; exact lengths disambiguate those two conventions.
 * The source does not define response header/status semantics: retain them as
 * opaque bytes, rather than inventing an ACK or a profile echo.
 */
export function decodeGloriousEternalReport(view:DataView, profile:number):GloriousEternalSnapshot {
  encodeGloriousEternalQuery(profile);
  if (!(view instanceof DataView)) throw new Error('Invalid Eternal feature response.');
  let payload = new Uint8Array(view.buffer,view.byteOffset,view.byteLength);
  if (payload.length===520 && payload[0]===4) payload=payload.subarray(1);
  else if (payload.length!==519) throw new Error('Eternal feature response length or report ID mismatch.');
  const block=Uint8Array.from(payload.subarray(7,130));
  decodeGloriousEternalResearchBlock(block);
  // Constants written by the official performance builder; this is a reviewed
  // record-shape restriction, not an inferred transport status or firmware ID.
  if (block[0]!==100 || block[1]!==24) throw new Error('Unrecognized Eternal performance record.');
  return {profile,payload:Uint8Array.from(payload),block};
}

export function sameGloriousEternalSnapshot(a:GloriousEternalSnapshot,b:GloriousEternalSnapshot):boolean {
  return a.profile===b.profile && a.payload.length===b.payload.length && a.payload.every((byte,index)=>byte===b.payload[index]);
}

/** Send the source-defined 123-byte record with all unrelated body bytes intact.
 * Reserved outbound header/padding remain source-defined zeroes. Opaque receive
 * header/padding are retained separately and compared on independent readback.
 */
export function encodeGloriousEternalWrite(snapshot:GloriousEternalSnapshot,change:GloriousEternalResearchChange):{frame:Uint8Array<ArrayBuffer>;expected:GloriousEternalSnapshot} {
  const query=encodeGloriousEternalQuery(snapshot.profile);
  const current=decodeGloriousEternalReport(new DataView(snapshot.payload.buffer,snapshot.payload.byteOffset,snapshot.payload.byteLength),snapshot.profile);
  const block=patchGloriousEternalResearchBlock(current.block,change);
  const frame=new Uint8Array(GLORIOUS_ETERNAL_REPORT.payloadBytes);
  frame[0]=query[0]; frame[2]=GLORIOUS_ETERNAL_PROFILE_BYTES; frame.set(block,7);
  const payload=Uint8Array.from(current.payload); payload.set(block,7);
  return {frame,expected:{profile:snapshot.profile,payload,block}};
}
