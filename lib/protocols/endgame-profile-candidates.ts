export const ENDGAME_PROFILE_SOURCE = 'https://img.endgamegear.com/downloads/Endgame-Gear-Configuration-Software-OP1-and+OP1-RGB-1.6.400.exe';
export const ENDGAME_PROFILE_SOURCE_SHA256 = '7475de90d0eae6e9530285332ddefd99b7c5a71f3556816b0146824f1abd97f8';

export const ENDGAME_PROFILE_CANDIDATES = Object.freeze([
  {vendorId:0x3367, productId:0x1903, model:'Endgame Gear XM1r', dpiMax:19000, rgb:false},
  {vendorId:0x3367, productId:0x1906, model:'Endgame Gear OP1', dpiMax:26000, rgb:false},
  {vendorId:0x3367, productId:0x1905, model:'Endgame Gear OP1 RGB', dpiMax:26000, rgb:true},
] as const);
export type EndgameProfileCandidate = typeof ENDGAME_PROFILE_CANDIDATES[number];

export function endgameProfileCandidate(productId:number):EndgameProfileCandidate | undefined {
  return ENDGAME_PROFILE_CANDIDATES.find(candidate => candidate.productId === productId);
}

export function validEndgameProfileDpi(value:number, candidate:EndgameProfileCandidate):boolean {
  return Number.isInteger(value) && value >= 50 && value <= candidate.dpiMax && value % (value > 10000 ? 100 : 50) === 0;
}

export function endgameProfileDpiValues(candidate:EndgameProfileCandidate):number[] {
  const values:number[] = [];
  for (let value = 50; value <= candidate.dpiMax; value += value < 10000 ? 50 : 100) values.push(value);
  return values;
}
