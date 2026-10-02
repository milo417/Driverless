import { z } from 'zod';
import { captureSchema } from '../shared/protocol-capture-schema.mjs';
import { CAPTURE_MAX_BODY } from '../shared/http-body-limits.mjs';

export const CAPTURE_DRAFT_KEY = 'driverless:protocol-capture-draft:v1';
export const CAPTURE_DRAFT_MAX_BYTES = CAPTURE_MAX_BODY;
const reasons = ['checkpoint', 'manual', 'automatic', 'import', 'navigation'];
const draftSchema = z
  .object({
    version: z.literal(1),
    reason: z.enum(reasons),
    savedAt: z.string().datetime(),
    capture: captureSchema.refine(value => value.stopReason !== 'active', 'Drafts must be stopped snapshots')
  })
  .strict();
const bytes = value => new TextEncoder().encode(value).byteLength;
/** @param {string|null} error @param {import('zod').infer<typeof draftSchema>|null} draft */
const result = (error = null, draft = null) => ({ error, draft, active: false, consent: false });

/** Session storage only: injected access handles privacy modes and denied getters.
 * No permission flags, labels outside the capture, device handles or IO are saved.
 * Active checkpoints become stopped copies; the live recorder is never changed.
 */
export function createCaptureDraftStore(getStorage) {
  let lastContent;
  return {
    save(value, reason = 'manual') {
      let draft, serialized, content;
      try {
        // Bound before parsing or copying an imported/untrusted object again.
        content = JSON.stringify(value);
        if (
          typeof content !== 'string' ||
          content.length > CAPTURE_DRAFT_MAX_BYTES ||
          bytes(content) > CAPTURE_DRAFT_MAX_BYTES
        )
          return result('oversize');
        if (!reasons.includes(reason)) return result('invalid');
        const capture = captureSchema.parse(value);
        if (capture.stopReason === 'active') capture.stopReason = 'manual';
        draft = draftSchema.parse({ version: 1, reason, savedAt: new Date().toISOString(), capture });
        serialized = JSON.stringify(draft);
        if (bytes(serialized) > CAPTURE_DRAFT_MAX_BYTES) return result('oversize');
      } catch {
        return result('invalid');
      }
      if (reason === 'checkpoint' && content === lastContent) return result();
      try {
        getStorage().setItem(CAPTURE_DRAFT_KEY, serialized);
        lastContent = content;
        return result(null, draft);
      } catch {
        return result('write');
      }
    },
    load() {
      let storage, raw;
      try {
        storage = getStorage();
        raw = storage.getItem(CAPTURE_DRAFT_KEY);
      } catch {
        return result('read');
      }
      if (raw === null) return result();
      try {
        if (
          typeof raw !== 'string' ||
          raw.length > CAPTURE_DRAFT_MAX_BYTES ||
          bytes(raw) > CAPTURE_DRAFT_MAX_BYTES
        )
          throw new Error();
        const draft = draftSchema.parse(JSON.parse(raw));
        return result(null, draft);
      } catch {
        // Never expose a partial/corrupt capture, even when cleanup is denied.
        try {
          storage.removeItem(CAPTURE_DRAFT_KEY);
        } catch {
          /* caller gets a bounded error */
        }
        return result('invalid');
      }
    },
    clear() {
      lastContent = undefined;
      try {
        getStorage().removeItem(CAPTURE_DRAFT_KEY);
        return result();
      } catch {
        return result('clear');
      }
    }
  };
}
