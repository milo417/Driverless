'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, downloadJson, type HidDevice } from '@/lib/hid';
import { createProtocolRecorder, captureDescriptor, vendorReportIds } from '@/lib/protocol-capture.mjs';
import { createCaptureDraftStore } from '@/lib/protocol-capture-draft.mjs';
import { captureSchema } from '@/shared/protocol-capture-schema.mjs';
import { CAPTURE_MAX_BODY } from '@/shared/http-body-limits.mjs';
import type { z } from 'zod';
type Capture = z.infer<typeof captureSchema>;
type Recorder = ReturnType<typeof createProtocolRecorder>;
const draftWarningFor = (error: unknown) =>
  error === 'clear'
    ? '浏览器未能清除会话草稿。请关闭此标签页以结束会话存储。'
    : error === 'invalid' || error === 'oversize'
      ? '会话草稿格式异常或超过限制，未保存或恢复。已有录制仍可手动导出。'
      : error
        ? '浏览器未能保存或读取会话草稿。请停止后及时导出；刷新可能丢失未保存的内容。'
        : '';

export function ProtocolCapturePanel({ device }: { device?: HidDevice }) {
  const recorder = useRef<Recorder | null>(null);
  const [capture, setCapture] = useState<Capture | null>(null);
  const [active, setActive] = useState(false),
    [label, setLabel] = useState(''),
    [consent, setConsent] = useState(false);
  const [input, setInput] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  const captureRef = useRef<Capture | null>(null),
    uploadLock = useRef(false),
    importVersion = useRef(0);
  const draftStore = useRef<ReturnType<typeof createCaptureDraftStore> | null>(null);
  const [draftWarning, setDraftWarning] = useState('');
  const store = useCallback(
    () => (draftStore.current ??= createCaptureDraftStore(() => window.sessionStorage)),
    []
  );
  const update = useCallback((value: Capture | null) => {
    captureRef.current = value;
    setCapture(value);
    setConsent(false);
    setMessage('');
  }, []);
  const stash = useCallback(
    (value: Capture, reason = 'manual', showWarning = true) => {
      const saved = store().save(value, reason);
      if (showWarning) setDraftWarning(draftWarningFor(saved.error));
    },
    [store]
  );
  const stopAndStash = useCallback(
    (reason = 'manual', publish = true) => {
      const current = recorder.current;
      if (current) {
        current.stop();
        recorder.current = null;
      }
      const parsed = captureSchema.safeParse(current?.snapshot() ?? captureRef.current);
      if (parsed.success) {
        captureRef.current = parsed.data;
        stash(parsed.data, reason, publish);
        if (publish) update(parsed.data);
      } else if (current && publish) setMessage('录制格式不完整，未提交。');
      if (publish) {
        setActive(false);
        setConsent(false);
      }
    },
    [stash, update]
  );
  useEffect(() => {
    // Restoring a draft never creates a recorder, grants consent or starts IO.
    const restored = captureRef.current ? null : store().load();
    if (captureRef.current) {
      setCapture(captureRef.current);
      setConsent(false);
    } else if (restored?.draft) {
      update(restored.draft.capture);
      setMessage('已恢复本标签页的已停止录制。请核对后导出，提交需重新勾选同意。');
    }
    if (restored?.error) setDraftWarning(draftWarningFor(restored.error));
    setActive(false);
    const versions = importVersion;
    const navigation = () => {
      versions.current++;
      stopAndStash('navigation');
    };
    window.addEventListener('pagehide', navigation);
    return () => {
      window.removeEventListener('pagehide', navigation);
      versions.current++;
      stopAndStash('navigation', false);
    };
  }, [device, stopAndStash, store, update]);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => {
      const current = recorder.current;
      if (!current) return;
      if (!current.active) stopAndStash('automatic');
      else {
        const parsed = captureSchema.safeParse(current.snapshot());
        if (parsed.success) stash(parsed.data, 'checkpoint');
      }
    }, 500);
    return () => clearInterval(timer);
  }, [active, stash, stopAndStash]);
  function start() {
    if (!device || busy || recorder.current?.active) return;
    importVersion.current++;
    try {
      const ids = input ? vendorReportIds(captureDescriptor(device), 'input') : [];
      recorder.current = createProtocolRecorder(device, {
        sourceOrigin: location.origin,
        inputReportIds: ids
      });
      recorder.current.setLabel(label);
      const parsed = captureSchema.parse(recorder.current.snapshot());
      update(null);
      setActive(true);
      // Replace the previous imported/stopped draft as soon as a new recording starts.
      stash(parsed, 'checkpoint');
    } catch (error) {
      recorder.current?.stop();
      recorder.current = null;
      setActive(false);
      setMessage(error instanceof Error ? error.message : '录制未开始');
    }
  }
  function stop() {
    stopAndStash('manual');
  }
  function clear() {
    if (busy) return;
    importVersion.current++;
    recorder.current?.stop();
    recorder.current = null;
    setActive(false);
    update(null);
    setDraftWarning(draftWarningFor(store().clear().error));
  }
  async function importFile(file?: File) {
    if (!file || active || busy) return;
    const token = ++importVersion.current;
    try {
      if (file.size > CAPTURE_MAX_BODY) throw new Error('文件不能超过 768 KB');
      const parsed = captureSchema.parse(JSON.parse(await file.text()));
      if (parsed.stopReason === 'active') throw new Error('请先在录制页面停止并导出');
      if (token === importVersion.current) {
        update(parsed);
        stash(parsed, 'import');
      }
    } catch (error) {
      if (token === importVersion.current) {
        setConsent(false);
        setMessage(
          error instanceof Error && error.name === 'Error'
            ? error.message
            : '文件格式无效，请选择 Driverless 导出的录制 JSON。原录制已保留。'
        );
      }
    }
  }
  async function upload() {
    const submitted = captureRef.current;
    if (!submitted || !consent || active || uploadLock.current) return;
    uploadLock.current = true;
    setBusy(true);
    setMessage('');
    try {
      const result = await api<{ captureId: string }>('/protocol-captures', {
        method: 'POST',
        body: JSON.stringify({ consent: true, consentVersion: 'protocol-capture-v1', capture: submitted })
      });
      if (captureRef.current === submitted) setMessage(`已提交录制 ${result.captureId}，仅管理员可查看。`);
    } catch (error) {
      if (captureRef.current === submitted)
        setMessage(error instanceof Error ? error.message : '提交失败，录制仍保留在本页。');
    } finally {
      uploadLock.current = false;
      setBusy(false);
    }
  }
  return (
    <details className="protocol-capture">
      <summary>配置通信录制</summary>
      <p>
        记录你主动在当前页面执行的配置操作，不包含正常鼠标移动和键盘输入。最后一份录制草稿保存在当前标签页的会话存储中，刷新后以已停止状态恢复，不会自动重录或提交。停止后可以导出，或检查完整内容后提交。
      </p>
      {device && (
        <>
          <label>
            操作标签
            <input
              maxLength={120}
              value={label}
              placeholder="例如 DPI 1600 → 1700 → 1600"
              onChange={event => {
                setLabel(event.target.value);
                try {
                  recorder.current?.setLabel(event.target.value);
                } catch {
                  setMessage('标签不能包含控制字符');
                }
              }}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={input}
              disabled={active || busy}
              onChange={event => setInput(event.target.checked)}
            />
            记录厂商专用输入响应（不包括标准鼠标和键盘报告）
          </label>
          <div className="device-technical__actions">
            <button type="button" className="mc-button" disabled={busy} onClick={active ? stop : start}>
              {active ? '停止录制' : '开始录制'}
            </button>
            {active && <span role="status">正在录制，最多 5 分钟 / 256 帧</span>}
          </div>
        </>
      )}
      <button type="button" className="mc-button" disabled={busy} onClick={clear}>
        清除录制
      </button>
      <label>
        导入官方网页录制
        <input
          type="file"
          accept=".json,application/json"
          disabled={active || busy}
          onChange={event => {
            void importFile(event.target.files?.[0]);
            event.target.value = '';
          }}
        />
      </label>
      <a href="/research/driverless-capture.js" download>
        下载官方网页录制脚本
      </a>
      <p>
        在官方驱动已连接设备后，将脚本粘贴到该页开发者工具。先运行{' '}
        <code>await DriverlessCapture.devices()</code>，再用设备序号运行{' '}
        <code>await DriverlessCapture.start(0)</code>。每次操作前用{' '}
        <code>{"DriverlessCapture.label('DPI 800 → 1600')"}</code> 标注，最后运行{' '}
        <code>DriverlessCapture.export()</code>。
      </p>
      {capture && (
        <>
          <p>
            来源：{capture.sourceOrigin} · {capture.frames.length} 帧 · USB{' '}
            {capture.device.vendorId.toString(16)}:{capture.device.productId.toString(16)}
          </p>
          <details>
            <summary>查看完整录制内容</summary>
            <pre>{JSON.stringify(capture, null, 2)}</pre>
          </details>
          <p>原始配置可能包含宏内容。核对后再提交；不要在标签中填写个人信息。</p>
          <label>
            <input
              type="checkbox"
              checked={consent}
              disabled={busy}
              onChange={event => setConsent(event.target.checked)}
            />
            我已核对完整内容，同意提交到此站点用于协议研究
          </label>
          <div className="device-technical__actions">
            <button
              type="button"
              className="mc-button"
              onClick={() => downloadJson(capture, 'driverless-hid-capture.json')}
            >
              导出录制
            </button>
            <button
              type="button"
              className="mc-button"
              disabled={!consent || busy || !capture.frames.length}
              onClick={() => void upload()}
            >
              {busy ? '正在提交' : '提交录制'}
            </button>
          </div>
        </>
      )}
      {draftWarning && <p role="status">{draftWarning}</p>}
      {message && <p role="status">{message}</p>}
    </details>
  );
}
