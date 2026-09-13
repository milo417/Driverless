import {
  compareLenovoLacProfileImages,
  decodeLenovoLacProfileImage,
  LenovoLacImageError,
  lenovoLacImageBinding,
} from './lenovo-lac-profile-image.ts';
import type {
  LenovoLacImageDifference, LenovoLacImageModel, LenovoLacProfileImage, LenovoLacProfileImageInput,
} from './lenovo-lac-profile-image.ts';

export type LenovoLacImageReader = (request: Readonly<{ signal: AbortSignal; requestId: number }>) =>
  Promise<LenovoLacProfileImageInput>;

export interface LenovoLacImageReview {
  readonly image: LenovoLacProfileImage;
  readonly revision: number;
  readonly scope: 'offline-image-review';
  readonly hardwareReadVerified: false;
  readonly persistenceVerified: false;
}

interface ReaderLease { tail: Promise<void> }
const readerLeases = new WeakMap<LenovoLacImageReader, ReaderLease>();
const reviewOwners = new WeakMap<LenovoLacImageReview, LenovoLacProfileReviewSession>();

export class LenovoLacProfileReviewSession {
  readonly canWrite = false;
  readonly scope = 'offline-image-review';
  #model: LenovoLacImageModel;
  #reader: LenovoLacImageReader;
  #lease: ReaderLease;
  #closed = false;
  #requestId = 0;
  #revision = 0;
  #latest: LenovoLacImageReview | null = null;
  #pending = new Set<AbortController>();

  constructor(model: LenovoLacImageModel, reader: LenovoLacImageReader) {
    lenovoLacImageBinding(model);
    if (typeof reader !== 'function') throw new LenovoLacImageError('reader', 'An image reader is required');
    this.#model = model;
    this.#reader = reader;
    this.#lease = readerLeases.get(reader) ?? { tail: Promise.resolve() };
    readerLeases.set(reader, this.#lease);
  }

  get cachedReview(): LenovoLacImageReview | null { return this.#latest; }

  reload(timeoutMs = 1000): Promise<LenovoLacImageReview> {
    return this.#load(timeoutMs);
  }

  async compareWithReload(
    baseline: LenovoLacImageReview, timeoutMs = 1000,
  ): Promise<Readonly<{ review: LenovoLacImageReview; differences: readonly LenovoLacImageDifference[];
      changed: boolean; persistenceVerified: false }>> {
    if (reviewOwners.get(baseline) !== this)
      throw new LenovoLacImageError('baseline-owner', 'Review belongs to another session');
    const review = await this.#load(timeoutMs, baseline);
    const differences = compareLenovoLacProfileImages(baseline.image, review.image);
    return Object.freeze({ review, differences, changed: differences.length > 0, persistenceVerified: false });
  }

  #load(timeoutMs: number, baseline?: LenovoLacImageReview): Promise<LenovoLacImageReview> {
    if (this.#closed) return Promise.reject(new LenovoLacImageError('closed', 'Session is closed'));
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60000)
      return Promise.reject(new LenovoLacImageError('timeout-value', 'Invalid image-read timeout'));
    const controller = new AbortController();
    this.#pending.add(controller);
    const requestId = ++this.#requestId;
    let rejectAbort: (reason: unknown) => void = () => {};
    const aborted = new Promise<never>((_, reject) => { rejectAbort = reject; });
    const onAbort = () => rejectAbort(controller.signal.reason);
    controller.signal.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => controller.abort(new LenovoLacImageError('timeout', 'Image reader timed out')), timeoutMs);
    const operation = this.#lease.tail.then(async () => {
      controller.signal.throwIfAborted();
      if (baseline && this.#latest !== baseline)
        throw new LenovoLacImageError('baseline-stale', 'A newer review replaced this baseline');
      const input = await this.#reader(Object.freeze({ signal: controller.signal, requestId }));
      controller.signal.throwIfAborted();
      if (this.#closed) throw new LenovoLacImageError('closed', 'Session is closed');
      if (input?.model !== this.#model) throw new LenovoLacImageError('identity', 'Reader returned another model');
      const image = decodeLenovoLacProfileImage(input);
      if (image.binding.model !== this.#model) throw new LenovoLacImageError('identity', 'Decoded image model changed');
      const review: LenovoLacImageReview = Object.freeze({ image, revision: ++this.#revision,
        scope: 'offline-image-review', hardwareReadVerified: false, persistenceVerified: false });
      reviewOwners.set(review, this);
      this.#latest = review;
      return review;
    });
    // Keep ownership until a late reader settles.
    this.#lease.tail = operation.then(() => {}, () => {});
    return Promise.race([operation, aborted]).finally(() => {
      clearTimeout(timer);
      controller.signal.removeEventListener('abort', onAbort);
      this.#pending.delete(controller);
    });
  }

  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#latest = null;
    for (const pending of this.#pending)
      pending.abort(new LenovoLacImageError('closed', 'Session is closed'));
  }
}
