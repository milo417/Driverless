# Correction to the commit message of 7ed7dd3

That commit recorded `gwolves-htx-ultra-8k-compx-readback-20260913.json` and closed with:

> Every enabled stage has X equal to Y, so #8's preserve-Y assertion has nothing
> to act on here either.

**That sentence is wrong and is withdrawn.** Equal X and Y is exactly the state
under which preservation is observable: starting from `{x:1600, y:1600}`, a
scalar write of 1700 must produce `{x:1700, y:1600}`. Y stays put while X moves.
The combined regression case added in `62a098f` asserts precisely that, and its
fixture's stage 0 is itself `x = y = 1600`.

**The one and only reason #8 cannot be verified on this device is the driver.**
`33e4:5617` resolves to `compx-page-config`; #8 changes `gwolves-htx-config`,
which matches `33e4:5618` alone.

A second claim in that message needs narrowing rather than withdrawing. It read
the export's `dpi.max` of 30000 and `hardwareVerified: false` as corroboration
independent of the `adapterId` string. They are not independent: all three come
from the same adapter resolution. `dpi.max` is the value `compx-candidates.ts`
declares for the `[0x5608, 0x5617]` pair, echoed back, not a capability the
device reported. What the device itself answered in that file is `firmware`,
`dpiStages`, `pollingRateHz`, `batteryPercent`, `compxSettings`, `settingsIndex`
and `pollingRateCode`.

The artifact is unchanged and still accurate. Only the reasoning around it is
corrected here, because the commit is already pushed and its history is not
being rewritten.

Claude-Session: https://claude.ai/code/session_01JRyf6aMrC7LJ85o3Vk4Rv9
