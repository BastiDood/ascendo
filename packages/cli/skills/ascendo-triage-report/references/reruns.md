# Reruns

Ascendo stores every Run. A later `asc run` reuses the stored Runs of a Case as long as none of their dependencies has changed. For each Case and side, the report says whether Ascendo reused the stored Runs or ran them again. For a rerun, it also says why.

- A changed handler or private dependency appears as `+servers/<server>/<tool>/+handler.ts`. Check both Conditions. If any Attempt used the handler, the entire Generation is invalid.
- A rerun lists the changed Excerpts as `<plugin>:<path>`. It marks the body of a `SKILL.md`, a slash command, or a subagent file with ` (body)`. `<plugin>:*` means the Case had a Pessimized Run for that plugin. Any edit to it reruns the Case.
- A Pessimized Run lists the plugin under `pessimized`. Its `cause` shows the tool call or line of output that hid what the Run read. `Skill(ascendo-reuse-friendly-plugin-layouts)` shows how to avoid it.
- A Pessimized Run with the reason `file` named a plugin file that is not Markdown, such as a script or a data file. Remove it in one of two ways. Declare what the script reads in `dangerouslyDeclaredReads` of `+config.ts`. Or change the skill so that the agent names no such file. A tool call that names a declared script and an undeclared file together still counts as `file`.
- A Disclosed Run lists each Disclosure under `disclosed`: the plugin, the declared scripts in `files`, and the `cause`. The reuse of its Case trusts the files that `dangerouslyDeclaredReads` declares for those scripts. If a script reads a file that the declaration misses, an edit to that file leaves the Case stale. Add the missed file to the declaration. A declaration that adds a file reruns every Case that loads the plugin.
- A stale Run used a different version of the Agent Runtime than the current one. Staleness never changes the exit code. Use `asc run full --refresh all` with the Case globs to refresh both Conditions. Use `--refresh baseline` or `--refresh plugin` to refresh only one Condition.
- Ascendo misses some edits: files read by your Suite without an import, packages in `node_modules`, and changes to only the execute permission of a plugin file. Use `asc run full --refresh all` with the affected Case globs after such an edit.

## Disk Space

`asc clean` deletes the reports, their HTML pages, the raw logs, and the stored Runs that the current Suite no longer uses. It keeps the Pins. Run `asc run full` before your next `asc pin`.

By default, `asc clean` keeps every stored Run of the current Cases. A revert of a plugin edit thus reuses the Runs from before the edit. `asc clean --aggressive` keeps only the Runs that the next `asc run` would reuse. It frees more disk. A later revert runs those Cases again.
