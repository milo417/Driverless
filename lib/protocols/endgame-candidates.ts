export type EndgameFamily = 'op1-8k' | 'xm2-8k-v2' | 'op1-8k-pfle';
export interface EndgameCandidate {
  vendorId:0x3367; productId:number; model:string; family:EndgameFamily;
  dpiMin:number; dpiMax:number; dpiStep:number; pollingRates:readonly number[];
  sourceUrl:string; sourceSha256:string;
}

/** Exact identities independently found in the corresponding official native tools. */
export const ENDGAME_CANDIDATES:readonly EndgameCandidate[] = [
  {vendorId:0x3367, productId:0x1964, model:'Endgame Gear OP1 8k', family:'op1-8k',
    dpiMin:50, dpiMax:26000, dpiStep:50, pollingRates:[1000, 2000, 4000, 8000],
    sourceUrl:'https://img.endgamegear.com/downloads/Endgame_Gear_OP1_8k_Configuration_Tool_V1.12.exe',
    sourceSha256:'128478d3df9fba11971972aa8beeb8a80592dc31da04546feca6138737127069'},
  {vendorId:0x3367, productId:0x1980, model:'Endgame Gear XM2 8k v2', family:'xm2-8k-v2',
    dpiMin:10, dpiMax:30000, dpiStep:10, pollingRates:[125, 250, 500, 1000, 2000, 4000, 8000],
    sourceUrl:'https://img.endgamegear.com/downloads/Endgame_Gear_XM2_8k_v2_Configuration_Tool_v1.07.zip',
    sourceSha256:'2d15d5861abc9d67d8383ee57055765ff1925eb9121faca063feb4e6f9ca2320'},
  {vendorId:0x3367, productId:0x1966, model:'Endgame Gear XM2 8K', family:'op1-8k',
    dpiMin:50, dpiMax:26000, dpiStep:50, pollingRates:[1000, 2000, 4000, 8000],
    sourceUrl:'https://www.endgamegear.com/images/products/xm2-8k/downloads/endgame-gear-xm2-8k-configuration-tool.v1.12.exe',
    sourceSha256:'580a47db784a535dc72d051c7f4c2cb8c9907898fd08061d3c0ce54e2b3c7dfe'},
  {vendorId:0x3367, productId:0x1978, model:'Endgame Gear OP1 8K v2', family:'xm2-8k-v2',
    dpiMin:10, dpiMax:30000, dpiStep:10, pollingRates:[125, 250, 500, 1000, 2000, 4000, 8000],
    sourceUrl:'https://www.endgamegear.com/images/products/op1-8k/downloads/Endgame_Gear_OP1_8k_v2_Configuration_Tool_v1.07.zip',
    sourceSha256:'05612cdc3c970f5f9ffd3e15587ffe932fdf3aefe5b52a5bcb61bfabee723742'},
  {vendorId:0x3367, productId:0x1976, model:'Endgame Gear OP1 8K Purple Frost Limited Edition', family:'op1-8k-pfle',
    dpiMin:50, dpiMax:30000, dpiStep:50, pollingRates:[1000, 2000, 4000, 8000],
    sourceUrl:'https://img.endgamegear.com/downloads/endgame-gear-op1-8k-purple-frost-limited-edition-configuration-tool.exe',
    sourceSha256:'b387001b6fb5e6655a7a4cf36c157e7028b222a9b03677848179c7fef7bcd1ed'},
];

export function endgameCandidate(productId:number):EndgameCandidate | null {
  return ENDGAME_CANDIDATES.find(candidate => candidate.productId === productId) ?? null;
}

export function validEndgameDpi(candidate:EndgameCandidate, value:number):boolean {
  const step = candidate.family === 'xm2-8k-v2' && value > 10000 ? 50 : candidate.dpiStep;
  return Number.isInteger(value) && value >= candidate.dpiMin && value <= candidate.dpiMax && value % step === 0;
}

/** The v2 official numeric input and slider share a 10/50 CPI piecewise range. */
export function endgameDpiValues(candidate:EndgameCandidate):number[] | undefined {
  if (candidate.family !== 'xm2-8k-v2') return undefined;
  const values:number[] = [];
  for (let value = 10; value <= 10000; value += 10) values.push(value);
  for (let value = 10050; value <= 30000; value += 50) values.push(value);
  return values;
}
