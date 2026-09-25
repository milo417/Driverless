# Driverless / OpenMouse implementation-origin follow-up — 2026-09-09

The evidence supports describing Driverless as an independently implemented application that uses manufacturer documentation and public protocol research, including OpenMouse. It does not establish that every part is original, that the protocols were invented here, or that the complete project is a port of OpenMouse. This is an engineering provenance assessment, not a legal determination of derivative-work status.

The earlier 115 shared model/family labels measure overlapping configuration coverage. They do not measure copied code or originality. Different frameworks likewise do not prove independent authorship.

## Technical organization

| Layer | Driverless | OpenMouse control panel |
| --- | --- | --- |
| Frontend | React 19, TypeScript, Tailwind 4, Radix/shadcn-style components | Preact 10, TypeScript, Lucide with Preact compatibility aliases |
| Build / routing | Vite with vinext for Next-style SSR routes; a separate Vite React client target also exists | Vite 6 browser application with PWA build support |
| Protocol integration | Local `lib/protocols` modules, shared sessions, capability model and readback validation | Direct dependency on the separate `@openmouse/protocol` repository |
| Application services | Node API, PostgreSQL, support/evidence queue, Cloudflare/VPS deployment | This comparison covers the web control panel and its protocol integration; OpenMouse also has separate Bridge/Desktop components |

Our package and lockfile do not declare `@openmouse/protocol` as a runtime dependency. That fact alone cannot exclude copied or adapted source.

The current OpenMouse application HEAD was checked as `6bd6be3d9e5641a2278eef15ddd5b8143b908b0f`; its [package.json](https://github.com/OpenMouse-Project/openmouse/blob/6bd6be3d9e5641a2278eef15ddd5b8143b908b0f/package.json) and [Vite configuration](https://github.com/OpenMouse-Project/openmouse/blob/6bd6be3d9e5641a2278eef15ddd5b8143b908b0f/vite.config.ts) were fetched and read as text. The protocol comparison uses `afe443cbdd1f85fc629b998a4b06141078b91077`.

## Concrete protocol sources

- [Corsair codec](../../../lib/protocols/corsair-codec.ts) cites OpenMouse's NIGHTSWORD capture documentation. Its packet construction, response correlation and function organization are implemented locally.
- [MCHOSE codec](../../../lib/protocols/mchose-codec.ts) uses official M HUB field information together with corrections documented in upstream A7 V2 hardware traces. Local sessions add their own identity checks and snapshot preservation.
- [Logitech routing](../../../docs/reverse-engineering/logitech-receiver-runtime-20260909.md) explicitly follows the upstream observation that paired-slot edits may require software mode. This behavior is implemented within the local session framework and checked with additional readback. The source chain also includes Logitech documentation and Solaar.
- [Pulsar cMouse candidates](../../../lib/protocols/pulsar-cmouse-candidates.ts) record independent official Bibimbap script/configuration sources and hashes.
- Public device records imported from OpenMouse retain their provenance. These records and upstream testing observations are external contributions, not Driverless discoveries or Driverless hardware tests.

## Current limited similarity check

A fresh read-only scan compared 73 current non-test TypeScript files under `lib/protocols` with 117 non-test TypeScript files in the pinned upstream protocol `src` directory. It found zero matching 40-token windows containing at least six distinct non-generic identifiers. Comments, whitespace and static imports were ignored; identifier names were preserved. Five focused source-pair inspections also found no meaningful direct-paste evidence in their inspected snippets.

This scan is narrower than a whole-repository origin audit. It can miss renamed identifiers, semantic rewrites, short fragments, earlier source versions and copied material outside the selected files. It is not evidence of a clean-room process. The earlier [whole-project audit](code-origin.md) remains a historical snapshot and must not be silently applied to all later changes.

Suggested public wording:

> Driverless is an independently developed configuration tool for multiple mouse brands. Its compatibility layer draws on manufacturer materials and public protocol research, including OpenMouse, and uses Driverless's own application, session-management and validation implementations.

Do not turn this assessment into a claim that all protocols, UI dependencies, device data or third-party materials are original Driverless inventions.
