/** Original Kone EMP 1.17 firmware contract; no hardware verification claim. */
export const ROCCAT_NATIVE_SOURCE = 'https://acpv.prod.turtlebeach.com/swarm1/download/driver/2/4023';
export const ROCCAT_NATIVE_EVIDENCE = 'docs/reverse-engineering/roccat-kone-emp-native-controls-20261021.md';
export const ROCCAT_SOURCE_COMMIT = 'b8d4d3ca1f4d6b23c664ffee2888b8eb669bee21';
export const ROCCAT_SOURCE = `https://github.com/libratbag/libratbag/blob/${ROCCAT_SOURCE_COMMIT}/src/driver-roccat-kone-emp.c`;
export const ROCCAT_DEVICE_SOURCE = `https://github.com/libratbag/libratbag/blob/${ROCCAT_SOURCE_COMMIT}/data/devices/roccat-kone-emp.device`;
export const ROCCAT_CANDIDATES = Object.freeze([
  Object.freeze({vendorId: 0x1e7d, productId: 0x2e24, model: 'ROCCAT Kone EMP', connection: 'wired' as const}),
]);

/** Report capacities exclude the numbered report ID in WebHID descriptors. */
export const ROCCAT_FEATURE_BYTES: Readonly<Record<number, number>> = Object.freeze({
  4: 2, 5: 3, 6: 40, 7: 70, 8: 1025, 9: 5, 10: 29, 12: 3, 13: 1025,
  14: 2, 15: 5, 16: 15, 17: 2, 18: 7, 26: 1025, 27: 1025, 28: 2,
});
