/**
 * Driverless's UI capability model. No HID access or device commands belong here.
 * A demo configuration is an example in browser memory, never a device readback.
 */
export type LocalizedText = { zh: string; en: string };
export type CapabilityAccess = "unsupported" | "unverified" | "read-only" | "editable";
export type CapabilityGroup = "dpi" | "pollingRate" | "lod" | "motionSync" | "angleSnapping" | "debounce" | "buttons" | "macros" | "lighting" | "power";
export type MouseButtonId = "left" | "right" | "middle" | "back" | "forward" | "dpi";
export type PointerButton = Exclude<MouseButtonId, "dpi">;
export type KeyModifier = "Control" | "Shift" | "Alt" | "Meta";
export type LodLevel = "low" | "medium" | "high";
export type LightingMode = "off" | "static" | "breathing" | "spectrum";
export type ButtonBinding =
  | { type: "mouse"; action: PointerButton }
  | { type: "keyboard"; key: string; modifiers: KeyModifier[] }
  | { type: "media"; action: "play-pause" | "next" | "previous" | "volume-up" | "volume-down" | "mute" }
  | { type: "dpi"; action: "cycle" | "up" | "down" }
  | { type: "macro"; macroId: string }
  | { type: "disabled" };
export type MacroEvent =
  | { type: "key-down" | "key-up"; key: string }
  | { type: "mouse-down" | "mouse-up"; button: PointerButton }
  | { type: "delay"; ms: number };
export interface MouseMacro { id: string; name: string; repeat: number; events: MacroEvent[] }
export interface MouseConfig {
  dpi: { stages: number[]; activeStage: number };
  pollingRate: number;
  lod: LodLevel;
  motionSync: boolean;
  angleSnapping: boolean;
  debounceMs: number;
  buttons: Record<MouseButtonId, ButtonBinding>;
  macros: MouseMacro[];
  lighting: { mode: LightingMode; color: string; brightness: number; speed: number };
  power: { sleepMinutes: number; lowPowerPercent: number };
}
export interface NumericRange { min: number; max: number; step: number }
export interface CapabilitySource { title: string; url: string; kind: "manufacturer" | "user-project" | "upstream-source" }
export interface CapabilityBase { access: CapabilityAccess; reason?: LocalizedText; sources?: readonly CapabilitySource[] }
export interface MouseCapabilities {
  mode: "demo" | "device";
  /** Requires a separately reviewed adapter and real hardware evidence. False for every shipped profile. */
  writeToDevice: boolean;
  verifiedAdapter: boolean;
  dpi: CapabilityBase & { range: NumericRange; maxStages: number };
  pollingRate: CapabilityBase & { options: readonly number[] };
  lod: CapabilityBase & { options: readonly LodLevel[] };
  motionSync: CapabilityBase;
  angleSnapping: CapabilityBase;
  debounce: CapabilityBase & { range: NumericRange };
  buttons: CapabilityBase & { ids: readonly MouseButtonId[]; bindingTypes: readonly ButtonBinding["type"][]; preservePrimaryClick: boolean };
  macros: CapabilityBase & { maxMacros: number; maxEvents: number; maxRepeat: number; delayRange: NumericRange };
  lighting: CapabilityBase & { modes: readonly LightingMode[]; brightnessRange: NumericRange; speedRange: NumericRange };
  power: CapabilityBase & { sleepRange: NumericRange; lowPowerRange: NumericRange };
}
export interface ValidationIssue { group: CapabilityGroup; path: string; code: "unavailable" | "range" | "option" | "structure" | "reference" | "primary-click"; message: LocalizedText }
export interface ConfigChange { group: CapabilityGroup; path: string; before: unknown; after: unknown }
export const CAPABILITY_GROUPS: readonly CapabilityGroup[] = ["dpi", "pollingRate", "lod", "motionSync", "angleSnapping", "debounce", "buttons", "macros", "lighting", "power"];
export const CAPABILITY_DESCRIPTIONS: Record<CapabilityGroup, { label: LocalizedText; description: LocalizedText }> = {
  dpi: { label: { zh: "DPI", en: "DPI" }, description: { zh: "每英寸移动对应的计数。可用范围、步进和档位数量取决于设备固件。", en: "Counts per inch of movement. Range, increments and stage count depend on device firmware." } },
  pollingRate: { label: { zh: "回报率", en: "Polling rate" }, description: { zh: "设备向电脑发送数据的频率。可用档位取决于鼠标、接收器、固件和连接方式。", en: "How often the device reports to the computer. Options depend on the mouse, receiver, firmware and connection." } },
  lod: { label: { zh: "抬升高度", en: "Lift-off distance" }, description: { zh: "抬起鼠标后停止追踪的高度。档位名称不代表所有鼠标具有相同的毫米数。", en: "The height at which tracking stops. A level does not represent the same millimeters on every mouse." } },
  motionSync: { label: { zh: "Motion Sync", en: "Motion Sync" }, description: { zh: "协调传感器采样与数据上报。是否可调需要传感器、固件和协议支持。", en: "Coordinates sensor samples with reports. An adjustable option needs sensor, firmware and protocol support." } },
  angleSnapping: { label: { zh: "直线修正", en: "Angle snapping" }, description: { zh: "将接近直线的移动修正为直线。只有设备确认支持时才可启用。", en: "Adjusts nearly straight movements toward a straight line. Available only when confirmed by the device adapter." } },
  debounce: { label: { zh: "按键去抖", en: "Debounce" }, description: { zh: "处理开关信号抖动的时间窗口。光学与机械开关的实现不同，不能套用统一范围。", en: "The window used to filter switch bounce. Optical and mechanical switches differ; there is no universal range." } },
  buttons: { label: { zh: "按键映射", en: "Button mapping" }, description: { zh: "为可编程按键分配操作。板载支持的操作和需要桌面软件的操作需要分别确认。", en: "Assign actions to programmable buttons. Onboard actions and actions requiring desktop software need separate verification." } },
  macros: { label: { zh: "宏", en: "Macros" }, description: { zh: "编辑按下、释放与延迟序列。事件上限、循环方式和板载存储因设备而异。", en: "Edit press, release and delay sequences. Event limits, repeat modes and onboard storage vary by device." } },
  lighting: { label: { zh: "灯光", en: "Lighting" }, description: { zh: "只控制实际存在且可编程的灯区。接收器状态灯与鼠标 RGB 灯区是不同能力。", en: "Only actual programmable lighting zones can be controlled. A receiver status LED is distinct from mouse RGB lighting." } },
  power: { label: { zh: "电源管理", en: "Power management" }, description: { zh: "休眠与低电量选项取决于固件。调高回报率可能增加功耗，但这里不估算续航。", en: "Sleep and low-battery options depend on firmware. Higher polling can increase power use; no battery-life estimate is inferred here." } },
};

