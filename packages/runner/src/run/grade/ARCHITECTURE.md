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

The request order preset checks the first matching use of each step. Intervening uses may occur. A later step that occurs too early fails unless the use also matches an earlier step. A missing Runtime mapping fails. A sequence can span one SDK stream or one native thread history. A selector for an agent requires the entire sequence within one instance. The stricter order requires a successful completion before the next request. The separate Fake Server order preset compares acceptance across all threads. It can also require a return before the next dispatch.

An execution represents a named operation or a Tool result with a known status and an unambiguous request. A model-facing output alone can describe a rejection. It contributes no execution. The trace indexes executions by completion event in source order. An execution can have several Harness-reported actions. A matching execution counts once. The strict execution order requires each preceding operation to succeed before the next starts. It compares the reported end and start times within one source. Without both times it requires a result before the next request.

A delegated thread selector includes every observed subagent at any depth. An ordered check must match in one instance. Counts span the selected threads. The agent count checks the parent against the selector and counts each distinct child once. An omitted agent name includes unnamed children.

Only a final assistant message can supply the reply. An error, a partial answer, or a message that requests a Tool supplies no reply. A trailing Tool result never promotes earlier progress text to a reply.

Each event has an identity separate from its native Tool ID. A missing native thread ID stays absent. A parent Tool ID alone does not identify a thread. The trace keeps source order within a log or transcript. It establishes no order between independent histories from their timestamps. A Fake Server call can link to a request only through an unambiguous native ID. The Harness resolves server and Tool names. Scripts stay opaque. An input keeps its JSON text only where the Harness supplies it.

### Evidence of a Code Grader

A Code Grader receives:

- the Runtime of the Harness that ran the Session.
- the normalized trace with the main conversation, optional reply, observed events, threads, agents, Tool requests, executions, skill runs, Fake Server calls, and known gaps in the evidence.
- the output of each completed Tool as text, structured values, blobs, and opaque parts. A blob points to the stored copy of an image or a document that the agent received. An opaque part stands for a block that the Harness does not know. It gives the native type, the size, and a digest.
- the final Workspace and the list of changed paths. Ascendo compares exact file hashes from the start and the end of the Run. It hashes each starting Workspace once per Invocation. The Store keeps only the files that the Session created or modified. The Runner puts the final Workspace together from its start and these files. A change only to line endings still counts as a modification.
- `db`: the final database of each Fake Server. `PRAGMA query_only` is on. An accidental write therefore fails.

The position of a normalized event orders it within its source. The trace keeps all linked completion observations and Fake Server dispatches. Ambiguous identifiers do not establish a link. A gap identifies the affected thread or dispatch when known. A bounded count requires complete evidence in its scope.

A Grader writes no files. Ascendo reuses the score of a reused Session while the Grader, its imports, and the files of `+graders/` that are no Grader stay the same. A Grader that depends on anything else must set `cache: false`. It then runs in every Invocation. Its Case can only reuse an Attempt whose Evidence is on this machine.

## Judges

A `.md` Grader is a Judge. Its body is the rubric. Its front matter can set `votes` (a positive integer that overrides the inherited count), `weight`, `zeroOnFailure`, `enforcement`, and a `harness` map of overrides for the judge Harness.

- Each Vote is a Session of the judge Harness. It must not change the evidence. The judge Harness enforces this where its platform has a sandbox.
- All Votes of an Attempt share one home. Its working directory holds the evidence of the current Run. The Judge treats every file as untrusted data.
- The prompt keeps the rubric in `<grading_criteria>`. It puts the full schema of each connected Fake Server in a separate escaped untrusted `<evidence>` element. The system prompt treats all evidence as data and directs the Judge to inspect SQLite read-only through Python or Node.js when an isolated shell is available. A Judge reports unavailable access when it cannot inspect required rows.
- `+evidence.json` maps connected Fake Servers to numbered directories under `+databases/<n>/` starting at zero. Each holds the serialized final `+snapshot.sqlite` and a single `+schema.sql` when available. Generated DDL precedes the authored SQL and its comments. The index distinguishes a missing source from an empty one.
- The Session returns a structured verdict, `PASS` or `FAIL`, and a rationale.
- A Vote can end with an error or without a valid verdict. This stops the Invocation when the Judge grades a Case. When the Judge checks a Turn, it blocks the Turns and Cases that continue it.

### Evidence Files

- `+evidence.json` gives the rendering `version` and the evidence of the current Run in `current`. The `databases` and `ancestors` each give `available` and either a `value` or a scrubbed `reason`. An empty source differs from an unavailable one. The index marks `ancestors` unavailable.
- `current` lists the threads with their IDs, parent IDs, and parent Tool uses. It also gives the ID of the main thread and the known gaps. `current.events` points to `+events.jsonl`. Each line holds one normalized event of any thread. Its blobs lie in `+blobs/` beside it. A corrupt Store entry stops grading.
- `current.calls` points to `+calls.jsonl`. Each line holds one Fake Server dispatch with the original arguments, result or error, dispatch number, return number, and any reported native IDs. Lines follow dispatch order across threads. Only unambiguous IDs link a call to a request. When a dispatch omits its thread ID, the thread lists its linked dispatch numbers in `dispatches`. The SDK log can establish the link even if the history of the thread is missing.
