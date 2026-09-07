"use client";
/* Native images serve the same optimized public assets in both Cloudflare SSR and the local Vite client. */
/* eslint-disable @next/next/no-img-element */
import { useI18n } from "@/lib/i18n";
import { useState, useEffect, useCallback, useMemo, useSyncExternalStore } from 'react';
import { Usb, ArrowRight, ShieldCheck, Upload, Download, Info, Unplug, LoaderCircle, CheckCircle2, FlaskConical, FileJson, Mouse, ChevronRight, Check, Copy, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { MouseControls } from '@/components/mouse-controls';
import { getHid, snapshotDevice, api, downloadJson, type HidDevice, type DeviceSnapshot } from '@/lib/hid';
import { DEMO_DEVICE, CONNECTIONS, hex, canonicalDevice, sha256 } from '@/shared/device-schema.mjs';

const subscribeToEnvironment = () => () => {};
const readHidSupport = () => !!getHid() && window.isSecureContext;

export function DevicePanel({ active, onSubmitted, onNavigate, initialDemo = false }: { initialDemo?: boolean; active: boolean; onSubmitted: () => void; onNavigate: (tab: 'catalog' | 'guide') => void }) {
  const { t, locale } = useI18n();
  const en = locale === 'en';
  const [snapshot, setSnapshot] = useState<DeviceSnapshot | null>(initialDemo ? DEMO_DEVICE as DeviceSnapshot : null);
  const [devices, setDevices] = useState<HidDevice[]>([]);
  const [selected, setSelected] = useState(0);
  const [demo, setDemo] = useState(initialDemo);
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
  const [submissionId, setSubmissionId] = useState(initialDemo ? 'demo-local-preview' : '');
  const [sending, setSending] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [fingerprint, setFingerprint] = useState('');
  const [copied, setCopied] = useState(false);
  const [knownDevices, setKnownDevices] = useState(0);
  useEffect(() => {
    if (!active || !supported) return;
    let current = true;
    getHid()?.getDevices().then(list => { if (current) setKnownDevices(list.length); }).catch(() => {});
    return () => { current = false; };
  }, [active, supported]);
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
    setFingerprint(''); setDevices(list); setSelected(index); setSnapshot(info); setDemo(false); setDisconnected(false); setMessage(''); setCopied(false);
    if (!sameDevice) { setSubmitted(false); setConsent(false); setSubmissionId(crypto.randomUUID()); setModel(''); setFirmware(''); setNotes(''); setConnection('unknown'); }
  }, [demo, devices, selected]);
  async function connect(restore = false) {
    const hid = getHid(); if (!hid || !window.isSecureContext) { setMessage('请在桌面 Chrome 或 Edge 中打开页面，再连接 USB 接收器或数据线。'); return; }
    setBusy(true); setMessage('');
    try {
      const list = restore ? await hid.getDevices() : await hid.requestDevice({ filters: [] });
      if (!list.length) { setMessage(restore ? '没有已授权的设备。点击「连接鼠标」选择设备。' : '未选择设备。可以重新连接，或查看使用指南。'); return; }
      setKnownDevices(list.length); choose(list, 0);
    } catch (error) { setMessage(error instanceof Error && error.name === 'NotFoundError' ? '已取消选择，设备信息没有改变。' : '连接未完成，请检查设备连接后重试。'); }
    finally { setBusy(false); }
  }
  function explore() { setFingerprint(''); setSnapshot(DEMO_DEVICE as DeviceSnapshot); setDevices([]); setDemo(true); setDisconnected(false); setMessage(''); setSubmitted(false); setConsent(false); setSubmissionId('demo-local-preview'); setModel(''); setConnection('unknown'); setFirmware(''); setNotes(''); setCopied(false); }
  function clear() { setFingerprint(''); setSnapshot(null); setDevices([]); setDemo(false); setDisconnected(false); setSubmitted(false); setMessage(''); setCopied(false); }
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

  return <div className={`device-workspace ${snapshot ? 'device-workspace--configured' : 'device-workspace--quiet'}`}>
    {!snapshot ? <section className="device-welcome" aria-labelledby="connect-title">
      <div className="device-welcome__copy">
        <h2 id="connect-title">{t("连接你的鼠标")}</h2>
        <p>{t("接入 USB 接收器或数据线，即可读取设备资料。")}</p>
        <Button className="connect-button" onClick={() => connect()} disabled={busy || supported === false}>{busy ? <LoaderCircle className="animate-spin"/> : <Usb/>}{busy ? t("正在连接") : t("连接鼠标")}<ArrowRight/></Button>
        <button className="device-text-action device-demo" onClick={explore}>{t("体验演示")}<ArrowRight size={13}/></button>
      </div>
      <figure className="device-welcome__image"><img src="/images/devices/logitech-pro-x-superlight-2-se-white.png" alt="Logitech G PRO X SUPERLIGHT 2 SE" width={500} height={432}/><figcaption>{en ? 'Logitech G PRO X SUPERLIGHT 2 SE · Product photograph' : 'Logitech G PRO X SUPERLIGHT 2 SE · 产品图示'}</figcaption></figure>
      <div className="device-welcome__help"><button onClick={() => onNavigate('guide')}>{t("连接遇到问题？")}</button>{knownDevices > 0 && <button onClick={() => connect(true)} disabled={busy}><RotateCcw size={13}/>{t("恢复已授权设备")}</button>}</div>
    </section> : <section className="device-session" aria-labelledby="device-name">
      <div className="device-session__status"><span className={`connection-status ${!demo && !disconnected ? 'connected' : ''}`}><span/>{t(stateLabel)}</span>{demo && <button className="device-text-action" onClick={clear}>{t("退出演示")}</button>}</div>
      <h2 id="device-name">{demo ? en ? "Configuration demo" : "配置演示" : snapshot.productName || t("未命名设备")}</h2>
      {!demo && <p className="device-session__identity">USB <code>{hex(snapshot.vendorId)}:{hex(snapshot.productId)}</code></p>}
      <p className="device-session__description">{demo ? (en ? "Try every setting with a local configuration. Changes stay on this page." : "用一份本地配置体验各项设置，修改只在当前页面生效。") : submitted ? t("资料已提交，可在设备库查看后续适配进度。") : t("设备资料已读取。当前型号尚未适配，暂不能修改设置。")}</p>
      {devices.length > 1 && <div className="field device-interface"><Label htmlFor="hid-interface">{t("设备接口")}</Label><Select value={String(selected)} onValueChange={value => { try { choose(devices, Number(value)); } catch (error) { setMessage((error as Error).message); } }}><SelectTrigger id="hid-interface"><SelectValue/></SelectTrigger><SelectContent>{devices.map((device, index) => <SelectItem value={String(index)} key={index}>{t("接口")}{index + 1} · {hex(device.productId)}</SelectItem>)}</SelectContent></Select></div>}
      <div className="device-session__actions"><Button variant="outline" className="report-button" onClick={() => { setSubmitError(''); setModal(true); }} disabled={disconnected || submitted}>{submitted ? <CheckCircle2/> : <Upload/>}{submitted ? t("资料已提交") : demo ? t("预览上报") : t("贡献设备资料")}{!submitted && <ArrowRight/>}</Button><button className="device-text-action" onClick={() => connect()} disabled={busy || supported === false}>{busy ? t("正在连接") : t("连接其他设备")}</button></div>
      <MouseControls key={`controls-${submissionId}`} demo={demo} connected={!disconnected} deviceName={snapshot.productName}/>
      <details className="device-technical" key={`technical-${submissionId}`}>
        <summary>{t("技术资料")}<ChevronRight size={15}/></summary>
        <div className="device-technical__body">
          <dl className="device-technical__facts"><div><dt>{t("厂商 ID")}</dt><dd><code>0x{hex(snapshot.vendorId)}</code></dd></div><div><dt>{t("产品 ID")}</dt><dd><code>0x{hex(snapshot.productId)}</code></dd></div><div><dt>{t("HID 集合")}</dt><dd>{snapshot.collections.length}</dd></div><div><dt>{t("报告定义")}</dt><dd>{reportCount}</dd></div></dl>
          <div className="device-fingerprint"><h3>{t("结构指纹")}</h3><p>{t("用于归并相同结构，不用于识别个人设备。")}</p><div className="fingerprint-value"><code>{fingerprint || t("正在计算…")}</code><button aria-label={copied ? t("指纹已复制") : t("复制设备指纹")} disabled={!fingerprint} onClick={async () => { try { await navigator.clipboard.writeText(fingerprint); setCopied(true); } catch { setMessage('复制失败，可以使用「导出资料」保存。'); } }}>{copied ? <Check size={14}/> : <Copy size={14}/>}</button></div></div>
          <div className="device-descriptors"><h3>{t("HID 结构")}</h3><p>{t("以下为报告格式，不含按键内容或移动数据。")}</p>{snapshot.collections.map(collection => <div className="device-collection" key={collection.path}><div><strong>Collection {collection.path}</strong><code>0x{hex(collection.usagePage)} / 0x{hex(collection.usage)}</code></div>{(['input', 'output', 'feature'] as const).map(kind => <p key={kind}><span>{kind}</span><code>{collection[kind].length ? collection[kind].map(report => `#${report.id} · ${report.items.reduce((total, item) => total + item.size * item.count, 0)} bits`).join(', ') : '—'}</code></p>)}</div>)}</div>
          <div className="device-technical__actions"><button className="device-text-action" onClick={() => downloadJson({ schemaVersion: 1, device: snapshot, context, demo }, 'driverless-device.json')}><Download size={14}/>{t("导出资料")}</button>{!demo && <button className="device-text-action" onClick={clear}><Unplug size={14}/>{t("清除本页设备")}</button>}</div>
        </div>
      </details>
    </section>}
    {message && <div className={`device-notice ${submitted ? 'success' : ''}`} role="status">{submitted ? <CheckCircle2 size={17}/> : <Info size={17}/>}<span>{t(message)}</span>{submitted ? <button onClick={() => onNavigate('catalog')}>{t("查看设备库")}<ArrowRight size={14}/></button> : <button onClick={() => onNavigate('guide')}>{t("连接帮助")}<ChevronRight size={14}/></button>}</div>}
    {supported === false && !snapshot && <div className="device-notice" role="status"><Info size={17}/><span>{t("连接设备需要桌面 Chrome / Edge。当前浏览器可以查看设备库或体验演示。")}</span></div>}
    <Dialog open={modal && active} onOpenChange={open => { if (!sending) setModal(open); }}><DialogContent className="report-dialog"><DialogHeader><span className="dialog-icon"><Upload size={22}/></span><DialogTitle>{demo ? t("预览设备上报") : t("贡献设备资料")}</DialogTitle><DialogDescription>{demo ? t("这是演示流程，虚构资料不会提交到数据库。") : t("核对设备信息后提交，帮助我们研究这款鼠标。")}</DialogDescription></DialogHeader><div className="report-device"><Mouse size={22}/><div><strong>{demo ? t(snapshot?.productName) : snapshot?.productName}</strong><code>{snapshot ? `${hex(snapshot.vendorId)}:${hex(snapshot.productId)}` : ''}</code></div><span>{demo ? t("演示") : t("只读资料")}</span></div><div className="form-grid"><div className="field"><Label htmlFor="model">{t("鼠标型号")}<span>{t("选填")}</span></Label><Input id="model" placeholder={t("填写鼠标的实际型号")} maxLength={100} value={model} onChange={event => setModel(event.target.value)}/></div><div className="field"><Label htmlFor="connection">{t("连接方式")}</Label><Select value={connection} onValueChange={setConnection}><SelectTrigger id="connection"><SelectValue/></SelectTrigger><SelectContent>{Object.entries(CONNECTIONS).map(([key, label]) => <SelectItem key={key} value={key}>{t(label)}</SelectItem>)}</SelectContent></Select></div><div className="field"><Label htmlFor="firmware">{t("固件版本")}<span>{t("选填")}</span></Label><Input id="firmware" placeholder={t("不知道可以留空")} maxLength={50} value={firmware} onChange={event => setFirmware(event.target.value)}/></div><div className="field"><Label htmlFor="notes">{t("补充信息")}<span>{t("选填")}</span></Label><Input id="notes" placeholder={t("请勿填写个人信息")} maxLength={500} value={notes} onChange={event => setNotes(event.target.value)}/></div></div><details className="payload-details"><summary><FileJson size={15}/>{t("查看完整上报内容")}<ChevronRight size={14}/></summary><pre>{JSON.stringify(payload, null, 2)}</pre></details><div className="privacy-notice"><ShieldCheck size={16}/><span>{t("包含 USB 标识、设备名、报告格式及你填写的信息。公开列表默认显示 USB 编号。")}</span></div><div className="consent-row"><Checkbox id="consent" checked={consent} onCheckedChange={value => setConsent(value === true)}/><Label htmlFor="consent">{t("我已核对以上内容，同意用于鼠标兼容性研究。")}</Label></div>{submitError && <p className="form-error" role="alert">{t(submitError)}</p>}{disconnected && <p className="form-error" role="alert">{t("设备已断开，请关闭弹窗并重新连接。")}</p>}<DialogFooter><Button variant="outline" onClick={() => setModal(false)} disabled={sending}>{demo ? t("结束预览") : t("取消")}</Button><Button onClick={submit} disabled={!consent || sending || demo || disconnected || submitted}>{sending ? <LoaderCircle className="animate-spin"/> : demo ? <FlaskConical/> : <Upload/>}{sending ? t("正在提交") : demo ? t("演示模式 · 不会上报") : t("确认上报")}</Button></DialogFooter></DialogContent></Dialog>
  </div>;
}
