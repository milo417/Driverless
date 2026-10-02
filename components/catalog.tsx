'use client';
import { useI18n } from '@/lib/i18n';

import { useState, useEffect, useCallback, useRef, type FormEvent } from 'react';
import {
  Search,
  RefreshCw,
  Database,
  Fingerprint,
  ClipboardList,
  CheckCircle2,
  Download,
  LockKeyhole,
  LoaderCircle,
  ChevronRight,
  AlertCircle,
  LogOut,
  X
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Select, SelectTrigger, SelectContent, SelectItem, SelectValue } from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogHeader,
  DialogDescription,
  DialogFooter
} from '@/components/ui/dialog';
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from '@/components/ui/table';
import { api, downloadJson } from '@/lib/hid';
import { STATUSES, CONNECTIONS, hex } from '@/shared/device-schema.mjs';
import './catalog-guide.css';

type Status = keyof typeof STATUSES;
export interface DeviceRecord {
  fingerprint: string;
  vendor_id: number;
  product_id: number;
  display_name: string;
  status: Status;
  reports_count: number;
  first_seen: string;
  last_seen: string;
  protocol: string;
  tested_firmware: string;
  tested_connection: keyof typeof CONNECTIONS;
  evidence?: string;
  descriptor_json?: string;
  version: number;
}
interface CatalogData {
  devices: DeviceRecord[];
  stats: { devices: number; reports: number; pending: number; validated: number };
  limit: number;
}
interface Report {
  id: string;
  product_name: string;
  model: string;
  connection: keyof typeof CONNECTIONS;
  firmware: string;
  notes: string;
  created_at: string;
}
interface Audit {
  id: string;
  from_status: Status;
  to_status: Status;
  evidence: string;
  created_at: string;
}
interface FeatureEvidence {
  id: string;
  protocol: string;
  adapter_version: string;
  feature: string;
  outcome: 'pass' | 'fail' | 'inconclusive';
  kind: 'source-only' | 'offline-fixture' | 'hardware-observation' | 'hardware-capture';
  connection: keyof typeof CONNECTIONS;
  firmware: string;
  notes: string;
  tested_at: string;
}
interface ResearchExport {
  schemaVersion: number;
  devices: unknown[];
  privacy: { privateContextIncluded: boolean };
  pagination: { limit: number; offset: number; total: number; hasMore: boolean };
}

const statistics = [
  { key: 'devices', label: '设备结构', icon: Fingerprint, note: '按 USB 标识与 HID 结构归并' },
  { key: 'reports', label: '有效上报', icon: ClipboardList, note: '上报次数，非独立用户数' },
  { key: 'pending', label: '待分析', icon: Database, note: '等待协议资料与测试' },
  { key: 'validated', label: '已审核记录', icon: CheckCircle2, note: '已完成资料审核' }
] as const;

