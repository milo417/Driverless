import { encodeFnaticGen1Request, parseFnaticGen1Profile, patchFnaticGen1Cpi, planFnaticGen1ProfileWrite } from './fnatic-r01-gen1-codec.ts';
import type { FnaticGen1CpiPatch, FnaticGen1Request } from './fnatic-r01-gen1-codec.ts';

export const FNATIC_FLICK_GEN1 = Object.freeze({
  family: 'flick-gen1' as const, settingsVersion: '1.0.0.40', platform: 'Windows',
  candidateVendorId: 0x04d9, candidateProductId: 0xa0f9,
  settingsSha256: '452b81d7c20e43485cd60612254c407a40cc3483207570a21fc9b1059891a593',
  buttonUiLabels: Object.freeze(['1', '2', '3', '4', '5', '6', 'U', 'D']),
  hardwareIdentityVerified: false, registered: false,
});

export const fnaticFlickGen1Offline = Object.freeze({
  descriptor: FNATIC_FLICK_GEN1,
  encodeRequest: (request: FnaticGen1Request) => encodeFnaticGen1Request('flick-gen1', request),
  parseProfile: (image: Uint8Array) => parseFnaticGen1Profile('flick-gen1', image),
  patchCpi: (image: Uint8Array, patches: readonly FnaticGen1CpiPatch[]) => patchFnaticGen1Cpi('flick-gen1', image, patches),
  planProfileWrite: (index: number, image: Uint8Array, patches: readonly FnaticGen1CpiPatch[]) => planFnaticGen1ProfileWrite('flick-gen1', index, image, patches),
});
