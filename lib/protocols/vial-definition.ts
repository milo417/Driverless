import xz from 'xz-decompress';
import { VIAL_DEFINITION_MAX_BYTES, VIAL_DEFINITION_MAX_JSON_BYTES } from './vial-codec';

export async function decompressVialDefinition(bytes: Uint8Array, signal?: AbortSignal): Promise<unknown> {
  if (
    bytes.length < 24 ||
    bytes.length > VIAL_DEFINITION_MAX_BYTES ||
    ![0xfd, 0x37, 0x7a, 0x58, 0x5a, 0].every((byte, index) => bytes[index] === byte)
  ) {
    throw new Error('Vial returned an invalid XZ keyboard definition.');
  }
  signal?.throwIfAborted();
  const compressed = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    }
  });
  const reader = new xz.XzReadableStream(compressed).getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  let finished = false;
  try {
    for (;;) {
      signal?.throwIfAborted();
      const { done, value } = await reader.read();
      signal?.throwIfAborted();
      if (done) {
        finished = true;
        break;
      }
      length += value.byteLength;
      if (length > VIAL_DEFINITION_MAX_JSON_BYTES) {
        throw new Error('The expanded Vial definition exceeds the supported size.');
      }
      chunks.push(value);
    }
    const decoded = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      decoded.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(decoded));
  } catch (error) {
    if (signal?.aborted) {
      throw error;
    }
    throw new Error(
      `The Vial keyboard definition could not be decoded: ${error instanceof Error ? error.message : String(error)}`
    );
  } finally {
    if (!finished) {
      await reader.cancel().catch(() => undefined);
    }
    reader.releaseLock();
  }
}