export function Catalog({ admin = false, revision = 0 }: { admin?: boolean; revision?: number }) {
  const { t, locale } = useI18n();
  const en = locale === 'en';
  const date = (value: string) =>
    new Date(value).toLocaleDateString(locale === 'zh' ? 'zh-CN' : 'en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
  const [data, setData] = useState<CatalogData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [token, setToken] = useState('');
  const [draftToken, setDraftToken] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [queueBusy, setQueueBusy] = useState(false);
  const [selected, setSelected] = useState<DeviceRecord | null>(null);
  const [detailRecords, setDetailRecords] = useState<{
    reports: Report[];
    history: Audit[];
    featureEvidence: FeatureEvidence[];
  }>({ reports: [], history: [], featureEvidence: [] });
  const { reports, history, featureEvidence } = detailRecords;
  const [detailBusy, setDetailBusy] = useState(false);
  const [detailLoaded, setDetailLoaded] = useState(false);
  const detailRequest = useRef(0);
  const authRevision = useRef(0);
  const catalogRequest = useRef(0);
  const alive = useRef(true);
  const actionLocks = useRef(new Set<string>());
  const [saveBusy, setSaveBusy] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [notice, setNotice] = useState('');
  const [edit, setEdit] = useState({
    status: 'new',
    displayName: '',
    protocol: '',
    testedFirmware: '',
    testedConnection: 'unknown',
    evidence: ''
  });
  const editRef = useRef(edit);
  const [detailNotice, setDetailNotice] = useState('');
  function replaceEdit(value: typeof edit) {
    editRef.current = value;
    setEdit(value);
  }
  function updateEdit(change: Partial<typeof edit>) {
    replaceEdit({ ...editRef.current, ...change });
  }

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      authRevision.current += 1;
      catalogRequest.current += 1;
      detailRequest.current += 1;
    };
  }, []);
  const isCurrentAuth = useCallback(
    (session: number) => alive.current && session === authRevision.current,
    []
  );
  const readCatalog = useCallback(
    () =>
      api<CatalogData>(admin ? '/admin/devices' : '/devices', {
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      }),
    [admin, token]
  );

  /** Reads the catalog; a newer read, a logout or an unmount discards the answer. */
  const load = useCallback(() => {
    const session = authRevision.current,
      request = ++catalogRequest.current;
    const current = () => isCurrentAuth(session) && request === catalogRequest.current;
    return readCatalog()
      .then(result => {
        if (current()) {
          setData(result);
          setError('');
        }
      })
      .catch((cause: Error) => {
        if (current()) setError(cause.message);
      })
      .finally(() => {
        if (current()) setLoading(false);
      });
  }, [readCatalog, isCurrentAuth]);
  const refresh = useCallback(() => {
    setLoading(true);
    setError('');
    return load();
  }, [load]);
  useEffect(() => {
    if (admin && !token) return;
    void load();
    return () => {
      catalogRequest.current += 1;
    };
  }, [admin, token, load, revision]);

  async function login(event: FormEvent) {
    event.preventDefault();
    if (!alive.current || actionLocks.current.has('login')) return;
    actionLocks.current.add('login');
    const session = ++authRevision.current;
    setAuthBusy(true);
    setError('');
    try {
      const result = await api<CatalogData>('/admin/devices', {
        headers: { Authorization: `Bearer ${draftToken}` }
      });
      if (!isCurrentAuth(session)) return;
      setData(result);
      setToken(draftToken);
      setDraftToken('');
    } catch (e) {
      if (isCurrentAuth(session)) setError((e as Error).message);
    } finally {
      if (isCurrentAuth(session)) {
        actionLocks.current.delete('login');
        setAuthBusy(false);
      }
    }
  }

  function logout() {
    // Invalidate before clearing the visible state. Late private responses must
    // neither repopulate a new login nor start a download after logout.
    authRevision.current += 1;
    catalogRequest.current += 1;
    detailRequest.current += 1;
    actionLocks.current.clear();
    setToken('');
    setDraftToken('');
    setData(null);
    setSelected(null);
    setDetailRecords({ reports: [], history: [], featureEvidence: [] });
    setNotice('');
    setError('');
    setDetailError('');
    setDetailLoaded(false);
    setDetailBusy(false);
    setLoading(false);
    setAuthBusy(false);
    setSaveBusy(false);
    setExportBusy(false);
    setQueueBusy(false);
    replaceEdit({
      status: 'new',
      displayName: '',
      protocol: '',
      testedFirmware: '',
      testedConnection: 'unknown',
      evidence: ''
    });
    setDetailNotice('');
  }

  function closeDetail() {
    detailRequest.current += 1;
    setSelected(null);
    setDetailBusy(false);
    setDetailNotice('');
  }

  async function open(device: DeviceRecord) {
    if (!alive.current || actionLocks.current.has('save')) return;
    const request = ++detailRequest.current;
    const session = authRevision.current;
    setSelected(device);
    setDetailError('');
    setDetailNotice('');
    setDetailRecords({ reports: [], history: [], featureEvidence: [] });
    setDetailLoaded(!admin);
    replaceEdit({
      status: device.status,
      displayName: device.display_name,
      protocol: device.protocol,
      testedFirmware: device.tested_firmware,
      testedConnection: device.tested_connection,
      evidence: device.evidence || ''
    });
    if (!admin) return;
    setDetailBusy(true);
    try {
      const detail = await api<{
        device: DeviceRecord;
        reports: Report[];
        history: Audit[];
        featureEvidence: FeatureEvidence[];
      }>(`/admin/devices/${device.fingerprint}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!isCurrentAuth(session) || request !== detailRequest.current) return;
      setSelected(detail.device);
      setDetailRecords({
        reports: detail.reports,
        history: detail.history,
        featureEvidence: detail.featureEvidence
      });
      replaceEdit({
        status: detail.device.status,
        displayName: detail.device.display_name,
        protocol: detail.device.protocol,
        testedFirmware: detail.device.tested_firmware,
        testedConnection: detail.device.tested_connection,
        evidence: detail.device.evidence || ''
      });
      setDetailLoaded(true);
    } catch (e) {
      if (isCurrentAuth(session) && request === detailRequest.current) setDetailError((e as Error).message);
    } finally {
      if (isCurrentAuth(session) && request === detailRequest.current) setDetailBusy(false);
    }
  }

  async function save() {
    if (!alive.current || !token || !selected || !detailLoaded || actionLocks.current.has('save')) return;
    actionLocks.current.add('save');
    const session = authRevision.current,
      request = detailRequest.current;
    const submitted = editRef.current;
    setSaveBusy(true);
    setDetailError('');
    setDetailNotice('');
    setNotice('');
    try {
      const result = await api<{ ok: true; version: number }>(`/admin/devices/${selected.fingerprint}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify({ ...submitted, version: selected.version })
      });
      if (!isCurrentAuth(session) || request !== detailRequest.current) return;
      // Only the submitted draft can be consumed by this acknowledgement.
      if (editRef.current === submitted) {
        closeDetail();
        setNotice('审核已保存。');
      } else {
        setSelected(current =>
          current?.fingerprint === selected.fingerprint ? { ...current, version: result.version } : current
        );
        setDetailNotice(
          en
            ? 'The submitted review was saved. Your later edits remain unsaved.'
            : '本次提交已保存，之后输入的修改仍未保存。'
        );
      }
      await refresh();
    } catch (e) {
      if (isCurrentAuth(session) && request === detailRequest.current) setDetailError((e as Error).message);
    } finally {
      if (isCurrentAuth(session)) {
        actionLocks.current.delete('save');
        setSaveBusy(false);
      }
    }
  }

  async function exportRecords() {
    if (!alive.current || !token || actionLocks.current.has('export')) return;
    actionLocks.current.add('export');
    const session = authRevision.current;
    setExportBusy(true);
    try {
      const body = await api('/admin/export', { headers: { Authorization: `Bearer ${token}` } });
      if (!isCurrentAuth(session)) return;
      downloadJson(body, 'driverless-devices.json');
      setNotice('已导出设备记录，最多 1,000 条，不含原始上报。');
    } catch (e) {
      if (isCurrentAuth(session)) setError((e as Error).message);
    } finally {
      if (isCurrentAuth(session)) {
        actionLocks.current.delete('export');
        setExportBusy(false);
      }
    }
  }

  async function exportResearchQueue() {
    if (!alive.current || !token || actionLocks.current.has('queue')) return;
    actionLocks.current.add('queue');
    const session = authRevision.current;
    setQueueBusy(true);
    setError('');
    try {
      const body = await api<ResearchExport>('/admin/research-queue?limit=100&includePrivate=false', {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!isCurrentAuth(session)) return;
      downloadJson(body, 'driverless-research-queue.json');
      setNotice(
        en
          ? `Exported ${body.devices.length} of ${body.pagination.total} research records without private report text.${body.pagination.hasMore ? ' More records are available through the paginated API.' : ''}`
          : `已导出 ${body.devices.length} / ${body.pagination.total} 条研究记录，不含用户上报的私有文本。${body.pagination.hasMore ? '其余记录可通过分页接口继续导出。' : ''}`
      );
    } catch (error) {
      if (isCurrentAuth(session)) setError((error as Error).message);
    } finally {
      if (isCurrentAuth(session)) {
        actionLocks.current.delete('queue');
        setQueueBusy(false);
      }
    }
  }

  const hasFilter = !!search.trim() || filter !== 'all';
  const filtered = (data?.devices || []).filter(
    device =>
      (filter === 'all' || device.status === filter) &&
      `${device.display_name} ${hex(device.vendor_id)}:${hex(device.product_id)} ${device.protocol} ${device.fingerprint}`
        .toLowerCase()
        .includes(search.toLowerCase().trim())
  );

  if (admin && !token)
    return (
      <section className="admin-gate panel" aria-labelledby="admin-gate-title">
        <span className="gate-icon">
          <LockKeyhole size={22} aria-hidden="true" />
        </span>
        <h2 id="admin-gate-title">{t('支持后台')}</h2>
        <p>{t('查看上报、记录协议与审核设备。')}</p>
        <form onSubmit={login} aria-busy={authBusy}>
          <Label htmlFor="admin-token">{t('管理员密钥')}</Label>
          <Input
            type="password"
            id="admin-token"
            autoComplete="current-password"
            placeholder={t('输入管理员密钥')}
            value={draftToken}
            onChange={event => setDraftToken(event.target.value)}
            required
            minLength={32}
            aria-describedby="admin-token-hint"
          />
          {error && (
            <p className="form-error" role="alert">
              {t(error)}
            </p>
          )}
          <Button type="submit" disabled={authBusy || draftToken.length < 32}>
            {authBusy && <LoaderCircle className="animate-spin" aria-hidden="true" />}
            {authBusy ? t('正在验证…') : t('进入后台')}
          </Button>
        </form>
        <p className="admin-session-note" id="admin-token-hint">
          <LockKeyhole size={14} aria-hidden="true" />
          {t('密钥仅保留在本页，刷新后需重新登录。')}
        </p>
      </section>
    );

  return (
    <section className="catalog" aria-label={admin ? t('设备支持队列') : t('社区设备库')}>
      <div className="stats-grid" aria-label={t('设备统计')} aria-busy={loading}>
        {statistics.map(({ key, label, icon: Icon, note }) => (
          <div className="stat-card" key={key}>
            <span>
              {t(label)}
              <Icon size={17} aria-hidden="true" />
            </span>
            <strong aria-label={data ? `${t(label)} ${data.stats[key]}` : `${t(label)}暂不可用`}>
              {data ? data.stats[key].toLocaleString(locale === 'zh' ? 'zh-CN' : 'en-US') : '—'}
            </strong>
            <p>{t(note)}</p>
          </div>
        ))}
      </div>
      <div className="table-panel">
        <div className="table-heading">
          {admin && <h2>{t('设备支持队列')}</h2>}
          <div className="toolbar-actions">
            <Button
              variant="outline"
              size="sm"
              onClick={refresh}
              disabled={loading}
              aria-label={t('刷新设备库')}
            >
              <RefreshCw className={loading ? 'animate-spin' : ''} aria-hidden="true" />
              {t('刷新')}
            </Button>
            {admin && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={exportRecords}
                  disabled={exportBusy}
                  aria-label={t('导出设备记录')}
                >
                  {exportBusy ? (
                    <LoaderCircle className="animate-spin" aria-hidden="true" />
                  ) : (
                    <Download aria-hidden="true" />
                  )}
                  {t('导出')}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={exportResearchQueue}
                  disabled={queueBusy}
                  aria-label={en ? 'Export redacted research queue' : '导出脱敏研究队列'}
                >
                  {queueBusy ? (
                    <LoaderCircle className="animate-spin" aria-hidden="true" />
                  ) : (
                    <Download aria-hidden="true" />
                  )}
                  {en ? 'Research queue' : '研究队列'}
                </Button>
                <Button variant="ghost" size="sm" aria-label={t('退出支持后台')} onClick={logout}>
                  <LogOut aria-hidden="true" />
                  {t('退出')}
                </Button>
              </>
            )}
          </div>
        </div>
        {admin && (
          <details className="payload-details">
            <summary>{en ? 'Research export privacy and pipeline' : '研究导出隐私与 pipeline'}</summary>
            <p className="field-hint">
              {en
                ? 'Research queue export includes descriptor fingerprints, USB identifiers, connection counts and source candidates. It omits user product names, model text, firmware strings and notes. Each export includes up to 100 devices; catalog matches never enable hardware controls.'
                : '研究队列包含结构指纹、USB 编号、连接方式计数和公开来源候选。默认排除用户提供的设备名、型号文本、固件字符串和备注。每次最多导出 100 个设备，目录匹配不会开启硬件控制。'}
            </p>
            <pre>
              node scripts/research/run.mjs --queue driverless-research-queue.json --out .private-research
            </pre>
            <p className="field-hint">
              {en
                ? 'Keep the queue export and generated private research output out of public repositories. The original device-record export may contain admin review text.'
                : '队列文件与生成的私有研究结果请勿提交到公开仓库。原有设备记录导出可能包含管理员审核文本。'}
            </p>
          </details>
        )}
        <div className="table-toolbar">
          <div className="search-input">
            <Search size={17} aria-hidden="true" />
            <Input
              aria-label={t('搜索型号、USB 标识或协议')}
              placeholder={t('搜索型号、VID:PID 或协议')}
              value={search}
              onChange={event => setSearch(event.target.value)}
            />
            {search && (
              <button
                className="search-clear"
                type="button"
                aria-label={t('清除搜索')}
                onClick={() => setSearch('')}
              >
                <X size={14} />
              </button>
            )}
          </div>
          <Select value={filter} onValueChange={setFilter}>
            <SelectTrigger className="filter-select" aria-label={t('按适配阶段筛选')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('全部阶段')}</SelectItem>
              {Object.entries(STATUSES).map(([key, label]) => (
                <SelectItem key={key} value={key}>
                  {t(label)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {error && data && (
          <div className="inline-error" role="alert">
            <AlertCircle size={17} aria-hidden="true" />
            <span>
              {t(error)} {t('当前显示上次加载的数据')}
            </span>
            <button type="button" onClick={refresh}>
              {t('重试')}
            </button>
          </div>
        )}
        {notice && (
          <p className="success-notice" role="status">
            <CheckCircle2 size={16} aria-hidden="true" />
            {t(notice)}
            <button type="button" aria-label={t('关闭通知')} onClick={() => setNotice('')}>
              <X size={14} />
            </button>
          </p>
        )}
        <Table aria-label={admin ? t('设备审核列表') : t('已上报设备列表')} aria-busy={loading}>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">{t('设备')}</TableHead>
              <TableHead scope="col">{t('适配阶段')}</TableHead>
              <TableHead scope="col">{t('上报次数')}</TableHead>
              <TableHead scope="col">{t('最近发现')}</TableHead>
              <TableHead scope="col" className="text-right">
                {t('操作')}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.map(device => (
              <TableRow key={device.fingerprint}>
                <TableCell>
                  <div className="device-cell">
                    <span className="device-avatar">
                      <Fingerprint size={18} aria-hidden="true" />
                    </span>
                    <div>
                      <strong>{device.display_name}</strong>
                      <code>
                        {hex(device.vendor_id)}:{hex(device.product_id)}{' '}
                      </code>
                    </div>
                  </div>
                </TableCell>
                <TableCell>
                  <span className={`status-badge status-${device.status}`}>
                    <span aria-hidden="true" />
                    {t(STATUSES[device.status])}
                  </span>
                </TableCell>
                <TableCell className="mono">
                  {device.reports_count.toLocaleString(locale === 'zh' ? 'zh-CN' : 'en-US')}
                </TableCell>
                <TableCell className="muted">{date(device.last_seen)}</TableCell>
                <TableCell className="text-right">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => open(device)}
                    aria-label={`${admin ? t('审核') : t('查看')} ${device.display_name}`}
                  >
                    {admin ? t('审核') : t('详情')}
                    <ChevronRight aria-hidden="true" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {loading && !data ? (
          <div className="empty-state" role="status">
            <LoaderCircle className="animate-spin" size={24} aria-hidden="true" />
            <h3>{t('正在加载设备库')}</h3>
            <p>{''}</p>
          </div>
        ) : error && !data ? (
          <div className="empty-state error-state" role="alert">
            <span className="empty-icon">
              <AlertCircle size={24} aria-hidden="true" />
            </span>
            <h3>{t('设备库暂时无法加载')}</h3>
            <p>{t(error)}</p>
            <Button variant="outline" onClick={refresh}>
              <RefreshCw aria-hidden="true" />
              {t('重新加载')}
            </Button>
          </div>
        ) : !error && data && !filtered.length ? (
          <div className="empty-state" role="status">
            <span className="empty-icon">
              {hasFilter ? (
                <Search size={24} aria-hidden="true" />
              ) : (
                <Database size={24} aria-hidden="true" />
              )}
            </span>
            <h3>{hasFilter ? t('没有匹配的设备') : t('还没有设备上报')}</h3>
            <p>
              {hasFilter
                ? t('试试其他型号、USB 标识或适配阶段。')
                : t('在「我的设备」中连接鼠标，确认资料后即可提交。')}
            </p>
            {hasFilter && (
              <Button
                variant="outline"
                onClick={() => {
                  setSearch('');
                  setFilter('all');
                }}
              >
                {t('清除筛选')}
              </Button>
            )}
          </div>
        ) : null}
        <div className="table-foot">
          <span>
            {data
              ? locale === 'en'
                ? `Showing ${filtered.length} / latest ${data.limit} records maximum`
                : `显示 ${filtered.length} 条 / 最多读取最近 ${data.limit} 条`
              : t('尚未加载数据')}
          </span>
          <span>{t('上报资料需经实机验证')}</span>
        </div>
      </div>

      <Dialog
        open={!!selected}
        onOpenChange={value => {
          if (!value && !saveBusy) closeDetail();
        }}
      >
        <DialogContent className="catalog catalog-review review-dialog" showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>{selected?.display_name}</DialogTitle>
            <DialogDescription>
              {t('指纹')}
              {selected?.fingerprint.slice(0, 24)}
              <br />
              {t('首次发现')}
              {selected ? date(selected.first_seen) : ''}
            </DialogDescription>
          </DialogHeader>
          {detailBusy ? (
            <p className="loading-copy" role="status">
              <LoaderCircle className="animate-spin" aria-hidden="true" />
              {t('正在加载上报详情…')}
            </p>
          ) : (
            detailLoaded && (
              <>
                {admin ? (
                  <>
                    <div className="form-grid">
                      <div className="field">
                        <Label htmlFor="display-name">{t('公开名称')}</Label>
                        <Input
                          id="display-name"
                          value={edit.displayName}
                          maxLength={120}
                          onChange={event => updateEdit({ displayName: event.target.value })}
                        />
                      </div>
                      <div className="field">
                        <Label htmlFor="review-status">{t('审核阶段')}</Label>
                        <Select value={edit.status} onValueChange={value => updateEdit({ status: value })}>
                          <SelectTrigger id="review-status" aria-label={t('审核阶段')}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {Object.entries(STATUSES).map(([key, label]) => (
                              <SelectItem key={key} value={key}>
                                {t(label)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="field">
                        <Label htmlFor="protocol">{t('协议 / 适配器')}</Label>
                        <Input
                          id="protocol"
                          maxLength={120}
                          value={edit.protocol}
                          onChange={event => updateEdit({ protocol: event.target.value })}
                          placeholder={t('尚未明确可留空')}
                        />
                      </div>
                      <div className="field">
                        <Label htmlFor="tested-firmware">{t('实测固件版本')}</Label>
                        <Input
                          id="tested-firmware"
                          maxLength={100}
                          value={edit.testedFirmware}
                          onChange={event => updateEdit({ testedFirmware: event.target.value })}
                        />
                      </div>
                      <div className="field">
                        <Label htmlFor="tested-connection">{t('实测连接方式')}</Label>
                        <Select
                          value={edit.testedConnection}
                          onValueChange={value => updateEdit({ testedConnection: value })}
                        >
                          <SelectTrigger id="tested-connection" aria-label={t('实测连接方式')}>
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
                    </div>
                    <div className="field">
                      <Label htmlFor="evidence">{t('测试证据与分析记录')}</Label>
                      <Textarea
                        id="evidence"
                        rows={4}
                        maxLength={3000}
                        value={edit.evidence}
                        onChange={event => updateEdit({ evidence: event.target.value })}
                        placeholder={t('记录复现步骤、测试结果与已知限制。')}
                        aria-describedby="evidence-hint"
                      />
                      <p className="field-hint" id="evidence-hint">
                        {t(
                          '标记已审核记录需填写协议、实测固件、连接方式，以及至少 30 字的证据。请勿填写个人信息或密钥。'
                        )}
                      </p>
                    </div>
                    <details className="payload-details">
                      <summary>
                        {t('最近上报')}
                        {reports.length}
                      </summary>
                      <div className="report-list">
                        {reports.length ? (
                          reports.map(report => (
                            <article key={report.id}>
                              <strong>{report.model || report.product_name || t('未填写型号')}</strong>
                              <span>
                                {t(CONNECTIONS[report.connection])} {t('固件')}
                                {report.firmware || t('未知')} / {date(report.created_at)}
                              </span>
                              {report.notes && <p>{report.notes}</p>}
                              <code>{report.id}</code>
                            </article>
                          ))
                        ) : (
                          <p>{t('暂无上报记录')}</p>
                        )}
                      </div>
                    </details>
                    <details className="payload-details">
                      <summary>{t('HID 描述结构')}</summary>
                      <pre>
                        {selected?.descriptor_json &&
                          JSON.stringify(JSON.parse(selected.descriptor_json), null, 2)}
                      </pre>
                    </details>
                    <details className="payload-details">
                      <summary>
                        {en ? 'Per-feature evidence' : '逐项功能证据'} / {featureEvidence.length}
                      </summary>
                      <p className="field-hint">
                        {en
                          ? 'Source analysis, mock fixtures and physical observations are tracked separately. An evidence record does not enable hardware access or automatically change review status.'
                          : '源码分析、模拟测试和实机观察分别记录。添加证据不会开启硬件权限，也不会自动变更审核阶段。'}
                      </p>
                      <div className="report-list">
                        {featureEvidence.length ? (
                          featureEvidence.map(item => (
                            <article key={item.id}>
                              <strong>
                                {item.feature} /{' '}
                                {en
                                  ? item.outcome
                                  : { pass: '通过', fail: '失败', inconclusive: '无法判断' }[item.outcome]}
                              </strong>
                              <span>
                                {item.protocol} / {item.adapter_version} / {t(CONNECTIONS[item.connection])}
                              </span>
                              <span>
                                {en
                                  ? item.kind
                                  : {
                                      'source-only': '仅源码分析',
                                      'offline-fixture': '离线模拟测试',
                                      'hardware-observation': '实机观察',
                                      'hardware-capture': '实机抓包记录'
                                    }[item.kind]}{' '}
                                / {date(item.tested_at)}
                              </span>
                              <span>
                                {en ? 'Firmware' : '固件'}: {item.firmware}
                              </span>
                              {item.notes && <p>{item.notes}</p>}
                            </article>
                          ))
                        ) : (
                          <p>
                            {en ? 'No per-feature evidence has been recorded.' : '尚未录入逐项功能证据。'}
                          </p>
                        )}
                      </div>
                    </details>
                    <details className="payload-details">
                      <summary>
                        {t('审核历史')}
                        {history.length}
                      </summary>
                      <div className="report-list">
                        {history.length ? (
                          history.map(item => (
                            <article key={item.id}>
                              <strong>
                                {t(STATUSES[item.from_status])} → {t(STATUSES[item.to_status])}
                              </strong>
                              <span>{date(item.created_at)}</span>
                              <p>{item.evidence}</p>
                            </article>
                          ))
                        ) : (
                          <p>{t('暂无审核记录')}</p>
                        )}
                      </div>
                    </details>
                  </>
                ) : (
                  <>
                    <div className="support-steps" aria-label={t('适配阶段')}>
                      {Object.entries(STATUSES).map(([key, label], index) => (
                        <div
                          key={key}
                          className={selected?.status === key ? 'active' : ''}
                          aria-current={selected?.status === key ? 'step' : undefined}
                        >
                          <span>{index + 1}</span>
                          <strong>{t(label)}</strong>
                        </div>
                      ))}
                    </div>
                    <dl className="detail-facts">
                      <div>
                        <dt>{t('USB 标识')}</dt>
                        <dd>{selected ? `${hex(selected.vendor_id)}:${hex(selected.product_id)}` : ''}</dd>
                      </div>
                      <div>
                        <dt>{t('关联上报')}</dt>
                        <dd>
                          {selected?.reports_count} {t('次')}
                        </dd>
                      </div>
                      <div>
                        <dt>{t('协议线索')}</dt>
                        <dd>{selected?.protocol || t('尚待分析')}</dd>
                      </div>
                      <div>
                        <dt>{t('实测固件')}</dt>
                        <dd>{selected?.tested_firmware || t('尚未实测')}</dd>
                      </div>
                      <div>
                        <dt>{t('实测连接')}</dt>
                        <dd>{selected ? t(CONNECTIONS[selected.tested_connection]) : ''}</dd>
                      </div>
                      <div>
                        <dt>{t('硬件设置')}</dt>
                        <dd>{t('需连接设备确认')}</dd>
                      </div>
                    </dl>
                  </>
                )}
                <div className="privacy-notice">
                  <LockKeyhole size={16} aria-hidden="true" />
                  <span>
                    {en
                      ? 'Review records do not enable hardware controls. A local adapter must independently match the device and verify each operation.'
                      : '审核记录不会开启硬件控制。本地适配器需要独立匹配设备并核验每项操作。'}
                  </span>
                </div>
              </>
            )
          )}
          {detailNotice && (
            <p className="success-notice" role="status">
              {detailNotice}
            </p>
          )}
          {detailError && (
            <p className="form-error" role="alert">
              {t(detailError)}
            </p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={closeDetail} disabled={saveBusy}>
              {t('关闭')}
            </Button>
            {admin && !detailLoaded && !detailBusy && selected && (
              <Button variant="outline" onClick={() => open(selected)}>
                {t('重试')}
              </Button>
            )}
            {admin && (
              <Button onClick={save} disabled={saveBusy || detailBusy || !detailLoaded}>
                {saveBusy ? (
                  <LoaderCircle className="animate-spin" aria-hidden="true" />
                ) : (
                  <CheckCircle2 aria-hidden="true" />
                )}
                {t('保存审核')}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
