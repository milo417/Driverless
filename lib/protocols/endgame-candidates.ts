export type EndgameFamily = 'op1-8k' | 'xm2-8k-v2' | 'op1-8k-pfle';
export interface EndgameCandidate {
  vendorId: 0x3367;
  productId: number;
  model: string;
  family: EndgameFamily;
  dpiMin: number;
  dpiMax: number;
  dpiStep: number;
  pollingRates: readonly number[];
  sourceUrl: string;
}

/** Exact identities independently found in the corresponding official native tools. */
export const ENDGAME_CANDIDATES: readonly EndgameCandidate[] = [
  {
    vendorId: 0x3367,
    productId: 0x1964,
    model: 'Endgame Gear OP1 8k',
    family: 'op1-8k',
    dpiMin: 50,
    dpiMax: 26000,
    dpiStep: 50,
    pollingRates: [1000, 2000, 4000, 8000],
    sourceUrl: 'https://img.endgamegear.com/downloads/Endgame_Gear_OP1_8k_Configuration_Tool_V1.12.exe'
  },
  {
    vendorId: 0x3367,
    productId: 0x1980,
    model: 'Endgame Gear XM2 8k v2',
    family: 'xm2-8k-v2',
    dpiMin: 10,
    dpiMax: 30000,
    dpiStep: 10,
    pollingRates: [125, 250, 500, 1000, 2000, 4000, 8000],
    sourceUrl: 'https://img.endgamegear.com/downloads/Endgame_Gear_XM2_8k_v2_Configuration_Tool_v1.07.zip'
  },
  {
    vendorId: 0x3367,
    productId: 0x1966,
    model: 'Endgame Gear XM2 8K',
    family: 'op1-8k',
    dpiMin: 50,
    dpiMax: 26000,
    dpiStep: 50,
    pollingRates: [1000, 2000, 4000, 8000],
    sourceUrl:
      'https://www.endgamegear.com/images/products/xm2-8k/downloads/endgame-gear-xm2-8k-configuration-tool.v1.12.exe'
  },
  {
    vendorId: 0x3367,
    productId: 0x1978,
    model: 'Endgame Gear OP1 8K v2',
    family: 'xm2-8k-v2',
    dpiMin: 10,
    dpiMax: 30000,
    dpiStep: 10,
    pollingRates: [125, 250, 500, 1000, 2000, 4000, 8000],
    sourceUrl:
      'https://www.endgamegear.com/images/products/op1-8k/downloads/Endgame_Gear_OP1_8k_v2_Configuration_Tool_v1.07.zip'
  },
  {
    vendorId: 0x3367,
    productId: 0x1976,
    model: 'Endgame Gear OP1 8K Purple Frost Limited Edition',
    family: 'op1-8k-pfle',
    dpiMin: 50,
    dpiMax: 30000,
    dpiStep: 50,
    pollingRates: [1000, 2000, 4000, 8000],
    sourceUrl:
      'https://img.endgamegear.com/downloads/endgame-gear-op1-8k-purple-frost-limited-edition-configuration-tool.exe'
  }
];

export function endgameCandidate(productId: number): EndgameCandidate | null {
  return ENDGAME_CANDIDATES.find(candidate => candidate.productId === productId) ?? null;
}

export function validEndgameDpi(candidate: EndgameCandidate, value: number): boolean {
  const step = candidate.family === 'xm2-8k-v2' && value > 10000 ? 50 : candidate.dpiStep;
  return (
    Number.isInteger(value) && value >= candidate.dpiMin && value <= candidate.dpiMax && value % step === 0
  );
}

/** The v2 official numeric input and slider share a 10/50 CPI piecewise range. */
export function endgameDpiValues(candidate: EndgameCandidate): number[] | undefined {
  if (candidate.family !== 'xm2-8k-v2') return undefined;
  const values: number[] = [];
  for (let value = 10; value <= 10000; value += 10) values.push(value);
  for (let value = 10050; value <= 30000; value += 50) values.push(value);
  return values;
}
