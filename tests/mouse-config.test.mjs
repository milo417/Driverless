import assert from "node:assert/strict";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
const vite = await createServer({ appType: "custom", configFile: false, root, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true } });
after(() => vite.close());
const { DEMO_CAPABILITIES, MOUSE_PROFILES, createDemoConfig, createUnverifiedCapabilities, getProfileCapabilities, validateMouseConfig, diffMouseConfig, canWriteToDevice } = await vite.ssrLoadModule("/lib/mouse-config.ts");
const copyCaps = () => structuredClone(DEMO_CAPABILITIES);
const issueAt = (issues, path, code) => issues.some((issue) => issue.path === path && (!code || issue.code === code));

test("the editable demo stays local, and every named hardware profile starts without values or write permission", () => {
  assert.deepEqual(validateMouseConfig(createDemoConfig(), DEMO_CAPABILITIES), []);
  assert.equal(canWriteToDevice(DEMO_CAPABILITIES), false);
  // Flipping a preview flag cannot promote a demo into a hardware adapter.
  assert.equal(canWriteToDevice({ ...DEMO_CAPABILITIES, writeToDevice: true, verifiedAdapter: true }), false);
  for (const profile of MOUSE_PROFILES.filter((item) => item.id !== "demo")) {
    const caps = getProfileCapabilities(profile.id);
    assert.equal(canWriteToDevice(caps), false);
    assert.equal(caps.dpi.access, "unverified");
    assert.equal(caps.dpi.maxStages, 0);
    assert.deepEqual(caps.pollingRate.options, []);
  }
  assert.equal(canWriteToDevice({ ...createUnverifiedCapabilities(), writeToDevice: true }), false);
});

test("demo drafts are isolated from one another and do not mutate capability definitions", () => {
  const first = createDemoConfig(); const second = createDemoConfig();
  first.dpi.stages[0] = 900;
  first.buttons.left.type = "disabled";
  assert.equal(second.dpi.stages[0], 400);
  assert.equal(second.buttons.left.type, "mouse");
  const caps = getProfileCapabilities("demo");
  caps.dpi.range.max = 1;
  assert.equal(DEMO_CAPABILITIES.dpi.range.max, 26000);
});

test("a DPI edit must obey increments and keep the selected stage present", () => {
  const config = createDemoConfig();
  config.dpi.stages = [125, 800]; config.dpi.activeStage = 4;
  const issues = validateMouseConfig(config, DEMO_CAPABILITIES);
  assert.ok(issueAt(issues, "dpi.stages.0", "range"));
  assert.ok(issueAt(issues, "dpi.activeStage", "reference"));
  config.dpi.stages = [100, 26000]; config.dpi.activeStage = 1;
  assert.deepEqual(validateMouseConfig(config, DEMO_CAPABILITIES), []);
  config.dpi.stages[0] = Number.NaN;
  assert.ok(issueAt(validateMouseConfig(config, DEMO_CAPABILITIES), "dpi.stages.0", "range"));
});

test("a connection-specific polling list rejects rates that the sensor may theoretically support", () => {
  const config = createDemoConfig(); const caps = copyCaps();
  caps.pollingRate.options = [125, 250, 500, 1000];
  config.pollingRate = 8000;
  assert.ok(issueAt(validateMouseConfig(config, caps), "pollingRate", "option"));
});

test("unknown read-only values remain displayable but any edit to those capabilities is rejected", () => {
  const baseline = createDemoConfig(); const next = structuredClone(baseline); const caps = createUnverifiedCapabilities();
  assert.deepEqual(validateMouseConfig(next, caps, baseline), []);
  next.dpi.stages[1] = 1200;
  next.motionSync = true;
  const issues = validateMouseConfig(next, caps, baseline);
  assert.deepEqual(issues.map((issue) => issue.group).sort(), ["dpi", "motionSync"]);
  assert.ok(issues.every((issue) => issue.code === "unavailable"));
  caps.motionSync.access = "unsupported";
  assert.ok(issueAt(validateMouseConfig(next, caps, baseline), "motionSync", "unavailable"));
});

test("dirty changes have stable paths, ignore key order, and clear when the user restores a value", () => {
  const baseline = createDemoConfig(); const next = structuredClone(baseline);
  next.buttons.left = { action: "left", type: "mouse" };
  assert.deepEqual(diffMouseConfig(baseline, next), []);
  next.power.sleepMinutes = 10;
  next.dpi.stages[1] = 1200;
  assert.deepEqual(diffMouseConfig(baseline, next).map(({ group, path }) => ({ group, path })), [
    { group: "dpi", path: "dpi.stages" }, { group: "power", path: "power.sleepMinutes" },
  ]);
  const changes = diffMouseConfig(baseline, next);
  next.dpi.stages[1] = 1600;
  assert.deepEqual(changes[0].after, [400, 1200, 1600, 3200, 6400]);
  next.dpi.stages[1] = 800; next.power.sleepMinutes = 5;
  assert.deepEqual(diffMouseConfig(baseline, next), []);
});

test("a button remap can swap primary click but cannot remove the final primary click", () => {
  const config = createDemoConfig();
  config.buttons.left = { type: "disabled" };
  assert.ok(issueAt(validateMouseConfig(config, DEMO_CAPABILITIES), "buttons", "primary-click"));
  config.buttons.right = { type: "mouse", action: "left" };
  assert.deepEqual(validateMouseConfig(config, DEMO_CAPABILITIES), []);
});

test("macro drafts require paired inputs, bounded delays and valid button references", () => {
  const config = createDemoConfig();
  config.macros = [{ id: "one", name: "Example", repeat: 1, events: [{ type: "key-down", key: "K" }, { type: "delay", ms: 25 }, { type: "key-up", key: "K" }] }];
  config.buttons.back = { type: "macro", macroId: "one" };
  assert.deepEqual(validateMouseConfig(config, DEMO_CAPABILITIES), []);
  config.macros[0].events.pop();
  assert.ok(issueAt(validateMouseConfig(config, DEMO_CAPABILITIES), "macros.0.events", "structure"));
  config.macros[0].events.push({ type: "key-up", key: "K" });
  config.macros[0].events[1].ms = Infinity;
  assert.ok(issueAt(validateMouseConfig(config, DEMO_CAPABILITIES), "macros.0.events.1", "range"));
  config.macros = [];
  assert.ok(issueAt(validateMouseConfig(config, DEMO_CAPABILITIES), "buttons.back", "reference"));
});

test("deleting a macro cannot leave a dangling reference in a locked button mapping", () => {
  const baseline = createDemoConfig();
  baseline.macros = [{ id: "one", name: "Example", repeat: 1, events: [{ type: "key-down", key: "K" }, { type: "key-up", key: "K" }] }];
  baseline.buttons.back = { type: "macro", macroId: "one" };
  const caps = copyCaps(); caps.buttons.access = "read-only";
  const config = structuredClone(baseline); config.macros = [];
  assert.ok(issueAt(validateMouseConfig(config, caps, baseline), "buttons.back", "reference"));
});

test("invalid saved JSON produces an actionable validation issue instead of crashing", () => {
  assert.ok(validateMouseConfig(null, DEMO_CAPABILITIES).length);
  assert.ok(validateMouseConfig({ dpi: {}, macros: null }, DEMO_CAPABILITIES).length);
  const config = createDemoConfig(); config.macros = [null];
  assert.ok(issueAt(validateMouseConfig(config, DEMO_CAPABILITIES), "macros.0", "structure"));
});
