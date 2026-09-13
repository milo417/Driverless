#!/usr/bin/env python3
"""Bounded public HTML intake; parses saved comparisons without vendor JS.

Default mode is offline. --fetch downloads missing comparison pages only;
--refresh refreshes every planned page. No assets, APIs, auth or retry loops.
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import subprocess
import unicodedata
import urllib.error
import urllib.parse
import urllib.request

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_PLAN = ROOT / "research/sources/eloshapes-batch-20260909.json"
DEFAULT_CACHE = ROOT / ".mouselab-local/eloshapes-batch-20260909"
DEFAULT_OUTPUT = ROOT / "research/artifacts/eloshapes-batch-20260909.json"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, msg, headers, newurl):
        return None


def displayed_path(path: Path) -> str:
    return str(path.relative_to(ROOT)) if path.is_relative_to(ROOT) else str(path)


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def normalized(value: str) -> str:
    # Only case/Unicode/whitespace: retain +, hyphens, generation and variant text.
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", value).casefold())


class ComparisonTable(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.rows: list[list[str]] = []
        self.row: list[str] | None = None
        self.cell: list[str] | None = None

    def handle_starttag(self, tag: str, attrs: list) -> None:
        if tag == "tr":
            self.row = []
        if tag in ("td", "th") and self.row is not None:
            self.cell = []

    def handle_data(self, value: str) -> None:
        if self.cell is not None:
            self.cell.append(value)

    def handle_endtag(self, tag: str) -> None:
        if tag in ("td", "th") and self.cell is not None and self.row is not None:
            self.row.append(" ".join(" ".join(self.cell).split()))
            self.cell = None
        if tag == "tr" and self.row is not None:
            self.rows.append(self.row)
            self.row = None


def parse_comparison(data: bytes) -> dict:
    parser = ComparisonTable()
    parser.feed(data.decode("utf-8"))
    names = next((row[1:] for row in parser.rows if row and row[0] == "" and all(row[1:]) and len(row) > 1), None)
    sensor = [row[1:] for row in parser.rows if row and row[0] == "Name"]
    mcus = [row[1:] for row in parser.rows if row and row[0] == "MCU"]
    if not names or len(sensor) != 1 or len(mcus) != 1 or len(names) != len(sensor[0]) or len(names) != len(mcus[0]):
        raise ValueError("Expected one aligned public model/sensor/MCU comparison table; no data inferred from assets or descriptions.")
    if len({normalized(name) for name in names}) != len(names):
        raise ValueError("Duplicate model columns in one comparison.")
    return {"models": names, "sensorRow": sensor[0], "mcuRow": mcus[0]}


def runtime_candidates() -> list:
    # Execute only this repository's modules, not downloaded manufacturer code.
    js = """import {createServer} from 'vite';
