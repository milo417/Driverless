# Third-party notices

Reviewed against the installed, locked dependency packages on 2026-09-07. This document records included third-party material and research sources. It does not select a license for Driverless's own code or grant rights to manufacturer images, trademarks, firmware or proprietary applications.

## UI and application dependencies

Driverless includes shadcn-style component scaffolding, React, Radix primitives, Lucide icons and Geist fonts. These are shared third-party building blocks and must not be represented as original Driverless inventions. `components.json` records the `new-york` shadcn style. The existing copied stylesheet has its original [shadcn MIT notice](vendor/shadcn-tailwind-4.13.0.LICENSE.md).

The table lists all 14 declared direct runtime dependencies plus two declared development dependencies relevant to the server runtime. A declaration does not establish that every package is included in every generated bundle. Original available license files have been retained unchanged in `vendor/licenses/`. Exact versions, hashes and source package information from the 2026-09-07 review are also recorded in `research/artifacts/code-origin-audit.json`; that snapshot predates `xz-decompress` (documented below) and still lists 14 packages that have since been removed.

| Package                           | Installed version | Declared license                                                | Retained original notice                                          |
| --------------------------------- | ----------------- | --------------------------------------------------------------- | ----------------------------------------------------------------- |
| `@fontsource-variable/geist`      | 5.3.0             | OFL-1.1                                                         | [LICENSE](vendor/licenses/fontsource-variable-geist-LICENSE)      |
| `@fontsource-variable/geist-mono` | 5.3.0             | OFL-1.1                                                         | [LICENSE](vendor/licenses/fontsource-variable-geist-mono-LICENSE) |
| `class-variance-authority`        | 0.7.1             | Apache-2.0                                                      | [LICENSE](vendor/licenses/class-variance-authority-LICENSE)       |
| `clsx`                            | 2.1.1             | MIT                                                             | [License](vendor/licenses/clsx-license)                           |
| `embla-carousel-react`            | 8.6.0             | MIT                                                             | Package declaration only; see gap below                           |
| `lucide-react`                    | 1.31.0            | ISC; bundled notice also covers Feather-derived icons under MIT | [Combined notice](vendor/licenses/lucide-react-LICENSE)           |
| `next`                            | 16.2.6            | MIT                                                             | [License](vendor/licenses/next-license.md)                        |
| `pg`                              | 8.23.0            | MIT                                                             | [LICENSE](vendor/licenses/pg-LICENSE)                             |
| `radix-ui`                        | 1.6.7             | MIT                                                             | [LICENSE](vendor/licenses/radix-ui-LICENSE)                       |
| `react`                           | 19.2.6            | MIT                                                             | [LICENSE](vendor/licenses/react-LICENSE)                          |
| `react-dom`                       | 19.2.6            | MIT                                                             | [LICENSE](vendor/licenses/react-dom-LICENSE)                      |
| `tailwind-merge`                  | 3.6.0             | MIT                                                             | [LICENSE](vendor/licenses/tailwind-merge-LICENSE.md)              |
| `xz-decompress`                   | 0.2.3             | MIT; bundled xz-embedded declares public domain                 | [Bundled attribution](vendor/licenses/xz-decompress-NOTICE)       |
| `zod`                             | 3.25.76           | MIT                                                             | [LICENSE](vendor/licenses/zod-LICENSE)                            |
| `vinext`                          | 0.0.50            | MIT                                                             | [LICENSE](vendor/licenses/vinext-LICENSE)                         |
| `react-server-dom-webpack`        | 19.2.6            | MIT                                                             | [LICENSE](vendor/licenses/react-server-dom-webpack-LICENSE)       |

The installed `embla-carousel-react` package did not contain a matching license, copying or notice file in the inspected package tree. Its package manifest declares the license listed above. The corresponding official version-tag license page was unavailable during review, so the exact source notice has not been obtained. Do not replace this gap with an invented copyright notice. Obtain the relevant version's original notice before distributing a bundle that includes it.

