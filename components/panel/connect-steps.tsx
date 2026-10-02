'use client';

import type { ReactNode } from 'react';
import { Check, CircleAlert, LoaderCircle, X } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { liveStep, type ConnectStep, type ConnectStepId, type ConnectStepState } from '@/lib/connect-flow';
import './connect-flow.css';

const NAMES: Record<ConnectStepId, readonly [string, string]> = {
  choose: ['选择设备', 'Choose device'],
  recognize: ['识别设备', 'Recognize device'],
  settings: ['调整设置', 'Adjust settings'],
  result: ['查看结果', 'Result']
};
const STATES: Record<ConnectStepState, readonly [string, string]> = {
  upcoming: ['未开始', 'not started'],
  active: ['进行中', 'in progress'],
  done: ['已完成', 'done'],
  attention: ['需要注意', 'needs attention'],
  problem: ['未完成', 'stopped']
};

/**
 * Where the user is in the connection: choose a device, recognize it, then its
 * settings or a result. `row` sits under the device name during a session;
 * `intro` explains the same three steps before anything is connected.
 */
export function ConnectSteps({
  steps,
  details,
  live,
  busy = false,
  layout
}: {
  steps: readonly ConnectStep[];
  /** The line under each step's name. */
  details: Partial<Record<ConnectStepId, ReactNode>>;
  /** The live status, shown under the furthest step reached and announced to screen readers. */
  live?: { text: string; tone: string };
  /** The furthest step is waiting on the browser or the device. */
  busy?: boolean;
  layout: 'row' | 'intro';
}) {
  const { locale } = useI18n();
  const l = (pair: readonly [string, string]) => pair[locale === 'en' ? 1 : 0];
  const current = liveStep(steps);
  return (
    <ol className="connect-steps" data-layout={layout} aria-label={l(['连接步骤', 'Connection steps'])}>
      {steps.map((step, index) => {
        const isLive = step === current;
        const marker =
          step.state === 'done' ? (
            <Check size={13} strokeWidth={2.5} />
          ) : step.state === 'attention' ? (
            <CircleAlert size={14} />
          ) : step.state === 'problem' ? (
            <X size={13} strokeWidth={2.5} />
          ) : isLive && busy ? (
            <LoaderCircle size={13} className="animate-spin" />
          ) : (
            index + 1
          );
        const detail =
          isLive && live ? (
            <span className={`connect-step__detail connection-status ${live.tone}`} role="status">
              {live.text}
            </span>
          ) : details[step.id] ? (
            <span className="connect-step__detail">{details[step.id]}</span>
          ) : null;
        return (
          <li
            key={step.id}
            className="connect-step"
            data-step={step.id}
            data-state={step.state}
            aria-current={isLive && layout === 'row' ? 'step' : undefined}
          >
            <span className="connect-step__marker" aria-hidden="true">
              {marker}
            </span>
            <span className="connect-step__text">
              <span className="connect-step__name">
                {l(NAMES[step.id])}
                <span className="sr-only">
                  {l(['，', ', '])}
                  {l(STATES[step.state])}
                </span>
              </span>
              {detail}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
