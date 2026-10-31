/** Explanatory source annotations only. Never use these to authorize a write,
 * infer a capability, replace a firmware gate or confirm an operation result. */
export interface FeatureExplanationV1 {
  schemaVersion: 1;
  /** What this implementation reads, not a physical measurement. */
  observation: 'configuration-response' | 'cached-response';
  evidenceIds: readonly string[];
  /** The implemented sequence, not evidence that a particular write occurred. */
  writeSequence?: 'set-readback-save-readback';
  powerCyclePersistence?: 'unverified';
  /** Existing source-qualified scope, for display only. Not a firmware gate. */
  sourceFirmware?: string;
}

/** Keys follow the existing state properties; absence makes no support claim. */
export interface FeatureMetaV1 {
  dpi?: FeatureExplanationV1;
  pollingRate?: FeatureExplanationV1;
  telemetry?: {
    dpiX?: FeatureExplanationV1;
    pollingRateHz?: FeatureExplanationV1;
    batteryPercent?: FeatureExplanationV1;
  };
}