const editable: CapabilityBase = { access: "editable" };
/** Synthetic complete feature set for exploring controls; not a specification of any product. */
export const DEMO_CAPABILITIES: MouseCapabilities = {
  mode: "demo", writeToDevice: false, verifiedAdapter: false,
  dpi: { ...editable, range: { min: 100, max: 26000, step: 50 }, maxStages: 5 },
  pollingRate: { ...editable, options: [125, 250, 500, 1000, 2000, 4000, 8000] },
  lod: { ...editable, options: ["low", "medium", "high"] },
  motionSync: { ...editable }, angleSnapping: { ...editable },
  debounce: { ...editable, range: { min: 0, max: 20, step: 1 } },
  buttons: { ...editable, ids: ["left", "right", "middle", "back", "forward", "dpi"], bindingTypes: ["mouse", "keyboard", "media", "dpi", "macro", "disabled"], preservePrimaryClick: true },
  macros: { ...editable, maxMacros: 8, maxEvents: 64, maxRepeat: 20, delayRange: { min: 1, max: 10000, step: 1 } },
  lighting: { ...editable, modes: ["off", "static", "breathing", "spectrum"], brightnessRange: { min: 0, max: 100, step: 1 }, speedRange: { min: 1, max: 5, step: 1 } },
  power: { ...editable, sleepRange: { min: 1, max: 30, step: 1 }, lowPowerRange: { min: 5, max: 50, step: 5 } },
};
export function createDemoConfig(): MouseConfig {
  return {
    dpi: { stages: [400, 800, 1600, 3200, 6400], activeStage: 1 }, pollingRate: 1000,
    lod: "low", motionSync: false, angleSnapping: false, debounceMs: 4,
    buttons: { left: { type: "mouse", action: "left" }, right: { type: "mouse", action: "right" }, middle: { type: "mouse", action: "middle" }, back: { type: "mouse", action: "back" }, forward: { type: "mouse", action: "forward" }, dpi: { type: "dpi", action: "cycle" } },
    macros: [], lighting: { mode: "off", color: "#91c33d", brightness: 70, speed: 3 }, power: { sleepMinutes: 5, lowPowerPercent: 15 },
  };
}
export function cloneMouseConfig(config: MouseConfig): MouseConfig { return structuredClone(config); }
export function createUnverifiedCapabilities(): MouseCapabilities {
  const capabilities = structuredClone(DEMO_CAPABILITIES);
  capabilities.mode = "device"; capabilities.writeToDevice = false; capabilities.verifiedAdapter = false;
  for (const group of CAPABILITY_GROUPS) capabilities[group].access = "unverified";
  // Unknown limits are deliberately empty, so a caller cannot accidentally present demo limits as hardware facts.
  capabilities.dpi.range = { min: 0, max: 0, step: 1 }; capabilities.dpi.maxStages = 0;
  capabilities.pollingRate.options = []; capabilities.lod.options = []; capabilities.debounce.range = { min: 0, max: 0, step: 1 };
  capabilities.buttons.ids = []; capabilities.buttons.bindingTypes = [];
  capabilities.macros.maxMacros = 0; capabilities.macros.maxEvents = 0; capabilities.macros.maxRepeat = 0;
  capabilities.macros.delayRange = { min: 0, max: 0, step: 1 };
  capabilities.lighting.modes = []; capabilities.lighting.brightnessRange = { min: 0, max: 0, step: 1 }; capabilities.lighting.speedRange = { min: 0, max: 0, step: 1 };
  capabilities.power.sleepRange = { min: 0, max: 0, step: 1 }; capabilities.power.lowPowerRange = { min: 0, max: 0, step: 1 };
  return capabilities;
}
export function canWriteToDevice(capabilities: MouseCapabilities): boolean {
  return capabilities.mode === "device" && capabilities.verifiedAdapter && capabilities.writeToDevice;
}

