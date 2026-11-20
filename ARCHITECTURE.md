# Ascendo Architecture

Ascendo runs offline evaluations of Claude Code plugins. It replaces each MCP server of the plugin with a fake server that uses a SQLite database for its state. It runs the plugin through the Claude Agent SDK, records the transcript, and grades the result.

This document records the current design. Keep it current: change it when a decision changes, and remove text that is no longer true.

## Scope

- Ascendo is a library (`@ascendo/core`) and a CLI (`@ascendo/cli`, command `asc`) for developers on their local machines.
- The CLI resolves paths relative to the current directory and parses arguments. It does nothing else. It passes the base directories to core as explicit options. Another frontend, such as a web UI, uses the same core API.
- Core does not assume base directories. Core owns the layout below them (for example `<root>/package.json` and `<root>/.ascendo/`) and traverses it by its conventions. Core also owns the domain defaults (runs per task, the pass threshold, the grader weight, judge votes, and the fallback of mock and judge settings to run settings). `+config.ts` is the source of truth for the settings, and the defaults of core apply only where it leaves a setting unset.
- The harness is Claude Code through the Claude Agent SDK. The design keeps the harness behind one module, so that a Codex harness can be added later.
- Evaluations are offline. Only the fake servers are available to the agent.
- Ascendo runs suites and reports scores. Baselines, A/B comparisons, and other orchestration are the responsibility of the caller.

## Terms

| Term      | Meaning                                                                                             |
| --------- | --------------------------------------------------------------------------------------------------- |
| Server    | A fake MCP server: a Drizzle schema and one tool module per tool.                                   |
| Tool      | One tool of a server: input schema, optional output schema, description, MCP metadata, and handler. |
| Task      | One evaluation: a prompt, a world, a workspace, and graders.                                        |
| World     | The start state of the server databases for a task: rows and faults.                                |
| Workspace | The files in the working directory of the agent at the start of a run.                              |
| Grader    | One check on a finished run. It returns a score from 0 to 1.                                        |
| Judge     | A grader that a model runs from a Markdown rubric.                                                  |
| Run       | One execution of one task. A task has `runs` runs (default 3).                                      |
| Suite     | All tasks that one command runs.                                                                    |

## File System Conventions

The file system defines the suite. The rules are:

- A `+` prefix marks a file or directory that Ascendo reads for a fixed role. A `+` name is never an ID.
- Any other file stem is an ID in the context of its directory. A server directory name is the server ID. A tool file stem is the tool name. A task directory name is the task ID. A grader file stem is the grader ID.
- A `_` prefix marks a private file or directory. Ascendo ignores it. Other files can import it.
- The contents of `+workspace/` are data. Ascendo copies them and does not interpret them.

```text
evals/
├── +config.ts
├── servers/
│   └── <server>/
│       ├── +schema.ts
│       ├── +search.sql
│       └── <tool>.ts
└── tasks/
    └── <task>/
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
} satisfies Config;
```

The YAML front matter of `+prompt.md` can override the run settings for one task. A judge `.md` front matter can override the judge settings for one judge.

The `skills` key of the `+prompt.md` front matter is a list of the skills that the agent can use in the task, as `name` or `plugin:skill`. When the key is unset, Ascendo passes `skills: 'all'`, which enables every skill. A list enables only the skills it names, and an empty list enables none. The SDK hides the other skills from the model and rejects them in the `Skill` tool, but their files stay on disk. The plugin under test is the only source of skills: `settingSources: []` excludes the user and project skills, and the `disableBundledSkills` setting removes the skills that ship with Claude Code.

## Servers

`+schema.ts` defines the Drizzle tables of the server (Drizzle ORM v1 on `node:sqlite`). Each server has its own in-memory database. Table names have no prefix.

`+search.sql` creates the FTS5 and `vec0` virtual tables and their triggers. Drizzle cannot define virtual tables. Declare each virtual table in `+schema.ts` as `sqliteView(...).existing()` to query it with Drizzle.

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

## Tasks

`+prompt.md` contains the first user message. Its YAML front matter contains only overrides: the model settings (`model`, `effort`, `thinking`) and the limits `maxTurns` and `maxBudgetUsd`. The keys are Agent SDK options, so they pass to the session as they are. The front matter is not part of the message.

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

A task has one world. To test a variation, create a separate task.

## Graders

Each file in `+graders/` is one grader. The file stem is the grader ID.

A `.ts` grader exports a `Grader` object as its default export. A preset from `@ascendo/core/presets` returns a `check` function, and the grader object sets the metadata.

