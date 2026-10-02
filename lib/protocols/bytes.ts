/** Compare stored bytes using the left input's native every semantics, without copying. */
export function sameBytes(
  left: readonly number[] | Uint8Array,
  right: readonly number[] | Uint8Array
): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}
