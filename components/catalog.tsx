"use client";

import { useState, useEffect, useCallback, useRef, type FormEvent } from 'react';
import { Search, RefreshCw, Database, Fingerprint, ClipboardList, CheckCircle2, Download, LockKeyhole, LoaderCircle, ChevronRight, AlertCircle, LogOut, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Select, SelectTrigger, SelectContent, SelectItem, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogTitle, DialogHeader, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from '@/components/ui/table';
import { api, downloadJson } from '@/lib/hid';
import { STATUSES, CONNECTIONS, hex } from '@/shared/device-schema.mjs';
import './catalog-guide.css';

type Status = keyof typeof STATUSES;
export interface DeviceRecord {fingerprint:string;vendor_id:number;product_id:number;display_name:string;status:Status;reports_count:number;first_seen:string;last_seen:string;protocol:string;tested_firmware:string;tested_connection:keyof typeof CONNECTIONS;evidence?:string;descriptor_json?:string;version:number}
interface CatalogData {devices:DeviceRecord[];stats:{devices:number;reports:number;pending:number;validated:number};limit:number}
interface Report {id:string;product_name:string;model:string;connection:keyof typeof CONNECTIONS;firmware:string;notes:string;created_at:string}
interface Audit {id:string;from_status:Status;to_status:Status;evidence:string;created_at:string}
const date = (value:string) => new Date(value).toLocaleDateString('zh-CN', {year:'numeric',month:'2-digit',day:'2-digit'});
const statistics = [
  {key:'devices', label:'设备结构', icon:Fingerprint, note:'按 USB 标识与 HID 结构归并'},
  {key:'reports', label:'有效上报', icon:ClipboardList, note:'上报次数，非独立用户数'},
  {key:'pending', label:'待分析', icon:Database, note:'等待协议资料与测试'},
  {key:'validated', label:'验证完成', icon:CheckCircle2, note:'人工验证记录'},
] as const;

function descriptorText(value?:string) {
  if (!value) return '暂无描述结构';
  try { return JSON.stringify(JSON.parse(value), null, 2); }
  catch { return value; }
}

export function Catalog({admin=false, revision=0}:{admin?:boolean;revision?:number}) {
  const [data,setData] = useState<CatalogData|null>(null);
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState('');
  const [search,setSearch] = useState('');
  const [filter,setFilter] = useState('all');
  const [token,setToken] = useState('');
  const [draftToken,setDraftToken] = useState('');
  const [authBusy,setAuthBusy] = useState(false);
  const [exportBusy,setExportBusy] = useState(false);
  const [selected,setSelected] = useState<DeviceRecord|null>(null);
  const [reports,setReports] = useState<Report[]>([]);
  const [history,setHistory] = useState<Audit[]>([]);
  const [detailBusy,setDetailBusy] = useState(false);
  const [detailLoaded,setDetailLoaded] = useState(false);
  const detailRequest = useRef(0);
  const [saveBusy,setSaveBusy] = useState(false);
  const [detailError,setDetailError] = useState('');
  const [notice,setNotice] = useState('');
  const [edit,setEdit] = useState({status:'new',displayName:'',protocol:'',testedFirmware:'',testedConnection:'unknown',evidence:''});

  const readCatalog = useCallback(() => api<CatalogData>(admin?'/admin/devices':'/devices', {headers:token?{Authorization:`Bearer ${token}`}:{}}), [admin,token]);

  const refresh = useCallback(async () => {
    if (admin && !token) { setLoading(false); return; }
    setLoading(true);
    setError('');
    try {
      setData(await readCatalog());
    } catch (e) { setError((e as Error).message); }
    finally { setLoading(false); }
  }, [admin,token,readCatalog]);
  useEffect(() => {
    if (admin && !token) return;
    let active = true;
    readCatalog().then(result => {
      if (active) { setData(result); setError(''); }
    }).catch((cause:Error) => {
      if (active) setError(cause.message);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [admin,token,readCatalog,revision]);

  async function login(event:FormEvent) {
    event.preventDefault();
    setAuthBusy(true);
    setError('');
    try {
      const result = await api<CatalogData>('/admin/devices', {headers:{Authorization:`Bearer ${draftToken}`}});
      setData(result);
      setToken(draftToken);
      setDraftToken('');
    } catch (e) { setError((e as Error).message); }
    finally { setAuthBusy(false); }
  }

  function closeDetail() {
    detailRequest.current += 1;
    setSelected(null);
    setDetailBusy(false);
  }

  async function open(device:DeviceRecord) {
    const request = ++detailRequest.current;
    setSelected(device);
    setDetailError('');
    setReports([]);
    setHistory([]);
    setDetailLoaded(!admin);
    setEdit({status:device.status,displayName:device.display_name,protocol:device.protocol,testedFirmware:device.tested_firmware,testedConnection:device.tested_connection,evidence:device.evidence||''});
    if (!admin) return;
    setDetailBusy(true);
    try {
      const detail = await api<{device:DeviceRecord;reports:Report[];history:Audit[]}>(`/admin/devices/${device.fingerprint}`, {headers:{Authorization:`Bearer ${token}`}});
      if (request !== detailRequest.current) return;
      setSelected(detail.device);
      setReports(detail.reports);
      setHistory(detail.history);
      setEdit({status:detail.device.status,displayName:detail.device.display_name,protocol:detail.device.protocol,testedFirmware:detail.device.tested_firmware,testedConnection:detail.device.tested_connection,evidence:detail.device.evidence||''});
      setDetailLoaded(true);
    } catch (e) { if (request === detailRequest.current) setDetailError((e as Error).message); }
    finally { if (request === detailRequest.current) setDetailBusy(false); }
  }

  async function save() {
    if (!selected || !detailLoaded) return;
    setSaveBusy(true);
    setDetailError('');
    try {
      await api(`/admin/devices/${selected.fingerprint}`, {method:'PATCH',headers:{Authorization:`Bearer ${token}`},body:JSON.stringify({...edit,version:selected.version})});
      setSelected(null);
      setNotice('审核已保存。');
      await refresh();
    } catch (e) { setDetailError((e as Error).message); }
    finally { setSaveBusy(false); }
  }

  async function exportRecords() {
    setExportBusy(true);
    try {
      const body = await api('/admin/export', {headers:{Authorization:`Bearer ${token}`}});
      downloadJson(body, 'mouselab-devices.json');
      setNotice('已导出设备记录，最多 1,000 条，不含原始上报。');
    } catch (e) { setError((e as Error).message); }
    finally { setExportBusy(false); }
  }

  const hasFilter = !!search.trim() || filter !== 'all';
  const filtered = (data?.devices||[]).filter(device =>
    (filter==='all' || device.status===filter) &&
    `${device.display_name} ${hex(device.vendor_id)}:${hex(device.product_id)} ${device.protocol} ${device.fingerprint}`.toLowerCase().includes(search.toLowerCase().trim())
  );

  if (admin && !token) return (
    <section className="admin-gate panel" aria-labelledby="admin-gate-title">
      <span className="gate-icon"><LockKeyhole size={22} aria-hidden="true"/></span>
      <h2 id="admin-gate-title">支持后台</h2>
      <p>查看上报、记录协议与审核设备。</p>
      <form onSubmit={login} aria-busy={authBusy}>
        <Label htmlFor="admin-token">管理员密钥</Label>
        <Input type="password" id="admin-token" autoComplete="current-password" placeholder="输入管理员密钥" value={draftToken} onChange={event=>setDraftToken(event.target.value)} required minLength={32} aria-describedby="admin-token-hint"/>
        {error && <p className="form-error" role="alert">{error}</p>}
        <Button type="submit" disabled={authBusy || draftToken.length<32}>{authBusy && <LoaderCircle className="animate-spin" aria-hidden="true"/>}{authBusy?'正在验证…':'进入后台'}</Button>
      </form>
      <p className="admin-session-note" id="admin-token-hint"><LockKeyhole size={14} aria-hidden="true"/>密钥仅保留在本页，刷新后需重新登录。</p>
    </section>
  );

  return (
    <section className="catalog" aria-label={admin?'设备支持队列':'社区设备库'}>
      <div className="stats-grid" aria-label="设备统计" aria-busy={loading}>
        {statistics.map(({key,label,icon:Icon,note}) => (
          <div className="stat-card" key={key}>
            <span>{label}<Icon size={17} aria-hidden="true"/></span>
            <strong aria-label={data?`${label} ${data.stats[key]}`:`${label}暂不可用`}>{data?data.stats[key].toLocaleString('zh-CN'):'—'}</strong>
            <p>{note}</p>
          </div>
        ))}
      </div>
      <div className="table-panel">
        <div className="table-heading">
          <div><h2>{admin?'设备支持队列':'社区设备库'}</h2><p>{admin?'查看用户上报，维护适配进度。':'查看已上报的鼠标与适配进度。'}</p></div>
          <div className="toolbar-actions">
            <Button variant="outline" size="sm" onClick={refresh} disabled={loading} aria-label="刷新设备库"><RefreshCw className={loading?'animate-spin':''} aria-hidden="true"/>刷新</Button>
            {admin && <>
              <Button variant="outline" size="sm" onClick={exportRecords} disabled={exportBusy} aria-label="导出设备记录">{exportBusy?<LoaderCircle className="animate-spin" aria-hidden="true"/>:<Download aria-hidden="true"/>}导出</Button>
              <Button variant="ghost" size="sm" aria-label="退出支持后台" onClick={()=>{setToken('');setData(null);setSelected(null);setReports([]);setHistory([]);setNotice('');setError('');}}><LogOut aria-hidden="true"/>退出</Button>
            </>}
          </div>
        </div>
        <div className="table-toolbar">
          <div className="search-input"><Search size={17} aria-hidden="true"/><Input aria-label="搜索型号、USB 标识或协议" placeholder="搜索型号、VID:PID 或协议" value={search} onChange={event=>setSearch(event.target.value)}/>{search && <button className="search-clear" type="button" aria-label="清除搜索" onClick={()=>setSearch('')}><X size={14}/></button>}</div>
          <Select value={filter} onValueChange={setFilter}><SelectTrigger className="filter-select" aria-label="按适配阶段筛选"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="all">全部阶段</SelectItem>{Object.entries(STATUSES).map(([key,label])=><SelectItem key={key} value={key}>{label}</SelectItem>)}</SelectContent></Select>
        </div>
        {error && data && <div className="inline-error" role="alert"><AlertCircle size={17} aria-hidden="true"/><span>{error} · 当前显示上次加载的数据</span><button type="button" onClick={refresh}>重试</button></div>}
        {notice && <p className="success-notice" role="status"><CheckCircle2 size={16} aria-hidden="true"/>{notice}<button type="button" aria-label="关闭通知" onClick={()=>setNotice('')}><X size={14}/></button></p>}
        <Table aria-label={admin?'设备审核列表':'已上报设备列表'} aria-busy={loading}>
          <TableHeader><TableRow><TableHead scope="col">设备</TableHead><TableHead scope="col">适配阶段</TableHead><TableHead scope="col">上报次数</TableHead><TableHead scope="col">最近发现</TableHead><TableHead scope="col" className="text-right">操作</TableHead></TableRow></TableHeader>
          <TableBody>{filtered.map(device => (
            <TableRow key={device.fingerprint}>
              <TableCell><div className="device-cell"><span className="device-avatar"><Fingerprint size={18} aria-hidden="true"/></span><div><strong>{device.display_name}</strong><code>{hex(device.vendor_id)}:{hex(device.product_id)} <span>· {device.fingerprint.slice(0,8)}</span></code></div></div></TableCell>
              <TableCell><span className={`status-badge status-${device.status}`}><span aria-hidden="true"/>{STATUSES[device.status]}</span></TableCell>
              <TableCell className="mono">{device.reports_count.toLocaleString('zh-CN')}</TableCell>
              <TableCell className="muted">{date(device.last_seen)}</TableCell>
              <TableCell className="text-right"><Button size="sm" variant="ghost" onClick={()=>open(device)} aria-label={`${admin?'审核':'查看'} ${device.display_name}`}>{admin?'审核':'详情'}<ChevronRight aria-hidden="true"/></Button></TableCell>
            </TableRow>
          ))}</TableBody>
        </Table>
        {loading && !data ? (
          <div className="empty-state" role="status"><LoaderCircle className="animate-spin" size={24} aria-hidden="true"/><h3>正在加载设备库</h3><p>请稍候。</p></div>
        ) : error && !data ? (
          <div className="empty-state error-state" role="alert"><span className="empty-icon"><AlertCircle size={24} aria-hidden="true"/></span><h3>设备库暂时无法加载</h3><p>{error}</p><Button variant="outline" onClick={refresh}><RefreshCw aria-hidden="true"/>重新加载</Button></div>
        ) : !error && data && !filtered.length ? (
          <div className="empty-state" role="status"><span className="empty-icon">{hasFilter?<Search size={24} aria-hidden="true"/>:<Database size={24} aria-hidden="true"/>}</span><h3>{hasFilter?'没有匹配的设备':'还没有设备上报'}</h3><p>{hasFilter?'试试其他型号、USB 标识或适配阶段。':'在「我的设备」中连接鼠标，确认资料后即可提交。'}</p>{hasFilter && <Button variant="outline" onClick={()=>{setSearch('');setFilter('all');}}>清除筛选</Button>}</div>
        ) : null}
        <div className="table-foot"><span>{data?`显示 ${filtered.length} 条 · 最多读取最近 ${data.limit} 条`:'尚未加载数据'}</span><span>上报资料需经实机验证</span></div>
      </div>

      <Dialog open={!!selected} onOpenChange={value=>{if(!value && !saveBusy)closeDetail();}}>
        <DialogContent className="catalog catalog-review review-dialog" showCloseButton={false}>
          <DialogHeader><DialogTitle>{selected?.display_name}</DialogTitle><DialogDescription>指纹 {selected?.fingerprint.slice(0,24)}<br/>首次发现 {selected?date(selected.first_seen):''}</DialogDescription></DialogHeader>
          {detailBusy ? <p className="loading-copy" role="status"><LoaderCircle className="animate-spin" aria-hidden="true"/>正在加载上报详情…</p> : detailLoaded && <>
            {admin ? <>
              <div className="form-grid">
                <div className="field"><Label htmlFor="display-name">公开名称</Label><Input id="display-name" value={edit.displayName} maxLength={120} onChange={event=>setEdit({...edit,displayName:event.target.value})}/></div>
                <div className="field"><Label htmlFor="review-status">审核阶段</Label><Select value={edit.status} onValueChange={value=>setEdit({...edit,status:value})}><SelectTrigger id="review-status" aria-label="审核阶段"><SelectValue/></SelectTrigger><SelectContent>{Object.entries(STATUSES).map(([key,label])=><SelectItem key={key} value={key}>{label}</SelectItem>)}</SelectContent></Select></div>
                <div className="field"><Label htmlFor="protocol">协议 / 适配器</Label><Input id="protocol" maxLength={120} value={edit.protocol} onChange={event=>setEdit({...edit,protocol:event.target.value})} placeholder="尚未明确可留空"/></div>
                <div className="field"><Label htmlFor="tested-firmware">实测固件版本</Label><Input id="tested-firmware" maxLength={100} value={edit.testedFirmware} onChange={event=>setEdit({...edit,testedFirmware:event.target.value})}/></div>
                <div className="field"><Label htmlFor="tested-connection">实测连接方式</Label><Select value={edit.testedConnection} onValueChange={value=>setEdit({...edit,testedConnection:value})}><SelectTrigger id="tested-connection" aria-label="实测连接方式"><SelectValue/></SelectTrigger><SelectContent>{Object.entries(CONNECTIONS).map(([key,label])=><SelectItem key={key} value={key}>{label}</SelectItem>)}</SelectContent></Select></div>
              </div>
              <div className="field"><Label htmlFor="evidence">测试证据与分析记录</Label><Textarea id="evidence" rows={4} maxLength={3000} value={edit.evidence} onChange={event=>setEdit({...edit,evidence:event.target.value})} placeholder="记录复现步骤、测试结果与已知限制。" aria-describedby="evidence-hint"/><p className="field-hint" id="evidence-hint">标记验证完成需填写协议、实测固件、连接方式，以及至少 30 字的证据。请勿填写个人信息或密钥。</p></div>
              <details className="payload-details"><summary>最近上报 · {reports.length}</summary><div className="report-list">{reports.length?reports.map(report=><article key={report.id}><strong>{report.model||report.product_name||'未填写型号'}</strong><span>{CONNECTIONS[report.connection]} · 固件 {report.firmware||'未知'} · {date(report.created_at)}</span>{report.notes&&<p>{report.notes}</p>}<code>{report.id}</code></article>):<p>暂无上报记录</p>}</div></details>
              <details className="payload-details"><summary>HID 描述结构</summary><pre>{descriptorText(selected?.descriptor_json)}</pre></details>
              <details className="payload-details"><summary>审核历史 · {history.length}</summary><div className="report-list">{history.length?history.map(item=><article key={item.id}><strong>{STATUSES[item.from_status]} → {STATUSES[item.to_status]}</strong><span>{date(item.created_at)}</span><p>{item.evidence}</p></article>):<p>暂无审核记录</p>}</div></details>
            </> : <>
              <div className="support-steps" aria-label="适配阶段">{Object.entries(STATUSES).map(([key,label],index)=><div key={key} className={selected?.status===key?'active':''} aria-current={selected?.status===key?'step':undefined}><span>{index+1}</span><strong>{label}</strong></div>)}</div>
              <dl className="detail-facts"><div><dt>USB 标识</dt><dd>{selected?`${hex(selected.vendor_id)}:${hex(selected.product_id)}`:''}</dd></div><div><dt>关联上报</dt><dd>{selected?.reports_count} 次</dd></div><div><dt>协议线索</dt><dd>{selected?.protocol||'尚待分析'}</dd></div><div><dt>实测固件</dt><dd>{selected?.tested_firmware||'尚未实测'}</dd></div><div><dt>实测连接</dt><dd>{selected?CONNECTIONS[selected.tested_connection]:''}</dd></div><div><dt>硬件设置</dt><dd>尚未开放</dd></div></dl>
            </>}
            <div className="privacy-notice"><LockKeyhole size={16} aria-hidden="true"/><span>验证记录不代表已开放硬件控制。当前版本仅收集设备资料。</span></div>
          </>}
          {detailError && <p className="form-error" role="alert">{detailError}</p>}
          <DialogFooter><Button variant="outline" onClick={closeDetail} disabled={saveBusy}>关闭</Button>{admin && !detailLoaded && !detailBusy && selected && <Button variant="outline" onClick={()=>open(selected)}>重试</Button>}{admin && <Button onClick={save} disabled={saveBusy||detailBusy||!detailLoaded}>{saveBusy?<LoaderCircle className="animate-spin" aria-hidden="true"/>:<CheckCircle2 aria-hidden="true"/>}保存审核</Button>}</DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
