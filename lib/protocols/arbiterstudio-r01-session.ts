import { ArbiterStudioR01Error, checkedAkitsuContext, boundedInteger } from "./arbiterstudio-r01-models.ts";
import type { AkitsuContext } from "./arbiterstudio-r01-models.ts";
import {
  checkedAkitsuReplyLayout, encodeAkitsuScalarRead, decodeAkitsuScalarReply,
  encodeAkitsuDpiRead, decodeAkitsuDpiReply, encodeAkitsuActiveStageRead, decodeAkitsuActiveStageReply,
  encodeAkitsuButtonRead, decodeAkitsuButtonReply, encodeAkitsuIdentityRead, decodeAkitsuIdentityReply,
  encodeAkitsuProfileRead, decodeAkitsuProfileReply, encodeAkitsuDpiColorsRead, decodeAkitsuDpiColorsReply,
} from "./arbiterstudio-r01-codec.ts";
import type { AkitsuScalar, AkitsuFrame, AkitsuReplyLayout } from "./arbiterstudio-r01-codec.ts";

export type AkitsuReplayRead = { readonly kind: "scalar"; readonly field: AkitsuScalar }
  | { readonly kind: "dpi" | "activeStage" | "identity" | "profile" | "dpiColors" }
  | { readonly kind: "button"; readonly button: number };

type PendingRead = { token: number; startedAt: number; deadline: number; decode: (frame: AkitsuFrame) => unknown };

// No HID handle, I/O transport, write execution, or registration exists here.
export class AkitsuOfflineReplaySession {
  readonly qualification = "offline-source-derived-unregistered";
  readonly hardwareValidated = false;
  #context: Readonly<AkitsuContext>;
  #layout: Readonly<AkitsuReplyLayout>;
  #state: "ready" | "waiting" | "failed" | "disconnected" = "ready";
  #pending?: PendingRead;
  #nextToken = 1;

  constructor(context: AkitsuContext, layout: AkitsuReplyLayout) {
    this.#context = checkedAkitsuContext(context);
    this.#layout = checkedAkitsuReplyLayout(layout);
  }

  get state() { return this.#state; }
  get pendingCount() { return this.#pending ? 1 : 0; }

  beginRead(selection: AkitsuReplayRead, now: number, timeoutMs = 1000) {
    if (this.#state !== "ready") throw new ArbiterStudioR01Error("STATE", `Replay is ${this.#state}`);
    boundedInteger(now, 0, Number.MAX_SAFE_INTEGER, "time");
    boundedInteger(timeoutMs, 1, 60000, "timeout milliseconds");
    boundedInteger(now + timeoutMs, 0, Number.MAX_SAFE_INTEGER, "deadline");
    boundedInteger(this.#nextToken, 1, Number.MAX_SAFE_INTEGER, "replay token");
    const context = this.#context;
    const layout = this.#layout;
    let data: Uint8Array;
    let decode: (frame: AkitsuFrame) => unknown;
    switch (selection.kind) {
      case "scalar": {
        const field = selection.field;
        data = encodeAkitsuScalarRead(context, field);
        decode = frame => decodeAkitsuScalarReply(context, field, frame, layout);
        break;
      }
      case "dpi": data = encodeAkitsuDpiRead(context); decode = frame => decodeAkitsuDpiReply(context, frame, layout); break;
      case "activeStage": data = encodeAkitsuActiveStageRead(context); decode = frame => decodeAkitsuActiveStageReply(context, frame, layout); break;
      case "button": {
        const button = selection.button;
        data = encodeAkitsuButtonRead(context, button);
        decode = frame => decodeAkitsuButtonReply(context, button, frame, layout);
        break;
      }
      case "identity": data = encodeAkitsuIdentityRead(); decode = frame => decodeAkitsuIdentityReply(frame, layout); break;
      case "profile": data = encodeAkitsuProfileRead(); decode = frame => decodeAkitsuProfileReply(frame, layout); break;
      case "dpiColors": data = encodeAkitsuDpiColorsRead(context); decode = frame => decodeAkitsuDpiColorsReply(context, frame, layout); break;
      default: throw new ArbiterStudioR01Error("ENUM", "Unknown replay read selection");
    }
    const token = this.#nextToken++;
    const deadline = now + timeoutMs;
    this.#pending = { token, startedAt: now, deadline, decode };
    this.#state = "waiting";
    return { token, reportId: 0, data, deadline, qualification: this.qualification };
  }

  acceptReply(token: number, frame: AkitsuFrame, now: number) {
    const pending = this.#requirePending(token);
    boundedInteger(now, 0, Number.MAX_SAFE_INTEGER, "time");
    if (now < pending.startedAt) {
      this.#pending = undefined;
      this.#state = "failed";
      throw new ArbiterStudioR01Error("TIME_ORDER", "Replay time moved before the request");
    }
    if (now >= pending.deadline) {
      this.#pending = undefined;
      this.#state = "failed";
      throw new ArbiterStudioR01Error("TIMEOUT", "Replay reply arrived after its deadline");
    }
    this.#pending = undefined;
    try {
      const result = pending.decode(frame);
      this.#state = "ready";
      return { result, qualification: this.qualification, wireCorrelationProven: false, hardwareValidated: false };
    } catch (error) {
      this.#state = "failed";
      throw error;
    }
  }

  failRead(token: number, reason: string): never {
    this.#requirePending(token);
    this.#pending = undefined;
    this.#state = "failed";
    throw new ArbiterStudioR01Error("READ_FAILED", reason);
  }

  disconnect(): void {
    this.#pending = undefined;
    this.#state = "disconnected";
  }

  #requirePending(token: number): PendingRead {
    if (this.#state === "disconnected") throw new ArbiterStudioR01Error("DISCONNECTED", "Replay is disconnected");
    if (!this.#pending || this.#state !== "waiting") throw new ArbiterStudioR01Error("STATE", "No pending replay read");
    if (token !== this.#pending.token) throw new ArbiterStudioR01Error("TOKEN", "Stale replay token");
    return this.#pending;
  }
}
