# Dream Machines R01

This batch contains an unregistered, unvalidated, offline DM7 Switch Data.ini inspector. It contains no HID packet builder or hardware session. DM7 Switch Duo is not implemented.

`research/protocols/dreammachines-r01-switch-config.ts` uses the already-observed Switch INI shape: Default configuration literals, two independent attribute-row sets, and raw button records. It preserves an owned copy of the entire input and all entries. Missing rows produce a partial result; it does not fill unknown image bytes. Unknown trailing tokens remain opaque and generate diagnostics.

The observed `04D9:A302` pair is a configuration literal. `DPI=6`, `Sensor=3370`, `DPI_X/Y=4`, and `Ver_H/L=2/1` do not establish a complete device identity, DPI transformation, application version, firmware version, or hardware-write permission. Eight 16-byte INI rows do not establish a 128-byte HID report. Eighty button records do not establish eighty buttons or a confirmed profile count.

ASCII, optional UTF-8 BOM, input-size limits, line limits, duplicate rejection and fail-closed malformed-field handling are parser policy. Compatibility beyond the observed configuration has not been demonstrated. No test or TypeScript check ran because their creation plan was explicitly blocked. The draft must not be integrated as verified code.

Detailed evidence, the two exact closure records, incomplete-family matrix and integration limits are in `output/reviews/brand-parallel-20260912/pro/dreammachines-r01/`.
