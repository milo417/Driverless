import { submissionSchema, reviewSchema, canonicalDevice, sha256, hex } from '../shared/device-schema.mjs';
import { listCompatibility } from './compatibility.mjs';

const json = (data,status=200,headers={}) => new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers}});
const fail = (message,status=400) => Object.assign(new Error(message),{status});
const uuid = () => crypto.randomUUID();
const PUBLIC_COLUMNS = 'fingerprint, vendor_id, product_id, display_name, status, reports_count, first_seen, last_seen, protocol, tested_firmware, tested_connection, version';

async function parseBody(request,schema) {
  if(!request.headers.get('content-type')?.includes('application/json')) throw fail('请发送 JSON 数据。',415);
  if(Number(request.headers.get('content-length')||0)>65536) throw fail('上报内容超过 64 KB。',413);
  const reader=request.body?.getReader();
  if(!reader) throw fail('缺少请求内容。');
  let size=0; const parts=[];
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>65536){await reader.cancel();throw fail('上报内容超过 64 KB。',413);}parts.push(value);}
  const bytes=new Uint8Array(size);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.length;}
  let data;try{data=JSON.parse(new TextDecoder().decode(bytes));}catch{throw fail('JSON 格式无效。');}
  const parsed=schema.safeParse(data);
  if(!parsed.success) throw fail('数据校验失败：'+parsed.error.issues.map(x=>x.message).slice(0,3).join('；'));
  return parsed.data;
}
function checkOrigin(request,env) {
  const origin=request.headers.get('origin');
  const allowed=env.PUBLIC_ORIGIN || new URL(request.url).origin;
  if(!origin || origin!==allowed) throw fail('请求来源未获允许。',403);
  if(request.headers.get('sec-fetch-site')==='cross-site') throw fail('拒绝跨站请求。',403);
}
async function isAdmin(request,env) {
  if(!env.ADMIN_TOKEN || env.ADMIN_TOKEN.length<32) throw fail('管理员密钥尚未配置，请设置 ADMIN_TOKEN（至少 32 位）。',503);
  const token=(request.headers.get('authorization')||'').replace(/^Bearer /,'');
  return await sha256(token)===await sha256(env.ADMIN_TOKEN);
}
async function limit(db,request,env,scope,max,seconds) {
  const bucket=Math.floor(Date.now()/1000/seconds);
  const address=request.headers.get('cf-connecting-ip') || request.headers.get('x-mouselab-client-ip') || 'anonymous';
  const key=await sha256(`${env.RATE_LIMIT_SALT || env.ADMIN_TOKEN || 'mouselab-rate'}:${address}:${scope}:${bucket}`);
  const now=Math.floor(Date.now()/1000);
  const result=await db.prepare('INSERT INTO rate_limits (key,count,expires_at) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=rate_limits.count+1 RETURNING count').bind(key,now+seconds*2).first();
  if(result.count>max) throw fail('请求过于频繁，请稍后重试。',429);
  // Only rotating digests are stored, never raw IPs. Expired windows are removed.
  await db.prepare('DELETE FROM rate_limits WHERE expires_at < ?').bind(now).run();
}
async function listDevices(db,admin=false) {
  const rows=await db.prepare(`SELECT ${PUBLIC_COLUMNS}${admin?', descriptor_json, evidence':''} FROM devices ORDER BY last_seen DESC LIMIT 200`).all();
  const stats=await db.prepare("SELECT COUNT(*) AS devices, COALESCE(SUM(reports_count),0) AS reports, COALESCE(SUM(CASE WHEN status='new' THEN 1 ELSE 0 END),0) AS pending, COALESCE(SUM(CASE WHEN status='validated' THEN 1 ELSE 0 END),0) AS validated FROM devices").first();
  return {devices:rows.results,stats,limit:200,hardwareControlAvailable:false};
}
export async function handleApi(request,env) {
  const url=new URL(request.url);const path=url.pathname.replace(/\/$/,'');const db=env.DB;
  try {
    if(!db) throw fail('数据库暂不可用，请稍后重试。',503);
    if(request.method==='OPTIONS') return json({error:'本服务仅接受同源请求。'},403);
    if(!['GET','HEAD'].includes(request.method)) checkOrigin(request,env);
    if(path==='/api/v1/health' && request.method==='GET') {
      await db.prepare('SELECT COUNT(*) AS count FROM devices').first();
      return json({ok:true,version:'0.1.0',storage:env.STORAGE_LABEL || 'cloud-preview',mode:'read-only-hid'});
    }
    if(path==='/api/v1/devices' && request.method==='GET') return json(await listDevices(db));
    if(['/api/v1/compatibility','/api/compatibility'].includes(path) && request.method==='GET') return json(await listCompatibility(db,url.searchParams));
    if(path==='/api/v1/reports' && request.method==='POST') {
      await limit(db,request,env,'reports',20,3600);
      const report=await parseBody(request,submissionSchema);
      if(report.device.vendorId===65535 && report.device.productId===1) throw fail('演示设备不能提交到真实数据库。');
      const fingerprint=await sha256(canonicalDevice(report.device));
      const existing=await db.prepare('SELECT fingerprint FROM reports WHERE id=?').bind(report.submissionId).first();
      if(existing) {
        if(existing.fingerprint!==fingerprint) throw fail('上报编号已用于其他设备。',409);
        return json({ok:true,fingerprint,submissionId:report.submissionId,duplicate:true});
      }
      const now=new Date().toISOString();
      const name=`USB ${hex(report.device.vendorId)}:${hex(report.device.productId)}`;
      await db.batch([
        db.prepare("INSERT INTO devices (fingerprint,vendor_id,product_id,display_name,descriptor_json,status,reports_count,first_seen,last_seen,protocol,tested_firmware,tested_connection,evidence,version) SELECT ?,?,?,?,?,'new',0,?,?,'','','unknown','',0 WHERE NOT EXISTS (SELECT 1 FROM reports WHERE id=? AND fingerprint<>?) ON CONFLICT(fingerprint) DO NOTHING").bind(fingerprint,report.device.vendorId,report.device.productId,name,canonicalDevice(report.device),now,now,report.submissionId,fingerprint),
        db.prepare('INSERT INTO reports (id,fingerprint,product_name,model,connection,firmware,notes,consent_version,created_at) SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM devices WHERE fingerprint=?) ON CONFLICT(id) DO NOTHING').bind(report.submissionId,fingerprint,report.device.productName,report.context.model,report.context.connection,report.context.firmware,report.context.notes,report.consentVersion,now,fingerprint),
        db.prepare('UPDATE devices SET reports_count=(SELECT COUNT(*) FROM reports WHERE fingerprint=?), last_seen=? WHERE fingerprint=?').bind(fingerprint,now,fingerprint),
      ]);
      const saved=await db.prepare('SELECT fingerprint FROM reports WHERE id=?').bind(report.submissionId).first();
      if(saved.fingerprint!==fingerprint) throw fail('上报编号冲突，请重新连接后重试。',409);
      return json({ok:true,fingerprint,submissionId:report.submissionId,duplicate:false},201);
    }
    if(path.startsWith('/api/v1/admin')) {
      await limit(db,request,env,'admin',60,300);
      if(!await isAdmin(request,env)) throw fail('管理员密钥不正确或已失效。',401);
      if(path==='/api/v1/admin/devices' && request.method==='GET') return json(await listDevices(db,true));
      const detail=path.match(/^\/api\/v1\/admin\/devices\/([a-f0-9]{64})$/);
      if(detail && request.method==='GET') {
        const device=await db.prepare('SELECT * FROM devices WHERE fingerprint=?').bind(detail[1]).first();
        if(!device) throw fail('设备记录不存在。',404);
        const reports=await db.prepare('SELECT * FROM reports WHERE fingerprint=? ORDER BY created_at DESC LIMIT 50').bind(detail[1]).all();
        const audits=await db.prepare('SELECT * FROM review_events WHERE fingerprint=? ORDER BY created_at DESC LIMIT 30').bind(detail[1]).all();
        return json({device,reports:reports.results,history:audits.results});
      }
      if(detail && request.method==='PATCH') {
        const review=await parseBody(request,reviewSchema);
        const old=await db.prepare('SELECT version,status FROM devices WHERE fingerprint=?').bind(detail[1]).first();
        if(!old) throw fail('设备记录不存在。',404);
        if(old.version!==review.version) throw fail('记录已被其他操作更新，请刷新后重试。',409);
        const eventId=uuid();const now=new Date().toISOString();
        const results=await db.batch([
          db.prepare('UPDATE devices SET display_name=?, status=?, protocol=?, tested_firmware=?, tested_connection=?, evidence=?, version=version+1 WHERE fingerprint=? AND version=?').bind(review.displayName,review.status,review.protocol,review.testedFirmware,review.testedConnection,review.evidence,detail[1],review.version),
          db.prepare('INSERT INTO review_events (id,fingerprint,from_status,to_status,evidence,created_at) SELECT ?,?,?,?,?,? WHERE changes()=1').bind(eventId,detail[1],old.status,review.status,review.evidence,now),
        ]);
        if(!results[0].meta.changes) throw fail('记录已更新，请刷新后重试。',409);
        return json({ok:true,version:review.version+1});
      }
      if(path==='/api/v1/admin/export' && request.method==='GET') {
        const devices=await db.prepare('SELECT * FROM devices ORDER BY first_seen DESC LIMIT 1000').all();
        return json({schemaVersion:1,exportedAt:new Date().toISOString(),devices:devices.results,limit:1000},200,{'Content-Disposition':'attachment; filename="mouselab-devices.json"'});
      }
    }
    return json({error:'接口不存在。'},404);
  } catch(error) {
    if(!error.status) console.error('Driverless API failure',error.name,error.message);
    return json({error:error.status?error.message:'服务暂时不可用，已保留你的输入，请稍后重试。'},error.status||503);
  }
}