export type MouseProfileId = "demo" | "crdrako-ko-one" | "finalmouse-ulx";
export interface MouseProfile { id: MouseProfileId; name: LocalizedText; note: LocalizedText; sources: readonly CapabilitySource[] }
export const MOUSE_PROFILES: readonly MouseProfile[] = [
  { id: "demo", name: { zh: "完整功能演示", en: "Full feature demo" }, note: { zh: "示例能力集合，仅在浏览器中预览，不代表任何一款鼠标。", en: "An example feature set, previewed in your browser. It does not represent a specific mouse." }, sources: [] },
  { id: "crdrako-ko-one", name: { zh: "CRDRAKO KO-ONE", en: "CRDRAKO KO-ONE" }, note: { zh: "Driverless 已验证指定固件的有线与接收器连接；可用功能以连接后的实际读取为准。", en: "Driverless has verified wired and receiver connections on a specific firmware. Available controls depend on the connected device readback." }, sources: [{ title: "CRDRAKO panel", url: "https://preludia.net/panel/", kind: "user-project" }] },
  { id: "finalmouse-ulx", name: { zh: "Finalmouse ULX Sakura", en: "Finalmouse ULX Sakura" }, note: { zh: "官方资料声明支持 8000 Hz 无线；具体固件与可调选项待实机确认。", en: "Official specifications list 8000 Hz wireless; firmware and adjustable options await hardware verification." }, sources: [{ title: "Finalmouse ULX Sakura", url: "https://finalmouse.com/products/ulx-sakura", kind: "manufacturer" }, { title: "Finalmouse Xpanel", url: "https://xpanel.finalmouse.com/", kind: "manufacturer" }] },
];
/** Product selection supplies identity and evidence, never readback values or an unlocked adapter. */
export function getProfileCapabilities(profileId: string): MouseCapabilities {
  if (profileId === "demo") return structuredClone(DEMO_CAPABILITIES);
  const capabilities = createUnverifiedCapabilities();
  const profile = MOUSE_PROFILES.find((item) => item.id === profileId);
  if (profile) for (const group of CAPABILITY_GROUPS) capabilities[group].reason = profile.note;
  return capabilities;
}

