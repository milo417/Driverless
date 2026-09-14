import {
  type Bytes, type GetKind, type Notification, type Report, type SettingsPatch,
  InzoneR01Error, classifyIdentity, decodeDeviceInfo, decodeNotification, decodeProfileEnable,
  decodeSettings, expectAck, expectReply, fail, getRequest, inspectReport, integer,
  patchSettings, previewRequests, profileId, throwDeviceError,
} from "./inzone-r01-codec.js";
import { decodeBindings, decodeButtonTypes, decodeProfileName, type NameImage } from "./inzone-r01-profile.js";

// No WebHID adapter or registry entry is supplied.
export interface InzoneR01Transport {
  send(reportId: 0, bytes: Uint8Array, signal: AbortSignal): Promise<void>;
  onReport(listener: (bytes: Bytes) => void): () => void;
  onDisconnect(listener: () => void): () => void;
}

export interface InzoneR01SessionOptions {
  mode: "unregistered-experiment";
  vendorId: number;
  productId: number;
  allowPreviewWrites?: boolean;
  timeoutMs?: number;
  minimumIntervalMs?: number;
  onNotification?: (notification: Notification) => void;
}

type Collected<T> = { done: false } | { done: true; value: T };
interface Pending {
  request: Report;
  controller: AbortController;
  consume(report: Report): void;
  reject(error: Error): void;
  responded: boolean;
}
export interface ReadValue<T> { value: T; report: Report }

function asError(error: unknown): Error {
  return error instanceof Error ? error : new InzoneR01Error("TRANSPORT", String(error));
}

export class InzoneR01ExperimentalSession {
  readonly productionRegistered = false;
  readonly connection: "usb" | "dongle";
  private status: "open" | "faulted" | "closed" = "open";
  private failure: Error | undefined;
  private pending: Pending | undefined;
  private tail: Promise<void> = Promise.resolve();
  private detachReport: () => void = () => {};
  private detachDisconnect: () => void = () => {};
  private readonly timeout: number;
  private readonly interval: number;
  private readonly allowPreviewWrites: boolean;
  private readonly notify: InzoneR01SessionOptions["onNotification"];

  constructor(private readonly transport: InzoneR01Transport, options: InzoneR01SessionOptions) {
    if (options.mode !== "unregistered-experiment") fail("MODE", "An explicit experimental mode is required");
    this.connection = classifyIdentity(options.vendorId, options.productId);
    this.timeout = integer(options.timeoutMs ?? 1000, 1, 60000, "timeout");
    this.interval = integer(options.minimumIntervalMs ?? 40, 0, 1000, "minimum interval");
    this.allowPreviewWrites = options.allowPreviewWrites === true;
    this.notify = options.onNotification;
    try {
      this.detachReport = transport.onReport(input => this.receive(input));
      this.detachDisconnect = transport.onDisconnect(() => this.stop(new InzoneR01Error("DISCONNECTED", "Transport disconnected")));
      if (this.status !== "open") this.detach();
    } catch (error) {
      this.stop(asError(error));
      throw error;
    }
  }

  get state(): "open" | "faulted" | "closed" { return this.status; }
  get hasPendingRequest(): boolean { return this.pending !== undefined; }

  close(): void {
    this.stop(new InzoneR01Error("CLOSED", "Experimental session closed"), "closed");
  }

  private detach(): void {
    const callbacks = [this.detachReport, this.detachDisconnect];
    this.detachReport = () => {};
    this.detachDisconnect = () => {};
    for (const callback of callbacks) {
      try { callback(); } catch { /* Cleanup cannot replace the original failure. */ }
    }
  }

  private stop(error: Error, status: "faulted" | "closed" = "faulted"): void {
    if (this.status !== "open") return;
    this.status = status;
    this.failure = error;
    this.pending?.reject(error);
    this.pending?.controller.abort(error);
    this.detach();
  }

  private assertOpen(): void {
    if (this.status !== "open") throw this.failure ?? new InzoneR01Error("CLOSED", "Session unavailable");
  }

  private receive(input: Bytes): void {
    if (this.status !== "open") return;
    try {
      const report = inspectReport(input);
      if (report.command === 0x99) {
        const notification = decodeNotification(report.raw);
        if (notification.kind === "wireless" && !notification.connected && this.connection === "dongle") {
          this.stop(new InzoneR01Error("DISCONNECTED", "Mouse disconnected from receiver", report.raw));
        }
        try { this.notify?.(notification); } catch { /* Observers do not control transactions. */ }
        return;
      }
      const pending = this.pending;
      if (!pending || pending.responded) return;
      const sent = pending.request;
      if (report.command !== sent.command || report.index !== sent.index || report.profile !== sent.profile) return;
      throwDeviceError(report);
      pending.consume(report);
    } catch (error) { this.stop(asError(error)); }
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const work = this.tail.then(async () => {
      this.assertOpen();
      try { return await operation(); }
      catch (error) {
        this.stop(asError(error));
        throw error;
      }
    });
    this.tail = work.then(() => {}, () => {});
    return work;
  }

