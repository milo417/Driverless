/** Protocol facts from pinned source; these are not hardware verification claims. */
export const ROCCAT_SOURCE_COMMIT = 'b8d4d3ca1f4d6b23c664ffee2888b8eb669bee21';
export const ROCCAT_SOURCE = `https://github.com/libratbag/libratbag/blob/${ROCCAT_SOURCE_COMMIT}/src/driver-roccat-kone-emp.c`;
export const ROCCAT_DEVICE_SOURCE = `https://github.com/libratbag/libratbag/blob/${ROCCAT_SOURCE_COMMIT}/data/devices/roccat-kone-emp.device`;
export const ROCCAT_CANDIDATES = Object.freeze([
  Object.freeze({
    vendorId: 0x1e7d,
    productId: 0x2e24,
    model: 'ROCCAT Kone EMP',
    connection: 'wired' as const
  })
]);

/** Report capacities exclude the numbered report ID in WebHID descriptors. */
export const ROCCAT_FEATURE_BYTES: Readonly<Record<number, number>> = Object.freeze({ 4: 2, 5: 2, 6: 40 });
