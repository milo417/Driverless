import type { DeviceRuntimeState } from '../protocols/runtime';
import type { FeatureExplanationV1 } from '../protocols/feature-meta';

export interface FeatureExplanationText {
  kind: 'configuration' | 'cached' | 'save-sequence';
  zh: string;
  en: string;
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** Display annotations only. This module never decides whether a write is allowed. */
export function featureExplanation(
  state: DeviceRuntimeState | null,
  feature: 'dpi' | 'pollingRate' | 'battery',
): FeatureExplanationText | null {
  if (!state?.featureMeta) return null;
  let meta: FeatureExplanationV1 | undefined;
  let configurationControl = false;
  if (feature === 'dpi') {
    configurationControl = !!state.featureMeta.dpi && finite(state.dpi?.current);
    meta = configurationControl ? state.featureMeta?.dpi
      : state.featureMeta.telemetry?.dpiX && finite(state.telemetry?.dpiX) ? state.featureMeta.telemetry.dpiX : undefined;
  } else if (feature === 'pollingRate') {
    configurationControl = !!state.featureMeta.pollingRate && finite(state.pollingRate?.current);
    meta = configurationControl ? state.featureMeta?.pollingRate
      : state.featureMeta.telemetry?.pollingRateHz && finite(state.telemetry?.pollingRateHz) ? state.featureMeta.telemetry.pollingRateHz : undefined;
  } else if (state.featureMeta.telemetry?.batteryPercent && finite(state.telemetry?.batteryPercent)) {
    meta = state.featureMeta?.telemetry?.batteryPercent;
  }
  if (!meta || meta.schemaVersion !== 1 || !Array.isArray(meta.evidenceIds) || !meta.evidenceIds.length
    || meta.evidenceIds.some(id => typeof id !== 'string' || !id)
    || !['configuration-response', 'cached-response'].includes(meta.observation)
    || (meta.writeSequence !== undefined && meta.writeSequence !== 'set-readback-save-readback')
    || (meta.powerCyclePersistence !== undefined && meta.powerCyclePersistence !== 'unverified')) return null;

  let text: FeatureExplanationText;
  if (meta.observation === 'cached-response') {
    if (feature !== 'battery') return null;
    text = { kind: 'cached', zh: '这是设备返回的缓存电量，可能不是此刻的新采样。', en: 'This is a cached battery reading returned by the device; it may not be a new sample.' };
  } else if (configurationControl && state.writeMode !== 'read-only' && meta.writeSequence === 'set-readback-save-readback') {
    text = { kind: 'save-sequence', zh: '本适配器修改设置后会回读、发送保存命令并再次回读。', en: 'After a change, this adapter reads the setting back, sends a save command, then reads it back again.' };
    if (meta.powerCyclePersistence === 'unverified') {
      text.zh += '尚未验证断电后保留。';
      text.en += ' Retention after power loss has not been verified.';
    }
  } else {
    if (feature === 'battery') return null;
    text = { kind: 'configuration', zh: feature === 'dpi' ? '这是当前配置的 DPI 读数，未测量传感器实际输出。' : '这是配置中的回报率，未测量 USB 实际回报率。',
      en: feature === 'dpi' ? 'This DPI value is read from the current configuration; sensor output has not been measured.' : 'This polling rate is read from the configuration; the actual USB report rate has not been measured.' };
    if (state.writeMode === 'read-only') {
      text.zh += '本适配器不开放修改。';
      text.en += ' This adapter does not enable changes.';
    }
  }
  if (state.hardwareVerified === false) {
    text.zh += '尚未实机验证。';
    text.en += ' Not verified on physical hardware.';
  }
  return text;
}