  private async exchange<T>(request: Uint8Array, collect: (report: Report) => Collected<T>): Promise<T> {
    this.assertOpen();
    if (this.pending) fail("BUSY", "Requests must be serialized");
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let active: Pending | undefined;
    const response = new Promise<T>((resolve, reject) => {
      let sent = false;
      let collected: Collected<T> = { done: false };
      const finish = () => { if (sent && collected.done && this.status === "open") resolve(collected.value); };
      active = {
        request: inspectReport(request), controller, reject, responded: false,
        consume: report => {
          collected = collect(report);
          if (collected.done) active!.responded = true;
          finish();
        },
      };
      this.pending = active;
      timer = setTimeout(() => this.stop(new InzoneR01Error("TIMEOUT", "Response/send deadline exceeded; no retry")), this.timeout);
      const send = async () => {
        if (this.interval) await new Promise<void>(done => setTimeout(done, this.interval));
        if (controller.signal.aborted) return;
        this.assertOpen();
        await this.transport.send(0, request.slice(), controller.signal);
        sent = true;
        finish();
      };
      void send().catch(error => this.stop(asError(error)));
    });
    try { return await response; }
    finally {
      if (timer !== undefined) clearTimeout(timer);
      if (this.pending === active) this.pending = undefined;
    }
  }

  private async read<T>(kind: GetKind, length: number, decode: (payload: Uint8Array) => T,
    profile?: number): Promise<ReadValue<T>> {
    const request = getRequest(kind, profile);
    const report = await this.exchange(request, input => ({ done: true, value: expectReply(request, input.raw, length) }));
    return { value: decode(report.dataArea.slice(0, length)), report };
  }

  private async readName(profile: number): Promise<NameImage> {
    const request = getRequest("profileName", profile);
    const reports: Uint8Array[] = [];
    let characterCount = -1;
    return this.exchange<NameImage>(request, input => {
      if (!reports.length) {
        const header = expectReply(request, input.raw, 1, 0);
        characterCount = integer(header.dataArea[0], 0, 64, "name length");
      } else {
        const count = Math.min(15, characterCount - (reports.length - 1) * 15);
        expectReply(request, input.raw, count, reports.length);
      }
      reports.push(input.raw.slice());
      return reports.length === Math.ceil(characterCount / 15) + 1
        ? { done: true, value: decodeProfileName(profile, reports) } : { done: false };
    });
  }

  private async identity() {
    const info = await this.read("deviceInfo", 18, decodeDeviceInfo);
    classifyIdentity(info.value.vendorId, info.value.productId);
    return info;
  }

  readDeviceInfo() {
    return this.enqueue(() => this.identity());
  }

  readProfile(profile: number) {
    const id = profileId(profile);
    return this.enqueue(async () => ({
      profile: id,
      identity: await this.identity(),
      enabled: await this.read("profileEnable", 1, decodeProfileEnable),
      settings: await this.read("settings", 10, decodeSettings, id),
      buttonTypes: await this.read("buttonTypes", 5, decodeButtonTypes, id),
      buttonBindings: await this.read("buttonBindings", 15, data => decodeBindings(data), id),
      buttonDefaults: await this.read("buttonDefaults", 15, data => decodeBindings(data, true), id),
      name: await this.readName(id),
    }));
  }

  readStatus() {
    return this.enqueue(async () => ({
      wireless: this.connection === "dongle" ? await this.read("wireless", 1, raw => {
        if (![0xcc, 0xdd].includes(raw[0])) fail("VALUE", "Unknown wireless GET status");
        if (raw[0] === 0xdd) fail("DISCONNECTED", "Wireless GET reports a disconnected mouse");
        return { connected: raw[0] === 0xcc, rawValue: raw[0] };
      }) : undefined,
      battery: await this.read("battery", 1, raw => integer(raw[0], 0, 3, "battery level")),
      charge: await this.read("charge", 1, raw => integer(raw[0], 0, 1, "charge") === 1),
    }));
  }

  updatePreview(profile: number, patch: SettingsPatch) {
    if (!this.allowPreviewWrites) fail("READ_ONLY", "Preview writes were not enabled");
    const id = profileId(profile);
    const snapshot = { ...patch, ...(patch?.led !== undefined ? { led: { ...patch.led } } : {}) };
    const requests = previewRequests(id, patch);
    if (!requests.length) fail("VALUE", "Empty preview update");
    return this.enqueue(async () => {
      const info = await this.identity();
      if (info.value.currentProfile !== id) fail("PROFILE", "Preview is restricted to the observed current profile");
      const enabled = await this.read("profileEnable", 1, decodeProfileEnable);
      if (!enabled.value[id - 1]) fail("PROFILE", "Current profile is disabled");
      const before = await this.read("settings", 10, decodeSettings, id);
      const expected = patchSettings(before.value.raw, snapshot);
      const acknowledgements: Report[] = [];
      for (const request of requests) {
        acknowledgements.push(await this.exchange(request, report => ({ done: true, value: expectAck(request, report.raw) })));
      }
      const after = await this.read("settings", 10, decodeSettings, id);
      if (!expected.raw.every((value, index) => value === after.value.raw[index])) {
        fail("READBACK_MISMATCH", "Independent GET differs from expected settings; no automatic rollback");
      }
      return { before, after, acknowledgements, readback: "independent-get" as const,
        persistence: "unverified" as const, productionRegistered: false as const };
    });
  }
}
