"use client";
import { useState, useEffect, useCallback, useMemo, useSyncExternalStore } from 'react';
import { Usb, ArrowRight, ShieldCheck, Upload, Download, Fingerprint, Info, LockKeyhole, Unplug, LoaderCircle, CheckCircle2, FlaskConical, FileJson, Mouse, ChevronRight, Check, Copy, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { MousePreview } from '@/components/mouse-preview';
import { getHid, snapshotDevice, api, downloadJson, type HidDevice, type DeviceSnapshot } from '@/lib/hid';
import { DEMO_DEVICE, CONNECTIONS, hex, canonicalDevice, sha256 } from '@/shared/device-schema.mjs';

const subscribeToEnvironment = () => () => {};
const readHidSupport = () => !!getHid() && window.isSecureContext;

export function DevicePanel({ active, onSubmitted, onNavigate }: { active: boolean; onSubmitted: () => void; onNavigate: (tab: 'catalog' | 'guide') => void }) {
  const [snapshot, setSnapshot] = useState<DeviceSnapshot | null>(null);
  const [devices, setDevices] = useState<HidDevice[]>([]);
  const [selected, setSelected] = useState(0);
  const [demo, setDemo] = useState(false);
  const supported = useSyncExternalStore(subscribeToEnvironment, readHidSupport, () => null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [disconnected, setDisconnected] = useState(false);
  const [modal, setModal] = useState(false);
  const [consent, setConsent] = useState(false);
  const [model, setModel] = useState('');
  const [connection, setConnection] = useState('unknown');
  const [firmware, setFirmware] = useState('');
  const [notes, setNotes] = useState('');
  const [submissionId, setSubmissionId] = useState('');
  const [sending, setSending] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [fingerprint, setFingerprint] = useState('');
  const [copied, setCopied] = useState(false);
  const [view, setView] = useState('overview');
  useEffect(() => {
    if (!snapshot) return;
    let current = true; sha256(canonicalDevice(snapshot)).then(value => { if (current) setFingerprint(value); }).catch(() => { if (current) setMessage('设备指纹计算失败，请重新连接。'); });
    return () => { current = false; };
  }, [snapshot]);
  useEffect(() => {
    const hid = getHid(); if (!hid) return;
    const handler = (event: Event) => { if ((event as Event & { device: HidDevice }).device === devices[selected]) { setDisconnected(true); setMessage('设备已断开。资料已保留，重新连接后即可上报。'); } };
    hid.addEventListener('disconnect', handler); return () => hid.removeEventListener('disconnect', handler);
  }, [devices, selected]);
  useEffect(() => { if (!copied) return; const timer = setTimeout(() => setCopied(false), 1800); return () => clearTimeout(timer); }, [copied]);
  const choose = useCallback((list: HidDevice[], index: number) => {
    const info = snapshotDevice(list[index]);
    const sameDevice = !demo && list[index] === devices[selected];
    setFingerprint(''); setDevices(list); setSelected(index); setSnapshot(info); setDemo(false); setDisconnected(false); setMessage(''); setView('overview'); setCopied(false);
    if (!sameDevice) { setSubmitted(false); setConsent(false); setSubmissionId(crypto.randomUUID()); setModel(''); setFirmware(''); setNotes(''); setConnection('unknown'); }
  }, [demo, devices, selected]);
  async function connect(restore = false) {
    const hid = getHid(); if (!hid || !window.isSecureContext) { setMessage('请在桌面 Chrome 或 Edge 中打开页面，再连接 USB 接收器或数据线。'); return; }
    setBusy(true); setMessage('');
    try {
      const list = restore ? await hid.getDevices() : await hid.requestDevice({ filters: [] });
      if (!list.length) { setMessage(restore ? '没有已授权的设备。点击「连接鼠标」选择设备。' : '未选择设备。可以重新连接，或查看使用指南。'); return; }
      choose(list, 0);
    } catch (error) { setMessage(error instanceof Error && error.name === 'NotFoundError' ? '已取消选择，设备信息没有改变。' : '连接未完成，请检查设备连接后重试。'); }
    finally { setBusy(false); }
  }
  function explore() { setFingerprint(''); setSnapshot(DEMO_DEVICE as DeviceSnapshot); setDevices([]); setDemo(true); setDisconnected(false); setMessage(''); setSubmitted(false); setConsent(false); setSubmissionId('demo-local-preview'); setModel(''); setConnection('unknown'); setFirmware(''); setNotes(''); setView('overview'); setCopied(false); }
  function clear() { setFingerprint(''); setSnapshot(null); setDevices([]); setDemo(false); setDisconnected(false); setSubmitted(false); setMessage(''); setView('overview'); setCopied(false); }
  const context = useMemo(() => ({ model, connection, firmware, notes }), [model, connection, firmware, notes]);
  const payload = useMemo(() => ({ schemaVersion: 1, consentVersion: 'device-report-v1', consent, submissionId, device: snapshot, context }), [snapshot, context, submissionId, consent]);
  async function submit() {
    if (!consent || demo || !snapshot || disconnected || submitted) return;
    setSending(true); setSubmitError('');
    try { const result = await api<{ ok: boolean; fingerprint: string }>('/reports', { method: 'POST', body: JSON.stringify(payload) }); if (result.ok) { setSubmitted(true); setModal(false); setMessage('资料已收到。后续适配进度可以在设备库中查看。'); onSubmitted(); } }
    catch (error) { setSubmitError(error instanceof Error ? error.message : '提交失败，请重试。'); }
    finally { setSending(false); }
  }
  const reportCount = snapshot?.collections.reduce((total, collection) => total + collection.input.length + collection.output.length + collection.feature.length, 0) || 0;
  const stateLabel = demo ? '演示设备' : disconnected ? '已断开' : snapshot ? '已连接' : '未连接';

  return <div className="device-workspace">
    <div className={`device-grid ${snapshot ? "" : "is-empty"}`}>
      <section className={`device-stage ${snapshot ? 'has-device' : ''}`}>
        <div className="stage-top"><span className={`connection-status ${snapshot && !demo && !disconnected ? 'connected' : ''}`}><span/>{stateLabel}</span>{demo ? <button className="subtle-button" onClick={clear}>退出演示</button> : null}</div>
        <div className="stage-content">
          <div className="connect-copy"><h2>{snapshot ? snapshot.productName || '未命名设备' : '连接你的鼠标'}</h2><p>{snapshot ? demo ? '演示资料，不会提交。' : '当前型号尚未适配，可提交设备资料。' : '连接 USB 接收器或数据线。'}</p>
            {!snapshot ? <><Button className="connect-button" onClick={() => connect()} disabled={busy}>{busy ? <LoaderCircle className="animate-spin"/> : <Usb/>}{busy ? '正在连接' : '连接鼠标'}<ArrowRight/></Button><button className="demo-button" onClick={explore}>先体验一下<ArrowRight size={14}/></button></> : <><Button className="connect-button" onClick={() => { setSubmitError(''); setModal(true); }} disabled={disconnected || submitted}>{submitted ? <CheckCircle2/> : <Upload/>}{submitted ? '已加入支持队列' : demo ? '预览上报' : '贡献设备资料'}{!submitted && <ArrowRight/>}</Button><button className="demo-button" onClick={() => connect()} disabled={busy}>{busy ? <LoaderCircle size={14} className="animate-spin"/> : <Usb size={14}/>}连接其他设备</button></>}
          </div>
          <div className="device-artwork"><MousePreview/></div>
        </div>
        <div className="stage-footer"><button onClick={() => onNavigate('guide')}>连接帮助</button><button onClick={() => connect(true)} disabled={busy}><RotateCcw size={13}/>恢复已授权设备</button></div>
      </section>
      {snapshot && <aside className="device-info panel"><div className="section-title"><h2>设备档案</h2><Fingerprint size={19}/></div><dl className="device-facts"><div><dt>设备名称</dt><dd>{snapshot?.productName || '等待连接'}</dd></div><div><dt>厂商 ID</dt><dd className="mono">{snapshot ? `0x${hex(snapshot.vendorId)}` : '—'}</dd></div><div><dt>产品 ID</dt><dd className="mono">{snapshot ? `0x${hex(snapshot.productId)}` : '—'}</dd></div><div><dt>HID 集合</dt><dd className="mono">{snapshot ? snapshot.collections.length : '—'}</dd></div><div><dt>报告定义</dt><dd className="mono">{snapshot ? reportCount : '—'}</dd></div><div><dt>适配状态</dt><dd>{submitted ? '资料已提交' : snapshot ? '尚未验证' : '等待识别'}</dd></div></dl>
        {devices.length > 1 && <div className="field interface-field"><Label htmlFor="hid-interface">当前 HID 接口</Label><Select value={String(selected)} onValueChange={value => { try { choose(devices, Number(value)); } catch (error) { setMessage((error as Error).message); } }}><SelectTrigger id="hid-interface"><SelectValue/></SelectTrigger><SelectContent>{devices.map((device, index) => <SelectItem value={String(index)} key={index}>接口 {index + 1} · {hex(device.productId)}</SelectItem>)}</SelectContent></Select></div>}
        <div className="info-footer">{snapshot ? <><Button variant="outline" className="full-width" onClick={() => downloadJson({ schemaVersion: 1, device: snapshot, context, demo }, 'mouselab-device.json')}><Download/>导出本地档案</Button><button className="clear-device" onClick={clear}><Unplug size={13}/>{demo ? '退出演示' : '清除本页设备'}</button></> : <><span className="info-placeholder-icon"><Usb size={16}/></span><p>连接后，设备信息会显示在这里。</p></>}</div>
      </aside>}
    </div>
    {message && <div className={`device-notice ${submitted ? 'success' : ''}`} role="status">{submitted ? <CheckCircle2 size={17}/> : <Info size={17}/>}<span>{message}</span>{submitted ? <button onClick={() => onNavigate('catalog')}>查看设备库<ArrowRight size={14}/></button> : <button onClick={() => onNavigate('guide')}>查看指南<ChevronRight size={14}/></button>}</div>}
    {supported === false && !snapshot && <div className="device-notice" role="status"><Info size={17}/><span>当前浏览器无法连接设备。请使用桌面 Chrome / Edge，或先体验演示。</span><button onClick={() => onNavigate('guide')}>连接帮助<ChevronRight size={14}/></button></div>}
    {snapshot ? <section className="inspector panel"><Tabs value={view} onValueChange={setView}><TabsList variant="line"><TabsTrigger value="overview">设备概览</TabsTrigger><TabsTrigger value="descriptor">HID 结构</TabsTrigger><TabsTrigger value="settings">设备设置</TabsTrigger></TabsList><TabsContent value="overview"><div className="device-overview"><div><span className="overview-icon"><Fingerprint size={22}/></span><div><h3>设备结构指纹</h3><p>相同结构归入同一份设备档案，不用于识别个人设备。</p><div className="fingerprint-value"><code>{fingerprint || '正在计算…'}</code><button aria-label={copied ? '指纹已复制' : '复制设备指纹'} disabled={!fingerprint} onClick={async () => { try { await navigator.clipboard.writeText(fingerprint); setCopied(true); } catch { setMessage('复制失败，可以使用「导出本地档案」保存资料。'); } }}>{copied ? <Check size={14}/> : <Copy size={14}/>}</button></div></div></div><div className="overview-status"><span>当前能力</span><strong>只读识别</strong><small>尚未开放配置写入</small></div></div></TabsContent><TabsContent value="descriptor"><div className="inspector-heading"><p>以下是设备报告格式，不含按键内容或移动数据。</p><span>{snapshot.collections.length} 个集合</span></div><div className="descriptor-grid">{snapshot.collections.map(collection => <div className="collection" key={collection.path}><div><strong>Collection {collection.path}</strong><code>0x{hex(collection.usagePage)} / 0x{hex(collection.usage)}</code></div>{(['input', 'output', 'feature'] as const).map(kind => <p key={kind}><span>{kind}</span><code>{collection[kind].length ? collection[kind].map(report => `#${report.id} · ${report.items.reduce((total, item) => total + item.size * item.count, 0)} bits`).join(', ') : '—'}</code></p>)}</div>)}</div></TabsContent><TabsContent value="settings"><div className="locked-state"><LockKeyhole size={25}/><div><h3>设备设置尚未开放</h3><p>DPI、回报率和按键映射需要经过实机验证的适配器。当前版本不会向设备发送配置指令。</p><button onClick={() => onNavigate('guide')}>了解适配流程<ArrowRight size={14}/></button></div></div></TabsContent></Tabs></section> : null}
    <Dialog open={modal && active} onOpenChange={open => { if (!sending) setModal(open); }}><DialogContent className="report-dialog"><DialogHeader><span className="dialog-icon"><Upload size={22}/></span><DialogTitle>{demo ? '预览设备上报' : '贡献设备资料'}</DialogTitle><DialogDescription>{demo ? '这是演示流程，虚构资料不会提交到数据库。' : '核对设备信息后提交，帮助我们研究这款鼠标。'}</DialogDescription></DialogHeader><div className="report-device"><Mouse size={22}/><div><strong>{snapshot?.productName}</strong><code>{snapshot ? `${hex(snapshot.vendorId)}:${hex(snapshot.productId)}` : ''}</code></div><span>{demo ? '演示' : '只读资料'}</span></div><div className="form-grid"><div className="field"><Label htmlFor="model">鼠标型号 <span>选填</span></Label><Input id="model" placeholder="填写鼠标的实际型号" maxLength={100} value={model} onChange={event => setModel(event.target.value)}/></div><div className="field"><Label htmlFor="connection">连接方式</Label><Select value={connection} onValueChange={setConnection}><SelectTrigger id="connection"><SelectValue/></SelectTrigger><SelectContent>{Object.entries(CONNECTIONS).map(([key, label]) => <SelectItem key={key} value={key}>{label}</SelectItem>)}</SelectContent></Select></div><div className="field"><Label htmlFor="firmware">固件版本 <span>选填</span></Label><Input id="firmware" placeholder="不知道可以留空" maxLength={50} value={firmware} onChange={event => setFirmware(event.target.value)}/></div><div className="field"><Label htmlFor="notes">补充信息 <span>选填</span></Label><Input id="notes" placeholder="请勿填写个人信息" maxLength={500} value={notes} onChange={event => setNotes(event.target.value)}/></div></div><details className="payload-details"><summary><FileJson size={15}/>查看完整上报内容<ChevronRight size={14}/></summary><pre>{JSON.stringify(payload, null, 2)}</pre></details><div className="privacy-notice"><ShieldCheck size={16}/><span>包含 USB 标识、设备名、报告格式及你填写的信息。公开列表默认显示 USB 编号。</span></div><div className="consent-row"><Checkbox id="consent" checked={consent} onCheckedChange={value => setConsent(value === true)}/><Label htmlFor="consent">我已核对以上内容，同意用于鼠标兼容性研究。</Label></div>{submitError && <p className="form-error" role="alert">{submitError}</p>}{disconnected && <p className="form-error" role="alert">设备已断开，请关闭弹窗并重新连接。</p>}<DialogFooter><Button variant="outline" onClick={() => setModal(false)} disabled={sending}>{demo ? '结束预览' : '取消'}</Button><Button onClick={submit} disabled={!consent || sending || demo || disconnected || submitted}>{sending ? <LoaderCircle className="animate-spin"/> : demo ? <FlaskConical/> : <Upload/>}{sending ? '正在提交' : demo ? '演示模式 · 不会上报' : '确认上报'}</Button></DialogFooter></DialogContent></Dialog>
  </div>;
}
