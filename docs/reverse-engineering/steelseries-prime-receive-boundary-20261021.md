# Prime receive-boundary qualification correction

Ordinary Prime's source qualification now explicitly leaves the native receive boundary unresolved. The existing opt-in experimental runtime remains registered, with its existing writers and SAVE behavior. New Prime R6 and Neo Noir adapters remain withheld. These are dispositions of static evidence; no hardware or WebHID failure was reproduced.

| Exact model | Normal / boot PID | Own image SHA256 | Outcome |
|---|---|---|---|
| Ordinary Prime | 182E / 182F | `205faae43e6a0109167c1f301b5825ab55bc2aa14d0d2f508001dfc92e264662` | Existing runtime retained; receive-boundary qualification reopened |
| Prime R6 | 182A / 182B | `3afba796e1912ebcbb11573e28214faddf58efed774d9e85d99cf5abcef86d4f` | New runtime withheld |
| Prime Neo Noir | 1856 / 1857 | `96575b196950d58eedb6e5f1d9c56a9f482345be312294526e2dd97edfc075c3` | New runtime withheld |

All three own packages contain47104 bytes with full firmware label1.0.15+4244c08. A common label does not establish equivalent bytes. The retained ordinary, R6 and Neo Noir evidence uses their separate originals and pointer bindings.

The inspected zero-count data-OUT paths skip PMA copying but still call the upper completion path. When the core is configured, receive-state and class-pending conditions hold, and intended length64 satisfies the terminal callback branch, the application can republish retained staging bytes. Ordinary Prime and R6 own-image checks identify a conditional earlier low-bit opcode route to a native SET handler. This result assumes the stated event and retained history; neither was observed on hardware. A successful new actual64 payload replaces the request normally.

The own PMA helper copies halfwords: positive count n stores2*ceil(n/2) bytes. An odd count includes one PMA padding byte beyond actual host data; count1 stores2 and count63 stores64. Count0 skips the helper. The first R6 report's byte-exact positive-short description was incorrect. Its original frozen release remains preserved, while both independent and parent v2 supplements correct that interpretation. This correction does not change the zero-count finding.

A full64 software request, a resolved send promise, a complete firmware label and repeated matching readbacks do not establish fresh64 native OUT delivery under that condition. Timeouts and rejected host promises likewise do not establish the particular native zero-count event. No physical ordering, prior SET, all-reset/abort safety or comprehensive USB error-state behavior has been demonstrated.

The existing ordinary Prime runtime remains an opt-in experimental implementation because this follow-up establishes a conditional source limitation, not a reproduced host failure or a qualified host-side repair. Its bounded setting encodings and successful64 behavior still have source support. Retaining it does not resolve the new limitation or grant a stronger hardware-safety status. No speculative priming write, reset, retry or new firmware operation was added. The ordinary matcher continues excluding R6 and Neo Noir; neither new edition is registered even read-only, because software read intent does not resolve historical native staging.

Independent original-host reviews establish each edition's direct LE16 nominal DPI units times50,360 derived pairs, five stored slots and polling selectors1..4. R6 uses initial30ms and Neo Noir200ms; both use spacing30ms until reported sensor status1 changes it to10ms. These are authored host delays, not measured hardware limits. Original descriptors were freshly decrypted in isolated copies and host checks replayed by the parent: R6 124 assertions/26 spans and Neo Noir120/25. They do not by themselves admit a runtime.

The R6 native review has132 static checks/62 anchors/31 spans, with a frozen PMA correction; Neo Noir has135/65/31. The parent R6 receive challenge has106 checks and a corrected halfword supplement, and the independent R6 challenge has206 checks/87 anchors/20 spans. The separate ordinary follow-up has169/72/20. The parent inspected the releases and actually reran copied verifiers; ordinary's full result equals the frozen result. Arithmetic conditional cases are labelled as such and are not firmware execution or hardware tests.

Prime+ additional review was stopped by tool risk detection and remains incomplete. No conclusion here is transferred to Prime+, Prime Mini or wireless models. The [machine evidence](../../research/artifacts/steelseries-prime-receive-boundary-20261021.json) pins source reports, frozen releases, corrections and actual parent replay logs. This publication postdates whole-project wave14. No production file changed for this correction.