const configGroup: Record<keyof MouseConfig, CapabilityGroup> = { dpi: "dpi", pollingRate: "pollingRate", lod: "lod", motionSync: "motionSync", angleSnapping: "angleSnapping", debounceMs: "debounce", buttons: "buttons", macros: "macros", lighting: "lighting", power: "power" };
function equalValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, index) => equalValue(item, b[index]));
  const left = Object.keys(a); const right = Object.keys(b);
  return left.length === right.length && left.every((key) => Object.prototype.hasOwnProperty.call(b, key) && equalValue((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]));
}
/** Diffs are semantic (object key order does not matter); arrays remain atomic ordered values. */
export function diffMouseConfig(before: MouseConfig, after: MouseConfig): ConfigChange[] {
  const changes: ConfigChange[] = [];
  const visit = (a: unknown, b: unknown, path: string, group: CapabilityGroup) => {
    if (equalValue(a, b)) return;
    if (a !== null && b !== null && typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) {
      for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) visit((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key], `${path}.${key}`, group);
    } else changes.push({ group, path, before: structuredClone(a), after: structuredClone(b) });
  };
  for (const key of Object.keys(configGroup) as (keyof MouseConfig)[]) visit(before[key], after[key], key, configGroup[key]);
  return changes;
}

function isRecord(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === "object" && !Array.isArray(value); }
function inRange(value: unknown, range: NumericRange): value is number {
  return typeof value === "number" && Number.isFinite(value) && Number.isInteger(value) && value >= range.min && value <= range.max && range.step > 0 && (value - range.min) % range.step === 0;
}
const pointerButtons: readonly PointerButton[] = ["left", "right", "middle", "back", "forward"];
const modifiers: readonly KeyModifier[] = ["Control", "Shift", "Alt", "Meta"];
const mediaActions = ["play-pause", "next", "previous", "volume-up", "volume-down", "mute"];
const validKey = (key: unknown): key is string => typeof key === "string" && /^[A-Za-z0-9][A-Za-z0-9 -]{0,31}$/.test(key);
/**
 * Checks a proposed draft and, when supplied, rejects edits to locked capabilities.
 * An unchanged baseline from a read-only device is allowed without inventing its limits.
 * An empty result validates the draft only; it is never permission to send HID reports.
 */
