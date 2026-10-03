'use client';

import { useMemo, useState } from 'react';
import { Download, RotateCcw } from 'lucide-react';
import { createScyroxDemo } from '@/lib/demo/scyrox';
import { createDpiDraftStore } from '@/lib/protocols/dpi-drafts';
import { confirmMacroDraftWrite, type MacroDraftCache } from '@/lib/protocols/macro-drafts';
import type { ButtonDraftCache } from '@/lib/protocols/button-drafts';
import type { SettingDraftCache } from '@/lib/protocols/setting-drafts';
import { DraftExportContext } from './draft-export-context';
import { HardwareControls } from './hardware-controls';
import { useControlText } from './primitives';

/** The demo shares device controls, but owns only page-local simulated memory. */
export function MouseControls() {
  const [generation, setGeneration] = useState(0);
  return <ScyroxDemo key={generation} onReset={() => setGeneration(value => value + 1)} />;
}

function ScyroxDemo({ onReset }: { onReset: () => void }) {
  const l = useControlText();
  const demo = useMemo(() => createScyroxDemo(), []);
  const [state, setState] = useState(demo.state);
  const [saved, setSaved] = useState(false);
  const dpiSessionId = 'local-scyrox-demo';
  const drafts = useMemo(
    () => ({
      dpi: createDpiDraftStore(),
      buttons: new Map() as ButtonDraftCache,
      settings: new Map() as SettingDraftCache,
      macros: new Map() as MacroDraftCache
    }),
    []
  );
  function exportDemo() {
    const blob = new Blob([JSON.stringify(demo.export(), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'driverless-scyrox-demo.json';
    anchor.click();
    URL.revokeObjectURL(url);
  }
  const tools = (
    <section className="mc-section">
      <h3>{l('演示配置', 'Demo configuration')}</h3>
      <p>
        {l(
          '下载本页的模拟设置，供你查看和分享。导出文件不能导入鼠标，也不作为硬件验证记录。',
          'Download this page’s simulated settings to review or share. The file cannot be imported into a mouse and is not a hardware test record.'
        )}
      </p>
      <div className="mc-config-actions">
        <button type="button" className="mc-button" onClick={exportDemo}>
          <Download size={15} />
          {l('导出演示配置', 'Export demo configuration')}
        </button>
        <button type="button" className="mc-button" onClick={onReset}>
          <RotateCcw size={15} />
          {l('恢复演示默认值', 'Restore demo defaults')}
        </button>
      </div>
    </section>
  );
  return (
    <DraftExportContext value={{ demo: true, deviceWrite: false }}>
      <div data-mouse-demo="scyrox">
        <p className="device-session__description">
          {l(
            '虚拟 Scyrox V8：使用设备设置界面体验 DPI、按键、宏、指示灯和休眠。保存只更新本页模拟状态，不连接或写入鼠标，不提交真实设备资料；刷新页面会重置。',
            'Virtual Scyrox V8: try DPI, buttons, macros, indicator lighting and sleep with the device controls. Saving only updates this page’s simulation. It never connects to or writes a mouse, or submits real device reports. Refreshing resets it.'
          )}
        </p>
        {saved && <p role="status">{l('已保存到本页演示。', 'Saved to this page’s demo.')}</p>}
        <HardwareControls
          state={state}
          connected
          dpiSessionId={dpiSessionId}
          dpiDraftStore={drafts.dpi}
          buttonDraftCache={drafts.buttons}
          settingDraftCache={drafts.settings}
          macroDraftCache={drafts.macros}
          onApply={(kind, value, stage) => {
            const next = demo.applyValue(kind, value, stage);
            setState(next.state);
            setSaved(true);
            return Promise.resolve(next);
          }}
          onApplyDpi={async () => {
            throw Error('This demo uses stored Scyrox DPI stages.');
          }}
          onApplyCommand={(command, onAccepted) => {
            const next = demo.applyCommand(command);
            confirmMacroDraftWrite(drafts.macros, command, next.state, dpiSessionId);
            onAccepted?.(next);
            setState(next.state);
            setSaved(true);
            return Promise.resolve(next);
          }}
          deviceTools={tools}
        />
      </div>
    </DraftExportContext>
  );
}
