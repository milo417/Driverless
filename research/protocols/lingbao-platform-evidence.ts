// Source classifications only; no device registration or transport selection.
export type LingbaoPlatform = "qmk-current" | "hud" | "hua" | "huc" | "legacy-keyboard" | "unknown";

export const LINGBAO_WEB_EVIDENCE = Object.freeze([
  Object.freeze({ model: "M5 Pro Max", platform: "qmk-current", host: "qmk.top", hardwareValidated: false }),
  Object.freeze({ model: "M5 Max+", platform: "hud", host: "hud.lingbaoes.com", hardwareValidated: false }),
  Object.freeze({ model: "M9 Pro Max", platform: "hua", host: "hua.lingbaoes.com", hardwareValidated: false }),
  Object.freeze({ model: "M9 Ultra", platform: "huc", host: "huc.lingbaoes.com", hardwareValidated: false }),
] as const);

export function classifyLingbaoPlatform(input: string): LingbaoPlatform {
  let url: URL;
  try { url = new URL(input); } catch { return "unknown"; }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return "unknown";
  const hosts: Readonly<Record<string, LingbaoPlatform>> = {
    "qmk.top": "qmk-current", "hud.lingbaoes.com": "hud", "hua.lingbaoes.com": "hua",
    "huc.lingbaoes.com": "huc", "hub.lingbaoes.com": "legacy-keyboard",
  };
  return Object.hasOwn(hosts, url.hostname) ? hosts[url.hostname] : "unknown";
}

export function lingbaoWebEvidence(model: string) {
  return LINGBAO_WEB_EVIDENCE.find(item => item.model === model);
}
