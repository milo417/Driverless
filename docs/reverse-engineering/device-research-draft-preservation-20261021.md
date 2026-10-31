# First-read device research draft preservation

2026-10-21. A user could open the device contribution dialog while the initial device read was pending and begin entering information. The successful read changed HardwareControls from its empty branch into a tab tree, remounting DeviceResearch and discarding the open dialog and fields. An explicit settingsTarget also changed the body key. This affected the same device without a user dismissal.

The config panel and device tools now retain their React position across the first read. Target-specific editor resets are scoped to setting panels. Real device identity changes still reset the research object, avoiding cross-device drafts. The pre-read disclosure remains available; it becomes the open configuration section after settings arrive.

The new four-test regression uses the actual DevicePanel → HardwareSession → HardwareControls → DeviceResearch tree. Before the fix, both same-device success cases failed while read-failure and device-switch controls passed. Afterward all four pass. Typed values are checked in React's serialized report, not just DOM input properties. The author's related component set passed 97/97, with types and lint passing.

An independent reviewer added five actual React scenarios: target refresh; error/retry; explicit close with a late result; unplug with a late result; and replacement-device isolation. Model, firmware, notes, consent and serialized report content were checked, with one research/capture/modal subtree and pagehide listener cleanup. These five and the original four passed 9/9. The parent verified all five published source/evidence hashes and reran the five independent cases successfully.

This is mounted React/jsdom validation with synthetic HID and API boundaries. No external report was submitted, and no physical device was accessed. Physical disconnect/reselection still remounts the research subtree by design; preserving drafts across that boundary is outside this change. Full-project verify wave7 predates this fix.

See [machine-readable evidence](../../research/artifacts/device-research-draft-preservation-20261021.json). Local baseline, release and replay logs are under `.mouselab-local/strengthen-goal-20261021/project-ui-state-audit/` and `project-ui-state-independent/`.
