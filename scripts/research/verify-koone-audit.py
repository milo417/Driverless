#!/usr/bin/env python3
"""Verify the frozen KO-ONE audit against local originals; no network or HID IO."""

import sys

sys.dont_write_bytecode = True

import argparse
import hashlib
import json
from pathlib import Path


EXPECTED_OPERATIONS = {
    "firmware", "battery", "profile", "polling-rate", "dpi-stage", "dpi-stages"
}
EXPECTED_CAPTURE_INDICES = {0, 4, 5, 38, 43, 44}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def capture_spans(text):
    """Return each top-level array item's character offsets, end exclusive."""
    decoder = json.JSONDecoder()
    start = text.index("[") + 1
    spans = []
    while True:
        while start < len(text) and text[start] in " \t\r\n,":
            start += 1
        require(start < len(text), "Unterminated capture array")
        if text[start] == "]":
            return spans
        _, end = decoder.raw_decode(text, start)
        spans.append((start, end))
        start = end


def verify(repo, author_project, pipeline):
    audit_path = repo / "research/artifacts/koone-protocol-audit.json"
    audit = json.loads(audit_path.read_text(encoding="utf-8"))
    require(audit.get("schemaVersion") == 1, "Unsupported KO-ONE audit schema")
    require(audit.get("id") == "koone-r11-protocol-audit", "Unexpected audit ID")
    roots = {"driverless": repo, "author-project": author_project, "pipeline": pipeline}
    sources = {}
    data = {}
    require(len(audit["sources"]) == 17, "Expected the 17 reviewed source files")
    for source in audit["sources"]:
        sid = source["id"]
        relative = Path(source["path"])
        require(sid not in sources, f"Duplicate source ID: {sid}")
        require(source["root"] in roots, f"Unknown source root: {sid}")
        require(not relative.is_absolute() and ".." not in relative.parts,
                f"Source must be relative to its declared root: {sid}")
        content = (roots[source["root"]] / relative).read_bytes()
        require(sha256(content) == source["sha256"], f"Source SHA-256 mismatch: {sid}")
        require(len(content) == source["bytes"], f"Source byte count mismatch: {sid}")
        require(len(content.splitlines()) == source["lines"], f"Source line count mismatch: {sid}")
        sources[sid] = source
        data[sid] = content

    reference_count = 0
    line_range_count = 0
    byte_range_count = 0

    def check_references(value):
        nonlocal reference_count, line_range_count, byte_range_count
        if isinstance(value, list):
            for item in value:
                check_references(item)
        elif isinstance(value, dict):
            if "source" in value and "sha256" in value:
                sid = value["source"]
                require(sid in sources, f"Unknown evidence source: {sid}")
                source = sources[sid]
                require(value["sha256"] == source["sha256"], f"Evidence SHA mismatch: {sid}")
                reference_count += 1
                if "lines" in value:
                    first, last = value["lines"]
                    require(type(first) is int and type(last) is int
                            and 1 <= first <= last <= source["lines"],
                            f"Invalid inclusive line range: {sid}")
                    line_range_count += 1
                if "fileByteRange" in value:
                    first, last = value["fileByteRange"]
                    require(type(first) is int and type(last) is int
                            and 0 <= first < last <= source["bytes"],
                            f"Invalid end-exclusive file byte range: {sid}")
                    # Byte coordinates must not split a UTF-8 code point.
                    data[sid][:first].decode("utf-8")
                    data[sid][first:last].decode("utf-8")
                    byte_range_count += 1
            for item in value.values():
                check_references(item)

    check_references(audit)
    capture_text = data["r11-capture"].decode("utf-8")
    captures = json.loads(capture_text)
    spans = capture_spans(capture_text)
    require(len(captures) == len(spans) == 49, "Expected the 49 original capture responses")
    fixture = json.loads(data["driverless-fixture"])
    require(fixture["provenance"]["sourceSha256"] == sources["r11-capture"]["sha256"],
            "Fixture provenance does not name the verified original capture")
    require(len(fixture["frames"]) == 6, "Expected six sanitized fixture frames")
    fixture_frames = {frame["captureIndex"]: frame for frame in fixture["frames"]}
    require(set(fixture_frames) == EXPECTED_CAPTURE_INDICES, "Unexpected fixture capture indices")
    reads = audit["reads"]
    require(len(reads) == 6 and {row["operation"] for row in reads} == EXPECTED_OPERATIONS,
            "Expected exactly the six reviewed read operations")
    require({row["capturedResponse"]["captureIndex"] for row in reads} == EXPECTED_CAPTURE_INDICES,
            "Audit capture indices differ from the fixture")

    for row in reads:
        operation = row["operation"]
        recorded = row["capturedResponse"]
        index = recorded["captureIndex"]
        capture = captures[index]
        frame = fixture_frames[index]
        require(frame["operation"] == operation, f"Fixture operation mismatch: {operation}")
        request = bytearray(64)
        for key, value in capture["query"].items():
            offset = int(key)
            require(0 <= offset < 64 and type(value) is int and 0 <= value <= 255,
                    f"Invalid original request map: {operation}")
            request[offset] = value
        response = bytes.fromhex(capture["resp_full"])
        require(len(response) == recorded["reportBytes"] == 64,
                f"Response report size mismatch: {operation}")
        require(bytes(frame["request"]) == request, f"Fixture request differs from original map: {operation}")
        require(bytes(frame["response"]) == response, f"Fixture response differs from original bytes: {operation}")
        require(sha256(request) == row["requestSha256"], f"Request SHA mismatch: {operation}")
        require(sha256(response) == recorded["sha256"], f"Response SHA mismatch: {operation}")
        require(request[:8].hex(" ") == row["requestPrefixHex"], f"Request prefix mismatch: {operation}")
        require(request[3] == row["requestLength"] and request[4] == int(row["page"], 16)
                and request[5] == int(row["command"], 16), f"Request fields mismatch: {operation}")
        require(row["requestIndex"] == (request[6] if request[4] == 1 else None),
                f"Request index mismatch: {operation}")
        require(response[0] == int(recorded["status"], 16)
                and response[3] == recorded["argumentLength"], f"Response fields mismatch: {operation}")
        require(response[:6 + response[3]].hex(" ") == recorded["prefixHex"],
                f"Response prefix mismatch: {operation}")
        require(recorded["captureName"] == capture["name"], f"Capture name mismatch: {operation}")
        start, end = spans[index]
        expected_bytes = [len(capture_text[:start].encode("utf-8")),
                          len(capture_text[:end].encode("utf-8"))]
        expected_lines = [capture_text.count("\n", 0, start) + 1,
                          capture_text.count("\n", 0, end) + 1]
        evidence = recorded["evidence"]
        require(evidence["source"] == "r11-capture" and evidence["fileByteRange"] == expected_bytes,
                f"Capture object byte coordinates mismatch: {operation}")
        require(evidence["lines"] == expected_lines, f"Capture object line coordinates mismatch: {operation}")
        hex_position = capture_text.index('"resp_full"', start, end)
        require(recorded["hexFieldLine"] == capture_text.count("\n", 0, hex_position) + 1,
                f"Capture hex field line mismatch: {operation}")

    return {
        "result": "passed", "audit": str(audit_path), "sourcesVerified": len(sources),
        "evidenceReferencesVerified": reference_count, "lineRangesVerified": line_range_count,
        "fileByteRangesVerified": byte_range_count, "requestMapsVerified": len(reads),
        "originalResponsesVerified": len(reads), "fixtureFramesVerified": len(fixture_frames),
        "captureLocationsVerified": len(reads), "hardwareAccess": False,
    }


def main():
    repo = Path(__file__).resolve().parents[2]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--author-project", type=Path, required=True,
                        help="Local TD013_KO-ONE_8K author-project root")
    parser.add_argument("--pipeline", type=Path,
                        default=repo / ".mouselab-local/pipelines/eloshapes-20260907",
                        help="Local acquisition pipeline root (defaults to this repository's EloShapes run)")
    args = parser.parse_args()
    try:
        result = verify(repo, args.author_project.resolve(), args.pipeline.resolve())
    except (OSError, ValueError, KeyError, TypeError, IndexError) as error:
        print(f"KO-ONE audit verification failed: {error}", file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
