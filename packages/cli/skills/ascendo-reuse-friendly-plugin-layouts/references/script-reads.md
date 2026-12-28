# Map the Reads of a Program

Use `dangerouslyDeclaredReads` in `+config.ts` when frequent edits cause expensive reruns. A declaration takes work to maintain. Ascendo trusts it even when the program changes. If you cannot account for every possible read, keep the default.

1. **Identify the program.** Check the prompt, tool call, or output in the report. If a Disclosure names only the plugin, inspect its hooks and other code that can run on its own. The configuration reference in `Skill(ascendo-glossary)` lists the required entries.
2. **Follow every code path.** Check imports, file opens, directory listings, and calls to other programs. Inspect local modules and child processes too. Use the `ast` module for Python or `ast-grep` for JavaScript and TypeScript. For shell scripts, check `source`, redirects, and paths built from variables.
3. **List files relative to the plugin root.** Resolve paths based on `__file__`, `import.meta.dirname`, or `$(dirname "$0")`. Cover every possible value of a computed path. For example, use `policies/` if the region determines which policy the script opens. A script can read files that no Case uses yet.
4. **Check your list.** If you can run the program safely, compare the list with the files it opens on representative inputs. A Python audit hook can record `open` events. For Node.js, preload a tracer with `node --import` to log `fs` calls. Keep the tracer outside the plugin. A trace covers only the branches that ran.
5. **Declare the reads.** List each imported module under the program that loads it. If the module reads files, give it its own entry. Ascendo follows those entries. It cannot track installed Python packages or packages in `node_modules/`. After an edit to those packages, use `asc run full --refresh all` with the affected Case globs.
6. **Review the next report.** Check Disclosed Runs against the declarations. If `reason: file` remains, inspect the entire call or output for undeclared files. Check the other loaded plugins for undeclared code before adding more entries.

## Split a Program by Its Jobs

Ascendo uses one list of files for every call to a program. Suppose `hooks/guard.py shell` reads `skills/shell-rules/shell.json` and `hooks/guard.py reply` reads `skills/tone-rules/tone.json`. The entry for `guard.py` must include both files. An edit of either file repeats the Plugin Runs for both jobs.

In this example, Claude Code reports `PreToolUse` in 4 of 20 Cases and `Stop` in all 20. The shell check runs on `PreToolUse`. The reply check runs on `Stop`. No other code reads the rules. No Run uses either skill by name.

| Edit         | Reruns with One Entry | Reruns with a Split |
| ------------ | --------------------- | ------------------- |
| `shell.json` | 20 Cases              | 4 Cases             |
| `tone.json`  | 20 Cases              | 20 Cases            |
| `guard.py`   | 20 Cases              | 20 Cases            |

### Decide Whether to Split

Keep one entry if the jobs read the same files, run in the same Cases, or use the same hook event. Ascendo counts all hooks for a reported event across every loaded plugin. Different matchers do not help. An edit to an Always-Loaded File still repeats every Case that loads the plugin.

If the user often edits a file that only one job reads, estimate how many Cases would rerun before and after the split. Explain the cost of maintaining and launching an extra script for each job. Ask the user whether the savings justify the change. Keep one entry if the savings are small or uncertain.

### Split the Program

1. Give each job a script that fixes the argument. This example uses `bash`. The `exec` command passes standard input to Python and preserves its exit status. Create `hooks/guard-reply.sh` the same way with `reply` in place of `shell`.
   ```bash
   # hooks/guard-shell.sh
   exec python3 "$(dirname "$0")/guard.py" shell "$@"
   ```
2. Change the shell hook to `bash "${CLAUDE_PLUGIN_ROOT}/hooks/guard-shell.sh"`. Use `hooks/guard-reply.sh` for the reply hook. Remove the job argument from each caller. Check the skills for direct calls to `guard.py`. If any must stay, keep the shared entry and reconsider the split.
3. Replace the shared entry with one per script as shown below. Keeping the entry for `hooks/guard.py` would add both rule files to both scripts.
4. Verify both jobs against the same inputs as before. Check their outputs and exit codes. If either script can still select both jobs, its entry needs both rule files.

```ts
import { claude } from '@ascendo/adapter-claude';
import type { Config } from '@ascendo/core';

export default {
	harness: [claude()],
	dangerouslyDeclaredReads: {
		support: {
			'hooks/guard-shell.sh': ['hooks/guard.py', 'skills/shell-rules/shell.json'],
			'hooks/guard-reply.sh': ['hooks/guard.py', 'skills/tone-rules/tone.json'],
		},
	},
} satisfies Config;
```
