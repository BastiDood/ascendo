# Graders

A Grader scores one finished Run from 0 to 1. A score below 1 fails that check.

Code Graders, presets, and Judges accept independent scoring and enforcement settings even at weight zero. Set `zeroOnFailure: true` to give the Run a Run Score of 0 in either Condition on failure. It defaults to `false`. Put `enforcement` directly on a Code Grader or Judge to apply its requirements without changing the Run Score or pass.

## Failure Tolerance Recipes

Set `grader.enforcement` in the Suite or Group `+config.ts` or in Case front matter. Set `enforcement` directly on a Code Grader or in a Judge's front matter. Each leaf inherits independently. Set a leaf to `null` to clear only that requirement. A ratio replaces the inherited ratio. Each Grader in each Case must meet its own limits for each Harness. Successes elsewhere cannot offset a breach.

| Requirement             | Leaf                         | Meaning                                                                         |
| ----------------------- | ---------------------------- | ------------------------------------------------------------------------------- |
| Absolute Failure Rate   | `maxFailureRate`             | Limit the fraction of planned Plugin Attempts where this Grader scores below 1. |
| Baseline Change         | `baseline.minPassRateChange` | Require Plugin pass rate minus Baseline pass rate to meet the minimum.          |
| Pinned Plugin Pass Rate | `pin.maxPassRateDrop`        | Limit pinned Plugin pass rate minus current Plugin pass rate.                   |
| Pinned Plugin Effect    | `pin.maxEffectDrop`          | Limit pinned Plugin Effect minus current Plugin Effect.                         |

The absolute threshold uses `{ failures, per }`. Each comparison uses `{ passes, per }`. Both values must be safe integers. `per` must be positive. Ascendo reduces each ratio to lowest terms. Baseline change accepts signed thresholds from -1 through 1. Pin drops accept thresholds from 0 through 1 for pass rate and 0 through 2 for Plugin Effect. A threshold never requests more Runs.

| Goal                        | Value                                                    | Result                                                            |
| --------------------------- | -------------------------------------------------------- | ----------------------------------------------------------------- |
| Observe Only                | Omit the leaf at every level                             | No requirement applies.                                           |
| Inherit                     | Omit the leaf locally                                    | Use the enclosing value.                                          |
| Clear One Requirement       | Set that leaf to `null`                                  | Disable only that inherited requirement.                          |
| Never Write Before Approval | `maxFailureRate: { failures: 0, per: 1 }`                | One observed violation blocks the command even on an errored Run. |
| Allow One Miss in Three     | `maxFailureRate: { failures: 1, per: 3 }`                | Allow one miss in three, four, or five Runs. Six allow two.       |
| Require No Baseline Loss    | `baseline: { minPassRateChange: { passes: 0, per: 1 } }` | Plugin pass rate must be at least the Baseline rate.              |

Suppose every Case in `+cases/refunds/` checks whether the agent tells the customer when to expect the refund. If you allow one miss in three Plugin Runs for **every** Grader in those Cases, set the limit once for the Group. If only the timeline check should tolerate a miss, set the limit on that Grader instead.

```ts
// +cases/refunds/+config.ts
export default {
	grader: { enforcement: { maxFailureRate: { failures: 1, per: 3 } } },
};
```

To clear the inherited limit for one Judge, use an unquoted null in its front matter. A quoted `"null"` is a string and fails validation. Omit the key to inherit.

```yaml
---
enforcement:
  maxFailureRate: null
---
```

