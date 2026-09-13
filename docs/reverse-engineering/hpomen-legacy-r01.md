# HP/OMEN legacy R01: Command Center 1.3.124

## Status

The supplied local package has been inspected and its evidence recorded. Specific mouse applicability is unestablished, so no mouse codec, parser, experimental device session, registry entry or UI integration was added.

This finding is limited to the package with wrapper SHA256 `2962d6399264ba2d8f4e9547f35ede4f88645270088ed6dae5293c96a5097be8` and MSI SHA256 `f28e2519f44ff515ebd32e30df93222eb1d3fc98432f46ab2b7e8f7cfffca5a0`. It does not classify all HP/OMEN software or devices.

## Observed contents

All 69 MSI File-table members were mapped to extracted cabinet members. The desktop contains host information, CPU performance, host networking, keyboard macro and platform lighting components, plus HPSA software-update integration. Four members import HID functions, including the shared `PipeClient.DLL`; their presence does not establish a mouse model or ordinary mouse configuration command.

Screen-DPI diagnostics, WPF Mouse events, keyboard profiles and C++ vector symbols are excluded from mouse capability claims. No local web configurator, mouse identity, full mouse GET, write/readback, persistence or disconnect semantics was established. Firmware-table API names were kept separate from mouse firmware images.

## Evidence and verification

The complete handoff is in `output/reviews/brand-parallel-20260912/pro/hpomen-legacy-r01/`.

Primary records are `HANDOFF.md`, `DELIVERY.json`, `SOURCE_EVIDENCE.json`, `FAMILY_MATRIX.json`, `MODEL_FEATURE_MATRIX.json`, `TRANSPORT_REVIEW.json`, `VALIDATION.json`, `FAILURES_AND_LIMITS.json`, `ACQUISITION_REQUESTS.md` and `INTEGRATION_REQUESTS.md`.

The first evidence-validation run passed 11 of 12 checks and exited 1 because its expected HID module set omitted PipeClient. That source was examined and only the affected check was rerun; it passed with exit 0. Twelve distinct checks have passing evidence across the two runs. The initial failure remains preserved. These checks concern static source evidence, with no synthetic or physical mouse validation. No TypeScript check was needed because no TypeScript was added.

The monodis userstring crash, first-attempt log naming collision and incomplete WPF method-signature parsing are explicitly documented. Full decompilation is not claimed.

## Session

Actual WebCodex session: `wc_sess_4a2be62c4d5946598197f051db8ba8ff`.

Project: `agent:device-d55e0752ba3c4726:driverless-4accce21`.

Only local static tools were used. Vendor programs/scripts, real HID, installation, firmware writes, database operations, shared code edits, commits and pushes were not performed.