const server=await createServer({configFile:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false}});
try {const module=await server.ssrLoadModule('/lib/protocols/adapter-metadata.ts');process.stdout.write(JSON.stringify(module.ADAPTER_CANDIDATES));} finally {await server.close();}
"""
    result = subprocess.run(["node", "--input-type=module", "-e", js], cwd=ROOT, text=True, capture_output=True, check=True, timeout=45)
    return json.loads(result.stdout)


def compact_candidate(row: dict) -> dict:
    return {key: row[key] for key in ("vendorId", "productId", "model", "adapterId", "connection", "hardwareVerified")}


def main() -> None:
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--plan", type=Path, default=DEFAULT_PLAN)
    args.add_argument("--cache", type=Path, default=DEFAULT_CACHE)
    args.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    args.add_argument("--fetch", action="store_true", help="fetch missing public comparison pages")
    args.add_argument("--refresh", action="store_true", help="refresh all planned comparison pages")
    args.add_argument("--max-requests", type=int, default=20)
    options = args.parse_args()
    if not 0 <= options.max_requests <= 20:
        args.error("--max-requests must be between 0 and 20")
    plan = json.loads(options.plan.read_text())
    options.cache.mkdir(parents=True, exist_ok=True)
    sources, models, requests = [], {}, 0
    for entry in plan["sources"]:
        url = urllib.parse.urlparse(entry["url"])
        if url.scheme != "https" or url.netloc != "www.eloshapes.com" or url.path != "/mouse/compare" or url.username or url.password:
            raise ValueError("Only explicitly planned public EloShapes comparison URLs are allowed.")
        if Path(entry["cache"]).name != entry["cache"]:
            raise ValueError("Cache names must be plain filenames.")
        path = options.cache / entry["cache"]
        record = {"id": entry["id"], "url": entry["url"], "cachedFile": displayed_path(path)}
        try:
            if options.refresh or (options.fetch and not path.exists()):
                if requests >= options.max_requests:
                    raise ValueError("Request budget exhausted; no additional requests sent.")
                requests += 1
                request = urllib.request.Request(entry["url"], headers={"User-Agent": "Driverless-source-intake/1.0"})
                # No authentication, JS execution, asset traversal or retries.
                with urllib.request.build_opener(NoRedirect()).open(request, timeout=30) as response:
                    data = response.read(2_000_001)
                    if len(data) > 2_000_000:
                        raise ValueError("Page exceeded the bounded 2 MB intake limit.")
                    if response.geturl() != entry["url"]:
                        raise ValueError("Unexpected comparison URL redirect.")
                    path.write_bytes(data)
            data = path.read_bytes()
            table = parse_comparison(data)
            record.update({"status": "parsed-public-html", "observedAt": dt.datetime.fromtimestamp(path.stat().st_mtime, dt.timezone.utc).isoformat(), "sha256": sha(data), "bytes": len(data), "table": table})
            for name, sensor, mcu in zip(table["models"], table["sensorRow"], table["mcuRow"], strict=True):
                key = normalized(name)
                row = models.setdefault(key, {"model": name, "observations": []})
                row["observations"].append({"sourceId": entry["id"], "url": entry["url"], "observedSensor": sensor, "observedMcu": mcu})
        except (OSError, ValueError) as error:
            record.update({"status": "not-parsed", "error": str(error), "retryAttempted": False})
        sources.append(record)

    candidates = runtime_candidates()
    catalog_path = ROOT / "data/upstream/openmouse-catalog.json"
    catalog = json.loads(catalog_path.read_text())
    brands = json.loads((ROOT / "research/artifacts/brand-driver-sources.json").read_text())
    acquisition = json.loads((ROOT / "research/artifacts/official-web-acquisition-20260909.json").read_text())
    for row in models.values():
        key = normalized(row["model"])
        brand = next((name for name in sorted(plan["familyLeads"], key=len, reverse=True) if key.startswith(normalized(name))), None)
        if brand is None:
            raise ValueError(f"No explicit driver-source lead for {row['model']}")
        lead = plan["familyLeads"][brand]
        row["brand"] = brand
        row["mcuSpecificity"] = "unspecified" if any(x["observedMcu"].startswith("Unspecified") or x["observedMcu"] in ("-", "") for x in row["observations"]) else "listed-part-number"
        row["observationConflict"] = len({(x["observedMcu"], x["observedSensor"]) for x in row["observations"]}) != 1
        source_rows = [x for x in catalog["records"] if normalized(x["model"]) == key or normalized(f"{x['brand']} {x['model']}") == key]
        row["catalogRows"] = [{"id": x["id"], "model": x["model"], "protocol": x["protocol"], "identityKind": x["identityKind"], "identifiers": x["identifiers"], "sourceUrl": x["sourceUrl"]} for x in source_rows]
        row["exactLabelRuntimeCandidates"] = [compact_candidate(x) for x in candidates if normalized(x["model"]) == key]
        aliases = plan.get("similarLabelLeads", {}).get(row["model"], [])
        row["similarLabelRuntimeLeads"] = [compact_candidate(x) for x in candidates if any(normalized(x["model"]) == normalized(alias) for alias in aliases)]
        row["similarLabelsAreVerifiedAliases"] = False
        usb = {(i["vendorId"], i["productId"]) for x in source_rows if x["identityKind"] in ("usb-product", "receiver", "receiver-or-accessory", "vendor-declared-transport") for i in x["identifiers"]}
        row["catalogUsbRuntimeOverlaps"] = [compact_candidate(x) for x in candidates if (x["vendorId"], x["productId"]) in usb]
        row["runtimeConclusion"] = "exact-label-candidate-recheck-feature-scope" if row["exactLabelRuntimeCandidates"] else "catalog-usb-overlap-requires-model-identity-check" if row["catalogUsbRuntimeOverlaps"] else "similar-runtime-label-requires-variant-and-brand-identity-check" if row["similarLabelRuntimeLeads"] else "no-exact-label-or-catalog-usb-runtime-candidate"
        row["driverLeads"] = []
        for url in lead["driverUrls"]:
            brand_matches = [x["id"] for x in brands["brands"] if any(s["url"] == url for s in x.get("primarySources", [])) or any(s["url"] == url for s in x.get("web", {}).get("entrypoints", []))]
            files = [x for x in acquisition["files"] if x["url"] == url and x.get("status") == 200]
            source_links = [x for x in acquisition["files"] if x.get("sourceUrl") == url]
            row["driverLeads"].append({"url": url, "role": "official-driver-or-configurator-lead", "freshlyFetchedInThisIntake": False, "priorBrandSourceEntries": brand_matches, "priorAcquiredSourceHashes": sorted({x["sha256"] for x in files if x.get("sha256")}), "priorAcquisitionLinkReferences": len(source_links), "supportingSourceArtifacts": plan.get("driverSourceArtifacts", {}).get(url, []), "modelCoverageConfirmedByThisIntake": False})
        existing = bool(row["exactLabelRuntimeCandidates"])
        next_step = "An exact-label runtime candidate already exists. Check its actual USB/descriptor/firmware and requested feature scope before extending the existing driver; this intake does not request another session." if existing else lead["next"]
        if row["similarLabelRuntimeLeads"]:
            next_step = "Resolve the recorded similar runtime labels as exact aliases or distinct hardware variants first, before adding another implementation. " + next_step
        row["implementationQueue"] = {"priority": 3 if existing else lead["priority"], "workKind": "existing-runtime-scope-check" if existing else "model-identity-join" if row["similarLabelRuntimeLeads"] else "protocol-source-to-runtime", "existingLocalSourceFiles": [path for path in lead["sourceFiles"] if (ROOT / path).exists()], "next": next_step}
        row["protocolEstablishedFromMcu"] = False
        row["hardwareVerified"] = False

    output = {"schemaVersion": 1, "id": plan["id"], "scope": plan["scope"], "method": "Parse visible server-rendered comparison table cells from bounded anonymous HTTPS GETs; never run vendor scripts. Join only exact normalized model labels and separately record source USB overlaps. Driver URLs come from earlier source artifacts and explicit leads, not a new compatibility verification.", "networkRequestsThisRun": requests, "counts": {"sources": len(sources), "parsedSources": sum(s["status"] == "parsed-public-html" for s in sources), "uniqueModels": len(models), "distinctObservedMcuLabels": len({x["observedMcu"] for row in models.values() for x in row["observations"]}), "observationConflicts": sum(row["observationConflict"] for row in models.values())}, "inputs": {"plan": displayed_path(options.plan), "planSha256": sha(options.plan.read_bytes()), "catalogCommit": catalog["commit"], "catalogSha256": sha(catalog_path.read_bytes()), "runtimeMetadata": "lib/protocols/adapter-metadata.ts", "runtimeMetadataSha256": sha((ROOT / "lib/protocols/adapter-metadata.ts").read_bytes()), "runtimeCandidateCount": len(candidates)}, "sources": sources, "models": sorted(models.values(), key=lambda row: (row["implementationQueue"]["priority"], row["brand"], row["model"])), "limits": ["EloShapes MCU/sensor values are third-party catalog observations, not vendor firmware evidence.", "An unspecified MCU remains unspecified; it is never filled from another model.", "Shared MCU, sensor, driver host, brand or source USB overlap does not establish a compatible packet protocol.", "Only five selected comparison pages are fetched; this is a representative batch, not the full EloShapes catalog.", "Official driver links retain prior-source provenance; this intake does not download or run drivers."]}
    options.output.parent.mkdir(parents=True, exist_ok=True)
    options.output.write_text(json.dumps(output, ensure_ascii=False, indent=2) + "\n")
    markdown = ["# EloShapes representative MCU and sensor intake", "", f"{len(models)} distinct model labels from {output['counts']['parsedSources']} public comparison pages; {output['counts']['distinctObservedMcuLabels']} distinct MCU labels. The exact observed cells, source URLs/hashes, prior driver-source links and runtime cross-checks are in [{options.output.name}]({options.output.name}).", "", "MCU and sensor names are catalog observations. They do not establish compatible reports, firmware or runtime support. Unspecified values remain unspecified. Similar model labels remain identity leads until confirmed.", "", "| Model | Observed MCU | Observed sensor | Next work |", "| --- | --- | --- | --- |"]
    for row in output["models"]:
        observation = row["observations"][0]
        work = row["implementationQueue"]["workKind"]
        markdown.append(f"| [{row['model']}]({observation['url']}) | {observation['observedMcu']} | {observation['observedSensor']} | {work} |")
    markdown += ["", "## Implementation queue", ""]
    for brand in sorted({row["brand"] for row in output["models"]}):
        pending = [row for row in output["models"] if row["brand"] == brand and row["implementationQueue"]["workKind"] != "existing-runtime-scope-check"]
        if pending:
            markdown.append(f"- **{brand}** — {plan['familyLeads'][brand]['next']} Driver lead: [{brand}]({plan['familyLeads'][brand]['driverUrls'][0]}).")
    markdown += ["", "## Reproduce", "", "```sh", "# Offline: reparse the saved public pages and refresh the current runtime comparison.", "python3 scripts/research/eloshapes-intake.py --max-requests 0", "# Fetch missing pages only; one request per planned page, no retries or redirects.", "python3 scripts/research/eloshapes-intake.py --fetch --max-requests 5", "```", "", "Raw pages stay in the ignored local research cache. The collector never executes page scripts, loads site assets, calls hidden data APIs, downloads drivers, or touches HID devices. The previous browse-page/asset limitation is avoided by using the ordinary public comparison pages, not by bypassing access controls.", ""]
    options.output.with_suffix(".md").write_text("\n".join(markdown))
    print(json.dumps({"output": str(options.output), "requests": requests, **output["counts"]}, ensure_ascii=False))
    if output["counts"]["parsedSources"] != len(sources):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
