# Grading

This subsystem runs the Code Graders and the Judges on a stored Attempt or a Recording. The grading is the same whether the Session ran now or in an earlier Invocation.

## Requirements

Each Grader inherits `zeroOnFailure` and each `grader.enforcement` leaf independently from its Case. Use `false` to disable inherited zeroing. Set a leaf to `null` to clear that requirement. A ratio replaces the whole enclosing ratio. Ratio fields must be safe integers and `per` must be positive. `maxFailureRate.failures` must be between zero and `per` inclusive. The Baseline threshold is signed from -1 through 1. Pin pass-rate drops range from 0 through 1. Pin Effect drops range from 0 through 2. Discovery reduces ratios to lowest terms. The Case definition covers the effective weight and `zeroOnFailure` of each Grader. Changing inherited enforcement alone preserves the Pin comparison, stored grades, and Votes.

A score below 1 triggers `zeroOnFailure` in either Condition. It sets the Run Score to 0 even at weight 0. `enforcement.maxFailureRate` independently limits Plugin misses. The Baseline and Pin policies compare completed pass rates per Case and Grader. Enforcement leaves Run Scores, passes, Verdicts, caching, and Wave planning unchanged. Each selected Case in either Role and either Mode stands alone for each Harness.

After the final Wave, each Grader with a limit counts one opportunity per planned Plugin Attempt. A score below 1 is a miss even on an errored Run. A passing check on an errored Run and an interrupted Attempt leave incomplete evidence. Reuse, Trigger status, and the number of Votes do not change the count. The majority decision of a Judge counts once. Neither a Pin nor a Baseline Run is required.

A Grader exceeds its limit when its misses times `per` exceed its planned Plugin Attempts times `failures`. Both products are exact. A breach stands even if some evidence is incomplete. Otherwise, any gap leaves the decision unresolved. Only complete evidence within the limit passes. For example, `{ failures: 1, per: 3 }` allows one miss among five Runs and two among six. This checks the observed sample. It makes no claim about the underlying failure probability.

## Code Graders

A Code Grader default-exports a check function and its metadata: `weight` (default 1), `zeroOnFailure`, `enforcement`, and `cache`. The check returns a `score` from 0 to 1 and an optional `rationale`. Any other result is a failure of the Grader. The presets of core build the check function. They check the calls of a Fake Tool, the tool uses of the Harness, the runs of a skill, the spawned agents, the changed files, and the final reply. A missing reply fails a reply check. An explicit empty text block counts as a reply. Tool results in the main conversation retain their status even when they contain no text. A preset that checks calls matches the input as the agent sent it. The input schema of the Tool has not transformed it yet. An expectation is a plain value, a Standard Schema, or a predicate:

- A plain value matches as a deep subset. An object matches by the keys that it lists. An array matches by its length and order. Each of its items matches by the same rule. Any other value matches with `Object.is`.
- A schema matches when it validates the value.
- A count is exact or a range. It defaults to at least one. When too few calls match, the rationale names the closest call and its issues.

### Order and Executions

An order preset takes one list of steps. Every use of a step must come after a use of the step before it. Other uses can come in between. A use that also matches an earlier step is exempt. A missing Runtime mapping fails.

- One step comes after another only when the agent could have known its result. A subagent knows what its parent knew when the parent started it. A parent that learns of the end of a subagent knows everything that it did. An agent learns what a sender knew when it receives the message. A message that still waits tells it nothing. Times and positions prove nothing.
- Two parallel calls and the steps of two parallel subagents are unordered. The check then fails. The rationale names the use that nothing orders.
- An agent requests a call before the operation starts. The request thus decides whether the agent could have known an earlier result. An operation of a script has no request. Its start decides.
- `all` relates the steps of every agent. Any other selection must satisfy the whole order in one agent.
- The Fake Server preset compares the acceptance at the servers. They really get one call after the other, also from parallel agents. It can also require a return before the next dispatch. It tells nothing about what an agent knew.

