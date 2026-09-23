import { RealforceR01Error } from "./realforce-r01-codec.ts";

type Node = { name: string; text: string; children: Node[]; start: number; end: number };

function invalid(message: string): never {
  throw new RealforceR01Error("xml", message);
}

function unescapeText(text: string): string {
  if (/&(?!amp;|lt;|gt;|quot;|apos;)/.test(text)) invalid("Unsupported XML entity");
  const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
  return text.replace(/&(amp|lt|gt|quot|apos);/g, (_, key: string) => entities[key]);
}

// Bounded, attribute-free subset used by the two supplied Profile.xml files.
export function parseBuiltinMouseProfile(bytes: Uint8Array) {
  if (!(bytes instanceof Uint8Array) || bytes.length === 0 || bytes.length > 65536) {
    invalid("Profile size must be 1..65536 bytes");
  }
  const raw = new Uint8Array(bytes);
  let xml: string;
  try { xml = new TextDecoder("utf-8", { fatal: true }).decode(raw); }
  catch { return invalid("Invalid UTF-8 profile"); }
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(xml)) invalid("Invalid XML control character");
  const declaration = /^\s*<\?xml\s+version="1\.0"\s+encoding="utf-8"\s*\?>/i.exec(xml);
  let cursor = declaration?.[0].length ?? 0;
  const roots: Node[] = [];
  const stack: Node[] = [];
  let count = 0;
  while (cursor < xml.length) {
    if (xml[cursor] !== "<") {
      const next = xml.indexOf("<", cursor);
      const end = next < 0 ? xml.length : next;
      const text = unescapeText(xml.slice(cursor, end));
      if (stack.length === 0) {
        if (text.trim()) invalid("Text outside root");
      } else stack[stack.length - 1].text += text;
      cursor = end;
      continue;
    }
    const close = /^<\/([A-Za-z_][\w.-]*)\s*>/.exec(xml.slice(cursor));
    if (close) {
      const node = stack.pop();
      if (!node || node.name !== close[1]) invalid("Mismatched closing tag");
      cursor += close[0].length;
      node.end = cursor;
      if (node.children.length > 0 && node.text.trim()) invalid("Mixed content is unsupported");
      continue;
    }
    const open = /^<([A-Za-z_][\w.-]*)\s*(\/?)>/.exec(xml.slice(cursor));
    if (!open) invalid("Attributes, declarations, comments and DTDs are unsupported");
    if (++count > 1024 || stack.length >= 16) invalid("Profile structure limit exceeded");
    const node: Node = { name: open[1], text: "", children: [], start: cursor, end: cursor + open[0].length };
    if (stack.length > 0) stack[stack.length - 1].children.push(node);
    else roots.push(node);
    cursor += open[0].length;
    if (!open[2]) stack.push(node);
  }
  if (stack.length || roots.length !== 1 || roots[0].name !== "MouseProfile") invalid("Expected one MouseProfile root");
  const root = roots[0];
  function scalar(name: string): string {
    const nodes = root.children.filter(n => n.name === name);
    if (nodes.length !== 1 || nodes[0].children.length) invalid(`Expected one scalar ${name}`);
    return nodes[0].text.trim();
  }
  function hex(name: string, width: number): number {
    const value = scalar(name);
    if (!new RegExp(`^[0-9a-fA-F]{${width}}$`).test(value)) invalid(`Invalid ${name}`);
    return Number.parseInt(value, 16);
  }
  if (scalar("Type") !== "Mouse") invalid("Profile is not a mouse profile");
  const modelNumber = scalar("ModelNumber");
  const vendorId = hex("VendorID", 4);
  const productId = hex("ProductID", 4);
  const interfaceNumber = hex("InterfaceID", 2);
  const multi = scalar("MultiDeviceModel");
  if (multi !== "true" && multi !== "false") invalid("Invalid MultiDeviceModel");
  const interpreted = new Set(["Type", "Name", "ModelNumber", "VendorID", "ProductID",
    "InterfaceID", "MultiDeviceModel", "ProfileExt", "ProfileVersion"]);
  return {
    kind: "builtin-mouse-profile" as const,
    raw, modelNumber, vendorId, productId, interfaceNumber,
    name: scalar("Name"), profileExtension: scalar("ProfileExt"),
    profileVersion: scalar("ProfileVersion"), multiDeviceModel: multi === "true",
    matchesFrozenIdentity: vendorId === 0x0853 && interfaceNumber === 3 &&
      ((modelNumber === "M01U" && productId === 0x014c) || (modelNumber === "M02U" && productId === 0x0158)),
    uninterpreted: root.children.filter(n => !interpreted.has(n.name))
      .map(n => ({ name: n.name, xml: xml.slice(n.start, n.end) })),
    hardwareQualified: false as const,
  };
}
