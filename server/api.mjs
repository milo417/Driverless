import {
  submissionSchema,
  reviewSchema,
  supportLookupSchema,
  featureEvidenceSchema,
  canonicalDevice,
  isDemoDevice,
  sha256,
  hex
} from '../shared/device-schema.mjs';
import { listCompatibility } from './compatibility.mjs';
import { matchSupport, recordFeatureEvidence, researchQueue } from './support.mjs';
import { captureSubmissionSchema } from '../shared/protocol-capture-schema.mjs';
import { apiBodyLimit } from '../shared/http-body-limits.mjs';
import { secretMatches } from '../shared/secret-matches.mjs';

/** @typedef {Pick<Request, 'url' | 'method' | 'headers' | 'body'>} ApiRequest */
/** @typedef {{ DB?: import('./postgres.mjs').Database, PUBLIC_ORIGIN?: string, ADMIN_TOKEN?: string, RATE_LIMIT_SALT?: string }} ApiEnvironment */
/** @typedef {{fingerprint: string, product_name: string, model: string, connection: string, firmware: string, notes: string, consent_version: string}} SavedReport */

/** @param {unknown} data @param {number} [status] @param {Record<string, string>} [headers] */
const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...headers
    }
  });
/** @param {string} message @param {number} [status] */
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const uuid = () => crypto.randomUUID();
const PUBLIC_COLUMNS =
  'fingerprint, vendor_id, product_id, display_name, status, reports_count, first_seen, last_seen, protocol, tested_firmware, tested_connection, version';
const REPORT_BY_ID =
  'SELECT fingerprint,product_name,model,connection,firmware,notes,consent_version FROM reports WHERE id=$1';
/** @param {SavedReport} saved @param {import('zod').output<typeof submissionSchema>} report */
const reportMatches = (saved, report) =>
  saved.product_name === report.device.productName &&
  saved.model === report.context.model &&
  saved.connection === report.context.connection &&
  saved.firmware === report.context.firmware &&
  saved.notes === report.context.notes &&
  saved.consent_version === report.consentVersion;

/** @param {ApiRequest} request */
async function readBodyBytes(request) {
  const maxBytes = apiBodyLimit(new URL(request.url).pathname);
  const reader = request.body?.getReader();
  try {
    if (Number(request.headers.get('content-length') || 0) > maxBytes) {
      await reader?.cancel().catch(() => {});
      throw fail(`上报内容超过 ${maxBytes / 1024} KB。`, 413);
    }
    if (!reader) return null;
    let bytes = new Uint8Array(0);
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) return bytes.subarray(0, size);
      if (value.byteLength > maxBytes - size) {
        await reader.cancel().catch(() => {});
        throw fail(`上报内容超过 ${maxBytes / 1024} KB。`, 413);
      }
      if (size === 0 && value.byteLength > 0) bytes = new Uint8Array(maxBytes);
      bytes.set(value, size);
      size += value.byteLength;
    }
  } finally {
    reader?.releaseLock();
  }
}

/**
 * @template {import('zod').ZodType<unknown>} Schema
 * @param {ApiRequest} request
 * @param {Uint8Array | null} bytes
 * @param {Schema} schema
 * @returns {import('zod').output<Schema>}
 */
