# Driverless documentation diagrams

Five diagrams explain the product to readers: connecting a device, applying a setting, website hosting, contributing a report and the four support statuses. Each has Chinese and English labels and a separate mobile layout.

The public pages show the diagrams with short captions. Protocol fields and internal identifiers belong in technical references, not inside these diagrams.

## Sources and rendering

Edit the Graphviz `.dot` files in this directory, then run:

```sh
python3 docs/diagrams/render.py
```

The renderer requires Python 3 and Graphviz. It writes accessible SVGs with titles and descriptions to `public/diagrams/`, alongside synchronized source copies. `public/.assetsignore` excludes the source copies from website deployment.

Desktop diagrams display at up to 720 px wide. Mobile pages use their separate 320 px layout. Check both layouts after editing labels or arrows; the renderer reports the smallest visible text size. Optional PNG previews can be generated with `--previews` when `rsvg-convert` is installed.