export function validateMouseConfig(config: MouseConfig, capabilities: MouseCapabilities, baseline?: MouseConfig): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const add = (group: CapabilityGroup, path: string, code: ValidationIssue["code"], zh: string, en: string) => issues.push({ group, path, code, message: { zh, en } });
  if (!isRecord(config)) {
    add("dpi", "config", "structure", "配置格式无效。", "Invalid configuration structure."); return issues;
  }
  if (!isRecord(config.dpi) || !Array.isArray(config.dpi.stages)) add("dpi", "dpi", "structure", "DPI 配置格式无效。", "Invalid DPI configuration.");
  if (!isRecord(config.buttons)) add("buttons", "buttons", "structure", "按键配置格式无效。", "Invalid button configuration.");
  if (!Array.isArray(config.macros)) add("macros", "macros", "structure", "宏必须为列表。", "Macros must be a list.");
  if (!isRecord(config.lighting)) add("lighting", "lighting", "structure", "灯光配置格式无效。", "Invalid lighting configuration.");
  if (!isRecord(config.power)) add("power", "power", "structure", "电源配置格式无效。", "Invalid power configuration.");
  if (issues.length) return issues;
  for (const key of Object.keys(config)) if (!Object.prototype.hasOwnProperty.call(configGroup, key)) add("dpi", key, "structure", "配置包含未知字段。", "Configuration contains an unknown field.");

  const changed = new Set<CapabilityGroup>(baseline ? diffMouseConfig(baseline, config).map((change) => change.group) : CAPABILITY_GROUPS);
  const check = (group: CapabilityGroup): boolean => {
    if (capabilities[group].access === "editable") return true;
    if (changed.has(group)) add(group, group, "unavailable", "此功能尚未开放编辑，修改未获准保存。", "This capability is not editable; the change cannot be saved.");
    return false;
  };
  const rangeCheck = (group: CapabilityGroup, path: string, value: unknown, range: NumericRange) => {
    if (!inRange(value, range)) add(group, path, "range", `请输入 ${range.min} 至 ${range.max} 之间、步进为 ${range.step} 的整数。`, `Use an integer from ${range.min} to ${range.max} in increments of ${range.step}.`);
  };
  if (check("dpi")) {
    if (config.dpi.stages.length < 1 || config.dpi.stages.length > capabilities.dpi.maxStages) add("dpi", "dpi.stages", "range", `DPI 档位数量应为 1 至 ${capabilities.dpi.maxStages}。`, `Use between 1 and ${capabilities.dpi.maxStages} DPI stages.`);
    config.dpi.stages.forEach((value, index) => rangeCheck("dpi", `dpi.stages.${index}`, value, capabilities.dpi.range));
    if (!Number.isInteger(config.dpi.activeStage) || config.dpi.activeStage < 0 || config.dpi.activeStage >= config.dpi.stages.length) add("dpi", "dpi.activeStage", "reference", "请选择存在的 DPI 档位。", "Choose an existing DPI stage.");
  }
  if (check("pollingRate") && !capabilities.pollingRate.options.includes(config.pollingRate)) add("pollingRate", "pollingRate", "option", "此回报率不在可用档位中。", "This polling rate is not an available option.");
  if (check("lod") && !capabilities.lod.options.includes(config.lod)) add("lod", "lod", "option", "请选择可用的抬升高度。", "Choose an available lift-off level.");
  for (const group of ["motionSync", "angleSnapping"] as const) if (check(group) && typeof config[group] !== "boolean") add(group, group, "structure", "此选项必须为开启或关闭。", "This option must be enabled or disabled.");
  if (check("debounce")) rangeCheck("debounce", "debounceMs", config.debounceMs, capabilities.debounce.range);

  const macroIds = new Set<string>();
  // IDs are collected before bindings so references can be checked independent of group order.
  for (const macro of config.macros) if (isRecord(macro) && typeof macro.id === "string") macroIds.add(macro.id);
  // A macro deletion must also preserve references from buttons that are read-only.
  if (changed.has("macros") && capabilities.buttons.access !== "editable") {
    for (const [button, binding] of Object.entries(config.buttons)) {
      if (isRecord(binding) && binding.type === "macro" && !macroIds.has(binding.macroId)) add("buttons", `buttons.${button}`, "reference", "此按键仍引用被删除的宏。", "This button still references a deleted macro.");
    }
  }
  if (check("buttons")) {
    for (const button of capabilities.buttons.ids) {
      const binding = config.buttons[button]; const bindingPath = `buttons.${button}`;
      if (!isRecord(binding) || !capabilities.buttons.bindingTypes.includes(binding.type)) { add("buttons", bindingPath, "option", "请选择支持的按键操作。", "Choose a supported button action."); continue; }
      switch (binding.type) {
        case "mouse": if (!pointerButtons.includes(binding.action)) add("buttons", bindingPath, "option", "鼠标按键操作无效。", "Invalid mouse button action."); break;
        case "dpi": if (!["cycle", "up", "down"].includes(binding.action) || ["unsupported", "unverified"].includes(capabilities.dpi.access)) add("buttons", bindingPath, "option", "DPI 操作不可用。", "The DPI action is unavailable."); break;
        case "media": if (!mediaActions.includes(binding.action)) add("buttons", bindingPath, "option", "媒体操作无效。", "Invalid media action."); break;
        case "keyboard": if (!validKey(binding.key) || !Array.isArray(binding.modifiers) || binding.modifiers.some((item) => !modifiers.includes(item)) || new Set(binding.modifiers).size !== binding.modifiers.length) add("buttons", bindingPath, "structure", "请输入有效的按键与修饰键组合。", "Enter a valid key and modifier combination."); break;
        case "macro": if (!macroIds.has(binding.macroId) || ["unsupported", "unverified"].includes(capabilities.macros.access)) add("buttons", bindingPath, "reference", "此按键引用的宏不存在或不可用。", "This button references a missing or unavailable macro."); break;
        case "disabled": break;
      }
    }
    for (const key of Object.keys(config.buttons)) if (!capabilities.buttons.ids.includes(key as MouseButtonId)) add("buttons", `buttons.${key}`, "option", "此按键不在设备的可编程按键中。", "This is not one of the device's programmable buttons.");
    if (capabilities.buttons.preservePrimaryClick && !capabilities.buttons.ids.some((id) => config.buttons[id]?.type === "mouse" && config.buttons[id]?.action === "left")) add("buttons", "buttons", "primary-click", "至少保留一个主点击按键。", "Keep at least one button assigned to primary click.");
  }
  if (check("macros")) {
    if (config.macros.length > capabilities.macros.maxMacros) add("macros", "macros", "range", `最多创建 ${capabilities.macros.maxMacros} 个宏。`, `Create at most ${capabilities.macros.maxMacros} macros.`);
    const seenIds = new Set<string>();
    config.macros.forEach((macro, index) => {
      const macroPath = `macros.${index}`;
      if (!isRecord(macro) || typeof macro.id !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(macro.id) || typeof macro.name !== "string" || !macro.name.trim() || macro.name.length > 60 || !Array.isArray(macro.events)) { add("macros", macroPath, "structure", "宏需要唯一标识、名称和事件列表。", "A macro needs a unique ID, a name and an event list."); return; }
      if (seenIds.has(macro.id)) add("macros", `${macroPath}.id`, "reference", "宏标识不能重复。", "Macro IDs must be unique.");
      seenIds.add(macro.id);
      if (!Number.isInteger(macro.repeat) || macro.repeat < 1 || macro.repeat > capabilities.macros.maxRepeat) add("macros", `${macroPath}.repeat`, "range", `循环次数应为 1 至 ${capabilities.macros.maxRepeat}。`, `Repeat count must be from 1 to ${capabilities.macros.maxRepeat}.`);
      if (!macro.events.length || macro.events.length > capabilities.macros.maxEvents) add("macros", `${macroPath}.events`, "range", `每个宏应包含 1 至 ${capabilities.macros.maxEvents} 个事件。`, `A macro must contain between 1 and ${capabilities.macros.maxEvents} events.`);
      const held = new Set<string>();
      macro.events.forEach((event, eventIndex) => {
        const eventPath = `${macroPath}.events.${eventIndex}`;
        if (!isRecord(event)) { add("macros", eventPath, "structure", "宏事件格式无效。", "Invalid macro event."); return; }
        if (event.type === "delay") { rangeCheck("macros", eventPath, event.ms, capabilities.macros.delayRange); return; }
        const isKey = event.type === "key-down" || event.type === "key-up";
        const isMouse = event.type === "mouse-down" || event.type === "mouse-up";
        if ((!isKey && !isMouse) || (isKey && !("key" in event && validKey(event.key))) || (isMouse && !("button" in event && pointerButtons.includes(event.button as PointerButton)))) { add("macros", eventPath, "structure", "宏事件操作无效。", "Invalid macro event action."); return; }
        const token = isKey ? `key:${"key" in event ? event.key : ""}` : `mouse:${"button" in event ? event.button : ""}`;
        if (event.type.endsWith("-down")) {
          if (held.has(token)) add("macros", eventPath, "structure", "按键尚未释放，不能再次按下。", "Release the key or button before pressing it again.");
          held.add(token);
        } else if (!held.delete(token)) add("macros", eventPath, "structure", "释放事件前需要对应的按下事件。", "A release event needs a matching press event.");
      });
      if (held.size) add("macros", `${macroPath}.events`, "structure", "宏结束前必须释放所有按键。", "Release all keys and buttons before the macro ends.");
    });
  }
  if (check("lighting")) {
    if (!capabilities.lighting.modes.includes(config.lighting.mode)) add("lighting", "lighting.mode", "option", "请选择可用的灯光模式。", "Choose an available lighting mode.");
    if (typeof config.lighting.color !== "string" || !/^#[0-9a-f]{6}$/i.test(config.lighting.color)) add("lighting", "lighting.color", "structure", "颜色应为六位十六进制色值。", "Use a six-digit hexadecimal color.");
    rangeCheck("lighting", "lighting.brightness", config.lighting.brightness, capabilities.lighting.brightnessRange);
    rangeCheck("lighting", "lighting.speed", config.lighting.speed, capabilities.lighting.speedRange);
  }
  if (check("power")) {
    rangeCheck("power", "power.sleepMinutes", config.power.sleepMinutes, capabilities.power.sleepRange);
    rangeCheck("power", "power.lowPowerPercent", config.power.lowPowerPercent, capabilities.power.lowPowerRange);
  }
  return issues;
}
