import { encodeFnaticGen1Request, parseFnaticGen1Profile, patchFnaticGen1Cpi, planFnaticGen1ProfileWrite } from './fnatic-r01-gen1-codec.ts';
import type { FnaticGen1CpiPatch, FnaticGen1Request } from './fnatic-r01-gen1-codec.ts';

export const FNATIC_CLUTCH_GEN1 = Object.freeze({
  family: 'clutch-gen1' as const, settingsVersion: '2.0.0.2', platform: 'Windows',
  candidateVendorId: 0x04d9, candidateProductId: 0xa11c,
  settingsSha256: '5cf813b3ed52f10d7389dcb22c984bbe648c03757aad37206be3b2ff3427e6a1',
  buttonUiLabels: Object.freeze(['1', '2', '3', '4', '5', '6', '7', 'U', 'D']),
  hardwareIdentityVerified: false, registered: false,
});

export const fnaticClutchGen1Offline = Object.freeze({
  descriptor: FNATIC_CLUTCH_GEN1,
  encodeRequest: (request: FnaticGen1Request) => encodeFnaticGen1Request('clutch-gen1', request),
  parseProfile: (image: Uint8Array) => parseFnaticGen1Profile('clutch-gen1', image),
  patchCpi: (image: Uint8Array, patches: readonly FnaticGen1CpiPatch[]) => patchFnaticGen1Cpi('clutch-gen1', image, patches),
  planProfileWrite: (index: number, image: Uint8Array, patches: readonly FnaticGen1CpiPatch[]) => planFnaticGen1ProfileWrite('clutch-gen1', index, image, patches),
});