`xz-decompress` 0.2.3 was added on 2026-09-10 for Vial device definitions. Its npm manifest declares MIT; the distributed JavaScript includes attribution for Steve Sanderson’s xzwasm (MIT), Lasse Collin and Igor Pavlov’s xz-embedded (public domain), and Igalia’s walloc (MIT). The exact bundled banner is retained above. Neither the npm tarball nor the inspected upstream v0.2.3 tree contained a full license file; no substitute copyright or license text has been invented. Source tag object: `9a77171638b2a9f6bf46d299ba88c4387a74c5b0`, package integrity: `sha512-O8v6HG8T0PrKBcpyWA13GkSYWFvncwzuzcLx5A7++l3HsE3atmoetXjIxrZ/JV/nbvSZ7WS4+3XvREZuVn+rEA==`.

This is a direct-dependency notice inventory, not a complete transitive dependency audit. Preserve these notices with source releases. Before distributing a compiled frontend, server image or desktop package, collect the notices for the dependencies actually bundled into that artifact, including transitive packages. This change does not add a notice-copying build step or claim that every deployment artifact has already been inspected.

## Native inspector headers

The optional native interface inspector vendors unmodified HIDAPI 0.15.0 public headers for compilation of its strict test backend. No HIDAPI implementation or binary is bundled. Production compilation uses a separately installed HIDAPI library. The BSD licensing option is selected for these headers; original notices and all upstream license options are retained in [vendor/hidapi](vendor/hidapi/README.md), with release provenance and SHA-256 values.

## Protocol research and external comparisons

OpenMouse's application at commit `02cfaebae97f42f09c201aa881e74a0965230279` declares `AGPL-3.0-or-later` and includes the GNU AGPL version 3 license. It was downloaded into a separate research workspace for static comparison. Its application source, logo, mascot and UI assets have not been added to Driverless by this work. The [code-origin audit](research/notes/audit/code-origin.md) documents the comparison and its limits; it is not a claim that an automated scan can prove originality.

The separate `OpenMouse-Project/mouse-protocol` repository at commit `3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4` did not contain a LICENSE, COPYING or NOTICE file and did not declare a package license. Driverless does not depend on `@openmouse/protocol`. Public visibility is not a blanket permission to copy its implementation. Earlier OpenMouse catalog extractions remain explicitly attributed in `data/upstream/openmouse-provenance.json`; their source and status declarations are external research inputs.

The scoped Logitech adapter cites MIT-licensed libratbag protocol documentation and source locations. CompX protocol facts are attributed to the pinned OpenMouse protocol reference and captures. Finalmouse and Pulsar adapters cite static inspection of their official web applications. The offline Ninjutso inspector records source-derived packet facts from NinjaForce with original hashes and byte locators; it does not load manufacturer code or enable a runtime adapter. The Razer review cites public captures and OpenRazer protocol facts. The new adapters use independently written code and synthetic tests; no downloaded manufacturer bundle is executed or redistributed. Refer to each adapter's evidence document for exact scope and hashes. Packet identifiers and measured field layouts are recorded separately from source-code expression. This notice does not grant a right to copy a manufacturer's implementation or firmware.

Vial support uses independently written host protocol code and synthetic fixtures, based on the pinned firmware and GUI sources listed in [the Vial protocol review](output/reviews/panel-vial-20260910/vial-protocol.md). Downloaded Vial firmware/GUI implementation code is not bundled. The XZ decoding dependency and its attribution are listed above.

## Images and owner-controlled code

Historical product imagery and mouse render provenance are discussed in [the source audit](research/notes/audit/code-origin.md). Trademark ownership and image publication rights are separate from software licenses. Review the current [image source record](docs/product-image-sources.md) before reintroducing any historical image.

Driverless's owner still needs to choose and publish the terms for the project's own code if it is to be licensed for reuse. These third-party notices do not make that choice and do not replace the original third-party licenses.
