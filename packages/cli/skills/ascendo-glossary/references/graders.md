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
- `trace`: what the agents did.
  - `transcript` lists every step of every agent. A tool call is one step from its request to its result. Judges read the same list.
  - `agents` holds every agent by its ID. `main` is the ID of the one that got the prompt. `agents.get(id).transcript` gives only the steps of that agent.
  - `reply` is the final answer of the main agent.
  - `before(a, b)` tells whether one step came before another one. See [Order](#order).
  - `session` tells how the whole session went: `outcome`, `errors`, `turns`, `durationMs`, `costUsd`, and `usage`.
  - `gaps` lists what is missing.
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
| `agentUsed`                      | the count of distinct subagents fits `times` and the optional `agent` filter               |
| `fileChanged`                    | the final `path` changed with the optional `status` of `created`, `modified`, or `deleted` |

To select only some calls, give `input` or `result` as a plain value, a Standard Schema, or a predicate. A plain object compares only its own keys. An array must agree in length and order. Any other value is compared with `Object.is`. `serverReceivedToolCall` checks the input exactly as the agent sent it. The input schema of the Tool has not changed it yet.

`times` is an exact count or a `{ min, max }` range. The default is at least once.

### Choosing the Right Evidence

For an MCP lookup, the agent first requests `get_order`. If the Harness forwards the request, the Fake Server receives it. The server returns a result. The Harness can then report completion. Each preset checks one point in that sequence.

- Use `agentRequestedTool` to check what the agent asked for. A rejected request can still count.
- Use `toolExecutionCompleted` to check what finished. A script of the agent can run a tool without a separate request. Set `success: true` on either preset to require a successful completion.
- Use `serverReceivedToolCall` to check what reached a Fake Server. A server call alone cannot satisfy a request check.

Both `agentRequestedTool` and `toolExecutionCompleted` accept a native name such as `{ tool: 'Read' }` or an MCP identity such as `{ server: 'support', tool: 'get_order' }`. Use the MCP identity across Agent Runtimes.

Ascendo keeps scripts and patches as text. It parses JSON arguments only where the format specifies JSON. Codex rollout function calls retain their redacted argument string in `inputText`. A blank or malformed argument string stays as text with `format: 'invalid-json'`. Free-form arguments use `format: 'text'`. Parsed inputs use `format: 'json'`. An SDK log serializes already-parsed values. Claude Tool inputs in that log cannot distinguish `1` from `1.0`.

### Steps

Each step has a `type`:

- `message` holds a `text`. `from` tells who wrote it. `user` is the prompt. `assistant` is the agent itself. `agent` is another agent, which `senderId` names. The Harness wrote a `harness` text itself, such as the text of a skill or a notification. A `system` text is an instruction that the Harness added, such as its list of skills. Its `label` tells which one.
- `tool` holds a tool call. `requested` marks a call that the agent asked for itself. A step without it ran inside a script of the agent.
- `thinking` holds reasoning. `attachment` holds a file of a message. `compaction` marks where a summary replaced the earlier conversation.

A `tool` step holds these results:

- `output` is what the operation returned.
- `shown` is what the agent got back. It is present only when the Harness reports it apart from `output`.
- `call` is what the Fake Server received and returned. A string of a fake tool has `type: 'text'`. Block results have `type: 'blocks'` and keep their order in `content`, even for a single text block.
- `details` is what the Harness tells of the result beyond the output, such as `stderr` or the lines of a read. Its shape depends on the Agent Runtime and the tool.
- `completed` tells that the operation ended. A request without a `success` proves neither success nor failure.
- `truncated` tells that the middle of `output` is missing. Check it before you test for text that must be absent.

`callsTo(trace, 'support', 'refund')` from `@ascendo/core/presets` lists the calls of one fake tool with their types.

`output` and `shown` are lists of parts:

- `text` and `structured` hold the values that the tool returned.
- `blob` points to an image or a document that the agent received. Read the file at its absolute `path`. The part also gives its `mediaType`, `bytes`, `digest`, and `name`.
- `opaque` stands for a block of an unknown kind. It gives the native type as `tag`.

### Times

Each step also has the times of its moments in UTC. Each one is absent when the Agent Runtime does not report it.

| Step                                           | Order of Its Times                                                              |
| ---------------------------------------------- | ------------------------------------------------------------------------------- |
| A `message` or `attachment` that the agent got | `queuedAt` -> `receivedAt`                                                      |
| A `message` or `thinking` that the agent wrote | `writingStartedAt` -> `writtenAt`                                               |
| A `tool` step                                  | `writingStartedAt` -> `requestedAt` -> `startedAt` -> `endedAt` -> `returnedAt` |
| A `tool` step without `requested`              | `startedAt` -> `endedAt`                                                        |
| The `call` of a fake tool                      | `dispatchedAt` -> `returnedAt`                                                  |
| A `compaction`                                 | `startedAt` -> `compactedAt`                                                    |

- `queuedAt` is when the message began to wait. The agent did not know of it before `receivedAt`.
- `writingStartedAt` is when the model began the text or the request.
- `requestedAt` is when the agent had written the request. `startedAt` and `endedAt` belong to the operation itself.
- `returnedAt` is when the agent got the result. It did not know the result before. An operation can go on after its first output. Then `endedAt` is later than `returnedAt`. The step has no `order.end`.

For example, the report of a subagent waits while the main agent works:

| Time  | What Happens                                      | Field         |
| ----- | ------------------------------------------------- | ------------- |
| 10:00 | The subagent finishes. Its report begins to wait. | `queuedAt`    |
| 10:05 | The main agent asks for a refund.                 | `requestedAt` |
| 10:08 | The main agent gets the result of the refund.     | `returnedAt`  |
| 10:08 | The main agent gets the report.                   | `receivedAt`  |

The subagent finished before the refund. Its report still did not influence the refund. `trace.before` is `false` for the steps of the subagent and the refund.

Use the times to measure a duration. Never compare them to decide which of two steps came first. Use `trace.before` for that.

### Agents and Replies

Each agent also tells what no single step shows:

- `periods` lists when the agent worked. Each period has `startedAt`, `endedAt`, a `status`, and the `reason` of the end. An agent that gets a message after its end starts a new period. Two agents worked in parallel where their periods overlap.
- `replies` lists each call of the model with its `model`, `usage`, and `stopReason`. `calledAt` is when the model was called. The model knew nothing that came later. A step names its reply by `replyId`.
- `model` is the model that a subagent started with.

### Order

The transcript lists the steps of all agents by time. That is only a reading order. A step comes **before** another one only when its result could have influenced it:

1. The same agent had the result when it requested, received, or wrote the other step.
2. A subagent knows what its parent knew when the parent started it.
3. A parent that learns of the end of a subagent knows everything that the subagent did.
4. An agent that receives a message learns what its sender knew when it sent the message. A message that still waits tells the agent nothing.

These links chain. A step of one subagent comes before every step of a second one that started after the parent had learned of the end of the first. Any two other steps are unordered. That covers two parallel calls and the steps of two parallel subagents, even when one ended a minute earlier. `trace.before(a, b)` is then `false` both ways. The order presets fail for such steps.

`order` holds the place of a step in the transcript. `order.start` is when the agent requested, received, or wrote it. `order.end` is when the agent had its result. For a `tool` step without `requested`, they are the start and the end of the operation. Compare these numbers only within one agent.

Some evidence depends on the Agent Runtime. Treat an absent field as unknown.

| Field                                         | Meaning                                                                                        | Claude Code                              | Codex                                  |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------- | -------------------------------------- |
| `phase` of a message                          | `commentary`, `final_answer`, or `partial_answer` of any agent                                 | Yes                                      | Yes                                    |
| A message `from` an `agent`                   | The report or the task that another agent sent                                                 | Yes                                      | Yes. The text can be encrypted.        |
| `usage` of an agent                           | Its tokens by model                                                                            | Yes                                      | Yes                                    |
| `effort` of an agent                          | Its last reasoning effort                                                                      | Yes                                      | Yes                                    |
| `reasoningTokens` of an agent                 | Its output tokens for reasoning                                                                | Yes                                      | Yes                                    |
| `replies` of an agent                         | Each call of its model with the tokens                                                         | Yes                                      | Yes                                    |
| `task` of an agent                            | What the parent or the Harness calls the work of a subagent                                    | Yes                                      | Yes                                    |
| A step of the type `compaction`               | The agent lost its earlier conversation to a summary                                           | Yes                                      | Yes                                    |
| `permission` of a tool step                   | Whether the Agent Runtime let the call run (`decision`), what decided (`by`), and the `reason` | Yes                                      | No. A blocked call is a plain failure. |
| `interrupted` of a tool step                  | Something cut the call off                                                                     | Shell commands                           | No                                     |
| A step without `requested`                    | An operation inside a script of the agent                                                      | No                                       | Yes                                    |
| `exitCode` of a tool step                     | The exit code of a shell command                                                               | No                                       | Yes                                    |
| `queuedAt` of a message                       | When it was sent or began to wait                                                              | Yes, except for texts of the Harness     | No                                     |
| `writingStartedAt` of a step                  | When the model began it                                                                        | Thinking and tool calls                  | Texts and thinking                     |
| `requestedAt` and `returnedAt` of a tool step | When the agent asked for the call and when it got the result                                   | Yes                                      | Yes, on a step with `requested`        |
| `startedAt` of a tool step                    | When the operation itself started                                                              | Only for tools that can change something | Where Codex reports the operation      |
| `endedAt` of a tool step                      | When the operation itself ended                                                                | No                                       | Where Codex reports the operation      |
| `periods` of an agent                         | When it worked                                                                                 | Yes                                      | Yes                                    |
| `calledAt` and `stopReason` of a reply        | When the model was called and why it stopped                                                   | Yes                                      | No                                     |
| `skill`, `plugin`, and `agent` of a reply     | What the Harness credits for it                                                                | Yes                                      | No                                     |
| `details` of a tool step                      | What the Harness tells beyond the output                                                       | Most tools                               | Patches with an error stream           |

Use `agentRequestedToolsInOrder` to check that the agent knew the result of one step before it asked for the next one. Each step names a tool in one of three ways.

- A Fake Server Tool: `{ server, tool }`.
- A native request for one runtime, such as `{ tool: 'Read' }`.
- A mapping such as `{ claude: 'Edit', codex: 'apply_patch' }`. A missing mapping fails the check.

Add `input` to any step to check the input. For a built-in tool, write `{ claude: { tool: 'Edit', input } }`.

Every use of a step must come after a use of the step before it (see [Order](#order)). Other tool uses may happen in between. Within one agent, the result must have returned (`returnedAt`) before the agent asked for the next use (`requestedAt`). What a subagent did counts for its parent only once the parent received the report (`receivedAt`) or the result of the call that waited for it (`returnedAt`). The check fails when a use comes too early or when nothing orders it. A use that also fits an earlier step is exempt. The rationale names the use by its number in the transcript.

Add `success: true` to a step to accept only a successful call.

Use `serverReceivedToolCallsInOrder` when only the order at the Fake Servers matters. They get one call after the other, also from parallel agents. This order does not tell what an agent knew. Set `order: 'return-before-dispatch'` to reject overlapping calls.

### Checking Executions

Use `toolExecutionCompleted` to check an operation that ended, also one inside a script. Match a native `tool`, a `server` and `tool` pair, or a read action. Set `success: true` to require success. Each operation counts once even if it reads several files.

For example, require one subagent to read `provider.md` before it looks up the order.

```ts
toolExecutionsCompletedInOrder({
	within: { delegated: true },
	steps: [
		{ action: 'read', path: 'provider.md' },
		{ server: 'support', tool: 'get_order', success: true },
	],
});
```

`within: { delegated: true }` selects subagents at any depth on both Claude Code and Codex. One agent must supply every step. A read by one sibling and a lookup by another fail the check. You can also select `'main'`, `{ agentId }`, or `{ agent: 'support:lookup' }`. The default `'all'` relates the steps of every agent.

The check requires that the subagent had the text of the file before the lookup started.

Use paths relative to the Workspace with `/` separators. Claude Code identifies a read through `Read`. Codex must classify a command as a read. Success applies to the whole command. Neither Harness proves that the agent used the file contents.

Count presets pool matches across the selected agents. A missing agent cannot prove a count of zero. For `agentUsed` the selector applies to the parent. Use `agentUsed({ within: 'main', times: 1 })` to require exactly one direct child even if the Harness omitted its name.

Ascendo reuses the score of a stored Run until the Grader, one of its imports, or a shared file in `+graders/` changes.

Set `cache: false` if the check depends on anything else. Examples are the network, the clock, and a file that it reads without an import. A sibling Judge file counts as such a file unless the check imports it. Ascendo then runs the check at each `asc run`. That needs the Evidence of the Run on this machine.

## Judges

A `.md` Grader is a Judge. Its body is the rubric. A model grades the Run against the rubric in a read-only session. The working directory of that session holds the transcript and a copy of the final Workspace. The Judge gets a description of every field and the rules of [Order](#order).

The Judge can also read schema references for connected Fake Servers. `+evidence.json` maps each one to its final `+snapshot.sqlite` and a single `+schema.sql` when available. Each Vote receives the full schema in its prompt. Generated definitions come first. Authored SQL follows with its comments intact. A snapshot includes changes carried forward from earlier Turns. Inspecting rows requires an isolated shell with SQLite support in Python or Node.js. Use a code Grader for exact row checks or when the Harness lacks that access.

Each Judge inherits the Case's effective `judge.votes`. For example, set `judge: { votes: 5 }` in a Group and `votes: 1` in one of its Judges. That Judge casts one Vote per Run. The other Judges inherit five unless their Cases override the Group default.

The Judge's front matter can set `votes` (a positive integer), `weight` (default 1), `zeroOnFailure`, and `enforcement`. It can also override settings of the judging Agent Runtime under `harness.<id>`. Use the ID of the Agent Runtime that casts the Votes. The map only supplies overrides.

A Judge scores 1 when more than half of its votes are `PASS`. A tie fails. Each Agent Runtime judges its own Runs. To have another Agent Runtime judge them (e.g., one with a stronger model), name it in `judge`.

When you edit a rubric or the settings of a Judge, only that Judge votes again. Changing `weight`, `zeroOnFailure`, or `enforcement` reuses the stored votes.
