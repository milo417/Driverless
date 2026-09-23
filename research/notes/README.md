# Research notes

Working notes from earlier research rounds. Nothing in the product reads or imports these files. They record what was asked, what was checked and what was found at the time, so counts and scope statements in them describe that moment, not the current code. The current product facts are in the [README](../../README.md) and the [architecture overview](../../ARCHITECTURE.md).

| Folder | Contents |
| --- | --- |
| [handoffs/](handoffs/) | Handoff notes between work sessions (Astra, DPI, Panel/Vial). |
| [audit/](audit/) | Review scopes, workflow records, audit reports and the code-origin audit. |
| [scripts/](scripts/) | One-off Python helpers that re-sort a local driver-download catalog. |

Many links in these notes point at `output/`, `.mouselab-local/` or absolute paths on the machine that produced the evidence. Those files are not in Git, so the links do not resolve in a fresh clone; `node scripts/check-doc-links.mjs research/notes` lists them.

The scripts in `scripts/` read and write `.mouselab-local/driver-downloads-20260910/` relative to the working directory, so run them from the repository root:

```sh
python3 research/notes/scripts/revise-targets.py
python3 research/notes/scripts/supplement-groups.py
```
