import type { HidCollection, HidDevice, HidReport } from '../hid';
import type { RuntimeAdapterMatch } from './runtime';
import { SCYROX_CANDIDATES, SCYROX_SOURCE, SCYROX_CONFIG_SOURCE, SCYROX_SENSOR_SOURCE } from './scyrox-candidates';

export interface ScyroxAdapterMatch extends RuntimeAdapterMatch {adapterId: 'scyrox-config'}

export function reportSize(report: HidReport): number {
  if (!report || !Array.isArray(report.items) || !report.items.length || report.items.length > 64) return -1;
  let bits = 0;
  for (const item of report.items) {
    if (!item || !Number.isInteger(item.reportSize) || item.reportSize < 1 || item.reportSize > 32 || !Number.isInteger(item.reportCount) || item.reportCount < 1 || item.reportCount > 1024) return -1;
    bits += item.reportSize * item.reportCount;
  }
  return bits % 8 ? -1 : bits / 8;
}

export function matchScyroxAdapter(device: HidDevice): ScyroxAdapterMatch | null {
  const candidate = SCYROX_CANDIDATES.find(row => row.vendorId === device?.vendorId && row.productId === device?.productId);
  if (!candidate || !Array.isArray(device.collections) || !device.collections.length) return null;
  const queue: {node: HidCollection; depth: number; protectedAncestor: boolean}[] = device.collections.map(node => ({node, depth: 0, protectedAncestor: false}));
  let count = 0, inputs = 0, outputs = 0, channels = 0;
  while (queue.length) {
    const {node, depth, protectedAncestor} = queue.shift()!;
    if (++count > 64 || depth > 8 || !node || !Array.isArray(node.children) || !Array.isArray(node.inputReports) || !Array.isArray(node.outputReports) || !Number.isInteger(node.usagePage) || node.usagePage < 0 || node.usagePage > 65535) return null;
    const ins = node.inputReports.filter(report => report?.reportId === 8), outs = node.outputReports.filter(report => report?.reportId === 8);
    inputs += ins.length; outputs += outs.length;
    // The Scyrox bundle tests the unique input/output report pair rather than
    // a particular vendor usage page. Keep the vendor-only ancestry gate.
    if (!protectedAncestor && node.usagePage >= 0xff00 && node.inputReports.length === 1 && node.outputReports.length === 1 && ins.length === 1 && outs.length === 1 && reportSize(ins[0]) === 16 && reportSize(outs[0]) === 16) channels++;
    queue.push(...node.children.map(child => ({node: child, depth: depth + 1, protectedAncestor: protectedAncestor || node.usagePage < 0xff00})));
  }
  if (channels !== 1 || inputs !== 1 || outputs !== 1) return null;
  return {...candidate, adapterId: 'scyrox-config', discovery: 'protocol-handshake', hardwareVerified: false, writeMode: 'read-only', evidence: [SCYROX_SOURCE, SCYROX_CONFIG_SOURCE, SCYROX_SENSOR_SOURCE]};
}
