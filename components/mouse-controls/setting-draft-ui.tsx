import { useState } from 'react';
import type { DeviceRuntimeState } from '@/lib/hid';
import {
  confirmSettingDraft,
  rememberSettingDraft,
  reviewSettingDraft,
  settingDraftHasConflict,
  settingDraftScope,
  type SettingDraftCache
} from '@/lib/protocols/setting-drafts';
import { useControlText } from './primitives';

export function useSettingDraft<T>(
  store: SettingDraftCache,
  key: string,
  state: DeviceRuntimeState | null,
  sessionId: string,
  baseline: T
) {
  const [, redraw] = useState(0);
  const scope = state ? settingDraftScope(state, sessionId) : JSON.stringify([sessionId, null]);
  const retained = store.get(key);
  const refresh = () => redraw(version => version + 1);
  return {
    value: (retained ? retained.value : baseline) as T,
    retained: !!retained,
    conflict: settingDraftHasConflict(retained, scope, baseline),
    edit(value: T) {
      rememberSettingDraft(store, key, scope, baseline, value);
      refresh();
    },
    review() {
      reviewSettingDraft(store, key, scope, baseline);
      refresh();
    },
    discard() {
      store.delete(key);
      refresh();
    },
    confirm(next: DeviceRuntimeState, matches: boolean) {
      if (confirmSettingDraft(store, key, retained, next, sessionId, matches)) refresh();
    }
  };
}

export function SettingDraftReview({
  draft,
  state,
  enabled
}: {
  draft: { retained: boolean; conflict: boolean; review: () => void; discard: () => void };
  state: DeviceRuntimeState | null;
  enabled: boolean;
}) {
  const l = useControlText();
  if (!draft.retained) return null;
  const target = [
    state?.model,
    state?.telemetry?.activeProfile === undefined
      ? undefined
      : l(`配置 ${state.telemetry.activeProfile}`, `Profile ${state.telemetry.activeProfile}`)
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <div className="hc-setting-draft-review">
      {draft.conflict && (
        <div role="status">
          <p>{l('配置已改变，草稿已保留。', 'Configuration changed. Your draft is retained.')}</p>
          <p>{l(`当前目标：${target}`, `Current target: ${target}`)}</p>
          <button type="button" className="mc-button" disabled={!enabled} onClick={draft.review}>
            {l('已核对，继续使用草稿', 'Reviewed, keep this draft')}
          </button>
        </div>
      )}
      <button type="button" className="mc-button" disabled={!enabled} onClick={draft.discard}>
        {l('取消修改', 'Discard changes')}
      </button>
    </div>
  );
}
