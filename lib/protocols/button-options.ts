/** Project available bindings while preserving at least one left-click action. */
export function buttonActionRow<T extends { current: string }>(
  row: T,
  leftCount: number,
  actions: readonly { id: string }[]
): Omit<T, 'options'> & { options: string[] } {
  return {
    ...row,
    options:
      leftCount === 0
        ? [...new Set([row.current, 'mouse.left'])]
        : row.current === 'mouse.left' && leftCount === 1
          ? ['mouse.left']
          : actions.map(action => action.id)
  };
}

export function basicButtonRow(row: { id: number; data: readonly number[] }, leftCount: number) {
  return {
    id: row.id,
    current: row.data[0],
    options:
      leftCount === 0
        ? [...new Set([row.data[0], 1])]
        : row.data[0] === 1 && leftCount === 1
          ? [1]
          : [1, 2, 3, 4, 5]
  };
}
