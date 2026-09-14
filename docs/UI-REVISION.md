# Local UI revision, 2026-09-07

This revision updates the supplied Work delivery in its separate local preview. The main checkout remains unchanged; this revision has not been merged or deployed.

## Interface

- The homepage uses a centered hero and a slideshow of two original manufacturer top-view photographs on white. It pauses on hover, stops on keyboard focus, and respects reduced motion. Original source PNGs and image provenance are preserved.
- Device support loads all 589 source records before enabling filters and adds seven missing local adapter records. The resulting 596 records are grouped into 27 brands, all initially collapsed. Counts represent records, not distinct physical mice.
- Four visible status totals separate supported, experimental controls, experimental read-only and not adapted. This revision has 0, 3, 21 and 572 records respectively. The experimental records cover 19 distinct USB IDs. Source verification does not imply Driverless hardware validation.
- Search and brand selection stay in one compact toolbar; status, connection, function and source filters expand below it. Brand rows use white backgrounds, thin separators and right-aligned counts. Each expanded brand paginates independently. Filters apply to the full catalog before pagination, and combined USB/connection/function filters must match the same adapter candidate.
- Bluetooth and USB receiver connections are separate. “Wireless” means the source did not specify the wireless type; it is not inferred to be Bluetooth.
- The keyboard workspace retains VIA reads, single-key persistent-write confirmation, original-value checks and readback. VIA is its only external keyboard-tool link.
- Header, content and footers share the existing 1120px content grid with 32px desktop and 20px mobile gutters.

## Documentation and protocol evidence

Nine documentation routes now cover getting started, how it works, data and hosting, mouse settings, VIA keyboards, compatibility, privacy, contributing and sources. The how-it-works chapter includes separate request/reply paths and a single write followed by readback, with a dashed loop for the user’s next edit. The data-and-hosting chapter adds the configured Cloudflare/VPS/PostgreSQL path and the flow from a private report to a public summary; private R2 backups are explained separately. Each has Chinese and English desktop/mobile SVGs plus editable DOT sources in the repository.

The CRDRAKO panel attribution now describes the author's authorized KO-ONE collaboration, complete firmware reverse engineering, internal register research and recorded hardware validation. Original catalog provenance remains visible alongside this author research. The original panel's feature set and hardware evidence are separate from Driverless's experimental read-only port.

Saved KO-ONE R11 configuration responses exposed three decoding differences in the port: profile zero, zero-based DPI-stage selection and the four-byte firmware version. The KO-ONE-specific dialect now handles these fields and the recorded request layout. A six-response fixture replays the original receiver capture; the tests also reject writes and retain separate synthetic LAMZU coverage. The saved receiver evidence does not establish live validation of this port or a separate wired-device test.

## Validation

`npm run verify` passed: 273 tests, 272 passing and one PostgreSQL integration skip because `TEST_DATABASE_URL` was not configured. TypeScript, VPS build, SSR fixture, research and driver-coverage checks, and the Cloudflare production build passed.

After the final interface changes, TypeScript and targeted ESLint passed without errors or warnings. All 18 catalog/SSR tests passed against a fresh build, followed by another successful production build.

Browser checks covered the full catalog, default collapsed brands, brand pagination, combined filters, Bluetooth's empty result, KO-ONE provenance, English/Chinese layouts, responsive diagram selection and all documentation routes at 390px without horizontal page overflow. Earlier checks in this revision covered 390, 640, 700, 720, 1024 and 1440px, slideshow controls and a demo keyboard edit. No physical hardware was connected or written during this revision.

The final hosting documentation, free public-interest project description and Astra handoff passed TypeScript, targeted ESLint, the production build and all five SSR checks. No server, database or hardware behavior was changed in this documentation follow-up. `HANDOFF-ASTRA.md` identifies the working copy, original KO-ONE project, tested scope, unresolved protocol work and pairing research entry points.

Final presentation feedback: a shared `DocsDiagram` component places each diagram and caption in one white card with a neutral outline. Communication nodes have equal dimensions and centered double-headed arrows; floating request/reply labels and the Chinese middle-dot separator were removed. Documentation headings and ordinary introductory paragraphs have no divider lines, the settings introduction is consolidated, and table rules remain. Public-facing “Diagram source” links stay removed. The manual next-edit loop remains intact; editable sources stay in the repository. Adjacent keyboard connection and Support sections share one divider when there is no content between them.

The final component and presentation changes passed TypeScript, targeted ESLint, the production build and five SSR checks. The existing keyboard UI suite passed all eleven tests. Browser checks at 1280px and 390px confirmed the single-card diagrams, preserved table rules, removed heading rules, single keyboard divider, both languages and no horizontal overflow.


## Publication

The reviewed version was published to driverless.click with the user-supplied transparent logo, corrected empty ring, updated API and additive PostgreSQL evidence migration. Real PostgreSQL integration passed in an isolated temporary database. The previous source and Git history are archived; see [release record](releases/2026-09-07.md).
