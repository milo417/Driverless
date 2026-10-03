import type { RuntimeAdapterMatch } from '../lib/protocols/runtime';
import type { DeviceSnapshot } from '../lib/hid';
import type { DeviceErrorData } from '../lib/protocols/core/device-error';
import type { RazerDeviceState } from '../lib/protocols/razer-session';
import type { WriteResult } from '../lib/protocols/write-result';
export const BRIDGE_PROTOCOL: 2;
export const NATIVE_CALL_TIMEOUT_MS: 1800;
export const SEMANTIC_OPERATION_TIMEOUT_MS: 300000;
export const CLIENT_OPERATION_TIMEOUT_MS: 305000;
export const MAX_STREAM_LINE_BYTES: 32768;
export const MAX_STREAM_BYTES: 262144;
export const MAX_STREAM_FRAMES: 32;
export const MAX_OPERATION_IDS: 256;
export const BRIDGE_ID_PATTERN: RegExp;
export type Source = 'native' | 'mock';
export interface Metadata {
  vendorId: number;
  productId: number;
  usagePage: number;
  usage: number;
  interfaceNumber: number;
  releaseNumber: number;
  busType: number;
}
export interface Candidate extends Metadata {
  id: string;
}
export interface Inspection {
  schemaVersion: 1;
  kind: 'driverless-native-descriptor';
  source: Source;
  capturedAt: string;
  qualification: 'unverified';
  candidate: Metadata;
  descriptor: { hex: string; byteLength: number; sha256: string; possiblyTruncated: boolean };
}
export interface NativeSelection {
  selectionId: string;
  snapshot: DeviceSnapshot;
  adapter: RuntimeAdapterMatch;
}
export interface PairReply {
  protocol: 2;
  source: Source;
  sessionId: string;
  expiresAt: string;
}
export interface CandidatesReply {
  source: Source;
  candidates: Candidate[];
  expiresAt: string;
}
export interface InspectionReply {
  source: Source;
  inspection: Inspection;
  selection: NativeSelection | null;
  admissionError?: { code: 'native_admission_failed'; message: string };
  expiresAt: string;
}
export interface StateReply {
  protocol: 2;
  source: Source;
  generation: string;
  operationId: string;
  observedRevision: string;
  state: RazerDeviceState;
  expiresAt: string;
}
export interface SessionFailure {
  error: 'session_failed';
  message: string;
  protocol: 2;
  source: Source;
  operationId: string;
  generation: string | null;
  deviceError: DeviceErrorData;
  expiresAt: string | null;
}
export type WriteFrame = { protocol: 2; source: Source; generation: string; operationId: string } & (
  | { type: 'phase'; phase: 'checking' | 'sending' | 'verifying' }
  | { type: 'result'; result: WriteResult<RazerDeviceState>; observedRevision: string; expiresAt: string }
  | { type: 'error'; error: DeviceErrorData; observedRevision: string | null; expiresAt: string | null }
);
export type WriteMethod =
  'setDpi' | 'setDpiStage' | 'setDpiTable' | 'setActiveDpiStage' | 'setPollingRate' | 'setSettingGroup';
export function exactKeys(value: unknown, required: string[], optional?: string[]): boolean;
export function isMetadata(value: unknown): value is Metadata;
export function isCandidate(value: unknown): value is Candidate;
export function isInspection(value: unknown): value is Inspection;
export function isPairReply(value: unknown): value is PairReply;
export function isCandidatesReply(value: unknown, source: Source): value is CandidatesReply;
export function isNativeSelection(value: unknown): value is NativeSelection;
export function isInspectionReply(
  value: unknown,
  candidate: Candidate,
  source: Source
): value is InspectionReply;
export function isNativeState(value: unknown): value is RazerDeviceState;
export function isDeviceError(value: unknown): value is DeviceErrorData;
export function isWriteResult(value: unknown): value is WriteResult<RazerDeviceState>;
export function isStateReply(
  value: unknown,
  source: Source,
  operationId: string,
  generation?: string
): value is StateReply;
export function isSessionFailure(
  value: unknown,
  source: Source,
  operationId: string,
  generation?: string
): value is SessionFailure;
export function isWriteFrame(
  value: unknown,
  source: Source,
  generation: string,
  operationId: string
): value is WriteFrame;
