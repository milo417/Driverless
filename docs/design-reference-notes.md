# Typography and layout reference notes

Observed 2026-09-06 on the live official [OneKey Chinese homepage](https://onekey.so/zh_CN/) and [OKX Chinese homepage](https://www.okx.com/zh-hans). Read-only browser inspection used a 1280 × 720 viewport on macOS, computed styles, screenshots, and the browser's `CSS.getPlatformFontsForNode` result. These are observations of the current pages, not claims about every page in either design system.

The reference is the clarity of typography and content hierarchy. Driverless has its own layouts, content, colors, controls, and artwork. No reference-page UI, CSS, proprietary fonts, or illustrations are copied into the product.

## Observed typography

| Reference / visible element | CSS font declaration | Size / line height | Weight | Actual Chinese font on this Mac |
| --- | --- | --- | ---: | --- |
| OneKey navigation text | `roobertFont, "roobertFont Fallback", system-ui, sans-serif` | 16 / 20 px | 500 | PingFang SC Medium, system font |
| OneKey hero title, Chinese and Latin | Same | 40 / 46 px | 600 | System fallback for Chinese; see note below |
| OneKey hero description | Same | 24 / 30 px | 400 | System fallback |
| OneKey product-section title | Same | 30 / 36 px | 600 | System fallback |
| OneKey hero action | Same | 16 / 20 px | 500 | System fallback |
| OneKey footer link | Same | 14 / 17 px | 400 | System fallback |
| OKX main navigation | `OKXSans, apple-system, "system-ui", "Helvetica Neue", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", Arial, "sans-serif"` | 14 / 48 px | 400 | System fallback |
| OKX hero title | Same | 48 / 63.36 px | 700 | PingFang SC Semibold, system font |
| OKX hero description | Same | 18 / 24.48 px | 400 | System fallback |
| OKX section title | Same | 38.528 / 50.857 px | 700 | System fallback |
| OKX primary hero action | Same | 20 / 20 px | 700 | System fallback |

All inspected Chinese titles and descriptions used normal letter spacing. OneKey's visible text often lives in a styled inner `span` or `div`; its hidden accessibility headings and outer `h3` computed values do not describe the actual visible size. The table above records the visible text nodes.

The CDP platform-font query confirmed `PingFangSC-Medium` for OneKey's Chinese navigation and `PingFangSC-Semibold` for OKX's Chinese hero. A CSS `font-family` declaration beginning with Roobert or OKXSans does not mean those fonts supply Chinese glyphs. The actual font on another operating system will differ according to its installed fallback fonts.

## Layout observations

- OneKey has a single horizontal navigation row, plain text navigation at medium weight, a clear product title, short explanation, and a primary action. Its real product or application imagery carries the visual identity.
- OKX separates navigation from page content with scale and alignment. On this viewport its hero text column is approximately 496 px wide; secondary copy is lower-contrast and regular weight. Its main section content is around 1040 px wide.
- Both depend on strong differences between title, explanation, and action. They do not need to bold every row label or place each sentence in a card.
- Both references use rounded pill calls to action. Driverless deliberately does not inherit that shape everywhere: the requested `no-slop-ui` layer calls for 6–10 px button corners and restrained workbench components.
- The marketing homepage can have a real hero; a mouse settings workbench should open with the device and its controls, not repeat a marketing hero.

## Driverless implementation guidance

These values are project recommendations, rather than measurements copied from a reference:

- Use one predictable sans-serif stack: a locally available Latin system face, then explicit `"PingFang SC"`, `"Hiragino Sans GB"`, `"Microsoft YaHei"`, and `sans-serif`. An appropriately licensed project font can precede these. Do not download proprietary Roobert or OKXSans from their sites.
- Use body weight 400, navigation and compact field labels 500, page/section headings 600. Reserve 700 for a small number of intentional emphases. Avoid blanket bold Chinese text.
- Use 14–16 px workbench text with 1.45–1.6 line height. Use 16–18 px prose in documentation. Use 36–52 px homepage heading sizes responsively, without changing the workbench to billboard-sized text.
- Keep Chinese tracking normal. Slightly tighter Latin display tracking should not be applied indiscriminately to Chinese paragraphs.
- Put labels immediately above or beside the controls they describe. Place units next to values: `800 DPI`, `1000 Hz`, `1 mm`, `4 ms`. Use tabular numerals for changing values and aligned parameter lists.
- Let sections follow the task: connection, sensitivity, buttons, sensor behavior, power, profiles, and device information. Give advanced features their own disclosure instead of filling the screen with disabled decorative controls.
- Use real mouse imagery with an exact model name and clear status. A preview mode must be visibly identified and must not pretend to read or write a connected device.
- Keep 8/16/24/32 px spacing, subtle separators, solid surfaces, one purposeful action per group, and visible focus states. Avoid gradients, floating shells, stacked promo badges, decorative metric grids, and repeated statements of the same connection status.
