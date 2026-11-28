# Ascendo Architecture

Ascendo runs offline evaluations of Claude Code plugins. It replaces each MCP server of the plugin with a fake server that uses a SQLite database for its state. It runs the plugin through the Claude Agent SDK, records the transcript, and grades the result. It runs every case with the plugin. With `ablation`, it also runs each case without the plugin and classifies what the plugin contributes.

This document records the current design. Keep it current: change it when a decision changes, and remove text that is no longer true.

## Scope

- Ascendo is a library (`@ascendo/core`) and a CLI (`@ascendo/cli`, command `asc`) for developers on their local machines.
- The CLI resolves paths relative to the current directory, parses arguments, and reads the credentials from the environment. It does nothing else. It passes the base directories and the credentials to core as explicit options. Another frontend, such as a web UI, uses the same core API.
- Core does not assume base directories. Core owns the layout below them (for example `<root>/package.json` and `<root>/.ascendo/`) and traverses it by its conventions. Core also owns the domain defaults (runs per case, the concurrency, the grader weight, judge votes, and the fallback of mock and judge settings to run settings) and the pass threshold, which is always 1. `+config.ts` is the source of truth for the settings, and the defaults of core apply only where it leaves a setting unset. The CLI has no flags that override settings.
- The harness is Claude Code through the Claude Agent SDK. The design keeps the harness behind one module, so that a Codex harness can be added later.
- Evaluations are offline. Only the fake servers are available to the agent.

## Terms

| Term         | Meaning                                                                                             |
| ------------ | --------------------------------------------------------------------------------------------------- |
| Server       | A fake MCP server: a Drizzle schema and one tool module per tool.                                   |
| Tool         | One tool of a server: input schema, optional output schema, description, MCP metadata, and handler. |
| Case         | One evaluation: a prompt, a world, a workspace, and graders.                                        |
| World        | The start state of the server databases: rows and faults.                                           |
| Workspace    | The files in the working directory of the agent at the start of a run.                              |
| Conversation | A tree of turns. A case can continue a turn instead of starting from a world.                       |
| Turn         | One user message of a conversation, recorded once and resumed by every case that continues it.      |
| Grader       | One check on a finished run. It returns a score from 0 to 1.                                        |
| Judge        | A grader that a model runs from a Markdown rubric.                                                  |
| Arm          | `plugin` runs with the plugin under test; `baseline` runs without it.                               |
| Run          | One execution of one case in one arm. A case has `runs` runs in each arm (default 3).               |
| Trigger      | A skill or an agent of the plugin that fired during a run.                                          |
| Suite        | All cases and conversations that one command runs.                                                  |

## File System Conventions

The file system defines the suite. The rules are:

