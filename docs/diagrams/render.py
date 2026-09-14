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

DIAGRAM_TEXT = {
    "how-it-works": {
        "zh": ("网页如何连接设备", "网页通过浏览器读取和修改你的鼠标或键盘设置。设备通信发生在你的电脑上。"),
        "en": ("How the page connects", "The page uses the browser to read and change mouse or keyboard settings. Device communication stays on your computer."),
    },
    "setting-write": {
        "zh": ("一次设置修改", "检查当前设置，你点击应用，网页发送修改并回读确认。结果一致时显示新值；结果未确认时需要重新读取。"),
        "en": ("One setting change", "Check current settings, choose Apply, send the change and read back. Matching values update the panel; an unconfirmed result needs another read."),
    },
    "hosting": {
        "zh": ("网站与数据", "浏览器连接 Cloudflare，页面由欧洲 VPS 渲染。VPS API 访问 PostgreSQL，数据库备份保存在私有 R2。"),
        "en": ("Website and data", "The browser connects to Cloudflare and pages are rendered on a European VPS. The VPS API accesses PostgreSQL, with database backups in private R2."),
    },
    "contribution-flow": {
        "zh": ("分享设备使用结果", "填写型号和使用结果，预览后提交。网站保存资料并更新公开摘要，帮助其他用户查询。"),
        "en": ("Share your device results", "Add your model and results, preview and submit. The website saves the details and updates a public summary to help other users."),
    },
    "support": {
        "zh": ("四种支持状态", "支持：可以读取和调节。实验性支持：可用但有已知问题。只读设备：不能调节。暂未接入：还没有可用驱动。"),
        "en": ("Four support statuses", "Supported: read and change settings. Experimental support: usable with known issues. Read-only device: no editing. Not yet supported: no driver is available."),
    },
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
