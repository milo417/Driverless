import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";

import { createServer } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
const vite = await createServer({
  appType: "custom",
  configFile: false,
  root,
  resolve: { alias: { "@": root } },
  server: { middlewareMode: true },
});

after(async () => {
  await vite.close();
});

async function readCssTree(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const contents = await Promise.all(
    entries.map(async (entry) => {
      const entryPath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        return readCssTree(entryPath);
      }
      return entry.name.endsWith(".css") ? readFile(entryPath, "utf8") : "";
    }),
  );
  return contents.join("\n");
}

test("emits the catalog's animation and scrolling utilities", async () => {
  const css = await readCssTree(path.join(root, "dist-website/client"));

  assert.match(css, /--tw-enter-opacity/);
  assert.match(css, /scrollbar-width:\s*thin/);
  assert.match(css, /scrollbar-gutter:\s*stable/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
});


test("translations preserve device identifiers and translate compound status and errors", async () => {
  const { translate } = await vite.ssrLoadModule("/lib/i18n.tsx");
  assert.equal(translate("连接你的鼠标", "en"), "Connect your mouse");
  assert.equal(translate("连接你的鼠标", "zh"), "连接你的鼠标");
  assert.equal(translate("ATK ZERO 361D:0100", "en"), "ATK ZERO 361D:0100");
  assert.equal(translate("USB 标识 · 候选 USB 组合", "en"), "USB IDs, Candidate USB combinations");
  assert.equal(translate("请求超时，输入已保留，可以安全重试。", "en"), "Request timed out. Your entries are saved; you can retry safely.");
});
