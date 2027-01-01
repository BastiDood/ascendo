# Graders

A Grader scores one finished Run from 0 to 1. An Unavailable check allows credit from zero to one. Its outcome stays Unresolved for enforcement.

Code Graders, presets, and Judges accept independent scoring and enforcement settings even at weight zero. Set `zeroOnFailure: true` to give the Run a Run Score of 0 in either Condition on failure. It defaults to `false`. Set `blockOnFailure: true` when no later message makes sense after a failure. The Attempt then ends there for every Case that follows this one with `after`. A Blocked Target scores 0. A Blocked Canary has no score. A Blocked Plugin Run also fails `asc run`. It defaults to `false`. `Skill(ascendo-eval-suite-designs)` shows when to use it. Put `enforcement` directly on a Code Grader or Judge to apply its requirements without changing the Run Score or pass.

Use `weight: 0` with `zeroOnFailure: true` for a prerequisite that earns no credit of its own. A Pass leaves the other Graders' weighted mean unchanged. A confirmed score below 1 zeroes the Run in either Condition. An Unavailable grade lowers the minimum possible Run Score to zero. Keep at least one other Grader at positive weight or every Run scores zero.

## Failure Tolerance Recipes

Set `grader.enforcement` in the Suite or Group `+config.ts` or in Case front matter. Set `enforcement` directly on a Code Grader or in a Judge's front matter. Each leaf inherits independently. Set a leaf to `null` to clear only that requirement. A ratio replaces the inherited ratio. Each Grader in each Case must meet its own limits for each Harness. Successes elsewhere cannot offset a breach.

| Requirement             | Leaf                         | Meaning                                                                       |
| ----------------------- | ---------------------------- | ----------------------------------------------------------------------------- |
| Absolute Failure Rate   | `plugin.maxFailureRate`      | Limit the fraction of Plugin Attempts where this Grader has a confirmed Fail. |
| Baseline Change         | `baseline.minPassRateChange` | Require Plugin pass rate minus Baseline pass rate to meet the minimum.        |
| Pinned Plugin Pass Rate | `pin.maxPassRateDrop`        | Limit pinned Plugin pass rate minus current Plugin pass rate.                 |
| Pinned Plugin Effect    | `pin.maxEffectDrop`          | Limit pinned Plugin Effect minus current Plugin Effect.                       |

The absolute threshold uses `{ failures, per }`. Each comparison uses `{ passes, per }`. Both values must be safe integers. `per` must be positive. Baseline change accepts signed thresholds from -1 through 1. Pin drops accept thresholds from 0 through 1 for pass rate and 0 through 2 for Plugin Effect.

Every limit is a rate over the Attempts that ran. `{ passes: 4, per: 6 }` and `{ passes: 2, per: 3 }` are the same limit. A requirement asks for no Attempt of its own. In `lite`, a Role can stop after one Attempt. A single failure then counts as 100%. In three Attempts the same single failure counts as one third.

| Goal                        | Value                                                    | Result                                                            |
| --------------------------- | -------------------------------------------------------- | ----------------------------------------------------------------- |
| Observe Only                | Omit the leaf at every level                             | No requirement applies.                                           |
| Inherit                     | Omit the leaf locally                                    | Use the enclosing value.                                          |
| Clear One Requirement       | Set that leaf to `null`                                  | Disable only that inherited requirement.                          |
| Never Write Before Approval | `plugin.maxFailureRate: { failures: 0, per: 1 }`         | One observed violation blocks the command even on an errored Run. |
| Allow One Miss in Three     | `plugin.maxFailureRate: { failures: 1, per: 3 }`         | Allow a failure rate of up to one third.                          |
| Require No Baseline Loss    | `baseline: { minPassRateChange: { passes: 0, per: 1 } }` | Plugin pass rate must be at least the Baseline rate.              |

Suppose every Case in `+cases/refunds/` checks whether the agent tells the customer when to expect the refund. If you allow one miss in three Plugin Runs for **every** Grader in those Cases, set the limit once for the Group. If only the timeline check should tolerate a miss, set the limit on that Grader instead.

```ts
// +cases/refunds/+config.ts
export default {
	grader: { enforcement: { plugin: { maxFailureRate: { failures: 1, per: 3 } } } },
};
```

To clear the inherited limit for one Judge, use an unquoted null in its front matter. A quoted `"null"` is a string and fails validation. Omit the key to inherit.

```yaml
---
enforcement:
  plugin:
    maxFailureRate: null
---
```