function parseBody(request, bytes, schema) {
  if (!request.headers.get('content-type')?.includes('application/json'))
    throw fail('请发送 JSON 数据。', 415);
  if (bytes === null) throw fail('缺少请求内容。');
  /** @type {unknown} */
  let data;
  try {
    data = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw fail('JSON 格式无效。');
  }
  const parsed = schema.safeParse(data);
  if (!parsed.success)
    throw fail(
      '数据校验失败：' +
        parsed.error.issues
          .map(x => x.message)
          .slice(0, 3)
          .join('；')
    );
  return parsed.data;
}
/** @param {ApiRequest} request @param {ApiEnvironment} env */
function checkOrigin(request, env) {
  const origin = request.headers.get('origin');
  const allowed = env.PUBLIC_ORIGIN || new URL(request.url).origin;
  if (!origin || origin !== allowed) throw fail('请求来源未获允许。', 403);
  if (request.headers.get('sec-fetch-site') === 'cross-site') throw fail('拒绝跨站请求。', 403);
}
/** @param {ApiRequest} request @param {ApiEnvironment} env */
function isAdmin(request, env) {
  if (!env.ADMIN_TOKEN || env.ADMIN_TOKEN.length < 32)
    throw fail('管理员密钥尚未配置，请设置 ADMIN_TOKEN（至少 32 位）。', 503);
  const token = (request.headers.get('authorization') || '').replace(/^Bearer /, '');
  return secretMatches(token, env.ADMIN_TOKEN);
}
/** @param {import('./postgres.mjs').Database} db @param {ApiRequest} request @param {ApiEnvironment} env @param {string} scope @param {number} max @param {number} seconds */
async function limit(db, request, env, scope, max, seconds) {
  const bucket = Math.floor(Date.now() / 1000 / seconds);
  const address =
    request.headers.get('cf-connecting-ip') || request.headers.get('x-mouselab-client-ip') || 'anonymous';
  const key = await sha256(
    `${env.RATE_LIMIT_SALT || env.ADMIN_TOKEN || 'mouselab-rate'}:${address}:${scope}:${bucket}`
  );
  const now = Math.floor(Date.now() / 1000);
  /** @type {import('pg').QueryResult<{count: number}>} */
  const {
    rows: [result]
  } = await db.query(
    'INSERT INTO rate_limits (key,count,expires_at) VALUES ($1,1,$2) ON CONFLICT(key) DO UPDATE SET count=rate_limits.count+1 RETURNING count',
    [key, now + seconds * 2]
  );
  if (result.count > max) throw fail('请求过于频繁，请稍后重试。', 429);
  // Only rotating digests are stored, never raw IPs. Expired windows are removed.
  await db.query('DELETE FROM rate_limits WHERE expires_at < $1', [now]);
}
/** @param {import('./postgres.mjs').Database} db @param {boolean} [admin] */
async function listDevices(db, admin = false) {
  const { rows } = await db.query(
    `SELECT ${PUBLIC_COLUMNS}${admin ? ', descriptor_json, evidence' : ''} FROM devices ORDER BY last_seen DESC LIMIT 200`
  );
  const {
    rows: [stats]
  } = await db.query(
    "SELECT COUNT(*) AS devices, COALESCE(SUM(reports_count),0) AS reports, COALESCE(SUM(CASE WHEN status='new' THEN 1 ELSE 0 END),0) AS pending, COALESCE(SUM(CASE WHEN status='validated' THEN 1 ELSE 0 END),0) AS validated FROM devices"
  );
  return { devices: rows, stats, limit: 200 };
}
/**
 * @param {ApiRequest} request
 * @param {ApiEnvironment} env
 * Fetch Requests and Node ingress use the same read-only request fields. Node
 * supplies the incoming stream even for GET/HEAD, which may carry HTTP bytes.
 */
