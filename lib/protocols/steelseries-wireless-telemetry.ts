import type { DeviceRuntimeState } from './runtime';

interface WirelessReadings {
  firmware: string;
  countRaw: number;
  activeRaw: number;
  stages: { x: number | null; y: number | null }[];
  polling: number | null;
  battery: { percent: number | null; charging: boolean } | null;
}

type Projection = Required<Pick<DeviceRuntimeState, 'telemetry' | 'featureIssues'>>;

export function projectWirelessReadings(
  { firmware, countRaw, activeRaw, stages, polling, battery }: WirelessReadings,
  format: 'single-axis' | 'gen2',
): Projection {
  const gen2 = format === 'gen2';
  const telemetry: Projection['telemetry'] = { firmware };
  const featureIssues: Projection['featureIssues'] = [{
    feature: 'sensor', kind: 'limitation', label: { zh: '仅提供只读标称值', en: 'Read-only nominal values' },
    message: gen2
      ? 'These read-only values have not been verified on hardware. DPI and polling are nominal settings; battery is a cached estimate.'
      : 'These read-only values have not been verified on hardware. DPI and polling are nominal settings, not measurements.',
  }];
  const countValid = countRaw >= 1 && countRaw <= 5;
  if (countValid && activeRaw < countRaw) {
    telemetry.activeStage = activeRaw + 1;
    const current = stages[activeRaw];
    if (current.x !== null) telemetry.dpiX = current.x;
    if (current.y !== null) telemetry.dpiY = current.y;
  } else {
    featureIssues.push({
      feature: 'sensor', kind: 'limitation', label: { zh: '档位读数尚未识别', en: 'Unknown stage information' },
      message: 'Some stage information is unavailable. Unknown values are retained without assuming defaults.',
    });
  }
  if (countValid) {
    const enabled = stages.slice(0, countRaw);
    if (enabled.every((stage): stage is { x: number; y: number } => stage.x !== null && stage.y !== null)) {
      telemetry.dpiStages = enabled;
    } else {
      featureIssues.push({
        feature: 'sensor', kind: 'limitation', label: { zh: '部分 DPI 读数尚未识别', en: 'Unknown DPI values' },
        message: gen2
          ? 'The full DPI table is unavailable because an enabled axis is unknown. No default DPI is assumed.'
          : 'The full DPI table is unavailable because an enabled value is unknown. No default DPI is assumed.',
      });
    }
  }
  if (polling !== null) telemetry.pollingRateHz = polling;
  else featureIssues.push({
    feature: 'polling-rate', kind: 'limitation',
    label: gen2 ? { zh: '有线回报率读数尚未识别', en: 'Unknown wired polling value' } : { zh: '回报率读数尚未识别', en: 'Unknown polling value' },
    message: gen2 ? 'The wired polling value has no reviewed nominal rate. No default rate is assumed.'
      : 'The polling value has no reviewed nominal rate. No default rate is assumed.',
  });
  if (battery && battery.percent !== null) {
    telemetry.batteryPercent = battery.percent;
    telemetry.charging = battery.charging;
  } else {
    featureIssues.push({
      feature: 'power', kind: 'limitation',
      label: gen2 ? { zh: '缓存电量读数未知', en: 'Unknown cached battery information' } : { zh: '缓存电量编码未知', en: 'Unknown cached battery level' },
      message: gen2
        ? 'The cached battery status or percentage is unknown. Raw values are retained without a guessed percentage or charging label.'
        : 'The cached battery code is outside the source-qualified range. Its raw byte is retained without a guessed percentage or charging state.',
    });
  }
  return { telemetry, featureIssues };
}

interface SingleAxisSnapshot {
  countRaw: number;
  activeRaw: number;
  stageRaw: number[];
  pollingRaw: number;
  batteryRaw: number;
}

export function singleAxisWirelessProjection(options: {
  firmware: string;
  nominalDpi(raw: number): number | null;
  nominalPolling(raw: number): number | null;
  cachedBattery(raw: number): { percent: number | null; charging: boolean };
}) {
  return (snapshot: SingleAxisSnapshot): Projection => projectWirelessReadings({
    firmware: options.firmware,
    countRaw: snapshot.countRaw,
    activeRaw: snapshot.activeRaw,
    stages: snapshot.stageRaw.map(raw => {
      const dpi = options.nominalDpi(raw);
      return { x: dpi, y: dpi };
    }),
    polling: options.nominalPolling(snapshot.pollingRaw),
    battery: options.cachedBattery(snapshot.batteryRaw),
  }, 'single-axis');
}
