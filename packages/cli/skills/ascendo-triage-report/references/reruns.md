# Reruns

Ascendo decides about the stored Sessions of each message separately for each Condition. It looks at every plugin file and handler that any of these Sessions used. In the Plugin Condition, it also looks at everything that `triggers` declares. If one of them changed, all Sessions from before the edit run again with the messages after them. This includes the Sessions that never used it. Reverting the edit makes them reusable again.

Read `cases[].reuse.baseline` and `cases[].reuse.plugin` in the JSON report. The `type` gives the reason:

| Type         | Meaning                                                   | What to Check                                                                                                                                |
| ------------ | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `reused`     | Stored Attempts still match. New ones can join them.      | `reused` of each entry in `runs[].messages[]`                                                                                                |
| `changed`    | A dependency in that list has changed.                    | `dependencies[]`                                                                                                                             |
| `new`        | No Session is stored for the current inputs.              | The prompt, the Role, the start state, the settings, and the Always-Loaded Files                                                             |
| `errored`    | Every matching Attempt ended with an error.               | The errors of the stored Attempts                                                                                                            |
| `unscored`   | Attempts match but none has every score that it needs.    | Whether a teammate shared the Runs without their Evidence                                                                                    |
| `stranded`   | No Attempt finished these messages. It cannot go on here. | Whether another machine or account ran them, the Agent Runtime version changed, `asc clean transcripts` ran, or another `asc run` was active |
| `unreadable` | Ascendo cannot read the stored Attempts.                  | The files below `.ascendo/+cache/`                                                                                                           |
| `forced`     | `--refresh` replaced the stored Attempts.                 | The command that started the Invocation                                                                                                      |

Use these details to find the cause:

- A changed handler or private dependency appears as `+servers/<server>/<tool>/+handler.ts`. Check both Conditions because either one can call the Tool.
- A changed plugin file appears by its ID. For example, `<plugin>:body:skills/<name>/SKILL.md` is the body of a skill. `<plugin>:file:<path>` is any other file. `<plugin>:*` means the Case had a Pessimized Run for that plugin or lists an undeclared program or a skill with hooks in `triggers`. Any edit to it reruns the Case.
- For a Pessimized Run, inspect `pessimized[]` of each entry in `messages[]` for `plugin` and `reason`. When present, `cause.text` shows the prompt, tool input, or output line that triggered the warning. A directory heading from `ls -R` can trigger it even if the agent never opened a file. `Skill(ascendo-reuse-friendly-plugin-layouts)` shows how to avoid it.
- For `reason: file`, check `cause.text` for scripts and data files. A single undeclared file can prevent reuse after any plugin edit. If every file has an entry, check the other loaded plugins for undeclared shell hooks or programs in `bin/`.
- For a Disclosed Run, inspect `disclosed[]` of each entry in `messages[]`. Check `plugin` to identify the affected plugin. For `reason: script`, check `files` and `cause.text`. For `reason: hooks`, check the plugin's declarations for code that can run without a tool call. The report cannot identify an individual hook.
- If an edited file is missing from the report, check whether the Case depends on it. Add it to `triggers.files` or run `asc run lite --refresh plugin` with the Case glob.
- If a declaration omits a file, report which results may be stale. Correct the declaration before relying on those results. A change to the set of declared files reruns every Case that loads the plugin.
- A Version Mismatch appears as `stale: true` on a Run. One of its Sessions or a Vote used a different Agent Runtime version. The warning permits reuse and leaves the exit code unchanged. A new version cannot continue a stored Conversation. After an upgrade, an edit of a later message thus starts the Attempt over at the first one. Use `asc run full --refresh all` with the Case globs to refresh both Conditions. Use `--refresh baseline` or `--refresh plugin` to refresh only one Condition.
- Ascendo can reuse results after a Harness or database adapter implementation changes in `+config.ts` or its external dependencies when the identity and resolved settings stay the same. Other edits it can miss include files read by the Suite without an import, packages in `node_modules`, and changes to only the execute permission of a Plugin file. Use `asc run full --refresh all` with the affected Case globs when such an edit matters. Use `--refresh baseline` or `--refresh plugin` for one Condition.

For a Case with `after`, the reason explains the message after the longest stored Attempt that goes on. A shorter one can run earlier messages again. `reused` in `runs[].messages[]` shows which ones. With `unscored` or `stranded`, Ascendo ignored every stored Run of that side and ran new ones. A refresh starts the selected Cases over at the first message. It also replaces the earlier replies of their Conversations. Other Cases that share them get new Sessions.

## Disk Space

Run `asc clean list` to see how much each cleanup would free. It deletes nothing. Every other cleanup needs authorization. Name the loss when you ask:

| Cleanup       | Loss                                                                                                                                                   |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `logs`        | Reports, HTML pages, and raw logs. No Run is lost. Pinning then needs a new whole-Suite `full` report.                                                 |
| `unused`      | Runs that the current Suite cannot use. Another branch may need them.                                                                                  |
| `superseded`  | Every Run that the next `full` Invocation would not reuse. Reverting an edit then costs money again.                                                   |
| `transcripts` | Rationales, transcripts, databases, and what continues a Conversation. All scores stay. Editing a Grader or a later message then runs the agent again. |

Use `asc clean <cleanup>` or `ascendo:clean_artifacts`. Cleanup affects the entire project even with a custom `suite`. Check `.ascendo/.gitignore` first. If the team commits `.ascendo/+cache/`, a deletion reaches the whole team with the next commit.
