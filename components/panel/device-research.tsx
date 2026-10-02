'use client';

import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  Download,
  FileJson,
  FlaskConical,
  Mouse,
  ShieldCheck,
  Unplug,
  Upload
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ProtocolCapturePanel } from '@/components/protocol-capture';
import type { SupportMatch } from '@/components/hardware-session';
import { api, downloadJson, type DeviceSnapshot, type HidDevice } from '@/lib/hid';
import { useI18n } from '@/lib/i18n';
import { CONNECTIONS, canonicalDevice, hex, sha256 } from '@/shared/device-schema.mjs';

/** Opens the report dialog (preview, consent, submit) from outside the research details. */
export type DeviceResearchHandle = { openReport: () => void };

type DeviceResearchProps = {
  active: boolean;
  demo: boolean;
  snapshot: DeviceSnapshot;
  device?: HidDevice;
  devices: HidDevice[];
  selected: number;
  disconnected: boolean;
  submissionId: string;
  sessionEpoch: number;
  onSelectDevice: (index: number) => void;
  onClear: () => void;
  onSubmitted: () => void;
  onSupportMatch: (support: SupportMatch | null) => void;
};

export const DeviceResearch = forwardRef<DeviceResearchHandle, DeviceResearchProps>(function DeviceResearch(
  {
    active,
    demo,
    snapshot,
    device,
    devices,
    selected,
    disconnected,
    submissionId,
    sessionEpoch,
    onSelectDevice,
    onClear,
    onSubmitted,
    onSupportMatch
  },
  ref
) {
  const { t } = useI18n();
  const [modal, setModal] = useState(false);
  const [consent, setConsent] = useState(false);
  const [model, setModel] = useState('');
  const [connection, setConnection] = useState('unknown');
  const [firmware, setFirmware] = useState('');
  const [notes, setNotes] = useState('');
  const [sending, setSending] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [fingerprint, setFingerprint] = useState('');
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState('');
  const alive = useRef(true);
  const submitLock = useRef(false);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    let current = true;
    void sha256(canonicalDevice(snapshot))
      .then(value => {
        if (current) setFingerprint(value);
      })
      .catch(() => {
        if (current) setNotice(t('设备指纹计算失败，请重新连接。'));
      });
    return () => {
      current = false;
    };
  }, [snapshot, t]);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);

  function openReport() {
    setSubmitError('');
    setModal(true);
  }
  useImperativeHandle(ref, () => ({ openReport }));

  const context = useMemo(
    () => ({ model, connection, firmware, notes }),
    [model, connection, firmware, notes]
  );
  const payload = useMemo(
    () => ({
      schemaVersion: 1,
      consentVersion: 'device-report-v1',
      consent,
      submissionId,
      device: snapshot,
      context
    }),
    [snapshot, context, submissionId, consent]
  );
  const reportCount = snapshot.collections.reduce(
    (total, collection) =>
      total + collection.input.length + collection.output.length + collection.feature.length,
    0
  );

  async function submit() {
    if (!consent || demo || disconnected || submitted || submitLock.current) return;
    submitLock.current = true;
    setSending(true);
    setSubmitError('');
    try {
      const result = await api<{ ok: boolean; fingerprint: string; support?: SupportMatch }>('/reports', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      if (result.ok && alive.current) {
        setSubmitted(true);
        setModal(false);
        setNotice(t('资料已收到。后续适配进度可以在设备库中查看。'));
        onSupportMatch(result.support || null);
        onSubmitted();
      }
    } catch (error) {
      if (alive.current) setSubmitError(error instanceof Error ? error.message : t('提交失败，请重试。'));
    } finally {
      submitLock.current = false;
      if (alive.current) setSending(false);
    }
  }

  return (
    <>
      <details className="device-technical" key={`technical-${submissionId}`}>
        <summary>
          {t('设备研究资料')}
          <ChevronRight size={15} />
        </summary>
        <div className="device-technical__body">
          <p className="device-research__intro">
            {t('这里包含连接接口、HID 描述和兼容性研究工具。日常设置不需要打开。')}
          </p>
          {devices.length > 1 && (
            <div className="field device-interface">
              <Label htmlFor="hid-interface">{t('设备接口')}</Label>
              <Select value={String(selected)} onValueChange={value => onSelectDevice(Number(value))}>
                <SelectTrigger id="hid-interface">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {devices.map((item, index) => (
                    <SelectItem value={String(index)} key={index}>
                      {t('接口')}
                      {index + 1} ({hex(item.productId)})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <dl className="device-technical__facts">
            <div>
              <dt>{t('厂商 ID')}</dt>
              <dd>
                <code>0x{hex(snapshot.vendorId)}</code>
              </dd>
            </div>
            <div>
              <dt>{t('产品 ID')}</dt>
              <dd>
                <code>0x{hex(snapshot.productId)}</code>
              </dd>
            </div>
            <div>
              <dt>{t('HID 集合')}</dt>
              <dd>{snapshot.collections.length}</dd>
            </div>
            <div>
              <dt>{t('报告定义')}</dt>
              <dd>{reportCount}</dd>
            </div>
          </dl>
          <div className="device-fingerprint">
            <h3>{t('结构指纹')}</h3>
            <p>{t('用于归并相同结构，不用于识别个人设备。')}</p>
            <div className="fingerprint-value">
              <code>{fingerprint || t('正在计算…')}</code>
              <button
                aria-label={copied ? t('指纹已复制') : t('复制设备指纹')}
                disabled={!fingerprint}
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(fingerprint);
                    setCopied(true);
                  } catch {
                    setNotice(t('复制失败，可以使用「导出资料」保存。'));
                  }
                }}
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
              </button>
            </div>
          </div>
          <div className="device-descriptors">
            <h3>{t('HID 结构')}</h3>
            <p>{t('以下为报告格式，不含按键内容或移动数据。')}</p>
            {snapshot.collections.map(collection => (
              <div className="device-collection" key={collection.path}>
                <div>
                  <strong>Collection {collection.path}</strong>
                  <code>
                    0x{hex(collection.usagePage)} / 0x{hex(collection.usage)}
                  </code>
                </div>
                {(['input', 'output', 'feature'] as const).map(kind => (
                  <p key={kind}>
                    <span>{kind}</span>
                    <code>
                      {collection[kind].length
                        ? collection[kind]
                            .map(
                              report =>
                                `#${report.id}: ${report.items.reduce((total, item) => total + item.size * item.count, 0)} bits`
                            )
                            .join(', ')
                        : '—'}
                    </code>
                  </p>
                ))}
              </div>
            ))}
          </div>
          <div className="device-technical__actions">
            <button
              className="device-text-action"
              onClick={() =>
                downloadJson({ schemaVersion: 1, device: snapshot, context, demo }, 'driverless-device.json')
              }
            >
              <Download size={14} />
              {t('导出资料')}
            </button>
            <button className="device-text-action" onClick={openReport} disabled={disconnected || submitted}>
              {submitted ? <CheckCircle2 size={14} /> : <Upload size={14} />}{' '}
              {submitted ? t('资料已提交') : demo ? t('预览上报') : t('贡献设备资料')}
            </button>
            {!demo && (
              <button className="device-text-action" onClick={onClear}>
                <Unplug size={14} />
                {t('清除本页设备')}
              </button>
            )}
          </div>
          {!demo && (
            <ProtocolCapturePanel
              key={`capture-${submissionId}-${sessionEpoch}-${selected}`}
              device={!disconnected ? device : undefined}
            />
          )}
          {notice && (
            <p className="device-research__notice" role="status">
              {notice}
            </p>
          )}
        </div>
      </details>

      <Dialog
        open={modal && active}
        onOpenChange={open => {
          if (!sending) setModal(open);
        }}
      >
        <DialogContent className="report-dialog">
          <DialogHeader>
            <span className="dialog-icon">
              <Upload size={22} />
            </span>
            <DialogTitle>{demo ? t('预览设备上报') : t('贡献设备资料')}</DialogTitle>
            <DialogDescription>
              {demo
                ? t('这是演示流程，虚构资料不会提交到数据库。')
                : t('核对设备信息后提交，帮助我们研究这款鼠标。')}
            </DialogDescription>
          </DialogHeader>
          <div className="report-device">
            <Mouse size={22} />
            <div>
              <strong>{demo ? t(snapshot.productName) : snapshot.productName}</strong>
              <code>{`${hex(snapshot.vendorId)}:${hex(snapshot.productId)}`}</code>
            </div>
            <span>{demo ? t('演示') : t('只读资料')}</span>
          </div>
          <div className="form-grid">
            <div className="field">
              <Label htmlFor="model">
                {t('鼠标型号')}
                <span>{t('选填')}</span>
              </Label>
              <Input
                id="model"
                placeholder={t('填写鼠标的实际型号')}
                maxLength={100}
                value={model}
                onChange={event => setModel(event.target.value)}
              />
            </div>
            <div className="field">
              <Label htmlFor="connection">{t('连接方式')}</Label>
              <Select value={connection} onValueChange={setConnection}>
                <SelectTrigger id="connection">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(CONNECTIONS).map(([key, label]) => (
                    <SelectItem key={key} value={key}>
                      {t(label)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="field">
              <Label htmlFor="firmware">
                {t('固件版本')}
                <span>{t('选填')}</span>
              </Label>
              <Input
                id="firmware"
                placeholder={t('不知道可以留空')}
                maxLength={50}
                value={firmware}
                onChange={event => setFirmware(event.target.value)}
              />
            </div>
            <div className="field">
              <Label htmlFor="notes">
                {t('补充信息')}
                <span>{t('选填')}</span>
              </Label>
              <Input
                id="notes"
                placeholder={t('请勿填写个人信息')}
                maxLength={500}
                value={notes}
                onChange={event => setNotes(event.target.value)}
              />
            </div>
          </div>
          <details className="payload-details">
            <summary>
              <FileJson size={15} />
              {t('查看完整上报内容')}
              <ChevronRight size={14} />
            </summary>
            <pre>{JSON.stringify(payload, null, 2)}</pre>
          </details>
          <div className="privacy-notice">
            <ShieldCheck size={16} />
            <span>{t('包含 USB 标识、设备名、报告格式及你填写的信息。公开列表默认显示 USB 编号。')}</span>
          </div>
          <div className="consent-row">
            <Checkbox id="consent" checked={consent} onCheckedChange={value => setConsent(value === true)} />
            <Label htmlFor="consent">{t('我已核对以上内容，同意用于鼠标兼容性研究。')}</Label>
          </div>
          {submitError && (
            <p className="form-error" role="alert">
              {t(submitError)}
            </p>
          )}
          {disconnected && (
            <p className="form-error" role="alert">
              {t('设备已断开，请关闭弹窗并重新连接。')}
            </p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setModal(false)} disabled={sending}>
              {demo ? t('结束预览') : t('取消')}
            </Button>
            <Button onClick={submit} disabled={!consent || sending || demo || disconnected || submitted}>
              {sending ? null : demo ? <FlaskConical /> : <Upload />}
              {sending ? t('正在提交') : demo ? t('演示，不会上报') : t('确认上报')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
});
