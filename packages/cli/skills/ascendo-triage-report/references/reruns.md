# Reruns

Ascendo stores every Run. A later `asc run` reuses the stored Runs of a Case as long as none of their dependencies has changed. For each Case and side, the report says whether Ascendo reused the stored Runs or ran them again. For a rerun, it also says why.

- A rerun lists the changed plugin files as `<plugin>:<path>`. `<plugin>:*` means the Case had a Pessimized Run for that plugin. Any edit to it reruns the Case.
- A Pessimized Run lists the plugin under `pessimized`. Its `cause` shows the tool call or line of output that hid what the Run read. `Skill(ascendo-reuse-friendly-plugin-layouts)` shows how to avoid it.
- A stale Run used a different version of the Agent Runtime than the current one. Staleness never changes the exit code. To refresh such Cases, pass `--force` and their globs to `asc run`.
- Ascendo misses some edits: files read by your Suite without an import, packages in `node_modules`, and changes to only the execute permission of a plugin file. After such an edit, pass `--force` and the globs of the affected Cases to `asc run`.
