import { z } from 'zod';

const int = (max) => z.number().int().min(0).max(max);
const shortText = (max) => z.string().trim().max(max).refine(v => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v), '含有非法控制字符');
const item = z.object({ size: int(65535), count: int(65535) }).strict();
const report = z.object({ id: int(255), items: z.array(item).max(128) }).strict();
export const collectionSchema = z.object({
  path: z.string().regex(/^\d+(\.\d+){0,7}$/).max(64),
  usagePage: int(65535), usage: int(65535),
  input: z.array(report).max(64), output: z.array(report).max(64), feature: z.array(report).max(64),
}).strict();
export const submissionSchema = z.object({
  schemaVersion: z.literal(1),
  consentVersion: z.literal('device-report-v1'),
  consent: z.literal(true),
  submissionId: z.string().uuid(),
  device: z.object({
    vendorId: int(65535), productId: int(65535), productName: shortText(120),
    collections: z.array(collectionSchema).min(1).max(64),
  }).strict(),
  context: z.object({
    model: shortText(100), connection: z.enum(['unknown','wired','receiver','bluetooth']),
    firmware: shortText(50), notes: shortText(500),
  }).strict(),
}).strict();
export const STATUSES = {new:'待分析',analyzing:'协议分析',testing:'待实机验证',validated:'验证完成'};
export const CONNECTIONS = {unknown:'未确认',wired:'有线 USB',receiver:'无线接收器',bluetooth:'蓝牙'};
export const reviewSchema = z.object({
  version: z.number().int().min(0),
  status: z.enum(['new','analyzing','testing','validated']),
  displayName: shortText(120), protocol: shortText(120),
  testedFirmware: shortText(100), testedConnection: z.enum(['unknown','wired','receiver','bluetooth']),
  evidence: shortText(3000),
}).strict().superRefine((v,ctx)=>{
  if(v.status==='validated' && (!v.protocol || !v.testedFirmware || v.testedConnection==='unknown' || v.evidence.length<30)) {
    ctx.addIssue({code:'custom',message:'验证完成需要协议名称、实测固件、连接方式和至少 30 字的测试证据。'});
  }
});
export function hex(v) { return v.toString(16).padStart(4,'0').toUpperCase(); }
export function canonicalDevice(device) {
  const reports = (arr) => arr.map(r=>({id:r.id,items:r.items.map(i=>({size:i.size,count:i.count}))})).sort((a,b)=>a.id-b.id);
  return JSON.stringify({vendorId:device.vendorId,productId:device.productId,collections:device.collections.map(c=>({
    path:c.path,usagePage:c.usagePage,usage:c.usage,input:reports(c.input),output:reports(c.output),feature:reports(c.feature),
  })).sort((a,b)=>a.path.localeCompare(b.path))});
}
export async function sha256(input) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(input)));
  return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
}
export const DEMO_DEVICE = {
  vendorId:65535, productId:1, productName:'Driverless 演示设备（虚构）',
  collections:[{path:'0',usagePage:65280,usage:1,input:[{id:1,items:[{size:8,count:64}]}],output:[],feature:[{id:5,items:[{size:8,count:64}]}]}],
};