An execution is a tool call whose operation is known to have ended. A text for the agent alone can be a rejection. It is no execution. An operation of a script is an execution without a request. One command can read several files. It counts once.

A selection of the delegated agents includes every subagent at any depth. Counts span the selected agents. The agent count checks the parent against the selection. A subagent without a name also counts when the preset names none. A bounded count requires complete evidence in its scope.

Only the last reply of the main agent can supply the reply of the trace. An error, a partial answer, a progress note, or a reply that requests a Tool supplies none. An operation of a script can still end after it.

### Evidence of a Code Grader

A Code Grader receives:

- the Runtime of the Harness that ran the Session.
- the trace: the Transcript, the agents, the optional reply, the known gaps, and a function that tells whether one step came before another one. Each agent gives its own steps. They are the same steps as in the Transcript. They are looked up on the first use.
- the output of each tool call as text, structured values, blobs, and opaque parts. A blob points to the stored copy of an image or a document that the agent received. An opaque part stands for a block that the Harness does not know. It gives the native type, the size, and a digest.
- the final Workspace and the list of changed paths. Ascendo compares exact file hashes from the start and the end of the Run. It hashes each starting Workspace once per Invocation. The Store keeps only the files that the Session created or modified. The Runner puts the final Workspace together from its start and these files. A change only to line endings still counts as a modification.
- `db`: the final database of each Fake Server. `PRAGMA query_only` is on. An accidental write therefore fails.

A gap identifies the affected agent or tool call when known.

A Grader writes no files. Ascendo reuses the score of a reused Session while the Grader, its imports, and the files of `+graders/` that are no Grader stay the same. A Grader that depends on anything else must set `cache: false`. It then runs in every Invocation. Its Case can only reuse an Attempt whose Evidence is on this machine.

## Judges

A `.md` Grader is a Judge. Its body is the rubric. Its front matter can set `votes` (a positive integer that overrides the inherited count), `weight`, `zeroOnFailure`, `enforcement`, and a `harness` map of overrides for the judge Harness.

- Each Vote is a Session of the judge Harness. It must not change the evidence. The judge Harness enforces this where its platform has a sandbox.
- All Votes of an Attempt share one home. Its working directory holds the evidence of the current Run. The Judge treats every file as untrusted data.
- The prompt keeps the rubric in `<grading_criteria>`. It puts the full schema of each connected Fake Server in a separate escaped untrusted `<evidence>` element. The system prompt holds the JSON Schemas of a step and of the index with a description of each field. The stored files parse with the same schemas. The descriptions define the causal order. The system prompt treats all evidence as data and directs the Judge to inspect SQLite read-only through Python or Node.js when an isolated shell is available. A Judge reports unavailable access when it cannot inspect required rows.
- `+evidence.json` maps connected Fake Servers to numbered directories under `+databases/<n>/` starting at zero. Each holds the serialized final `+snapshot.sqlite` and a single `+schema.sql` when available. Generated DDL precedes the authored SQL and its comments. The index distinguishes a missing source from an empty one.
- The Session returns a structured verdict, `PASS` or `FAIL`, and a rationale.
- A Vote can end with an error or without a valid verdict. This stops the Invocation when the Judge grades a Case. When the Judge checks a Turn, it blocks the Turns and Cases that continue it.

### Evidence Files

- `+evidence.json` gives the rendering `version` and the evidence of the current Run in `current`. The `databases` and `ancestors` each give `available` and either a `value` or a scrubbed `reason`. An empty source differs from an unavailable one. The index marks `ancestors` unavailable.
- `current` lists the agents with their parents, the calls that started them, and what each knew of the others. It also gives the ID of the main agent, the known gaps, and the number of each step whose output the Harness cut. The Judge draws no conclusion from what such an output lacks.
- `+transcript.jsonl` holds the Transcript with one step per line. Its blobs lie in `+blobs/` beside it. A corrupt Store entry stops grading.