export async function handleApi(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/$/, '');
  try {
    const bodyBytes = await readBodyBytes(request);
    const db = env.DB;
    if (!db) throw fail('数据库暂不可用，请稍后重试。', 503);
    if (request.method === 'OPTIONS') return json({ error: '本服务仅接受同源请求。' }, 403);
    if (!['GET', 'HEAD'].includes(request.method)) checkOrigin(request, env);
    if (path === '/api/v1/health' && request.method === 'GET') {
      await db.query('SELECT COUNT(*) AS count FROM devices');
      return json({ ok: true });
    }
    if (path === '/api/v1/devices' && request.method === 'GET') return json(await listDevices(db));
    if (path === '/api/v1/protocol-captures' && request.method === 'POST') {
      await limit(db, request, env, 'protocol-captures', 10, 3600);
      const { capture, consentVersion } = parseBody(request, bodyBytes, captureSubmissionSchema);
      if (isDemoDevice(capture.device)) throw fail('演示设备不能提交真实录制。');
      const payload = JSON.stringify(capture),
        contentHash = await sha256(payload);
      const fingerprint = await sha256(canonicalDevice(capture.device));
      const { rowCount } = await db.query(
        'INSERT INTO protocol_captures (id,fingerprint,content_hash,payload_json,source_origin,frame_count,consent_version,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(id) DO NOTHING',
        [
          capture.captureId,
          fingerprint,
          contentHash,
          payload,
          capture.sourceOrigin,
          capture.frames.length,
          consentVersion,
          new Date().toISOString()
        ]
      );
      /** @type {import('pg').QueryResult<{content_hash: string}>} */
      const {
        rows: [saved]
      } = await db.query('SELECT content_hash FROM protocol_captures WHERE id=$1', [capture.captureId]);
      if (saved?.content_hash !== contentHash) throw fail('录制编号已用于不同内容，请保留原始文件。', 409);
      return json(
        { ok: true, captureId: capture.captureId, fingerprint, contentHash, duplicate: !rowCount },
        rowCount ? 201 : 200
      );
    }
    if (path === '/api/v1/compatibility' && request.method === 'GET')
      return json(await listCompatibility(db, url.searchParams));
    if (path === '/api/v1/support/match' && request.method === 'POST') {
      await limit(db, request, env, 'support-lookup', 60, 300);
      const lookup = parseBody(request, bodyBytes, supportLookupSchema);
      if (isDemoDevice(lookup.device)) throw fail('演示设备不能查询真实支持状态。');
      return json(await matchSupport(db, lookup.device));
    }
    if (path === '/api/v1/reports' && request.method === 'POST') {
      await limit(db, request, env, 'reports', 20, 3600);
      const report = parseBody(request, bodyBytes, submissionSchema);
      if (isDemoDevice(report.device)) throw fail('演示设备不能提交到真实数据库。');
      const fingerprint = await sha256(canonicalDevice(report.device));
      /** @type {import('pg').QueryResult<SavedReport>} */
      const {
        rows: [existing]
      } = await db.query(REPORT_BY_ID, [report.submissionId]);
      if (existing) {
        if (existing.fingerprint !== fingerprint) throw fail('上报编号已用于其他设备。', 409);
        if (!reportMatches(existing, report)) throw fail('上报编号已用于其他内容，请使用新的上报编号。', 409);
        return json({
          ok: true,
          fingerprint,
          submissionId: report.submissionId,
          duplicate: true,
          support: await matchSupport(db, report.device)
        });
      }
      const now = new Date().toISOString();
      const name = `USB ${hex(report.device.vendorId)}:${hex(report.device.productId)}`;
      const created = await db.transaction(async client => {
        await client.query(
          "INSERT INTO devices (fingerprint,vendor_id,product_id,display_name,descriptor_json,status,reports_count,first_seen,last_seen,protocol,tested_firmware,tested_connection,evidence,version) SELECT $1,$2,$3,$4,$5,'new',0,$6,$7,'','','unknown','',0 WHERE NOT EXISTS (SELECT 1 FROM reports WHERE id=$8 AND fingerprint<>$9) ON CONFLICT(fingerprint) DO NOTHING",
          [
            fingerprint,
            report.device.vendorId,
            report.device.productId,
            name,
            canonicalDevice(report.device),
            now,
            now,
            report.submissionId,
            fingerprint
          ]
        );
        const { rowCount } = await client.query(
          'INSERT INTO reports (id,fingerprint,product_name,model,connection,firmware,notes,consent_version,created_at) SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9 WHERE EXISTS (SELECT 1 FROM devices WHERE fingerprint=$10) ON CONFLICT(id) DO NOTHING',
          [
            report.submissionId,
            fingerprint,
            report.device.productName,
            report.context.model,
            report.context.connection,
            report.context.firmware,
            report.context.notes,
            report.consentVersion,
            now,
            fingerprint
          ]
        );
        // Only a newly inserted report may update the aggregate or last_seen.
        if (rowCount)
          await client.query(
            'UPDATE devices SET reports_count=(SELECT COUNT(*) FROM reports WHERE fingerprint=$1), last_seen=$2 WHERE fingerprint=$3',
            [fingerprint, now, fingerprint]
          );
        // INSERT/UPDATE command tags have a numeric row count (pg also models DDL null).
        return /** @type {number} */ (rowCount) > 0;
      });
      /** @type {import('pg').QueryResult<SavedReport>} */
      const {
        rows: [saved]
      } = await db.query(REPORT_BY_ID, [report.submissionId]);
      if (saved?.fingerprint !== fingerprint || !reportMatches(saved, report))
        throw fail('上报编号冲突，请重新连接后重试。', 409);
      const duplicate = !created;
      return json(
        {
          ok: true,
          fingerprint,
          submissionId: report.submissionId,
          duplicate,
          support: await matchSupport(db, report.device)
        },
        duplicate ? 200 : 201
      );
    }
    if (path.startsWith('/api/v1/admin')) {
      await limit(db, request, env, 'admin', 60, 300);
      if (!isAdmin(request, env)) throw fail('管理员密钥不正确或已失效。', 401);
      if (path === '/api/v1/admin/protocol-captures' && request.method === 'GET') {
        const { rows } = await db.query(
          'SELECT id,fingerprint,content_hash,source_origin,frame_count,consent_version,created_at FROM protocol_captures ORDER BY created_at DESC LIMIT 100'
        );
        return json({ captures: rows, limit: 100 });
      }
      const captureDetail = path.match(/^\/api\/v1\/admin\/protocol-captures\/([a-f0-9-]{36})$/);
      if (captureDetail && request.method === 'GET') {
        /** @type {import('pg').QueryResult<{payload_json: string}>} */
        const {
          rows: [row]
        } = await db.query('SELECT payload_json FROM protocol_captures WHERE id=$1', [captureDetail[1]]);
        if (!row) throw fail('录制不存在。', 404);
        return json(JSON.parse(row.payload_json));
      }
      if (path === '/api/v1/admin/devices' && request.method === 'GET')
        return json(await listDevices(db, true));
      if (path === '/api/v1/admin/research-queue' && request.method === 'GET')
        return json(await researchQueue(db, url.searchParams), 200, {
          'Content-Disposition': 'attachment; filename="driverless-research-queue.json"'
        });
      const evidencePath = path.match(/^\/api\/v1\/admin\/devices\/([a-f0-9]{64})\/evidence$/);
      if (evidencePath && request.method === 'POST') {
        const evidence = parseBody(request, bodyBytes, featureEvidenceSchema);
        const result = await recordFeatureEvidence(db, evidencePath[1], evidence);
        return json(result, result.duplicate ? 200 : 201);
      }
      const detail = path.match(/^\/api\/v1\/admin\/devices\/([a-f0-9]{64})$/);
      if (detail && request.method === 'GET') {
        const {
          rows: [device]
        } = await db.query('SELECT * FROM devices WHERE fingerprint=$1', [detail[1]]);
        if (!device) throw fail('设备记录不存在。', 404);
        const reports = await db.query(
          'SELECT * FROM reports WHERE fingerprint=$1 ORDER BY created_at DESC LIMIT 50',
          [detail[1]]
        );
        const audits = await db.query(
          'SELECT * FROM review_events WHERE fingerprint=$1 ORDER BY created_at DESC LIMIT 30',
          [detail[1]]
        );
        const evidence = await db.query(
          'SELECT * FROM feature_evidence WHERE fingerprint=$1 ORDER BY created_at DESC LIMIT 100',
          [detail[1]]
        );
        return json({ device, reports: reports.rows, history: audits.rows, featureEvidence: evidence.rows });
      }
      if (detail && request.method === 'PATCH') {
        const review = parseBody(request, bodyBytes, reviewSchema);
        /** @type {import('pg').QueryResult<{version: number, status: string}>} */
        const {
          rows: [old]
        } = await db.query('SELECT version,status FROM devices WHERE fingerprint=$1', [detail[1]]);
        if (!old) throw fail('设备记录不存在。', 404);
        if (old.version !== review.version) throw fail('记录已被其他操作更新，请刷新后重试。', 409);
        const eventId = uuid();
        const now = new Date().toISOString();
        const updated = await db.transaction(async client => {
          const { rowCount } = await client.query(
            'UPDATE devices SET display_name=$1, status=$2, protocol=$3, tested_firmware=$4, tested_connection=$5, evidence=$6, version=version+1 WHERE fingerprint=$7 AND version=$8',
            [
              review.displayName,
              review.status,
              review.protocol,
              review.testedFirmware,
              review.testedConnection,
              review.evidence,
              detail[1],
              review.version
            ]
          );
          if (rowCount)
            await client.query(
              'INSERT INTO review_events (id,fingerprint,from_status,to_status,evidence,created_at) VALUES ($1,$2,$3,$4,$5,$6)',
              [eventId, detail[1], old.status, review.status, review.evidence, now]
            );
          // INSERT/UPDATE command tags have a numeric row count (pg also models DDL null).
          return /** @type {number} */ (rowCount) > 0;
        });
        if (!updated) throw fail('记录已更新，请刷新后重试。', 409);
        return json({ ok: true, version: review.version + 1 });
      }
      if (path === '/api/v1/admin/export' && request.method === 'GET') {
        const { rows: devices } = await db.query('SELECT * FROM devices ORDER BY first_seen DESC LIMIT 1000');
        return json({ schemaVersion: 1, exportedAt: new Date().toISOString(), devices, limit: 1000 }, 200, {
          'Content-Disposition': 'attachment; filename="mouselab-devices.json"'
        });
      }
    }
    return json({ error: '接口不存在。' }, 404);
  } catch (cause) {
    const error = /** @type {Error & {status?: number}} */ (cause);
    if (!error.status) console.error('Driverless API failure', error.name, error.message);
    return json(
      { error: error.status ? error.message : '服务暂时不可用，已保留你的输入，请稍后重试。' },
      error.status || 503
    );
  }
}