```ts
import type { Grader } from '@ascendo/core';
import { callCount } from '@ascendo/core/presets';

export default {
	weight: 2,
	check: callCount({ server: 'tracker', tool: 'get_issue', count: 1 }),
} satisfies Grader;
```

A grader receives a `GradeContext`:

- `transcript`: the normalized transcript and its indexes (`reply`, `toolUses`, `calls`). Ascendo computes each index on first access, freezes it, and shares it with all graders of the run.
- `workspace`: the copy of the final workspace in the results directory (`root`) and the list of changed paths (`changes`). Ascendo compares content hashes from the start and the end of the run.
- `db`: the final database of each server.

A `.md` grader is a judge. The body is the rubric. The YAML front matter can set `model`, `effort`, `thinking`, `votes` (default 1), `weight`, and `required`. The model settings override the judge settings of `+config.ts`. Each vote is an Agent SDK session with only the `Read`, `Grep`, and `Glob` tools, so that the judge cannot change the evidence. Its working directory is a temporary copy of `transcript.jsonl` and the final workspace snapshot. The prompt contains the task prompt and the rubric. The session returns a structured verdict (`PASS` or `FAIL`) and a `rationale`. A session that ends without a valid verdict fails the run.

## Scoring

- A grader score is a number from 0 to 1. Presets return 0 or 1. A judge returns the fraction of PASS votes.
- The run score is the weighted mean of the grader scores.
- A required grader with a score below 1 sets the run score to 0.
- A grader passes in a run when its score is at or above the threshold (default 1). A run passes when its score is at or above the threshold.
- The report gives the mean, pass@k, and pass^k for each grader, each task, and the suite.

## Run Lifecycle

1. Discover the suite from the file system.
2. For each server, create a template database: generate the DDL from `+schema.ts` (`drizzle-kit/payload/sqlite`), execute it, execute `+search.sql`, and serialize the database.
3. For each run, deserialize a copy of each template and insert the rows of the world.
4. Copy `+workspace/` into a new OS temporary directory. Record the content hash of each file.
5. Create one in-process MCP server for each server with `@modelcontextprotocol/sdk`, registered under its server ID. The tool names are `mcp__<server>__<tool>`. The server answers `tools/list` with the MCP metadata of each tool and the JSON Schema of `input` and `output`. Ascendo converts the schemas itself, because the `tool()` helper of the Agent SDK accepts only Zod shapes.
6. Start the Agent SDK session with these options: `settingSources: []`, `persistSession: false`, `strictMcpConfig: true`, `plugins` with the plugin under test, `skills` with the skills of the run, `settings: { disableBundledSkills: true }`, `mcpServers` with the fake servers only, `systemPrompt: { type: 'preset', preset: 'claude_code' }`, `permissionMode: 'auto'`, and the run settings.
7. Write each SDK message to `raw.jsonl`. Write the normalized transcript to `transcript.jsonl`. `raw.jsonl` is the complete record. The normalized transcript keeps the text, thinking, tool use, and text tool results of the main thread.
8. After the session, compute the workspace changes and copy the final workspace into the results directory. A session that ends with an error result is still graded, and `result.json` records its errors.
9. Run the `.ts` graders, then the judges, one after another.
10. Write `result.json`. Delete the temporary directory in all cases, also on interrupt.

Runs are sequential. The CLI command is `asc run`. It passes the current directory as the root, `./evals` (or `--suite <dir>`) as the suite, and the current directory (or `--plugin <dir>`) as the plugin. Ctrl+C aborts the current run.

An ablation measures what the skills contribute. With `ablation: true` in `+config.ts` (default `false`), each task also runs `runs` times with `skills: []`, after its runs with its own skills. A task whose `skills` is already `[]` gets no extra runs, and its own runs are also its baseline.

## Results

Ascendo writes results to `.ascendo/` in the current directory:

```text
.ascendo/
├── types/servers.d.ts
└── runs/<started>-<suffix>/
    ├── report.json
    └── <task>/<n>/
        ├── skill/
        │   ├── raw.jsonl
        │   ├── transcript.jsonl
        │   ├── result.json
        │   ├── judges/<judge>/<vote>.jsonl
        │   └── workspace/
        └── baseline/
```

