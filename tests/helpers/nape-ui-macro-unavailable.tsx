export function HardwareMacrosControl(): never {
  throw new Error('Macro controls are outside this Nape setting-group test.');
}
export function MacroDraftDownloads({ cache }: { cache: Map<unknown, unknown> }) {
  if (cache.size) throw new Error('Macro drafts are outside this Nape setting-group test.');
  return null;
}