- A `+` prefix marks a file or directory that Ascendo reads or writes for a fixed role. A `+` name is never an ID.
- Any other file stem is an ID in the context of its directory. A server directory name is the server ID. A tool file stem is the tool name. A case directory name is the case ID. A grader file stem is the grader ID. A conversation directory name is the conversation ID. A turn file stem is the turn ID.
- A `_` prefix marks a private file or directory. Ascendo ignores it. Other files can import it.
- The contents of `+workspace/` are data. Ascendo copies them and does not interpret them.
- Ascendo never writes into the suite. Everything that it writes goes to `.ascendo/` (see [Results](#results)).

```text
evals/
├── +config.ts
├── servers/
│   └── <server>/
│       ├── +schema.ts
│       ├── +schema.sql
│       └── <tool>.ts
├── conversations/
│   └── <conversation>/
│       ├── +world.ts
│       ├── +workspace/
│       └── <turn>.md
└── cases/
    └── <case>/
        ├── +prompt.md
        ├── +world.ts
        ├── +workspace/
        └── +graders/
            ├── <grader>.ts
            └── <grader>.md
```

Use one Node subpath import for the suite, `"#evals/*": "./evals/*"`, in `package.json`. Ascendo uses it in generated types.

## Configuration

`evals/+config.ts` exports a `Config`. The run model is mandatory. The mock model and the judge model are optional. Each unset field of the mock settings and the judge settings falls back to the run settings.

```ts
import type { Config } from '@ascendo/core';

export default {
	models: {
		run: { model: 'claude-sonnet-5-5', effort: 'high' },
		judge: { model: 'claude-opus-5-5' },
	},
	runs: 3,
	ablation: true,
	concurrency: 5,
} satisfies Config;
```

- `runs` (default 3) is the number of runs of each case in each arm.
- `ablation` (default `false`) also runs each case without the plugin. The baseline arm omits the plugin entirely, as the no-plugin baseline of `claude plugin eval` does. Both arms get the fake servers of `servers/`, so that only the components of the plugin differ. The `skills` option cannot ablate a skill that a prompt invokes by slash command, so Ascendo does not ablate by skill.
- `concurrency` (default 1) is the most sessions that run at the same time: agent sessions, judge votes, and turn recordings together.

The YAML front matter of `+prompt.md` and of a turn can override the run settings (`model`, `effort`, `thinking`) and the limits `maxTurns` and `maxBudgetUsd`. A judge `.md` front matter can override the judge settings for one judge.

## Servers

`+schema.ts` defines the Drizzle tables of the server (Drizzle ORM v1 on `node:sqlite`). Each server has its own in-memory database. Table names have no prefix.

`+schema.sql` is optional. It holds the statements that Drizzle cannot define, such as FTS5 and `vec0` virtual tables and triggers. Ascendo executes it after the DDL of `+schema.ts`. Declare each virtual table in `+schema.ts` as `sqliteView(...).existing()` to query it with Drizzle.

A tool file exports a `Tool` as its default export:

```ts
import type { Tool } from '@ascendo/core';
import { eq } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-orm/zod';
import { z } from 'zod';

import { issues } from './+schema.ts';

const input = z.object({ id: z.number().int() });
const output = createSelectSchema(issues);

export default {
	description: 'Fetch one issue by its ID.',
	input,
	output,
	handler: ({ input, db, structured, error }) => {
		const issue = db.select().from(issues).where(eq(issues.id, input.id)).get();
		return issue ? structured(issue) : error(`Issue ${input.id} not found.`);
	},
} satisfies Tool<typeof input, typeof output>;
```

Rules for tools:

- `input` and `output` implement Standard Schema and Standard JSON Schema. Zod 4.2+ and ArkType implement both. Wrap a Valibot schema with `toStandardJsonSchema`.
- Ascendo advertises `input` as `inputSchema` and `output` as `outputSchema`. It validates the input of each call and the value of each `structured()` result.
- The optional fields `title`, `annotations`, `icons`, and `_meta` are the fields of the MCP `Tool` definition. Ascendo advertises them in `tools/list` as they are, so copy the values of the real server. Claude Code reads the hints in `annotations` (such as `readOnlyHint` and `destructiveHint`) for concurrency, retries, and auto-mode permissions. It reads the `anthropic/*` keys in `_meta`, such as `anthropic/searchHint` and `anthropic/alwaysLoad` for tool search and `anthropic/maxResultSizeChars` for the result size limit.
- An unknown key in `annotations` or `icons` is an error. Each value in `_meta` must be JSON. A tool has no `execution` field, because the fake server does not support tasks.
- A returned string is one text block. Ascendo does not parse it.
- `structured(value)` returns `structuredContent` and the serialized JSON as a text block.
- `error(message)` returns a tool execution error.
- `file(specifier)` returns a reference to a file URL or an absolute path. The fake server reads the file when it answers. The file extension selects the block type: text, image, audio, or embedded resource.
- A plain object is not a valid result. This prevents confusion between a content block and a row.
- A tool module keeps no module-level mutable state. Ascendo imports each module once, and concurrent runs share it. All state of a run lives in `db`.

## Cases

`+prompt.md` contains the first user message. Its YAML front matter contains only these keys:

- The session overrides of [Configuration](#configuration).
- `triggers`: the skills and agents of the plugin that the case expects to fire, as `<plugin>:<name>`.
- `after`: a turn to continue, as `<conversation>/<turn>`.

The front matter is not part of the message.

`+world.ts` exports a `World`: the rows of each server database and the faults of each tool. A fault replaces the result of a matching call with a tool error.

```ts
import type { World } from '@ascendo/core';

export default {
	tracker: {
		rows: {
			issues: [{ id: 4820, title: 'Login fails on Safari 19', priority: 'high', assignee: 'lee' }],
		},
		faults: { get_issue: [{ attempt: 1, error: '503 Service Unavailable' }] },
	},
} satisfies World;
```

A case has one world. To test a variation, create a separate case. A world seeds only the servers that it names, and the other servers start empty. Discovery rejects a world that names an unknown server, an unknown tool, or an unknown table, and rows for a view of `+schema.ts`, because a view cannot take rows. A case with `after` starts from the state that its turn left, so it has no `+world.ts` and no `+workspace/`. The world of its conversation still supplies the faults.

## Conversations

A conversation is a tree of turns. Each `<turn>.md` holds one user message. Its front matter can set `after: <turn>` to continue another turn of the same conversation, and the session overrides. `+world.ts` and `+workspace/` of the conversation are the start state of each root turn. Discovery rejects a reference to an unknown turn and a cycle.

A turn is recorded once for each session key and resumed by every case that continues it. A recording in `.ascendo/cache/turns/<session-key>/` holds:

- `session.jsonl`: the session file of Claude Code. The working directory, the config directory, the plugin root, and the session ID are replaced by placeholders, so that the recording is portable.
- `meta.json`: the Agent SDK version and the recording time.
- `workspace/`: the files after the turn.
- `databases/<server>.db`: each serialized database after the turn.
- `raw.local.jsonl`: the raw SDK stream of the recording session, for debugging. `.ascendo/.gitignore` ignores it.

`asc run` records a turn when no recording has its session key. The key of a turn covers the IDs of the conversation and the turn, its prompt, its session overrides, the recording of its parent (or `+world.ts` and `+workspace/` of the conversation), and the shared inputs of the [session key](#cache), the arm included. A changed turn records under a new key, and the prune of the next complete invocation deletes the old recording. A run of a case that continues the turn copies the recording into the config directory of the invocation under a new session ID, restores the placeholders, and resumes it with `forkSession`, so that the recording stays unchanged. Every run of the case resumes the same recorded sample of the turn. A child turn records itself the same way, as a fork of its parent. Git keeps no empty directory, so a recording without `workspace/` starts from an empty workspace. A recording that misses the database of a server, or whose `meta.json` an older layout wrote, is stale and is recorded again.

The counters of the faults restart in each session.

## Graders

Each file in `+graders/` is one grader. The file stem is the grader ID.

A `.ts` grader exports a `Grader` object as its default export. A preset from `@ascendo/core/presets` returns a `check` function, and the grader object sets the metadata.

```ts
import type { Grader } from '@ascendo/core';
import { called } from '@ascendo/core/presets';

export default {
	weight: 2,
	check: called({ server: 'tracker', tool: 'get_issue', input: { id: 4820 }, times: 1 }),
} satisfies Grader;
```

The presets are:

- `called({ server, tool, input?, result?, times? })`: the calls of a fake tool. `input` matches the arguments as the agent sent them, before the input schema of the tool transforms them.
- `used({ tool, input?, times? })`: the tool uses of the harness, such as `Bash`.
- `skillUsed({ skill, times? })`: the runs of one skill. A run is a `Skill` tool use on any thread, subagents included, or a slash command that the harness expanded, the same sources that [trigger detection](#triggers) reads.
- `replyMatches({ pattern })`: the final reply.

An expectation (`input` or `result`) is a plain value, a Standard Schema, or a predicate. A plain value matches as a deep subset: an object matches by the keys it lists, an array matches by its length and order with each item matched by the same rule, and any other value matches with `Object.is`. A schema matches when it validates the value. `times` is a count or `{ min?, max? }` (default `{ min: 1 }`). On a miss, the rationale names the closest call and its issues.

A grader receives a `GradeContext`:

- `transcript`: the normalized transcript, the calls of each fake tool (`calls`), every run of a skill (`skills`), and two indexes (`reply`, `toolUses`). Ascendo computes each index on first access, freezes it, and shares it with all graders of the run.
- `workspace`: the copy of the final workspace (`root`) and the list of changed paths (`changes`). Ascendo compares content hashes from the start and the end of the run.
- `db`: the final database of each server, with `PRAGMA query_only` on, so that an accidental write fails. A grader does not write files.

A `.md` grader is a judge. The body is the rubric. The YAML front matter can set `model`, `effort`, `thinking`, `votes` (default 3), `weight`, and `required`. The model settings override the judge settings of `+config.ts`. Each vote is an Agent SDK session with only the `Read`, `Grep`, and `Glob` tools, so that the judge cannot change the evidence. Its working directory is a temporary copy of `transcript.jsonl` and the final workspace, which every judge of the run shares. The prompt contains the case prompt and the rubric. The session returns a structured verdict (`PASS` or `FAIL`) and a `rationale`. A session that ends with an error or without a valid verdict is a `JudgeError`, which stops the invocation (see [Stops](#stops)).

`triggers` is not a grader. It decides whether a run counts, and graders decide whether it passes. A pass or fail rule about a trigger, such as "must never invoke X", is a grader: `skillUsed({ skill: 'X', times: 0 })`.

## Triggers

Ascendo detects the skills and agents of the plugin that fire in the plugin arm:

- A `Skill` tool use whose `skill` names the plugin, on every thread, including subagents.
- An `Agent` tool use whose `subagent_type` names the plugin.
- A slash command that the harness expands before the model sees it. A prompt that starts with `/<plugin>:<skill>` runs the skill without a `Skill` tool use, so every session registers a `UserPromptExpansion` hook. The hook writes the expansion to `raw.jsonl` and returns nothing, so the hooks of the plugin decide as they would without it.

The plugin name is the one that the `init` message gives the plugin directory. The report shows, for each case, how often each expected trigger fired and which other skills or agents of the plugin fired.

## Scoring

- A grader score is a number from 0 to 1. Presets and judges return 0 or 1. A judge returns 1 when more than half of its votes are PASS, so that a tie fails.
- The run score is the weighted mean of the grader scores.
- A required grader with a score below 1 sets the run score to 0.
- A grader passes in a run when its score is at or above the threshold of 1. A run passes when its score is at or above the threshold.
- A run is usable when its session completed without errors and, in the plugin arm, every expected trigger fired. The summaries count only usable runs.
- The report gives the mean, pass@k, and pass^k for each grader, each case, and the suite.
- The suite aggregates count only the cases with at least one usable run, so that a case whose trigger never fires or whose sessions all error does not enter the mean as a 0 that no run produced and does not empty pass@k. The report lists the left-out cases in `excluded`, and the CLI names them. A summary without a usable run has no `mean`, and the CLI prints `n/a` for its pass rate.

With `ablation`, each case gets a class from the pass rate of its usable plugin runs (`p`) and of its usable baseline runs (`q`):

| Class          | Rule                      | Meaning                                                  |
| -------------- | ------------------------- | -------------------------------------------------------- |
| `INCONCLUSIVE` | An arm has no usable run. | The trigger or the prompt needs work.                    |
| `DECISIVE`     | `p = 1` and `q = 0`       | The plugin makes the case pass.                          |
| `IMPROVEMENT`  | `p = 1` and `0 < q < 1`   | The plugin makes a case that sometimes passes pass.      |
| `INERT`        | `p = 1` and `q = 1`       | The case passes without the plugin; keep it as a canary. |
| `FLAKY`        | `0 < p < 1` and `p > q`   | The plugin helps, but not in every run.                  |
| `REGRESSION`   | `p < 1` and `p ≤ q`       | The plugin does not reliably help, or it hurts.          |

The CLI orders the cases from `REGRESSION` to `DECISIVE`.

## Run Lifecycle

1. Discover the suite from the file system.
2. For each server, when a run first needs it, create a template database once: generate the DDL from `+schema.ts` (`drizzle-kit/payload/sqlite`), execute it, execute `+schema.sql`, and serialize the database.
3. Plan the jobs: one recording for each turn that a case needs, in each arm, and one attempt for each run of each case. See [Scheduling](#scheduling).
4. For each attempt, compute its keys and reuse what the cache holds. See [Cache](#cache).
5. For each attempt that runs a session: copy the start workspace into a new OS temporary directory and record the content hash of each file. Deserialize a copy of each template and insert the rows of the world, or deserialize the databases of the recording of the turn.
6. Create one in-process MCP server for each server with `@modelcontextprotocol/sdk`, registered under its server ID. The tool names are `mcp__<server>__<tool>`. The server answers `tools/list` with the MCP metadata of each tool and the JSON Schema of `input` and `output`. Ascendo converts the schemas itself, because the `tool()` helper of the Agent SDK accepts only Zod shapes.
7. Start the Agent SDK session. See [Isolation](#isolation) for its options. In the plugin arm, `plugins` holds the plugin under test.
8. Write each SDK message to `raw.local.jsonl`, and each slash command that the harness expanded as `{ "type": "hook", "input": … }`, because the message stream does not show it. Write the normalized transcript to `transcript.jsonl`. `raw.local.jsonl` is the complete record. It stays on this machine, because the SDK stream names local paths, local settings, and the usage of the account. The normalized transcript keeps the text, thinking, tool use, and text tool results of the main thread.
9. After the session, compute the workspace changes, copy the final workspace and the serialized databases into the attempt, and write `session.json` (what every reuse reads) and `trace.json` (the tool calls and the skill runs, which only grading reads). A session that ends with an error result is still graded and cached, and the run is not usable.
10. Grade the stored attempt: the `.ts` graders and the votes of every judge. The grading is the same whether the session ran now or in an earlier invocation. The databases close when the `.ts` graders settle, and the copy of the evidence for the judges is made when the first vote gets a slot.
11. Write the report. Delete the temporary directories in all cases, also on interrupt.

The CLI command is `asc run`. It passes the current directory as the root, `./evals` (or `--suite <dir>`) as the suite, and the current directory (or `--plugin <dir>`) as the plugin. `--force` runs every session and records every turn again instead of reusing them. Ctrl+C stops the invocation.

While runs finish, `asc run` prints one progress line for each run: a counter, the case, the arm, the attempt, and the verdict. At the end, it prints a block for each case, then a table, then the count of each class and the cost. A case block gives the pass count of each arm. For an arm with a run that did not pass, it also gives each run with its failing graders and their rationales, and runs with the same outcome share one line, such as `#1-3`. The table gives the pass rate of each arm, Δ, and how often the expected trigger that fired least fired. A rate has one decimal, and only a rate of 0 or 1 prints as `0.0%` or `100.0%`. The mean, pass@k, and pass^k stay in the report.

## Scheduling

Every session takes a slot: an agent session, a judge vote, and a turn recording. At most `concurrency` sessions run at the same time (`p-queue`). Nothing else waits: a job starts as soon as its dependencies finish. A turn waits for its parent turn, an attempt waits for the turn it continues, and a vote waits for the session of its attempt. The `.ts` graders take no slot.

A stop rejects the waiting sessions, and a running session keeps its slot until it ends. A waiting session with a higher priority starts first. The priority is the length of the longest chain of sessions through the job, and the deeper job wins a tie, so that deep conversations finish early. The report orders the runs by case, arm, and attempt, whatever order they finish in.

## Isolation

Runs must not depend on the machine they run on, and they must not see each other.

- The CLI reads the credentials from `ANTHROPIC_API_KEY` or `CLAUDE_CODE_OAUTH_TOKEN` (from `claude setup-token`). An API key wins, as it does in Claude Code. Without either variable, `asc run` fails with `MissingCredentialsError`.
- A session receives no other variable from the host. Its environment is the credential, `CLAUDE_CONFIG_DIR`, and `CLAUDE_CODE_PROJECT_DIR_NAME`. The host variables of a desktop app (for example the account e-mail) never reach the model.
- Each invocation has its own temporary `CLAUDE_CONFIG_DIR`, so a session never reads the configuration, the memory, or the sessions of the user. Each session has its own `CLAUDE_CODE_PROJECT_DIR_NAME`, so that session files never collide.
- Every session has `settingSources: []`, `strictMcpConfig: true`, `persistSession` only for a turn recording, and `settings: { autoMemoryEnabled: false, disableBundledSkills: true }`.
- An agent session and a turn recording also have `mcpServers` with the fake servers only, `systemPrompt: { type: 'preset', preset: 'claude_code' }`, and `permissionMode: 'auto'`. A judge vote has no MCP servers, its own system prompt, and `permissionMode: 'dontAsk'` (see [Graders](#graders)).
- Each run has its own working directory and its own databases. Tool modules and graders are shared, so they keep no module-level state.

## Cache

Ascendo resumes by default. A turn recording is stored in `.ascendo/cache/turns/<session-key>/` (see [Conversations](#conversations)), a finished attempt in `.ascendo/cache/sessions/<session-key>/<attempt>/`, and a later invocation reuses either when its key matches.

- The session key covers what changes the session: the Agent SDK version (which pins Claude Code), the arm, the plugin components (`.claude-plugin/`, `agents/`, `commands/`, `hooks/`, `output-styles/`, `settings.json`, `skills/`) in the plugin arm, the run settings, `servers/`, the case ID, the prompt, the session overrides, and the start: `+world.ts` and `+workspace/` of the case, or the recording of the turn that the case continues. `triggers` is not part of the key, because it decides only whether a run counts.
- The grade key covers the session key and `+graders/`, and it keys the outcomes of the `.ts` graders. Editing a grader regrades the stored session without running it again.
- The judgement key of each judge covers the session key, the judge ID, its rubric, its resolved model settings, and its votes, and it keys the votes of that judge. Editing one rubric or the judge settings votes only the judges that it changes again. `judgement.json` stores each verdict and its rationale, not a score. Changing `weight`, `required`, or the rule that tallies the votes runs no judge again, because each applies to the stored verdicts.
- The keys hash relative paths and contents. Text files hash with LF line endings, so clones on different machines and operating systems share the cache. The keys contain no absolute path and no time.
- The digests of `servers/`, `+world.ts`, and `+graders/` also cover the suite modules that their modules import from elsewhere in the suite, directly or not, such as a shared `_shared/dates.ts`. Discovery records these imports with `module.registerHooks` while it loads the suite. The digests do not cover Ascendo, packages, or project code outside the suite, so a change there needs `--force`.
- An attempt, a grade, a judgement, and a recording are written into a staging directory and moved into place, so an interrupted write is never read. Only finished sessions and finished grades are stored. A session is stored as soon as it ends, before grading, so a stop during grading keeps it and the next invocation only grades it again. An attempt whose session ended with an error result is reused like a completed one, and `--force` runs it again.
- Raising `runs` runs only the new attempts.
- A consumer can commit `.ascendo/cache/`, so that the team and CI reuse paid sessions and resume the same recorded turns. The cache holds only files that Ascendo writes itself: `session.jsonl` of a recording, `transcript.jsonl`, `session.json`, `trace.json`, `grade.json`, and `judgement.json` have the working directory, the config directory, and the plugin root replaced by the placeholders of recordings. Files that the agent wrote into the workspace and rows in the databases are stored as they are.
- The raw SDK stream of each turn recording, agent session, and judge vote sits beside its entry as `raw.local.jsonl` or `<vote>.local.jsonl`, and `.ascendo/.gitignore` ignores `*.local.jsonl`. The SDK decides its fields, which name local paths, local settings, and the usage of the account. Nothing reads the logs back; they record what happened for debugging.
- A complete invocation prunes the cache: it deletes every recording, attempt, grade, and judgement that it did not use, so that the cache holds only what the suite needs. A stopped invocation used only part of the cache, so it prunes nothing. Lowering `runs` deletes the higher attempts.

## Stops

A stop ends the invocation early, and the report is still written. The report lists each run as `completed`, `errored`, or `interrupted`, and its `stopped` field gives the reason. A run is `interrupted` when the stop ended its session or its grading.

- `interrupt`: Ctrl+C. The CLI exits with 130.
- `rate_limit`: a session received a `rate_limit_event` whose status is `rejected`. No session waits any longer, and the running sessions end. The report gives the limit and `resetsAt`. The CLI exits with 1. The next `asc run` repeats only what the stop cut off: the sessions that had not finished, and the grades of the sessions that had.
- `error`: a failure in user code or in Ascendo. Every other session ends, and the report carries the error in `stopped.message`. The CLI prints the summary, the report path, and the error, and exits with 1.

A run that fails its graders is a result, not a stop, so `asc run` still exits with 0.

## Results

Ascendo writes results to `.ascendo/` in the current directory:

```text
.ascendo/
├── types/servers.d.ts
├── .gitignore
├── reports/<started>-<suffix>.json
└── cache/
    ├── turns/<session-key>/
    │   ├── raw.local.jsonl
    │   ├── session.jsonl
    │   ├── meta.json
    │   ├── workspace/
    │   └── databases/<server>.db
    └── sessions/<session-key>/<attempt>/
        ├── raw.local.jsonl
        ├── transcript.jsonl
        ├── session.json
        ├── trace.json
        ├── workspace/
        ├── databases/<server>.db
        ├── grades/<grade-key>/grade.json
        └── judges/<judgement-key>/
            ├── judgement.json
            └── <vote>.local.jsonl
```

`reports/<started>-<suffix>.json` is the suite report, a versioned JSON document (`version: 5`) that core exports as the `Report` type. It contains every run with every grader score and rationale, the triggers that fired, what came from the cache, the session details of the agent and of each judge vote, the settings of each model, and the aggregates of each grader, each case, and the suite. With `ablation`, each case has an `ablation` field with its baseline aggregates and its class, and the report has an `ablation` field with the baseline aggregates of the suite and the count of each class. `cost` is what this invocation spent on agent sessions, judge votes, and turn recordings. Every session that ends with a result adds its cost, also a session whose run a stop ends later or whose vote fails. Every counted case counts equally in the suite aggregates. The consumer renders it. Each invocation adds a report, and Ascendo never deletes one itself. `clean(root)` from `@ascendo/core` deletes `<root>/.ascendo/reports/`. It keeps the cache, because every complete invocation prunes the cache, and `--force` runs every session again. It keeps the generated types, because only `sync` owns them. The CLI command is `asc clean`, with the current directory as the root.

## Errors

Every error that a suite author can fix extends `AscendoError`. Any other error is a bug in Ascendo. The message states what went wrong, and `cause` holds the details.

A failure in user code is wrapped with its context:

- `GraderError`: the case, the arm, the attempt, and the grader. It also wraps `InvalidScoreError` and `JudgeError`.
- `FakeToolError`: the server, the tool, and the call. A tool handler that throws ends the session, and the error stops the invocation instead of the agent seeing a tool error.
- `JudgeError`: the judge and the vote.
- `TurnRecordingError`: a turn whose session ended with an error, which cannot be the start of later turns or cases.

`formatError` from `@ascendo/core` renders the chain: the message of each `AscendoError`, a `ZodError` cause as its readable issues, an operating system error as its message, and any other error with its stack, because that error comes from user code or from a bug.

The CLI prints `formatError` through the `theme` hook of brocli and exits with 1.

## Generated Types

TypeScript cannot read the file system. `asc sync` writes `.ascendo/types/servers.d.ts`. This file augments the `Servers` interface with the schema module and the tool modules of each server. `World`, `GradeContext`, and the presets get their types from it.

The generator does not use the TypeScript API. It lists the server directories and their files, and it writes `typeof import(...)` references. It uses the subpath imports of `package.json` for the specifiers when an entry covers the file. Otherwise it uses relative paths. The project `tsconfig.json` must include `.ascendo/types/**/*.d.ts`.

`sync` from `@ascendo/core` takes two directories: the project root and the suite. Core owns the layout below them. It globs `<suite>/servers/*/*.ts`, reads `<root>/package.json`, and writes `<root>/.ascendo/types/servers.d.ts`. The output is inside the root, so TypeScript resolves its subpath imports against the project `package.json`. `sync` fails when the suite is not a directory.

The CLI command is `asc sync`. It passes the current directory as the root and `./evals` (or `--suite <dir>`) as the suite.

`sync` also writes `<root>/.ascendo/.gitignore`, which ignores the raw session logs (`*.local.jsonl`) so that a team can commit the cache. It is part of the generated output: Ascendo rewrites it on every `asc sync`, so the user does not edit it.

Only `asc sync` generates the types and `.ascendo/.gitignore`. Other commands do not, so `asc sync` is the one-time setup of a project.

## Not in Scope Yet

- A read-only `node:vfs` mount of the final workspace.
- Fake server names with the plugin prefix (`plugin_<plugin>_<server>`). Plugin components that name a full tool name do not match the fake tools.
- A Codex harness.
- LLM-backed tool handlers (`claude` handlers that use the mock model).
- Faults that match on call input.
- A search helper that escapes FTS5 queries.
- Pass-through to live MCP servers.
- MCP resources, including the `ui://` resources of MCP Apps. Tools can already declare `_meta.ui`, which Ascendo advertises as it is.
- Cost limits.
- Isolation from the built-in plugins and other defaults of the harness. Ascendo uses the harness as it is.
- Rows and files that more than one case shares.
- Suite filtering by glob.
- Passthrough of `ANTHROPIC_BASE_URL`, proxy, and certificate variables for gateways and corporate networks.
- A `bake` cache of the template databases. A template takes milliseconds to create, and a copy takes microseconds.
- Enforcing read-only graders with the Node permission model in a child process.
- Cache affinity by working directory. The prompt cache of Claude Code is scoped to the working directory, so runs in different directories share only the system prompt and the tools.

## Sources

- [Test plugins with evals](https://code.claude.com/docs/en/plugin-evals.md): the behavior of `claude plugin eval` that Ascendo improves on, including its no-plugin baseline.
- [Agent SDK: TypeScript](https://code.claude.com/docs/en/agent-sdk/typescript.md) and [Modifying system prompts](https://code.claude.com/docs/en/agent-sdk/modifying-system-prompts.md): session options and the default system prompt.
- [Work with sessions](https://code.claude.com/docs/en/agent-sdk/sessions.md): `resume`, `forkSession`, and moving session files.
- [Extend agents with skills](https://code.claude.com/docs/en/agent-sdk/skills.md): a `/<name>` prompt runs a skill that the `skills` option omits.
- [How Claude Code uses prompt caching](https://code.claude.com/docs/en/prompt-caching.md): the cache scope and the TTL of each request.
- [Environment variables](https://code.claude.com/docs/en/env-vars.md): `CLAUDE_CODE_OAUTH_TOKEN`, `CLAUDE_CONFIG_DIR`, and `CLAUDE_CODE_PROJECT_DIR_NAME`.
- [How Claude remembers your project](https://code.claude.com/docs/en/memory.md): `autoMemoryEnabled`.
- [MCP tools specification](https://modelcontextprotocol.io/specification/2026-07-28/server/tools): content blocks, `structuredContent`, and `outputSchema`.
- [drizzle-team/drizzle-orm#2046](https://github.com/drizzle-team/drizzle-orm/issues/2046): Drizzle has no virtual table support.
- [Evaluating Large Language Models Trained on Code](https://arxiv.org/abs/2107.03374): pass@k.
- [τ-bench](https://arxiv.org/abs/2406.12045): pass^k.
- [Agent-as-a-Judge](https://arxiv.org/abs/2410.10934): judges that inspect the workspace with tools.
