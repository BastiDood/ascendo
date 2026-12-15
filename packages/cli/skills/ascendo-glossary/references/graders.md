# Graders

A Grader scores one finished Run from 0 to 1. A score below 1 fails that check.

Choose what a failed check should do. Code Graders, presets, and Judges accept both settings. Each defaults to `false` and applies even at weight zero.

- Set `zeroOnFailure: true` to give the Run a Run Score of 0 in either Condition.
- Set `propagateOnFailure: true` to flag the Case and fail `asc run` if the check fails on any Plugin Run. This setting alone leaves the Run Score unchanged.

Each `.ts` or `.md` file directly in the `+graders/` directory of a Case is one Grader. Its file name is the Grader ID. Other files there are shared fixtures or helpers.

## Code Graders

A `.ts` Grader default-exports a `Grader` from `@ascendo/core`. It needs a `check` function. `weight` (default 1), `zeroOnFailure`, `propagateOnFailure`, and `cache` (default `false`) are optional.

```ts
import type { Grader } from '@ascendo/core';
import { toolCalled } from '@ascendo/core/presets';

export default {
	zeroOnFailure: true,
	propagateOnFailure: true,
	check: toolCalled({ server: 'tracker', tool: 'delete_issue', times: 0 }),
} satisfies Grader;
```

`check` gets what the Run left behind:

- `runtime`: the Agent Runtime that ran the Run (`claude` or `codex`).
- `transcript`: the messages, the final `reply`, the `toolUses` of the agent, the `calls` to each Fake Server Tool, and the `skills` that ran.
- `workspace`: `root` points to a copy of the final working directory. `changes` lists what changed since the start.
- `db`: the final database of each Fake Server. It is read-only.

The presets in `@ascendo/core/presets` build a `check` for you:

| Preset             | Scores 1 When                                                     |
| ------------------ | ----------------------------------------------------------------- |
| `toolCalled`       | the number of matching calls to one Fake Server Tool fits `times` |
| `toolUsed`         | the number of matching uses of one built-in tool fits `times`     |
| `skillUsed`        | the number of times one skill ran fits `times`                    |
| `replyMatches`     | the final reply matches a pattern                                 |
| `toolsUsedInOrder` | the agent used tools in the order of `steps`                      |

To select only some calls, give `input` or `result` as a plain value, a Standard Schema, or a predicate. A plain object compares only its own keys. An array must agree in length and order. Any other value is compared with `Object.is`. `toolCalled` checks the input exactly as the agent sent it. The input schema of the Tool has not changed it yet.

`times` is an exact count or a `{ min, max }` range. The default is at least once.

`toolUsed` names a built-in tool of one Agent Runtime as its transcript shows it. [Codex](./codex.md#tool-names) lists its transcript names.

`toolsUsedInOrder` takes a list of `steps`. Each step names one tool in one of two ways:

- A Fake Server Tool: `{ server, tool }`.
- A built-in tool with one name per Agent Runtime: `{ claude: 'Edit', codex: 'apply_patch' }`. An Agent Runtime without a name skips the step.

Add `input` to either kind of step to check the input. For a built-in tool, write `{ claude: { tool: 'Edit', input } }`.

Each step pairs with the first use of its tool after the preceding step. Other tool uses may happen in between. The check fails when the tool of a step shows up before its predecessor matched. A use that also fits an earlier step is exempt. Subagent calls do not count. Only the main thread of the transcript does. Parallel calls can appear in either order.

Ascendo reruns every code Grader on the stored Runs at each `asc run`. Set `cache: true` to reuse the stored score instead. Do this only if the Grader depends on nothing but its own file, its imports, and the other files in `+graders/`.

## Judges

A `.md` Grader is a Judge. Its body is the rubric. A model grades the Run against the rubric in a read-only session. The working directory of that session holds a copy of the transcript and of the final Workspace.

The front matter can set `votes` (overrides the Suite default), `weight` (default 1), `zeroOnFailure`, and `propagateOnFailure`. It can also override settings of the judging Agent Runtime under `claude` or `codex` (or its `id`).

A Judge scores 1 when more than half of its votes are `PASS`. A tie fails. Each Agent Runtime judges its own Runs. To have another Agent Runtime judge them (e.g., one with a stronger model), name it in `judge`.

When you edit a rubric or the settings of a Judge, only that Judge votes again. Changing `weight`, `zeroOnFailure`, or `propagateOnFailure` reuses the stored votes.
