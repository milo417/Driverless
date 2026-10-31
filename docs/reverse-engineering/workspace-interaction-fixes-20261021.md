# Workspace interaction fixes — 2026-10-21

Two scoped UI fixes are implemented and independently reviewed.

## Workspace navigation

The Mouse and Device support links previously prevented the browser default for every click when a workspace callback was present. Cmd/Ctrl/Shift/Alt clicks therefore triggered in-page navigation instead of retaining their normal browser behavior. `SiteHeader` now invokes the callback only for an ordinary primary activation without a modifier, prior prevention, alternate target or download attribute. Existing hrefs, keyboard activation and state-preserving workspace navigation remain intact.

The parent's actual mounted React event replay changes from 13/21 passing to 21/21. An independent 40-case replay changes from 16 passing/24 failing to 40 passing; it additionally covers alternate targets, download attributes, already-prevented events, nonprimary buttons and no callback. The parent rechecked the frozen proposal and reran both replays. These are real component/DOM event-contract checks, not a claim that native browser tabs or downloads were exercised.

## First Vial connection cancellation

During the first Vial connection, no definition or published keyboard state exists yet. The Disconnect action previously depended on those values and was absent while the page was busy reading the keyboard. Its visibility now also includes `operation === 'connect'`; the existing cancellation and owned-close path is reused without a protocol change.

Eight author checks and five independent checks used the actual keyboard component, real VIA/Vial session and closer with synthetic HID peers. They cover held key reads, late responses, pending device selection/open, close failure and retry, open timeout, ownership retention, cancellation before the real connect promise completes, and safe same-peer reconnection. The parent reproduced both groups. No native device chooser dismissal or physical keyboard behavior is claimed.

One regression was added to the existing component suite: the baseline passes five tests and fails the new cancellation case; the repair passes all six. The related keyboard/panel checks pass 33/33, zero skip. Types pass; targeted lint has zero errors and one existing warning. The changes follow wave8 and are not claimed to be part of its frozen test run.

[Machine-readable evidence](../../research/artifacts/workspace-interaction-fixes-20261021.json). No real HID, vendor code or firmware was executed.