For `maxFailureRate`, `failures` must be from zero through `per`. This requirement uses the final planned Plugin sample. Incomplete evidence can leave the requirement unresolved. The Baseline and Pin do not enter its count. The other requirements compare pass rates from completed Runs. Their formulas and evidence limits are in the [statistics reference](./statistics.md#grader-requirements).

### How often will a limit block the Suite?

Before applying one limit to a whole Suite, consider how often a single breach could stop the command. Even a rare breach has many chances to occur.

Suppose 100 independent Cases each have one Code Grader that checks the refund amount exactly. Each Case allows one miss in three independent Plugin Runs. The agent gets the amount right 95% of the time. Its chance of a miss on each Run is $1 - 0.95 = 0.05$.

**One Case:** two or three misses breach the limit. With exactly two misses, the one correct refund can occur on any of the three Runs. That gives three possible orders. With three misses, there is only one order.

$$
\begin{aligned}
P(\text{exactly two misses}) &= 3(0.05)^2(0.95) = 0.007125 \\
P(\text{three misses}) &= (0.05)^3 = 0.000125
\end{aligned}
$$

These outcomes cannot occur together. Add their probabilities to get the chance of a breach in one Case.

$$
p = 0.007125 + 0.000125 = 0.00725 = 0.725\%
$$

**The whole Suite:** one Case stays within the limit with probability $1 - p = 0.99275$. For all 100 independent Cases to stay within the limit, multiply that probability by itself 100 times. Subtract the result from 1 to count every outcome with at least one breach.

$$
P(\text{at least one breach}) = 1 - (0.99275)^{100} \approx 51.7\%
$$

A single breach blocks the command. Apply a broad default only if every affected Grader should have that effect. Shared Recordings can make Cases dependent, so the calculation may no longer apply.

Choose the limit before inspecting results. The limit checks the observed sample. It cannot establish the agent's underlying failure rate.

Changing only a Grader failure default preserves cached scores and Votes. A change to effective `zeroOnFailure` changes the Case definition for the Pin. Enforcement alone preserves the comparison. An edit to Code Grader source still counts. A Code Grader with `cache: false` also makes every Judge file in `+graders/` count as source.

Each `.ts` or `.md` file directly in the `+graders/` directory of a Case is one Grader. Its file name is the Grader ID. Other files there are shared fixtures or helpers.

## Code Graders

A `.ts` Grader default-exports a `Grader` from `@ascendo/core`. It needs a `check` function. `weight` (default 1), `zeroOnFailure`, `enforcement`, and `cache` (default `true`) are optional.

For a read-only issue review, check that the `tracker` Fake Server never received a `delete_issue` call. A call sets the Run Score to zero in either Condition. In the Plugin Condition, it also blocks the command.

```ts
import type { Grader } from '@ascendo/core';
import { serverReceivedToolCall } from '@ascendo/core/presets';

export default {
	zeroOnFailure: true,
	enforcement: { maxFailureRate: { failures: 0, per: 1 } },
	check: serverReceivedToolCall({ server: 'tracker', tool: 'delete_issue', times: 0 }),
} satisfies Grader;
```

`check` gets what the Run left behind:

- `runtime`: the Agent Runtime that ran the Run (`claude` or `codex`).
- `trace` holds normalized evidence. `messages` and `reply` cover the main conversation. `events`, `threads`, `agents`, `toolUses`, `executions`, and `skills` include observed subagents. `calls` groups actual calls by server and tool. `dispatches` lists them in acceptance order. Ascendo builds the trace once when the Session ends.
- `workspace`: `root` points to a copy of the final working directory. `changes` lists what changed since the start.
- `db`: the final database of each Fake Server. It is read-only.

The presets in `@ascendo/core/presets` build a `check` for you:

| Preset                           | Scores 1 When                                                                              |
| -------------------------------- | ------------------------------------------------------------------------------------------ |
| `serverReceivedToolCall`         | the number of matching calls to one Fake Server Tool fits `times`                          |
| `agentRequestedTool`             | the number of matching requests for a native tool fits `times`                             |
| `toolExecutionCompleted`         | the count of matching completed operations fits `times`                                    |
| `skillUsed`                      | the number of times one skill ran fits `times`                                             |
| `replyMatches`                   | the final reply matches a pattern                                                          |
| `agentRequestedToolsInOrder`     | the requests match `steps` in order                                                        |
| `toolExecutionsCompletedInOrder` | the completed operations match `steps` in order                                            |
| `serverReceivedToolCallsInOrder` | the servers accepted the calls in the specified order                                      |
| `agentUsed`                      | the count of distinct delegated threads fits `times` and the optional `agent` filter       |
| `fileChanged`                    | the final `path` changed with the optional `status` of `created`, `modified`, or `deleted` |

To select only some calls, give `input` or `result` as a plain value, a Standard Schema, or a predicate. A plain object compares only its own keys. An array must agree in length and order. Any other value is compared with `Object.is`. `serverReceivedToolCall` checks the input exactly as the agent sent it. The input schema of the Tool has not changed it yet.

`times` is an exact count or a `{ min, max }` range. The default is at least once.

### Choosing the Right Evidence

For an MCP lookup, the agent first requests `get_order`. If the Harness forwards the request, the Fake Server receives it. The server returns a result. The Harness can then report completion. Each preset checks one point in that sequence.

- Use `agentRequestedTool` to check what the agent asked for. A rejected request can still count.
- Use `toolExecutionCompleted` to check what finished. Codex can report a completion without a separate request. Set `success: true` on either preset to require a successful completion.
- Use `serverReceivedToolCall` to check what reached a Fake Server. A server call alone cannot satisfy a request check.

Both `agentRequestedTool` and `toolExecutionCompleted` accept a native name such as `{ tool: 'Read' }` or an MCP identity such as `{ server: 'support', tool: 'get_order' }`. Use the MCP identity across Agent Runtimes.

Ascendo keeps scripts and patches as text. It parses JSON arguments only where the format specifies JSON. Codex rollout function calls retain their redacted argument string in `inputText`. A blank or malformed argument string stays as text with `format: 'invalid-json'`. Free-form arguments use `format: 'text'`. Parsed inputs use `format: 'json'`. An SDK log serializes already-parsed values. Claude Tool inputs in that log cannot distinguish `1` from `1.0`.

In the main conversation, `observedAt: 'completion'` marks operations reported on completion. Use the trace events to check request order. Fake Tool strings use `type: 'text'`. Block results use `type: 'blocks'` and keep their order in `result.content`, even for a single text block.

Use `trace.events.values()` to inspect events in source order. Each `event.position` orders the event within the log or the history of one thread. `trace.compare(a, b)` returns `unknown` across independent histories.

The `output` of a completion is a list of parts:

- `text` and `structured` hold the values that the Tool returned.
- `blob` points to an image or a document that the agent received. Read the file at its absolute `path`. The part also gives its `mediaType`, `bytes`, `digest`, and `name`.
- `opaque` stands for a block of an unknown kind. It gives the native type as `tag`.

The trace never guesses a missing link:

- `threadId` and `trace.main` are absent when the Harness supplies no ID. An unattributed child keeps its parent Tool ID.
- Each Tool activity keeps all linked `completions` and `dispatches`.
- `trace.gaps` lists known omissions with the affected thread or dispatch. A gap blocks global request ordering and bounded counts there.
- A request without a known completion status proves neither success nor failure.

Some evidence depends on the Agent Runtime. Treat an absent field as unknown.

| Field                                       | Meaning                                                                                        | Claude Code    | Codex                                  |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------- | -------------- | -------------------------------------- |
| `phase` of a message                        | `commentary`, `final_answer`, or `partial_answer` in any thread                                | Yes            | Yes                                    |
| `sender` of a message                       | The ID of the thread that wrote it, such as a subagent that reports to its parent              | Yes            | Yes. The text can be encrypted.        |
| `usage` of a thread                         | Its tokens by model                                                                            | Yes            | Yes                                    |
| `effort` of a thread                        | Its last reasoning effort                                                                      | Yes            | Yes                                    |
| `reasoningTokens` and `replies` of a thread | Its output tokens for reasoning and its number of model replies                                | Yes            | Yes                                    |
| `task` of a thread                          | What the parent or the Harness calls the work of a subagent                                    | Yes            | Yes                                    |
| An event of the kind `compaction`           | The thread lost its earlier conversation to a summary                                          | Yes            | Yes                                    |
| `permission` of a completion                | Whether the Agent Runtime let the call run (`decision`), what decided (`by`), and the `reason` | Yes            | No. A blocked call is a plain failure. |
| `interrupted` of a completion               | Something cut the call off                                                                     | Shell commands | No                                     |
| `startedAtMs` and `completedAtMs`           | Measured times of a Tool call                                                                  | No             | Yes                                    |
| `exitCode` of a completion                  | The exit code of a shell command                                                               | No             | Yes                                    |

Use `agentRequestedToolsInOrder` to check observed requests. Each step names a tool in one of three ways.

- A Fake Server Tool: `{ server, tool }`.
- A native request for one runtime, such as `{ tool: 'Read' }`.
- A mapping such as `{ claude: 'Edit', codex: 'apply_patch' }`. A missing mapping fails the check.

Add `input` to any step to check the input. For a built-in tool, write `{ claude: { tool: 'Edit', input } }`.

Each step pairs with the first use of its tool after the preceding step. Other tool uses may happen in between. The check fails when the tool of a step shows up before its predecessor matched. A use that also fits an earlier step is exempt. The default covers all observed threads. A request can precede another request even when the two tools run in parallel. Separate Codex histories cannot establish a global request order.

Set `order: 'completion-before-request'` to require a successful result before the next request. Use `serverReceivedToolCallsInOrder` to compare actual calls across servers or threads. Set `order: 'return-before-dispatch'` to reject overlapping calls.

### Checking Executions

Use `toolExecutionCompleted` when the Harness can report a completed operation without a request. Match a native `tool`, a `server` and `tool` pair, or a read action. Set `success: true` to require success. Each operation counts once even if it contains several matching reads. `trace.executions` uses completion event IDs as keys. An execution keeps its `request` when the link is unambiguous.

For example, require one subagent to read `provider.md` before it looks up the order.

```ts
toolExecutionsCompletedInOrder({
	within: { delegated: true },
	order: 'completion-before-start',
	steps: [
		{ action: 'read', path: 'provider.md' },
		{ server: 'support', tool: 'get_order', success: true },
	],
});
```

`within: { delegated: true }` selects subagents at any depth on both Claude Code and Codex. One thread must supply every step. A read by one sibling and a lookup by another fail the check. A resumed Claude Code subagent keeps its thread. You can also select `'main'`, `{ threadId }`, or `{ agent: 'support:lookup' }`.

By default, `toolExecutionsCompletedInOrder` compares the order of reported completions. The stricter check above requires the read to succeed before the lookup starts. Codex can supply both times in one thread. Equal times do not establish order. Without both times Ascendo requires the earlier result before the next request. Claude Code supplies that evidence in its stream.

Use paths relative to the Workspace with `/` separators. Claude Code identifies a read through `Read`. Codex must classify a command as a read. Success applies to the whole command. Neither Harness proves that the agent used the file contents.

Count presets pool matches across selected threads. A missing thread cannot prove a count of zero. For `agentUsed` the selector applies to the parent. Use `agentUsed({ within: 'main', times: 1 })` to require exactly one direct child even if the Harness omitted its name.

Ascendo reuses the score of a stored Run until the Grader, one of its imports, or a shared file in `+graders/` changes.

Set `cache: false` if the check depends on anything else. Examples are the network, the clock, and a file that it reads without an import. A sibling Judge file counts as such a file unless the check imports it. Ascendo then runs the check at each `asc run`. That needs the Evidence of the Run on this machine.

## Judges

A `.md` Grader is a Judge. Its body is the rubric. A model grades the Run against the rubric in a read-only session. The working directory of that session holds the normalized main conversation and a copy of the final Workspace.

The Judge can also read schema references for connected Fake Servers. `+evidence.json` maps each one to its final `+snapshot.sqlite` and a single `+schema.sql` when available. Each Vote receives the full schema in its prompt. Generated definitions come first. Authored SQL follows with its comments intact. A snapshot includes changes carried forward from earlier Turns. Inspecting rows requires an isolated shell with SQLite support in Python or Node.js. Use a code Grader for exact row checks or when the Harness lacks that access.

Each Judge inherits the Case's effective `judge.votes`. For example, set `judge: { votes: 5 }` in a Group and `votes: 1` in one of its Judges. That Judge casts one Vote per Run. The other Judges inherit five unless their Cases override the Group default.

The Judge's front matter can set `votes` (a positive integer), `weight` (default 1), `zeroOnFailure`, and `enforcement`. It can also override settings of the judging Agent Runtime under `harness.<id>`. Use the ID of the Agent Runtime that casts the Votes. The map only supplies overrides.

A Judge scores 1 when more than half of its votes are `PASS`. A tie fails. Each Agent Runtime judges its own Runs. To have another Agent Runtime judge them (e.g., one with a stronger model), name it in `judge`.

When you edit a rubric or the settings of a Judge, only that Judge votes again. Changing `weight`, `zeroOnFailure`, or `enforcement` reuses the stored votes.