`report.json` is the suite report, a versioned JSON document (`version: 2`) that core exports as the `Report` type. It contains every run with every grader score and rationale, the session details of the agent and of each judge vote (including the authentication source `apiKeySource`, the permission mode that the session started in, the skills that the session found, and the cost), the settings of each model, the aggregates of each grader, each task, and the suite, and the total cost of the agent and the judges. Each run records its skills and whether it is a baseline run. The skills that the session found include the skills that the `skills` option hides. In an ablation, each task and the suite also have a `baseline` with the aggregates of the baseline runs. Every task counts equally in the suite aggregates. The consumer renders it. Ascendo writes it when every run of the invocation is complete; an interrupted invocation keeps the `result.json` of each finished run. `skill/` holds the run with the skills of the task. `baseline/` holds the baseline run of an ablation and has the same files. Each `asc run` writes to a new directory named by its start time (UTC) and a random suffix, so the results of earlier runs stay available for forensics. Each `result.json` records the suite name. Ascendo does not delete results automatically. `clean(root)` from `@ascendo/core` deletes `<root>/.ascendo/runs/` and keeps the generated types. The CLI command is `asc clean`, with the current directory as the root.

## Errors

Every error that a suite author can fix extends `AscendoError`. Any other error is a bug in Ascendo. The message states what went wrong, and `cause` holds the details.

A failure in user code is wrapped with its context:

- `GraderError`: the task, the attempt, and the grader. It also wraps `InvalidScoreError` and `JudgeError`.
- `FakeToolError`: the server, the tool, and the call. A tool handler that throws ends the session, so the run fails with this error instead of the agent seeing a tool error.
- `JudgeError`: the judge and the vote.

`formatError` from `@ascendo/core` renders the chain: the message of each `AscendoError`, a `ZodError` cause as its readable issues, an operating system error as its message, and any other error with its stack, because that error comes from user code or from a bug.

The CLI prints `formatError` through the `theme` hook of brocli and exits with 1. Ctrl+C prints `Aborted.` and exits with 130. A run that fails its graders is a result, not an error, so `asc run` still exits with 0.

## Generated Types

TypeScript cannot read the file system. `asc sync` writes `.ascendo/types/servers.d.ts`. This file augments the `Servers` interface with the schema module and the tool modules of each server. `World`, `GradeContext`, and the presets get their types from it.

The generator does not use the TypeScript API. It lists the server directories and their files, and it writes `typeof import(...)` references. It uses the subpath imports of `package.json` for the specifiers when an entry covers the file. Otherwise it uses relative paths. The project `tsconfig.json` must include `.ascendo/types/**/*.d.ts`.

`sync` from `@ascendo/core` takes two directories: the project root and the suite. Core owns the layout below them. It globs `<suite>/servers/*/*.ts`, reads `<root>/package.json`, and writes `<root>/.ascendo/types/servers.d.ts`. The output is inside the root, so TypeScript resolves its subpath imports against the project `package.json`. `sync` fails when the suite is not a directory.

The CLI command is `asc sync`. It passes the current directory as the root and `./evals` (or `--suite <dir>`) as the suite.

Only `asc sync` generates the types. Other commands do not.

## Not in Scope Yet

- A read-only `node:vfs` mount of the final workspace.
- Fake server names with the plugin prefix (`plugin_<plugin>_<server>`). Plugin components that name a full tool name do not match the fake tools.
- A Codex harness.
- LLM-backed tool handlers (`claude` handlers that use the mock model).
- Faults that match on call input.
- A search helper that escapes FTS5 queries.
- Record and replay of model answers.
- Pass-through to live MCP servers.
- MCP resources, including the `ui://` resources of MCP Apps. Tools can already declare `_meta.ui`, which Ascendo advertises as it is.
- Concurrency limits and cost limits.
- Isolation from the built-in plugins and other defaults of the harness. Ascendo uses the harness as it is.
- Rows and files that more than one task shares.

## Sources

- [Test plugins with evals](https://code.claude.com/docs/en/plugin-evals.md): the behavior of `claude plugin eval` that Ascendo improves on.
- [Agent SDK: TypeScript](https://code.claude.com/docs/en/agent-sdk/typescript.md) and [Modifying system prompts](https://code.claude.com/docs/en/agent-sdk/modifying-system-prompts.md): session options and the default system prompt.
- [MCP tools specification](https://modelcontextprotocol.io/specification/2026-07-28/server/tools): content blocks, `structuredContent`, and `outputSchema`.
- [drizzle-team/drizzle-orm#2046](https://github.com/drizzle-team/drizzle-orm/issues/2046): Drizzle has no virtual table support.
- [Evaluating Large Language Models Trained on Code](https://arxiv.org/abs/2107.03374): pass@k.
- [τ-bench](https://arxiv.org/abs/2406.12045): pass^k.
- [Agent-as-a-Judge](https://arxiv.org/abs/2410.10934): judges that inspect the workspace with tools.
