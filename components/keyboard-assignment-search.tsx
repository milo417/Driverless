'use client';

import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import {
  findKeyboardAssignments,
  KEYBOARD_ASSIGNMENT_PAGE_SIZE,
  type KeyboardAssignment
} from '@/lib/keyboard-assignment-search';
import type { KeyboardLayout } from '@/lib/keyboard-layout';

export function KeyboardAssignmentSearch({
  keymap,
  layout,
  demo,
  blocked,
  en,
  onShow
}: {
  keymap: number[][][];
  layout: KeyboardLayout;
  demo: boolean;
  blocked: boolean;
  en: boolean;
  onShow: (assignment: KeyboardAssignment) => void;
}) {
  const [query, setQuery] = useState('');
  const [pagination, setPagination] = useState({ keymap, page: 0 });
  const result = useMemo(() => findKeyboardAssignments(keymap, layout, query), [keymap, layout, query]);
  const lastPage = Math.max(0, Math.ceil(result.total / KEYBOARD_ASSIGNMENT_PAGE_SIZE) - 1);
  const page = pagination.keymap === keymap ? Math.min(pagination.page, lastPage) : 0;
  const start = page * KEYBOARD_ASSIGNMENT_PAGE_SIZE;
  const matches = result.matches.slice(start, start + KEYBOARD_ASSIGNMENT_PAGE_SIZE);
  const l = (zh: string, english: string) => (en ? english : zh);
  return (
    <section className="kw-assignment-search" aria-label={l('查找已分配按键', 'Find assigned key')}>
      <label className="kw-assignment-heading">
        <span>{l('查找已分配按键', 'Find assigned key')}</span>
        <span className="kw-search">
          <Search size={14} aria-hidden="true" />
          <input
            value={query}
            onChange={event => {
              setQuery(event.target.value);
              setPagination({ keymap, page: 0 });
            }}
            placeholder="Esc / KC_ESC / 0x7C00"
            aria-label={l('查找已分配按键', 'Find assigned key')}
          />
        </span>
      </label>
      <p className="kw-assignment-note">
        {demo
          ? l(
              '搜索本地演示键位（模拟值）的所有层。',
              'Search all layers of the local demo map (simulated values).'
            )
          : l('搜索当前已读取键位的所有层。', 'Search all layers of the current keymap readback.')}{' '}
        {l(
          '按存储值匹配，不推断当前生效按键。',
          'Matches stored values; does not infer currently active keys.'
        )}
      </p>
      <p role="status" aria-atomic="true" className="kw-assignment-count">
        {result.status === 'empty'
          ? l(
              '输入基本按键名称或标签，或 0x 开头的十六进制值。',
              'Enter a basic key name or label, or a hexadecimal value starting with 0x.'
            )
          : result.status === 'invalid-hex'
            ? l(
                '请输入 0x 后跟 1 至 4 位十六进制数字（0x0000–0xFFFF）。',
                'Use 0x followed by 1–4 hexadecimal digits (0x0000–0xFFFF).'
              )
            : result.total === 0
              ? l('当前键位中没有匹配的存储值。', 'No matching stored value in the current keymap.')
              : l(
                  `共 ${result.total} 个匹配，显示第 ${start + 1}–${start + matches.length} 个。`,
                  `${result.total} ${result.total === 1 ? 'match' : 'matches'}; showing ${start + 1}–${start + matches.length}.`
                )}
      </p>
      {result.matches.length > 0 && (
        <ul className="kw-assignment-results">
          {matches.map(assignment => (
            <li key={`${assignment.layer},${assignment.row},${assignment.col}`}>
              <span>
                {l('层', 'Layer')} {assignment.layer} · {l('行', 'row')} {assignment.row} ·{' '}
                {l('列', 'column')} {assignment.col} ·{' '}
                {assignment.label === assignment.hex ? (
                  <code>{assignment.hex}</code>
                ) : (
                  <>
                    <strong>{assignment.label}</strong> · <code>{assignment.hex}</code>
                  </>
                )}
              </span>
              {assignment.displayed ? (
                <button
                  type="button"
                  className="kw-text-button"
                  disabled={blocked}
                  onClick={() => onShow(assignment)}
                  aria-label={l(
                    `显示位置：层 ${assignment.layer}，行 ${assignment.row}，列 ${assignment.col}`,
                    `Show position: layer ${assignment.layer}, row ${assignment.row}, column ${assignment.col}`
                  )}
                >
                  {l('显示位置', 'Show position')}
                </button>
              ) : (
                <span className="kw-assignment-note">{l('未显示在布局中', 'Not shown in layout')}</span>
              )}
            </li>
          ))}
        </ul>
      )}
      {lastPage > 0 && (
        <div
          className="kw-assignment-pages"
          role="group"
          aria-label={l('搜索结果分页', 'Assignment result pages')}
        >
          <button
            type="button"
            className="kw-text-button"
            disabled={page === 0}
            onClick={() => setPagination({ keymap, page: page - 1 })}
          >
            {l('上一页', 'Previous page')}
          </button>
          <span>{l(`第 ${page + 1} / ${lastPage + 1} 页`, `Page ${page + 1} of ${lastPage + 1}`)}</span>
          <button
            type="button"
            className="kw-text-button"
            disabled={page === lastPage}
            onClick={() => setPagination({ keymap, page: page + 1 })}
          >
            {l('下一页', 'Next page')}
          </button>
        </div>
      )}
    </section>
  );
}
