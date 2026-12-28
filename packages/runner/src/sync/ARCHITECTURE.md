# Suite Types and Sharing

## Generated Types

TypeScript cannot discover a Suite's directories. `asc sync` generates local declarations for the Fake Server schemas and Tools. The project must include `.ascendo/+local/+types/**/*.d.ts`. Referencing the Suite configuration lets a change of database adapter update the inferred handle without another sync. A change to the inventory needs regeneration.

Project subpath imports take precedence over relative paths. Keeping the output under the project root makes both resolvable. The declarations are cheap to rebuild. Each sync replaces them atomically. Concurrent syncs leave the last complete replacement.

## Sharing Policy

`asc sync --share` rewrites `.ascendo/.gitignore` and `.ascendo/.gitattributes`. Every level retains the Git metadata and Pins. Machine-local output stays private.

| Level                   | Additional Files               | Consequence                                                                                                                          |
| ----------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| `pins`                  | None                           | A teammate can compare with a Pin but must collect their own Runs.                                                                   |
| `results`               | `+cache/` without `+evidence/` | Reuse remains possible with existing grades. Names, models, timing, and costs remain visible. Quoted text and rationales are absent. |
| `transcripts` (default) | The entire shared cache        | A teammate can also grade shared Evidence after editing a Grader or rubric. Git history grows fastest.                               |

Explicit inclusion prevents a project ignore pattern such as `*.db` from splitting a Session. Attributes preserve line endings and mark the cache as generated. Cleanup can shrink a checkout. It cannot remove previously committed content from Git history.
