import type { ReactNode } from 'react';
import { useControlText } from './primitives';

/** Acknowledgement only: each draft owner keeps its own scope and write-confirmation rules. */
export function DraftConflict({
  enabled,
  message,
  messageClassName,
  detail,
  className,
  onReview,
  reviewLabel,
  discard,
  children
}: {
  enabled: boolean;
  message: ReactNode;
  messageClassName?: string;
  detail?: ReactNode;
  className?: string;
  onReview: () => void;
  reviewLabel?: string;
  discard?: { label: string; onDiscard: () => void };
  children?: ReactNode;
}) {
  const l = useControlText();
  return (
    <div className={className} role="status">
      <p className={messageClassName}>{message}</p>
      {detail && <p>{detail}</p>}
      {discard && (
        <button type="button" className="mc-button" disabled={!enabled} onClick={discard.onDiscard}>
          {discard.label}
        </button>
      )}
      <button type="button" className="mc-button" disabled={!enabled} onClick={onReview}>
        {reviewLabel ?? l('已核对，继续使用草稿', 'Reviewed, keep this draft')}
      </button>
      {children}
    </div>
  );
}
