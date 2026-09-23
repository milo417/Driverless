import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { loadSpeedlinkTypeScript } from "./helpers/speedlink-r01-loader.mjs";

const api = await loadSpeedlinkTypeScript("research/protocols/speedlink-r01-velox-offline.ts");
const source = readFileSync(new URL("./fixtures/speedlink-r01-velox-config.xml", import.meta.url));
const read = api.readVeloxOfflineConfiguration;
const parse = api.parseVeloxOrdinaryOutputFrame;
const marker = api.inspectVeloxRateReplyMarker;
const change = (from, to) => Buffer.from(source.toString().replace(from, to));
const error = (code) => (value) => value instanceof api.VeloxParseError && value.code === code;
// Independent literals from the recorded native builder, never a codec round trip.
const golden = () => {
  const bytes = new Uint8Array(65);
  bytes.set([0, 0x84, 0, 0x82, 4, 3]);
  bytes[64] = 0x94;
  return bytes;
};

test("the config fixture is an exact frozen source copy", () => {
  assert.equal(source.length, 527);
  assert.equal(createHash("sha256").update(source).digest("hex"), api.VELOX_EVIDENCE.configSha256);
  assert.match(source.toString(), /VID_A8A4&PID_2255&MI_02/);
});
test("USB and 2.4G remain separate config declarations", () => {
  const result = read(source);
  assert.equal(result.deviceType, 101);
  assert.equal(result.version, "1.2.5");
  assert.deepEqual(result.connections.map((item) => [item.mode, item.description, item.vendorId, item.productId, item.interfaceNumber]),
    [[0, "USB", 0xa8a4, 0x2255, 2], [1, "2.4G TYPE-A", 0xa8a5, 0x2255, 2]]);
  assert.ok(result.connections.every((item) => item.evidenceLevel === "configuration-declaration"));
});
test("unknown quoted attributes and leaf nodes are preserved without expansion", () => {
  const modified = change('value="0"', 'value="0" unknown="&future;"');
  const result = read(Buffer.from(modified.toString().replace("</config>", '<opaque value="x"/></config>')));
  assert.equal(result.connections[0].attributes.unknown, "&future;");
  assert.match(Buffer.from(result.copySourceBytes()).toString(), /<opaque value="x"\/>/);
});
test("config snapshots are detached for both Buffer and Uint8Array", () => {
  for (const input of [Buffer.from(source), Uint8Array.from(source)]) {
    const result = read(input);
    input.fill(0);
    result.copySourceBytes().fill(0);
    assert.deepEqual(Buffer.from(result.copySourceBytes()), source);
    assert.ok(Object.isFrozen(result.connections[0].attributes));
  }
});
test("duplicate attributes and duplicate mode declarations fail", () => {
  assert.throws(() => read(change('value="0"', 'value="0" value="0"')), error("duplicate-attribute"));
  assert.throws(() => read(change('value="1"', 'value="0"')), error("identity-declaration"));
});
test("cross-connection VID, PID and interface mutations are rejected", () => {
  for (const [from, to] of [['vid="A8A4"', 'vid="A8A5"'], ['pid="2255"', 'pid="2256"'], ["MI_02", "MI_01"]]) {
    assert.throws(() => read(change(from, to)), error("identity-declaration"));
  }
});
test("name, type, package version and description must remain the assigned declarations", () => {
  for (const [from, to] of [["speedlink VELOX", "Other"], ['device_type="101"', 'device_type="102"'], ['version="1.2.5"', 'version="1.2.6"'], ['desc="USB"', 'desc="Wireless"']]) {
    assert.throws(() => read(change(from, to)), error("identity-declaration"));
  }
});
test("truncation and mismatched or duplicate roots fail", () => {
  assert.throws(() => read(source.subarray(0, source.length - 9)), error("structure"));
  assert.throws(() => read(change("</device>", "</wrong>")), error("structure"));
  assert.throws(() => read(Buffer.concat([source, Buffer.from("<config/>")])), error("structure"));
});
test("external declarations and processing instructions are never interpreted", () => {
  for (const insertion of ['<!DOCTYPE config SYSTEM "file:///not-read">', '<?external ignored?>', '<!--unsupported-->']) {
    assert.throws(() => read(change("<config>", insertion + "<config>")), error("syntax"));
  }
});
test("bad config byte length, UTF-8, NUL and type fail", () => {
  assert.throws(() => read(new Uint8Array(8193)), error("input-size"));
  assert.throws(() => read(new Uint8Array()), error("input-size"));
  assert.throws(() => read(Uint8Array.of(0xff)), error("encoding"));
  assert.throws(() => read(Buffer.concat([source, Buffer.from([0])])), error("encoding"));
  assert.throws(() => read("config"), error("input-type"));
});
test("single quotes, attribute whitespace and connection declaration order are accepted", () => {
  const lines = source.toString().split("\n");
  [lines[4], lines[5]] = [lines[5], lines[4]];
  const result = read(Buffer.from(lines.join("\n").replace(/="([^"]*)"/g, " = '$1'").replace(/<\?xml[^>]*>/, "")));
  assert.deepEqual(result.connections.map((item) => item.mode), [0, 1]);
});
test("fixed non-default report-rate frame has independently expected fields", () => {
  const result = parse(golden());
  assert.equal(result.reportId, "unproven");
  assert.equal(result.prefixByteRaw, 0);
  assert.equal(result.sourceFrameLength, 65);
  assert.equal(result.operation, "report-rate-request");
  assert.equal(result.selectorBitsRaw, 2);
  assert.equal(result.commandRaw, 0x82);
  assert.equal(result.subcommandRaw, 4);
  assert.equal(result.rateParameterRaw, 3);
  assert.equal(result.rateParameterObservedInUi, true);
  assert.equal(result.rateUnits, "unknown");
  assert.equal(result.connectionBinding, "unproven");
});
test("all selector bit patterns and UI rate boundaries follow literal vectors", () => {
  for (const [header, rate, checksum, selector] of [[4, 1, 0x16, 0], [0x44, 4, 0xd3, 1], [0xc4, 2, 0x55, 3]]) {
    const bytes = new Uint8Array(65);
    bytes.set([0, header, 0, 0x82, 4, rate]);
    bytes[64] = checksum;
    const result = parse(bytes);
    assert.equal(result.selectorBitsRaw, selector);
    assert.equal(result.rateParameterRaw, rate);
  }
});
test("unobserved parameter values remain raw instead of becoming supported rates", () => {
  const bytes = golden();
  bytes[5] = 255;
  bytes[64] = 0x98;
  const result = parse(bytes);
  assert.equal(result.rateParameterRaw, 255);
  assert.equal(result.rateParameterObservedInUi, false);
});
test("unknown body bytes including the tail survive intact", () => {
  const bytes = golden();
  bytes[6] = 0xfe;
  bytes[63] = 0x91;
  bytes[64] = 5;
  const result = parse(bytes);
  assert.deepEqual(result.copyFrameBytes(), bytes);
  assert.equal(result.copyBodyBytes()[5], 0xfe);
  assert.equal(result.copyBodyBytes()[62], 0x91);
});
test("unknown command and subcommand remain opaque", () => {
  const command = golden();
  command[3] = 0x83;
  command[64] = 0x93;
  assert.equal(parse(command).operation, "unknown");
  assert.equal(parse(command).rateParameterRaw, null);
  const subcommand = golden();
  subcommand[4] = 5;
  subcommand[64] = 0x93;
  assert.equal(parse(subcommand).operation, "unknown");
});
test("all shorter output lengths and capability padding are rejected", () => {
  for (let length = 0; length < 65; length++) assert.throws(() => parse(golden().slice(0, length)), error("input-size"));
  assert.throws(() => parse(new Uint8Array(66)), error("input-size"));
});
test("the drain-dependent prefix is preserved while body checksum corruption fails", () => {
  const bytes = golden();
  bytes[0] = 1;
  assert.equal(parse(bytes).prefixByteRaw, 1);
  assert.equal(parse(bytes).reportId, "unproven");
  bytes[0] = 0;
  bytes[10] = 1;
  assert.throws(() => parse(bytes), error("checksum"));
  assert.throws(() => parse([0]), error("input-type"));
});
test("frame snapshots cannot be changed by later input or returned-copy mutation", () => {
  const input = Buffer.from(golden());
  const result = parse(input);
  input.fill(0);
  result.copyFrameBytes().fill(0);
  result.copyBodyBytes().fill(0);
  assert.deepEqual(result.copyFrameBytes(), golden());
});
test("the vendor response marker never qualifies a device ACK or post-write state", () => {
  const reply = new Uint8Array(64);
  reply[2] = 0x81;
  const result = marker(reply);
  assert.equal(result.vendorCallerMarkerMatched, true);
  assert.equal(result.ackValidated, false);
  assert.equal(result.requestCorrelation, "unproven");
  assert.equal(result.writeState, "unknown");
  assert.equal(result.persistence, "unproven");
});
test("unknown reply markers and raw reply bytes are preserved without guessed checksum", () => {
  const reply = new Uint8Array(64).fill(0xc3);
  const result = marker(reply);
  assert.equal(result.markerRaw, 0xc3);
  assert.equal(result.vendorCallerMarkerMatched, false);
  reply.fill(0);
  result.copyReplyBytes().fill(0);
  assert.equal(result.copyReplyBytes()[63], 0xc3);
});
test("normalized reply length is independent from Windows output length", () => {
  for (const length of [0, 1, 63, 65, 66]) assert.throws(() => marker(new Uint8Array(length)), error("input-size"));
});
test("the distinct 21-byte Feature API wrapper result does not imply ordinary-frame support", () => {
  assert.equal(api.classifyVeloxFeatureWrapperReturn(21).status, "setfeature-api-success");
  assert.equal(api.classifyVeloxFeatureWrapperReturn(-1).status, "setfeature-api-failure");
  for (const raw of [0, 1, 64, 65]) assert.equal(api.classifyVeloxFeatureWrapperReturn(raw).status, "unrecognized-native-result");
  assert.equal(api.classifyVeloxFeatureWrapperReturn(21).ackValidated, false);
  assert.equal(api.classifyVeloxFeatureWrapperReturn(21).writeState, "unknown");
});
test("invalid native return values are rejected without coercion", () => {
  for (const value of [NaN, Infinity, 1.5, 2147483648, -2147483649, "21"]) {
    assert.throws(() => api.classifyVeloxFeatureWrapperReturn(value), error("native-result"));
  }
});
test("offline results retain all production, GET, freshness and persistence gates", () => {
  const evidence = api.VELOX_EVIDENCE;
  for (const key of ["writeBaselineEligible", "productionRegistered", "hardwareVerified"]) assert.equal(evidence[key], false);
  for (const key of ["independentGet", "freshness", "cacheExclusion", "devicePersistence", "connectionToReportBinding"]) assert.equal(evidence[key], "unproven");
});
