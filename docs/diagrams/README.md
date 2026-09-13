# Driverless diagrams

Four diagrams, each with Chinese and English labels and distinct desktop and mobile
layouts. All use white rounded nodes, thin gray outlines and arrows, and system
fonts. The relationship and direction of each edge determine the layout.

## Content

- `how-it-works`: web control panel → device protocol adapter → browser WebHID →
  mouse, keyboard or receiver firmware, with replies returning through each of the
  same layers. Centered double-headed arrows show requests and replies on the same path. The desktop version is horizontal; the mobile version is stacked.
  There is no server in the hardware communication path.
- `setting-write`: read current values → user confirms the change → send one write
  → device → read back and compare. The final branches are match / confirmed and
  mismatch or timeout / unconfirmed. A confirmed result updates the panel's current
  value. The dashed return path starts another confirmation only when the user
  edits again. An unconfirmed result ends the flow; no automatic retry or restore
  behavior is added. The desktop version uses the horizontal space for the write
  path and places verification below it; the mobile version stacks the path.
- `hosting`: browser ↔ Cloudflare Worker (pages and same-origin API proxy) ↔ VPS
  Node.js API ↔ PostgreSQL. The Worker-to-API connection is private and uses service
  authentication; the current edge entry supports a VPC service binding or a
  private tunnel origin. Hosting is separate from the local hardware path.
  Backups belong to the accompanying documentation rather than this request path.
- `contribution-flow`: preview and consent → server validation and grouping by
  device-descriptor fingerprint. Separate branches save the full private report
  and immediately update the limited public summary. Other users query only the
  summary. Administrators read private reports and may update public fields; an
  administrator's review is not required before the initial summary is visible,
  and does not make the full report public. The desktop layout uses two rows; the
  mobile layout branches into private and public columns below submission.

## Files

- `{how-it-works,setting-write,hosting,contribution-flow}-{zh,en}-{desktop,mobile}.dot`: editable Graphviz
  source.
- `../../public/diagrams/`: rendered SVGs and synchronized downloadable DOT copies.
- `previews/`: PNG visual checks at each SVG's intended display dimensions.

The DOT sources use Graphviz's `neato` layout with pinned node positions and
straight connectors. Positions, text, and edge direction are all editable in the
source; no rendered geometry is edited after Graphviz runs. Visible titles belong
to the webpage, while each SVG has its own accessible title and description.

## Reproduce

Install Python 3 and Graphviz, then run from the repository root:

```sh
python3 docs/diagrams/render.py
```

The script discovers `dot` on `PATH`; use `--dot /path/to/dot` to select an explicit
Graphviz executable. It renders all sixteen DOT files directly, adds SVG `title` /
`desc` and accessible names, sets explicit output dimensions, and synchronizes the
public DOT downloads. No additional Python packages or external scripts are needed.

To regenerate PNG previews as well, install librsvg so `rsvg-convert` is on `PATH`,
then run:

```sh
python3 docs/diagrams/render.py --previews
```

To regenerate only selected diagrams, repeat `--kind` as needed:

```sh
python3 docs/diagrams/render.py --kind hosting --kind contribution-flow --previews
```

Graphviz 15.0.0 was used for the checked-in SVG outputs. Chinese text has system-font
fallbacks; no remote font or image asset is required. For comparable Chinese text
metrics on Linux, install Noto Sans CJK SC. Font availability and Graphviz versions
can slightly change text metrics and the resulting diagram height.

## Display

The renderer fixes desktop SVGs at 720 px wide and mobile SVGs at 320 px wide;
height follows each diagram's aspect ratio. It prints the resulting dimensions and
smallest rendered font size so layout edits can be checked without a stale size
table. The added hosting and contribution diagrams render at 17.3–18.5 px text in
their intended sizes, and all eight of their PNG previews were visually checked.

Keep the image's aspect ratio (`height: auto`), center it, and cap its display width
at 720 px on desktop or 320 px on mobile. The webpage switches to mobile assets
below a 980 px viewport, accounting for the docs sidebar. Assets have white
backgrounds; the shared `DocsDiagram` component supplies one white card with a
neutral outline, consistent padding and a caption. When
changing a diagram, inspect its desktop and mobile PNGs in both languages for
legible labels, clear connectors, and spacing between branches.

The public documentation shows the diagrams and captions without source-download links.
The card aligns with the prose column; the diagram and caption share its padding,
without nested gray cards or a separate caption panel. DOT files remain available in the source delivery for maintenance.
