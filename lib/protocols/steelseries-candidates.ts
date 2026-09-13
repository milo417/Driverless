/** Exact native GG 118.0.0 resource and firmware identity; no family-wide match. */
export const STEELSERIES_CANDIDATE = Object.freeze({
  vendorId:0x1038, productId:0x1824, model:'SteelSeries Rival 3',
  sourceUrl:'https://engine.steelseriescdn.com/SteelSeriesGG118.0.0Setup.exe',
  sourceSha256:'a7c2865262a8f3237212d5edf2e4a7152127a82b56488805580ed6f759c97e53',
  firmwareSha256:'1e99964eea4b933a1e6673b9e9f9f25e44106785244f8560ac605574b5052883',
  firmwareMinor:0x51, firmwareMajor:0,
});
// TrueMove Core sensor encodings cross-checked against the official native resource.
export const STEELSERIES_DPI_CODES:readonly number[] = Object.freeze([
  4,6,8,11,13,15,18,20,22,25,27,29,32,34,36,39,41,43,46,48,50,52,55,57,59,62,64,66,69,71,73,76,78,80,83,85,87,90,92,94,97,99,101,104,106,108,111,113,115,118,120,122,125,127,129,132,134,136,139,141,143,146,148,150,153,155,157,160,162,164,167,169,171,173,176,178,180,183,185,188,190,192,195,197,
]);
export const STEELSERIES_POLLING:readonly number[] = Object.freeze([1000,500,250,125]);
