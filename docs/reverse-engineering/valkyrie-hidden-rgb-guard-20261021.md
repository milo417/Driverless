# Valkyrie hidden RGB write admission repair

All existing Valkyrie DPI packet writes now require the two hidden slots to have zero X, Y and RGB. The previous guard checked only hidden X/Y, while the packet builder copied all raw payload bytes. With nonzero hidden RGB, that produced a count-six SET whose bytes58–63 differed from the original host's zero-initialized, six-row packet. Eighteen independent byte-arithmetic cases isolate this mismatch across all three model definitions and six hidden RGB offsets.

The central guard now also checks hidden RGB. A denied snapshot retains all eight observed rows and underlying bytes, but withholds scalar DPI, stage selection, stage color, independent axes and complete-table writing. It never clears unknown stored data. Polling and other unrelated controls keep their own gates. Visible disabled rows remain eligible for the older scalar/group operations when their other requirements pass; the stricter new complete-table feature still requires all six visible rows valid.

The positive synthetic device fixture was corrected to zero hidden RGB. Twenty-one focused cases cover every model/hidden byte and prove no DPI I/O occurs, while polling continues and observations remain unchanged. Three positive cases retain a disabled visible row through scalar/color/axes edits. The existing full-table v2 implementation is preserved.

The parent inspected the exact two-file patch and reran213 Valkyrie tests, all passing. The agent's combined suite passed266 tests; TypeScript and scoped lint passed. The parent copied and actually ran the independent source verifier: eight original files/eighteen spans matched, eighteen mismatch cases and three zero-tail controls passed, and its complete result matched the saved result.

[Machine evidence](../../research/artifacts/valkyrie-hidden-rgb-guard-20261021.json) pins preimages, applied sources, patch, verifier and logs. This repairs a source-backed admission mismatch; it establishes neither physical acceptance nor persistence. No hardware writes, vendor application execution or deployment occurred.
