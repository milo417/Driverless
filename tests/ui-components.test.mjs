import assert from "node:assert/strict";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";

import { createServer } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
const vite = await createServer({
  optimizeDeps: { noDiscovery: true, include: [] },
  appType: "custom",
  configFile: false,
  root,
  resolve: { alias: { "@": root } },
  server: { middlewareMode: true },
});

after(async () => {
  await vite.close();
});

test("translations preserve device identifiers and translate compound status and errors", async () => {
  const { translate } = await vite.ssrLoadModule("/lib/i18n.tsx");
  assert.equal(translate("连接你的鼠标", "en"), "Connect your mouse");
  assert.equal(translate("连接你的鼠标", "zh"), "连接你的鼠标");
  assert.equal(translate("ATK ZERO 361D:0100", "en"), "ATK ZERO 361D:0100");
  assert.equal(translate("USB 标识 · 候选 USB 组合", "en"), "USB IDs, Candidate USB combinations");
  assert.equal(translate("请求超时，输入已保留，可以安全重试。", "en"), "Request timed out. Your entries are saved; you can retry safely.");
});
