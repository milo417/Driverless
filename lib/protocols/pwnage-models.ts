// Exact native Hub dispatch and firmware-screen modules: pwnage-native/family-oracle.json.
export const PWNAGE_MODELS = [
  { model: 'Pwnage StormBreaker V2', wired: 0x2001, receiver: 0x2002, legacySleep: true },
  { model: 'Pwnage StormBreaker Max CF', wired: 0x2003, receiver: 0x2004, legacySleep: false },
  { model: 'Pwnage Trinity', wired: 0x2005, receiver: 0x2006, legacySleep: false },
  { model: 'Pwnage StormBreaker V3', wired: 0x2007, receiver: 0x2008, legacySleep: false }
] as const;
export const pwnageModel = (productId: number) =>
  PWNAGE_MODELS.find(row => row.wired === productId || row.receiver === productId);
