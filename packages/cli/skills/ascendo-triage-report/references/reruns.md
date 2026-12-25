# Reruns

Ascendo decides about the stored Attempts of a Case separately for each Condition. It looks at every file and handler that any of these Attempts used. If one of them changed, all Attempts from before the edit run again. This includes the Attempts that never used it. Reverting the edit makes them reusable again.

Read `cases[].reuse.baseline` and `cases[].reuse.plugin` in the JSON report. The `type` gives the reason:

| Type         | Meaning                                               | What to Check                                                          |
| ------------ | ----------------------------------------------------- | ---------------------------------------------------------------------- |
| `reused`     | Stored Attempts still match. New ones can join them.  | `runs[].reused` of each completed Run                                  |
| `changed`    | A file or a handler that an Attempt used has changed. | `excerpts[]`                                                           |
| `new`        | No Attempt is stored for the current inputs.          | The prompt, the start state, the settings, and the Always-Loaded Files |
| `errored`    | Every matching Attempt ended with an error.           | The errors of the stored Attempts                                      |
| `unscored`   | Attempts match but lack a score that a Grader needs.  | Whether a teammate shared the Runs without their Evidence              |
| `unreadable` | Ascendo cannot read the stored Attempts.              | The files below `.ascendo/+cache/`                                     |
| `forced`     | `--refresh` replaced the stored Attempts.             | The command that started the Invocation                                |

Use these details to find the cause:

- A changed handler or private dependency appears as `+servers/<server>/<tool>/+handler.ts`. Check both Conditions because either one can call the Tool.
- A changed Excerpt appears by its ID. For example, `<plugin>:body:skills/<name>/SKILL.md` identifies a skill body. `<plugin>:file:<path>` identifies a file. `<plugin>:*` means the Case had a Pessimized Run for that plugin. Any edit to it reruns the Case.
- For a Pessimized Run, inspect `pessimized[]` of the Run and of each Recording before it for `plugin` and `reason`. When present, `cause.text` gives the tool call or output that hid what the Run read. `Skill(ascendo-reuse-friendly-plugin-layouts)` shows how to avoid it.
- For `reason: file`, check `cause.text` for scripts and data files. A single undeclared file can prevent reuse after any plugin edit. If every file has an entry, check the other loaded plugins for undeclared shell hooks or programs in `bin/`.
- For a Disclosed Run, inspect `disclosed[]` of the Run and of each Recording before it. Each Disclosure names a `plugin`. For `reason: script`, check `files` and `cause.text`. For `reason: hooks`, check the plugin's declarations for code that can run without a tool call. The report cannot identify an individual hook. Follow `continues` from the Run through `recordings[]`.
- If a declaration omits a file, report which results may be stale. Correct the declaration before relying on those results. A change to the set of declared files reruns every Case that loads the plugin.
- A Version Mismatch appears as `stale: true` on a Run. Its Session, a continued Turn, or a Vote used a different Agent Runtime version. The warning permits reuse and leaves the exit code unchanged. Use `asc run full --refresh all` with the Case globs to refresh both Conditions. Use `--refresh baseline` or `--refresh plugin` to refresh only one Condition.
- Ascendo can reuse results after a Harness or database adapter implementation changes in `+config.ts` or its external dependencies when the identity and resolved settings stay the same. Other edits it can miss include files read by the Suite without an import, packages in `node_modules`, and changes to only the execute permission of a Plugin file. Use `asc run full --refresh all` with the affected Case globs when such an edit matters. Use `--refresh baseline` or `--refresh plugin` for one Condition.

A refresh also replaces the Recordings that the selected Cases continue in the refreshed Conditions. If a Recording changes, even branches outside the globs can start from different history on their next Run. Identify those branches and recheck their premises before interpreting their next results.

## Disk Space

Run `asc clean list` to see how much each cleanup would free. It deletes nothing. Every other cleanup needs authorization. Name the loss when you ask:

| Cleanup       | Loss                                                                                                   |
| ------------- | ------------------------------------------------------------------------------------------------------ |
| `logs`        | Reports, HTML pages, and raw logs. No Run is lost. Pinning then needs a new whole-Suite `full` report. |
| `unused`      | Runs that the current Suite cannot use. Another branch may need them.                                  |
| `superseded`  | Every Run that the next `full` Invocation would not reuse. Reverting an edit then costs money again.   |
| `transcripts` | Rationales, transcripts, and databases. All scores stay. Editing a Grader then runs the agent again.   |

Use `asc clean <cleanup>` or `ascendo:clean_artifacts`. Cleanup affects the entire project even with a custom `suite`. Check `.ascendo/.gitignore` first. If the team commits `.ascendo/+cache/`, a deletion reaches the whole team with the next commit.
