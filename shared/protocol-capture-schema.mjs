import { z } from 'zod';
import { descriptorSchema } from './device-schema.mjs';
import { vendorReportIds } from '../lib/protocol-capture.mjs';

export const CAPTURE_MAX_BODY = 786432;
const note = z
  .string()
  .max(120)
  .refine(v => !/[\u0000-\u001f\u007f]/.test(v), '标签包含控制字符');
export const captureSchema = z
  .object({
    format: z.literal('driverless-hid-capture'),
    version: z.literal(1),
    captureId: z
      .string()
      .uuid()
      .transform(v => v.toLowerCase()),
    startedAt: z.string().datetime(),
    sourceOrigin: z
      .string()
      .max(300)
      .refine(v => {
        try {
          const u = new URL(v);
          return ['https:', 'http:'].includes(u.protocol) && u.origin === v;
        } catch {
          return false;
        }
      }, '只允许来源域名，不得包含路径、凭据或查询参数'),
    device: descriptorSchema,
    vendorFeatureUsages: z
      .array(
        z
          .object({
            path: z
              .string()
              .regex(/^\d+(\.\d+){0,7}$/)
              .max(64),
            reportId: z.number().int().min(0).max(255),
            itemUsages: z
              .array(z.array(z.number().int().min(0xff000000).max(0xffffffff)).min(1).max(32))
              .min(1)
              .max(128)
          })
          .strict()
      )
      .max(64)
      .optional(),
    stopReason: z.enum(['manual', 'limit', 'timeout', 'disconnect', 'active']),
    frames: z
      .array(
        z
          .object({
            sequence: z.number().int().min(0).max(255),
            elapsedMs: z.number().int().min(0).max(300000),
            operation: z.enum(['sendReport', 'sendFeatureReport', 'receiveFeatureReport', 'inputreport']),
            reportId: z.number().int().min(0).max(255),
            label: note,
            status: z.enum(['pending', 'ok', 'error']),
            hex: z
              .string()
              .regex(/^(?:[0-9a-f]{2})*$/)
              .max(8192),
            errorName: z
              .string()
              .regex(/^[A-Za-z][A-Za-z0-9]{0,63}$/)
              .optional()
          })
          .strict()
      )
      .max(256)
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.frames.reduce((sum, f) => sum + f.hex.length / 2, 0) > 262144)
      ctx.addIssue({ code: 'custom', message: '录制超过 256 KB' });
    v.frames.forEach((f, i) => {
      if (f.sequence !== i) ctx.addIssue({ code: 'custom', message: '帧序号不连续' });
    });
    const proofKeys = new Set();
    for (const proof of v.vendorFeatureUsages || []) {
      const key = `${proof.path}:${proof.reportId}`;
      const report = v.device.collections
        .find(c => c.path === proof.path)
        ?.feature.find(r => r.id === proof.reportId);
      if (proofKeys.has(key) || !report || proof.itemUsages.length !== report.items.length)
        ctx.addIssue({ code: 'custom', message: '厂商 Feature 字段证据与报告描述不一致' });
      proofKeys.add(key);
    }
    for (const f of v.frames) {
      const kind =
        f.operation === 'inputreport' ? 'input' : f.operation === 'sendReport' ? 'output' : 'feature';
      if (!vendorReportIds(v.device, kind, v.vendorFeatureUsages).includes(f.reportId))
        ctx.addIssue({ code: 'custom', message: '只接受描述中独立的厂商配置报告' });
    }
  });
export const captureSubmissionSchema = z
  .object({
    consent: z.literal(true),
    consentVersion: z.literal('protocol-capture-v1'),
    capture: captureSchema
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.capture.stopReason === 'active') ctx.addIssue({ code: 'custom', message: '请停止录制后提交' });
    if (!v.capture.frames.length) ctx.addIssue({ code: 'custom', message: '录制中没有配置通信' });
  });
