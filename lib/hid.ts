export interface HidItem {
  reportSize: number;
  reportCount: number;
}
export interface HidReport {
  reportId: number;
  items: HidItem[];
}
export interface HidCollection {
  usagePage: number;
  usage: number;
  children: HidCollection[];
  inputReports: HidReport[];
  outputReports: HidReport[];
  featureReports: HidReport[];
}
export interface HidDevice {
  vendorId: number;
  productId: number;
  productName: string;
  collections: HidCollection[];
  forget?: () => Promise<void>;
}
export interface HidApi extends EventTarget {
  requestDevice(options: { filters: object[] }): Promise<HidDevice[]>;
  getDevices(): Promise<HidDevice[]>;
}
export interface DeviceSnapshot {
  vendorId: number;
  productId: number;
  productName: string;
  collections: {
    path: string;
    usagePage: number;
    usage: number;
    input: { id: number; items: { size: number; count: number }[] }[];
    output: { id: number; items: { size: number; count: number }[] }[];
    feature: { id: number; items: { size: number; count: number }[] }[];
  }[];
}
export const getHid = () =>
  typeof navigator !== 'undefined' ? (navigator as Navigator & { hid?: HidApi }).hid : undefined;
export function snapshotDevice(device: HidDevice): DeviceSnapshot {
  const collections: DeviceSnapshot['collections'] = [];
  const reports = (list: HidReport[] = []) =>
    list.map(r => ({
      id: r.reportId,
      items: r.items.map(i => ({ size: i.reportSize, count: i.reportCount }))
    }));
  const visit = (list: HidCollection[], prefix = '') => {
    if (prefix.split('.').length > 8) throw new Error('设备描述结构过深，本版本无法安全上报。');
    list.forEach((c, index) => {
      if (collections.length >= 64) throw new Error('设备包含超过 64 个集合，本版本暂不支持完整上报。');
      const path = prefix ? `${prefix}.${index}` : `${index}`;
      collections.push({
        path,
        usagePage: c.usagePage,
        usage: c.usage,
        input: reports(c.inputReports),
        output: reports(c.outputReports),
        feature: reports(c.featureReports)
      });
      if (c.children?.length) visit(c.children, path);
    });
  };
  visit(device.collections);
  if (!collections.length) throw new Error('浏览器未暴露可用的 HID 集合。请尝试有线连接或 USB 接收器。');
  return {
    vendorId: device.vendorId,
    productId: device.productId,
    productName: device.productName.slice(0, 120),
    collections
  };
}
export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(`/api/v1${path}`, {
      ...options,
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json', ...options.headers }
    });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || `请求失败 (${res.status})`);
    return body;
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError')
      throw new Error('请求超时，输入已保留，可以安全重试。');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
export function downloadJson(data: unknown, name: string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export { createMouseSession, matchRuntimeAdapter, prepareMouseChooserSelection } from './protocols/registry';
export type {
  DeviceRuntimeState,
  MouseSession,
  RuntimeAdapterMatch,
  MouseSessionOptions
} from './protocols/runtime';
