#!/usr/bin/env python3
"""Render the editable Graphviz sources and add accessible SVG metadata.

Requires Python 3 and Graphviz on PATH (or an explicit --dot executable).
PNG previews additionally require rsvg-convert on PATH. This script only writes
its own diagrams; no Python packages or external image assets are required.
"""
from __future__ import annotations

import argparse
from pathlib import Path
import shutil
import subprocess
import xml.etree.ElementTree as ET

SVG = "http://www.w3.org/2000/svg"
ET.register_namespace("", SVG)
ET.register_namespace("xlink", "http://www.w3.org/1999/xlink")

TEXT = {
    "zh": (
        "Driverless 工作原理",
        "网页控制面板通过设备协议适配器和浏览器 WebHID 与鼠标、键盘或接收器固件通信。居中的双向箭头表示请求与响应经过同一条完整通信链路。",
    ),
    "en": (
        "How Driverless works",
        "The web control panel communicates with mouse, keyboard or receiver firmware through a device protocol adapter and browser WebHID. Centered double-headed arrows show requests and replies traveling through the same complete communication chain.",
    ),
}

WRITE_TEXT = {
    "zh": ("一次设置变更的写入与核对", "读取当前值后，由用户确认变更，再向设备发送一次写入并读回核对。一致时标为已确认并更新面板当前值；虚线回路表示用户再次编辑时回到确认变更。不一致或超时时状态未确认，流程在此结束，不会自动重试或恢复。"),
    "en": ("Write and verify one setting change", "Read current values, obtain the user's confirmation, send one write to the device, then read back and compare. A match is confirmed and updates the current panel value. The dashed loop returns to confirmation only when the user edits again. A mismatch or timeout leaves the state unconfirmed and ends the flow without automatic retry or restore."),
}

HOSTING_TEXT = {
    "zh": ("网站与数据托管结构", "浏览器向 Cloudflare Worker 请求网页和同源 API。Worker 通过带服务认证的私有连接转发到 VPS 上的 Node.js API，后者访问 PostgreSQL。往返箭头表示请求与响应；设备通信仍在浏览器与 USB 设备之间。"),
    "en": ("Website and data hosting", "The browser requests pages and same-origin APIs from a Cloudflare Worker. The Worker forwards API requests over an authenticated private connection to the Node.js API on a VPS, which accesses PostgreSQL. Double arrows show requests and responses. Hardware communication stays between the browser and the USB device."),
}

CONTRIBUTION_TEXT = {
    "zh": ("设备报告从提交到公开摘要", "用户预览内容并同意提交后，服务端校验内容，按设备描述指纹归组，同时保存完整的私有报告并立即更新公开摘要。摘要包含 USB 编号、计数、研究状态等有限字段，其他用户可以查询。管理员读取私有报告后可以更新公开字段；完整报告不会随之公开。"),
    "en": ("From a device report to a public summary", "After the user previews and consents, the server validates the submission and groups it by device-descriptor fingerprint. It saves the full report privately and immediately updates a public summary containing limited fields such as USB IDs, counts and research status. Other users query that summary. Admins can read the private report and update public fields; the full report remains private."),
}

DIAGRAM_TEXT = {
    "how-it-works": TEXT,
    "setting-write": WRITE_TEXT,
    "hosting": HOSTING_TEXT,
    "contribution-flow": CONTRIBUTION_TEXT,
}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dot", default="dot", help="Graphviz executable name or path (default: dot on PATH)")
    parser.add_argument("--previews", action="store_true", help="also render PNG previews using rsvg-convert on PATH")
    parser.add_argument("--kind", action="append", choices=tuple(DIAGRAM_TEXT), help="render only this diagram kind; repeat to select several (default: all)")
    args = parser.parse_args()
    dot = shutil.which(args.dot)
    if dot is None:
        parser.error(f"Graphviz executable not found: {args.dot}. Install Graphviz or pass --dot /path/to/dot.")
    rsvg_convert = shutil.which("rsvg-convert") if args.previews else None
    if args.previews and rsvg_convert is None:
        parser.error("PNG previews require rsvg-convert on PATH. Install librsvg or omit --previews.")
    source_dir = Path(__file__).resolve().parent
    output_dir = source_dir.parents[1] / "public" / "diagrams"
    output_dir.mkdir(parents=True, exist_ok=True)
    preview_dir = source_dir / "previews"
    if args.previews:
        preview_dir.mkdir(parents=True, exist_ok=True)
    for kind in dict.fromkeys(args.kind or DIAGRAM_TEXT):
        for source in sorted(source_dir.glob(f"{kind}-*.dot")):
            stem = source.stem
            locale, layout = stem.rsplit("-", 2)[1:]
            width = 320 if layout == "mobile" else 720
            destination = output_dir / f"{stem}.svg"
            subprocess.run([dot, "-Tsvg", str(source), "-o", str(destination)], check=True)
            shutil.copyfile(source, output_dir / source.name)
            root = ET.parse(destination).getroot()
            _, _, natural_width, natural_height = map(float, root.attrib["viewBox"].split())
            height = round(width * natural_height / natural_width)
            root.set("width", str(width))
            root.set("height", str(height))
            root.set("role", "img")
            root.set("aria-labelledby", f"{stem}-title {stem}-desc")
            root.set("preserveAspectRatio", "xMidYMid meet")
            title, description = DIAGRAM_TEXT[kind][locale]
            for tag, identifier, text in (("title", "title", title), ("desc", "desc", description)):
                element = ET.Element(f"{{{SVG}}}{tag}", {"id": f"{stem}-{identifier}"})
                element.text = text
                root.insert(0 if tag == "title" else 1, element)
            family = "PingFang SC, Microsoft YaHei, Noto Sans CJK SC, sans-serif" if locale == "zh" else "Arial, Helvetica, sans-serif"
            for text_element in root.iter(f"{{{SVG}}}text"):
                text_element.set("font-family", family)
            ET.ElementTree(root).write(destination, encoding="utf-8", xml_declaration=True)
            smallest_font = min(float(text.attrib["font-size"]) for text in root.iter(f"{{{SVG}}}text"))
            print(f"{stem}: {width} × {height}px; viewBox {natural_width:g} × {natural_height:g}; smallest visible type {smallest_font * width / natural_width:.1f}px")
            if args.previews:
                preview = preview_dir / f"{stem}.png"
                subprocess.run([rsvg_convert, "-f", "png", "-o", str(preview), str(destination)], check=True)


if __name__ == "__main__":
    main()
