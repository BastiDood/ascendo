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
- `trace` holds normalized evidence. `messages` and `reply` cover the main conversation. `events`, `threads`, `agents`, `toolUses`, `executions`, and `skills` include observed subagents. `calls` groups actual calls by server and tool. `dispatches` lists them in acceptance order.
- `native` provides the redacted SDK log through `await native.log()`. Each entry of `native.transcripts` holds a thread ID and a `read()` method for its persisted history. Check `native.runtime` before reading a source to narrow the returned entries to the Harness. Each source is decoded on first read. All Graders share its entries. Each entry retains its redacted JSON in `value`. This includes unfamiliar entries. Histories can include earlier turns.
- `workspace`: `root` points to a copy of the final working directory. `changes` lists what changed since the start.
- `db`: the final database of each Fake Server. It is read-only.

The presets in `@ascendo/core/presets` build a `check` for you:

| Preset                 | Scores 1 When                                                                              |
| ---------------------- | ------------------------------------------------------------------------------------------ |
| `toolCalled`           | the number of matching calls to one Fake Server Tool fits `times`                          |
| `toolUsed`             | the number of matching requests for a native tool fits `times`                             |
| `toolExecuted`         | the count of matching completed operations fits `times`                                    |
| `skillUsed`            | the number of times one skill ran fits `times`                                             |
| `replyMatches`         | the final reply matches a pattern                                                          |
| `toolsUsedInOrder`     | the requests match `steps` in order                                                        |
| `toolsExecutedInOrder` | the completed operations match `steps` in order                                            |
| `toolsCalledInOrder`   | the servers accepted the calls in the specified order                                      |
| `agentUsed`            | the count of distinct delegated threads fits `times` and the optional `agent` filter       |
| `fileChanged`          | the final `path` changed with the optional `status` of `created`, `modified`, or `deleted` |

To select only some calls, give `input` or `result` as a plain value, a Standard Schema, or a predicate. A plain object compares only its own keys. An array must agree in length and order. Any other value is compared with `Object.is`. `toolCalled` checks the input exactly as the agent sent it. The input schema of the Tool has not changed it yet.

`times` is an exact count or a `{ min, max }` range. The default is at least once.

Use the native request name in `toolUsed`. Set `success: true` to require a successful completion. Ascendo keeps scripts and patches as text. It parses JSON arguments only where the format specifies JSON. Codex rollout function calls retain their redacted argument string in `inputText`. A blank or malformed argument string stays as text with `format: 'invalid-json'`. Free-form arguments use `format: 'text'`. Parsed inputs use `format: 'json'`. An SDK log serializes already-parsed values. Claude Tool inputs in that log cannot distinguish `1` from `1.0`.

In the main conversation, `observedAt: 'completion'` marks operations reported on completion. Use the trace events to check request order. Fake Tool strings use `type: 'text'`. Block results use `type: 'blocks'` and keep their order in `result.content`, even for a single text block.

Use `trace.events.values()` to inspect events in source order. Each `event.position` identifies the log or a transcript, a one-based line, and a zero-based block. Use `await native.read(event.position)` to read the redacted entry. Each Tool activity keeps all linked `completions` and `dispatches`. Reasoning summaries are distinct from thinking. Unrecognized content blocks retain their native value. `threadId` and `trace.main` are absent when the Harness supplies no corresponding ID. An unattributed child keeps its parent Tool ID. `trace.compare(a, b)` returns `unknown` across independent histories. `trace.gaps` lists known omissions. Each gap identifies its kind and any affected thread or dispatch. Gaps block global request ordering and bounded counts in affected scopes. A request without a known completion status cannot prove that a matching success or failure never occurred.

Use `toolsUsedInOrder` to check observed requests. Each step names a tool in one of three ways.

- A Fake Server Tool: `{ server, tool }`.
- A native request for one runtime, such as `{ tool: 'Read' }`.
- A mapping such as `{ claude: 'Edit', codex: 'apply_patch' }`. A missing mapping fails the check.

Add `input` to any step to check the input. For a built-in tool, write `{ claude: { tool: 'Edit', input } }`.

Each step pairs with the first use of its tool after the preceding step. Other tool uses may happen in between. The check fails when the tool of a step shows up before its predecessor matched. A use that also fits an earlier step is exempt. The default covers all observed threads. A request can precede another request even when the two tools run in parallel. Separate Codex histories cannot establish a global request order.

Set `order: 'completion-before-request'` to require a successful result before the next request. Use `toolsCalledInOrder` to compare actual calls across servers or threads. Set `order: 'return-before-dispatch'` to reject overlapping calls.

### Checking Executions

Use `toolExecuted` when the Harness can report a completed operation without a request. Match a native `tool`, a `server` and `tool` pair, or a read action. Set `success: true` to require success. Each operation counts once even if it contains several matching reads. `trace.executions` uses completion event IDs as keys. An execution keeps its `request` when the link is unambiguous.

For example, require one subagent to read `provider.md` before it looks up the order.

```ts
toolsExecutedInOrder({
	within: { delegated: true },
	order: 'completion-before-start',
	steps: [
		{ action: 'read', path: 'provider.md' },
		{ server: 'support', tool: 'get_order', success: true },
	],
});
```

`within: { delegated: true }` selects subagents at any depth on both Claude Code and Codex. One thread must supply every step. A read by one sibling and a lookup by another fail the check. A resumed Claude Code subagent keeps its thread. You can also select `'main'`, `{ threadId }`, or `{ agent: 'support:lookup' }`.

By default, `toolsExecutedInOrder` compares the order of reported completions. The stricter check above requires the read to succeed before the lookup starts. Codex can supply both times in one thread. Equal times do not establish order. Without both times Ascendo requires the earlier result before the next request. Claude Code supplies that evidence in its stream.

Use paths relative to the Workspace with `/` separators. Claude Code identifies a read through `Read`. Codex must classify a command as a read. Success applies to the whole command. Neither Harness proves that the agent used the file contents.

Count presets pool matches across selected threads. A missing thread cannot prove a count of zero. For `agentUsed` the selector applies to the parent. Use `agentUsed({ within: 'main', times: 1 })` to require exactly one direct child even if the Harness omitted its name.

Ascendo reruns every code Grader on the stored Runs at each `asc run`. Set `cache: true` to reuse the stored score instead. Do this only if the Grader depends on nothing but its own file, its imports, and the other files in `+graders/`.

## Judges

A `.md` Grader is a Judge. Its body is the rubric. A model grades the Run against the rubric in a read-only session. The working directory of that session holds the normalized main conversation and a copy of the final Workspace.

The front matter can set `votes` (overrides the Suite default), `weight` (default 1), `zeroOnFailure`, and `propagateOnFailure`. It can also override settings of the judging Agent Runtime under `claude` or `codex` (or its `id`).

A Judge scores 1 when more than half of its votes are `PASS`. A tie fails. Each Agent Runtime judges its own Runs. To have another Agent Runtime judge them (e.g., one with a stronger model), name it in `judge`.

When you edit a rubric or the settings of a Judge, only that Judge votes again. Changing `weight`, `zeroOnFailure`, or `propagateOnFailure` reuses the stored votes.