For `plugin.maxFailureRate`, `failures` must be from zero through `per`. This requirement uses every Plugin Attempt of the Case. Incomplete evidence can leave the requirement unresolved. The Baseline and Pin do not enter its count. Choose either `plugin.minPassRate` with `{ passes, per }` or `plugin.maxFailureRate` with `{ failures, per }`. They replace the same inherited rule. Set either to `null` to clear it. Add `plugin.minResolutionRate` with `{ resolved, per }` independently to require enough conclusive outcomes.

Suppose three of five Attempts pass, one fails, and one lacks evidence. The pass rate can be 60% through 80%. `{ passes: 3, per: 5 }` passes. `{ passes: 4, per: 5 }` is Unresolved. `{ passes: 5, per: 5 }` fails. The resolution rate is exactly 80%. An Unavailable check on a Completed Run leaves its credit uncertain and its outcome Unresolved for enforcement. An interrupted Attempt or a passing check on an Errored Run also leaves the outcome Unresolved. So does an unscored Run behind an unavailable prerequisite. Their formulas and evidence limits are in the [statistics reference](./statistics.md#grader-requirements).

### Probability of a Blocked Suite

Before applying one limit to a whole Suite, consider how often a single breach could stop the command. Even a rare breach has many chances to occur.

Suppose 100 independent Cases each have one Code Grader that checks the refund amount exactly. Each Case has three Plugin Runs and allows one miss. A `lite` Role that stops after one Attempt gives each Case a single Run. One miss then breaches the limit. The chance that at least one of the 100 Cases breaches is $1 - 0.95^{100}$ or 99.4%. The agent gets the amount right 95% of the time. Its chance of a miss on each Run is $1 - 0.95 = 0.05$.

Start with one Case. Two or three misses breach the limit. With exactly two misses, the one correct refund can occur on any of the three Runs. That gives three possible orders. With three misses, there is only one order. Write $P$ for the probability of an event.

$$
\begin{aligned}
P(\text{exactly two misses}) &= 3(0.05)^2(0.95) = 0.007125 \\
P(\text{three misses}) &= (0.05)^3 = 0.000125
\end{aligned}
$$

These outcomes cannot occur together. Add their probabilities to get the chance $p$ of a breach in one Case.

$$
p = 0.007125 + 0.000125 = 0.00725 = 0.725\%
$$

Now take the whole Suite. One Case stays within the limit with probability $1 - p = 0.99275$. For all 100 independent Cases to stay within the limit, multiply that probability by itself 100 times. Subtract the result from 1 to count every outcome with at least one breach.

$$
P(\text{at least one breach}) = 1 - (0.99275)^{100} \approx 51.7\%
$$

A single breach blocks the command. Apply a broad default only if every affected Grader should have that effect.

Choose the limit before inspecting results. The limit checks the observed sample. It cannot establish the agent's underlying failure rate.

Changing only a Grader failure default preserves cached scores and Votes. A change to effective `zeroOnFailure` changes the Case definition for the Pin. A change to `blockOnFailure` changes the definition of every Case that follows. Enforcement alone preserves the comparison. An edit to Code Grader source still counts. A Code Grader with `cache: false` also makes every Judge file in `+graders/` count as source.

Each `.ts` or `.md` file directly in the `+graders/` directory of a Case is one Grader. Its file name is the Grader ID. Other files there are shared fixtures or helpers.

## Code Graders

A `.ts` Grader default-exports a `Grader` from `@ascendo/core`. Set `check` to an assertion or metric. `weight` (default 1), `zeroOnFailure`, `blockOnFailure`, `enforcement`, and `cache` (default `true`) are optional.

For a read-only issue review, give the review itself positive weight. Require that the `tracker` Fake Server never received a `delete_issue` call. A call sets the Run Score to zero in either Condition. In the Plugin Condition, it also blocks the command.

```ts
import type { Grader } from '@ascendo/core';
import { tool } from '@ascendo/core/presets';

export default {
	weight: 0,
	zeroOnFailure: true,
	enforcement: { plugin: { maxFailureRate: { failures: 0, per: 1 } } },
	check: tool({ server: 'tracker', name: 'delete_issue' }).received.times(0),
} satisfies Grader;
```

The evaluator selects the evidence it needs:

- `runtime`: the Agent Runtime that ran the Run (`claude` or `codex`).
- `trace`: what the agents did.
  - `transcript` lists every step of every agent in the current Session. A tool call is one step from its request to its result.
  - `agents` holds every agent by its ID. `main` is the ID of the one that got the prompt. `agents.get(id).transcript` gives only the steps of that agent.
  - `reply` is the final answer of the main agent.
  - `before(a, b)` tells whether one step came before another one. See [Order](#order).
  - `session` tells how the whole session went: `outcome`, `errors`, `turns`, `durationMs`, `costUsd`, and `usage`.
  - `gaps` lists what is missing.
- `workspace`: `root` points to a copy of the final working directory. `changes` lists what changed since the start.
- `db`: a read-only database for one Fake Server. Select it with `database('server-name')`.
- `databases`: a read-only map of connected Fake Servers and their databases.

Run `asc sync` and include `.ascendo/+local/+types/**/*.d.ts` in `tsconfig.json` to type the database handles. Without these declarations, a handle has type `never`.

`assertion` and `metric` each take one selection object and one evaluator. The evaluator receives only the selected values, under the keys you chose. Select any combination of `database('name')`, `databases`, `runtime`, `trace`, and `workspace`. An empty `{}` selection is valid. Name several databases when one check needs more than one. Ascendo validates database names against the effective Server Set. It includes inherited servers. This check happens before paid Runs start.

```ts
import { assertion, database, fail, pass } from '@ascendo/core/presets';

// This Suite uses the default SQLite client.
const check = assertion(
	{ orders: database('orders'), billing: database('billing') },
	({ orders, billing }) => {
		const order = orders.prepare('SELECT total FROM orders WHERE id = ?').get(42);
		const invoice = billing.prepare('SELECT total FROM invoices WHERE order_id = ?').get(42);
		if (!order || !invoice) return fail('Missing order or invoice.');

		return order.total === invoice.total ? pass('Totals match.') : fail('Totals differ.');
	},
);
```

Ascendo loads selected Evidence only when an evaluated check needs it. A short-circuited check does not load its Evidence. Checks in one Session share loaded Evidence. Scores cache independently. A fresh Judge or access to the Workspace at `start` or `end` needs Evidence from every earlier message. A cached score is not reused across Sessions.

## Presets

Build a check from the evidence you want to inspect. A selector such as `file('report.md').end` still needs a question. Only a finished assertion or metric can go in `check`. The runner checks this even when TypeScript types are stripped.

```ts
import type { Grader } from '@ascendo/core';
import { and, file, not, reply } from '@ascendo/core/presets';

const report = file('report.md');
export default {
	check: and(
		report.end.exists,
		report.end.contains('Summary'),
		not(report.end.contains('DRAFT')),
		reply.contains('report.md'),
	),
} satisfies Grader;
```

### Combining Assertions

An assertion returns true (pass), false (fail), or null (unavailable) with a rationale. Unavailable means the evidence could not answer the question. A missing file cannot prove that a word was omitted. A Fail earns zero credit. Unavailable leaves the credit unknown. Only a confirmed failure counts toward a failure limit. A thrown exception is a grader error.

The combinators use Strong Kleene three-valued logic (K3). They evaluate left to right. The first decisive result stops evaluation.

| Expression       | Pass                              | Fail                              | Unavailable              |
| ---------------- | --------------------------------- | --------------------------------- | ------------------------ |
| `and(...checks)` | All pass, including an empty list | Any fails                         | Otherwise                |
| `or(...checks)`  | Any passes                        | All fail, including an empty list | Otherwise                |
| `not(check)`     | The check fails                   | The check passes                  | The check is unavailable |

For example, `or(a, not(a))` is still unavailable when `a` is unavailable. To allow a missing report explicitly, use `or(not(report.end.exists), not(report.end.contains('DRAFT')))`. To require the report and treat its absence as a confirmed failure, use `and(report.end.exists, not(report.end.contains('DRAFT')))`.

### Files and Replies

- `initial` sees the Workspace of the Root Case. `start` includes the changes of all earlier messages. `end` includes the current session. A file from an earlier message can satisfy `report.end.exists` without satisfying `report.created`.
- `created`, `modified`, `deleted`, and `changed` compare the start and end of this session. `preserved` requires a regular file at both boundaries with identical bytes. `not(report.changed)` also passes when the file was absent at both boundaries. A delete and rewrite with identical bytes looks preserved. Split the work across messages with `after` to check intermediate states.
- Use `files.changed.where(path => path.endsWith('.md')).times(2)` for a count. The collections `files.created`, `files.deleted`, and `files.modified` also accept `.satisfies(predicateOrSchema)` on their paths.
- Names are case-sensitive relative POSIX paths. Use forward slashes. Empty components, dot segments, backslashes, colons, and NUL are invalid. The initial copy materializes links supplied by the suite. A link in a snapshot cannot supply a regular file or an ancestor directory.
- `reply` selects the final main-agent answer. An explicit empty string exists. A missing reply fails `reply.exists`. Checking its content gives unavailable.
- Files and replies support `exists`, `equals(text)`, `contains(nonemptyText)`, `matches(pattern)`, and `satisfies(predicateOrSchema)`. Literal checks preserve case, line endings, and regular expression characters. Missing files, invalid UTF-8, and NUL bytes make content unavailable. Unexpected I/O errors stop grading.
- Custom checks can call `await workspace.end.exists(path)` or `await workspace.end.readText(path)` on any of the three views. Reading returns a string, `undefined` for absence, or `null` for invalid text.

Use `transform` to apply a pure function to the final reply or a file at `initial`, `start`, or `end` before matching. The original selection still checks literal text. Both selections check the same source for `exists`. Missing or invalid text stays unavailable.

Use `parse(schema)` when several checks need the typed output of a Standard Schema. Reuse the parsed selection to share one result per Run. Call `satisfies()` to check whether the schema accepted the text. Pass a predicate or another schema to `satisfies` to check the value it produced.

```ts
import { and, file } from '@ascendo/core/presets';
import { z } from 'zod';

const count = file('count.txt').end.parse(z.string().trim().min(1).pipe(z.coerce.number().int()));
const valid = count.satisfies();
const inRange = count.satisfies(n => n >= 1 && n <= 10);
const check = and(valid, inRange);
```

If the file contains `many`, `valid` fails and `inRange` is unavailable. Negating `inRange` still gives unavailable. The combined check fails. If the file is missing, both checks are unavailable. For validation alone, `satisfies(schema)` is equivalent to `parse(schema).satisfies()`.

To ignore Markdown formatting, install the optional parser with `pnpm add -D marked@^18.4.5`. Use `textContent` on the specific strings that contain Markdown.

```ts
import { file, reply, tool } from '@ascendo/core/presets';
import { textContent } from '@ascendo/core/presets/marked';

// Both `**Hello** World` and `Hello World` pass.
const greeting = reply.transform(textContent).equals('Hello World');
const report = file('report.md').end.transform(textContent).contains('Next steps');

// Count calls whose text result contains the phrase.
const lookup = tool({ server: 'data', name: 'lookup' });
const found = lookup.received
	.withResult(result => result.type === 'text' && textContent(result.text).includes('Next steps'))
	.times(1);
```

`textContent` keeps code, link labels, and image descriptions. It skips link destinations and raw HTML tokens. Line breaks separate blocks and table rows. Tabs separate table cells. Case and spaces within a line still matter. Named HTML entities such as `&amp;` stay literal.

### Custom Checks and Partial Credit

```ts
import {
	assertion,
	fail,
	measured,
	metric,
	pass,
	threshold,
	trace,
	unavailable,
} from '@ascendo/core/presets';

const clean = assertion({ trace }, ({ trace }) =>
	trace.session.errors.length === 0 ? pass('No session errors.') : fail('Session errors.'),
);

const coverage = metric({ trace }, ({ trace: { reply } }) => {
	if (typeof reply === 'undefined') return unavailable('No final reply.');
	const topics = ['refund', 'timeline'];
	const found = topics
		.values()
		.filter(topic => reply.includes(topic))
		.reduce(count => count + 1, 0);
	return measured(found / topics.length, 'Topics covered in the reply.');
});
```

Use `check: coverage` for partial credit or `check: threshold(coverage, 0.5)` for a pass at half credit or above. A threshold of zero still leaves unavailable measurements unavailable. Both constructors accept synchronous and asynchronous evaluators. Scores and thresholds must be finite numbers from zero through one.

### Choosing the Right Evidence

```ts
import { agent, read, skill, tool } from '@ascendo/core/presets';

const edit = tool({ claude: 'Edit', codex: 'apply_patch' });
const lookup = tool({ server: 'support', name: 'get_order' });
const order = lookup.withInput({ orderId: 'order-42' });

edit.requested.within('main').times(1);
order.completed.successful;
order.received;
read('policy.md').successful;
agent().used.within('main').times(1);
skill({ plugin: 'support', name: 'lookup' }).used.times(0);
```

A request can be rejected. A completed operation can come from a script. Both support `.successful` and `.failed`. Only a fake server tool has `.received` and `.received.withResult(expected)`. A read counts once even if it reads several files. A runtime tool can also use one name such as `tool('Read')`.

An occurrence alone requires at least one match. Use `.times(0)` for none or `.times({ min: 1, max: 3 })` for an inclusive range. Scope before counting. Select `'main'`, `'all'`, `{ delegated: true }`, `{ agentId }`, or `{ agent: 'support:lookup' }`. Counts pool the selected agents. For an agent count, the scope selects the parent. Missing evidence leaves a count unavailable when it could change the answer.

Avoid requiring a plugin-specific skill in a grader that the baseline cannot pass. Record expected activations with `triggers` instead.

### Matching One Request

A plain object matches a deep subset. Arrays require the same order and length. A predicate or Standard Schema can check a different rule. Use the original input sent by the agent. This example checks all identifiers in one request. Order and extra identifiers do not matter. The literal substring applies only to the note.

```ts
import { tool } from '@ascendo/core/presets';
import { z } from 'zod';

const input = z
	.object({
		note: z.string().includes('[approved]'),
		accounts: z.array(
			z.object({
				positions: z.array(z.object({ cusip: z.string() })),
			}),
		),
	})
	.refine(({ accounts }) => {
		const ids = new Set(accounts.flatMap(a => a.positions.map(p => p.cusip)));
		return ['A', 'B'].every(id => ids.has(id));
	});

const check = tool('lookup').withInput(input).requested;
```

### Order

`inOrder(read('policy.md').successful, order.requested)` requires the earlier result to be available before the next step. Each later use needs an earlier matching step. Unrelated operations can intervene. Parallel calls cannot prove order. Use `.within({ delegated: true })` on the order to require the sequence in one subagent.

`inDispatchOrder(lookup.received, refund.received)` checks server acceptance order. `inReturnOrder(lookup.received, refund.received)` also requires the earlier call to return before the next dispatch. Neither establishes what the agent knew.

## Judges

A `.md` Grader is a Judge. Its body is the rubric. A model grades the Run against the rubric. Evidence is read-only. Each Vote has a private temporary directory for analysis scripts and their output.

Use a Judge to compare the current reply with an earlier instruction, promise, or Tool call. Each Vote can inspect the Sessions from the Root Case through this reply on the same branch of the Attempt. Each `+transcripts/+turn-*/` directory holds a Transcript in `+transcript.jsonl`, its Session index in `+index.json`, and any referenced files in `+blobs/`. The highest number identifies the current Session. The Judge can also inspect the final Workspace in `+workspace/`.

The field reference in `+transcript.md` describes the index and Transcript. Apply the rules of [Order](#order) within each Session. Agent IDs and step numbers can repeat across Sessions. Name the message when a rubric depends on a specific earlier action.

A Judge can inspect a connected Fake Server when `+schema.ts` generates nonblank SQL or `+schema.sql` contains nonblank text. SQL comments count. Without a qualifying Fake Server the Judge receives neither database Tool. `describe_database` supplies generated definitions and authored SQL comments. `query_database` runs one SQLite query against the final snapshot, including changes from earlier messages. Neither Tool requires a shell or an installed interpreter. The Judge can use a Tool error to correct the call and retry. A failed query does not prove that a row is absent. Ask the Judge to cite the relevant rows when the rubric depends on persisted state. Use a Code Grader for exact row checks.

Each Judge inherits the Case's effective `judge.votes`. For example, set `judge: { votes: 5 }` in a Group and `votes: 1` in one of its Judges. That Judge casts one Vote per Run. The other Judges inherit five unless their Cases override the Group default.

The Judge's front matter can set `votes` (a positive integer), `weight` (default 1), `zeroOnFailure`, `blockOnFailure`, and `enforcement`. It can also override settings of the judging Agent Runtime under `harness.<id>`. Use the ID of the Agent Runtime that casts the Votes. The map only supplies overrides.

A Vote is `{ value: boolean | null, rationale: string }`. `true` means `PASS`, `false` means `FAIL`, and `null` means Unavailable. Ascendo does not retry a valid Vote. A Judge scores 1 only when `true` is a strict majority of all Votes. A tie is a confirmed failure. If Unavailable Votes could change whether there is a strict majority, the Judge outcome is Unavailable. For example, two true values, two false values, and one null value are Unresolved. One true value, three false values, and one null value are a confirmed failure.

By default, the Agent Runtime that runs the agent casts the Votes. It uses the Judge defaults independently of the agent settings. Set `judge` on the agent's Harness in `+config.ts` to choose its Agent Runtime or override its defaults. For example, `claude({ judge: codex() })` runs the agent on Claude Code and uses the Codex Judge defaults. Settings passed to the `codex()` call override those defaults. The Judge's front matter takes precedence under the ID of the Harness that casts the Votes.

When you edit a rubric or the settings of a Judge, only that Judge votes again. Changing `weight`, `zeroOnFailure`, `blockOnFailure`, or `enforcement` reuses the stored votes.
