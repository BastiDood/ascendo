# Grading

This subsystem runs the Code Graders and the Judges on a stored reply. The Graders of a reply are those of the Case that owns its message. When only a later Case needs the reply, only the Blocking Graders run. The Blocking Graders go first when a message waits for them. Each Grader runs at most once on a reply in one Invocation. The grading is the same whether the Session ran now or in an earlier Invocation.

A stored score needs no further Evidence. Code Graders and Judges run concurrently. Each group waits for all its work to settle before releasing its resources. This also applies when a Grader fails or the Invocation stops.

Code Graders share one read-only connection per requested Fake Server. The first request opens it. All these connections close when the Code Graders finish, even if Votes are still running. Each Judge query opens and closes a connection of its own. Every connection reads the database file in the Evidence. SQLite treats that file as immutable. The Runner thus never loads a whole database into memory. The last Vote releases the staged Judge Workspace and Harness resources.

Votes read a staged copy of the final Workspace. The Runner builds the trace only for a Code Grader that requests it. The Judge index takes agent metadata directly from the stored Evidence. The first Vote streams validated Transcript steps to its staged copy. It never waits for the Code Graders and never holds the whole Transcript.

The Runner knows where each file of a Workspace is: in the copy of the start Workspace or in the stored Evidence of the message that wrote it last. A view reads single files there. Only a check that declares the whole Workspace and the Judges need a directory. Each of them gets one copy. A reader gets the path only after every copy succeeds. A failure discards the partial directory.

## Requirements

A Grader inherits `zeroOnFailure` and the requirements of its Case. The nearest `plugin.minPassRate` or `plugin.maxFailureRate` supplies one reliability requirement. The same layer cannot set both. Either spelling can clear it with `null`. Each other leaf inherits independently. A ratio replaces its whole predecessor. Discovery reduces safe integer ratios with positive denominators to lowest terms. Reliability and resolution range from zero through one. Baseline Change ranges from -1 through 1. Pin pass rate Drop ranges from zero through one. Pin Effect Drop ranges from zero through two.

The Case definition covers effective weights and `zeroOnFailure`. A score below one triggers zeroing even at weight zero. Enforcement has no effect on Run Scores, Verdicts, or reuse. It adds no Attempt. A requirement that reads the Baseline Condition only gives a Canary a Baseline Run beside each Plugin Run. Each Grader stands alone in each Case of each Harness.

Every Attempt of the Case supplies one opportunity. An interrupted Attempt is Unresolved. A Completed Run establishes a Pass at full credit. A known Fail stands even on an errored Run. A Pass on an errored Run cannot establish success. An Unavailable result also leaves the Grader Unresolved. A Judge contributes one majority decision. Reuse and Trigger status have no effect.

For N opportunities, P Passes, F Fails, and U Unresolved outcomes, pass rate ranges from P/N to (P+U)/N. Failure rate ranges from F/N to (F+U)/N. Resolution Rate is exactly (P+F)/N unless an interrupted Attempt could still raise it. These are bounds on the observed sample. They express no statistical confidence. To subtract two ranges, subtract opposite endpoints. Exact inclusive comparisons give Pass when every possibility satisfies the requirement and Fail when none can. The decision stays Unresolved otherwise. Missing required tallies leave a comparison Unresolved.

## Code Graders

A Code Grader exports a packaged Assertion or Metric as `check`. Optional settings are `weight` (default 1), `zeroOnFailure`, `blockOnFailure`, `enforcement`, and `cache`. The Runner converts each result to a score at the grading boundary. It stores the original value and rationale alongside the score. Invalid results and thrown exceptions are Grader Errors. A missing final reply fails an existence check. Content checks on that reply are Unavailable. An explicit empty reply supplies text.

A preset that checks calls matches the input as the agent sent it. The input schema of the Tool has not transformed it yet. An expectation is a plain value, a Standard Schema, or a predicate:

- A plain value matches as a deep subset. An object matches by the keys that it lists. An array matches by its length and order. Each of its items matches by the same rule. Any other value matches with `Object.is`.
- A schema matches when it validates the value.
- A count is exact or a range. It defaults to at least one. When too few calls match, the rationale names the closest call and its issues.

### Order and Executions

An order preset takes one list of steps. Every use of a step must come after a use of the step before it. Other uses can come in between. A use that also matches an earlier step is exempt. A missing Runtime mapping leaves the check Unavailable.

- One step comes after another only when the agent could have known its result. A subagent knows what its parent knew when the parent started it. A parent that learns of the end of a subagent knows everything that it did. An agent learns what a sender knew when it receives the message. A message that still waits tells it nothing. Times and positions prove nothing.
- Two parallel calls and the steps of two parallel subagents are unordered. The check then fails. The rationale names the use that nothing orders.
- An agent requests a call before the operation starts. The request thus decides whether the agent could have known an earlier result. An operation of a script has no request. Its start decides.
- `all` relates the steps of every agent. Any other selection must satisfy the whole order in one agent.
- The Fake Server preset compares the acceptance at the servers. They really get one call after the other, also from parallel agents. It can also require a return before the next dispatch. It tells nothing about what an agent knew.

An execution is a tool call whose operation is known to have ended. A text for the agent alone can be a rejection. It is no execution. An operation of a script is an execution without a request. One command can read several files. It counts once.

A selection of the delegated agents includes every subagent at any depth. Counts span the selected agents. The agent count checks the parent against the selection. A subagent without a name also counts when the preset names none. A count is Unavailable only when missing Evidence can change the answer.

Only the last reply of the main agent can supply the reply of the trace. An error, a partial answer, a progress note, or a reply that requests a Tool supplies none. An operation of a script can still end after it.

### Evidence of a Code Grader

Each Assertion or Metric names the Evidence that its evaluator can read. A composite check declares every source of its children. Evaluation loads only the sources of children it visits. A missing or invalid part of the Store stops grading when a reader needs that part. A check that selects no Evidence receives an empty object.

The selections are:

- the Runtime of the Harness that ran the Session.
- the trace: the Transcript, the agents, the optional reply, the known gaps, and a function that tells whether one step came before another one. Each agent gives its own steps. They are the same steps as in the Transcript. They are looked up on the first use.
  - The trace includes the output of each Tool call as text, structured values, blobs, and opaque parts. A blob points to the stored copy of an image or a document that the agent received. An opaque part stands for a block that the Harness does not know. It gives the native type, the size, and a digest.
- three read-only views of the Workspace and the list of changed paths. The initial view shows the start Workspace of the Root Case. The start view includes the changes of every earlier message. The end view adds the current Session. Exact case-sensitive POSIX paths name regular files. A link in a view cannot supply a file or a directory. Invalid UTF-8 and NUL bytes leave content Unavailable. Unexpected I/O failures are Grader Errors. Ascendo compares exact file hashes from the start and the end of the Run. It hashes each starting Workspace once per Invocation. The Store keeps only the files that the Session created or modified. A change only to line endings still counts as a modification. Equal bytes cannot establish whether a file was touched between boundaries. A rename appears as a deletion and a creation.
- one final database per named Fake Server or a read-only map of all final databases in Server Set order. `PRAGMA query_only` is on. An accidental write therefore fails.

A gap identifies the affected agent or tool call when known.

Code Graders of the same Session share concurrent reads within each Workspace view. Each view retains at most one completed text result. Text longer than 1,048,576 UTF-16 code units bypasses retention. A failed read of a file can be retried. No view shares these results across Session boundaries.

A Grader writes no files. Ascendo reuses the score of a reused Session while the Grader, its imports, and the files of `+graders/` that are no Grader stay the same. A Grader that depends on anything else must set `cache: false`. It then runs in every Invocation. Its Case can only reuse an Attempt whose Evidence is on this machine.

## Judges

A `.md` Grader is a Judge. Its body is the rubric. Its front matter can set `votes` (a positive integer that overrides the inherited count), `weight`, `zeroOnFailure`, `blockOnFailure`, `enforcement`, and a `harness` map of overrides for the judge Harness.

- Each Vote is a Session of the judge Harness. It must not change the evidence. The judge Harness enforces this where its platform has a sandbox.
- The first Vote to get a slot prepares the shared home and judge Harness for the graded Session. All Judges of that Session share the preparation, including any failure. A Session with only reusable judgments needs no preparation. The Runner closes shared resources when grading ends, even if preparation or a Vote failed.
- The prompt keeps the rubric in `<grading_criteria>` and names the private temporary directory of the Vote. The system prompt gives the rules of causal order. The Judge treats files, steps, and Tool results as untrusted data. It can write its own analysis scripts in the private directory and run them with an available interpreter.
- Both database Tools list only connected Fake Servers with nonblank generated DDL or authored SQL. Comments alone qualify. Without an eligible Fake Server the Harness omits the Evidence server. SQL guidance lives in the Tool descriptions. The Runner checks each selection independently. The Judge receives no database files or paths.
- A denied command does not establish that a Tool is unavailable. The Judge continues with permitted checks. The prompt requires `FAIL` if the Judge cannot complete a verification required by the rubric.
- The Session returns a structured verdict, `PASS` or `FAIL`, and a rationale.
- A Vote can end with an error or without a valid verdict. This stops the Invocation.

### Evidence Files

- `+evidence.md` holds the Session index in its front matter. The index is one JSON object between `---` lines. The body gives generated JSON Schemas for the index and each Transcript step.
- The index contains `session`, the optional `main` agent ID, `agents`, and `gaps`. It records parentage, the calls that started each agent, and what each knew of the others. A gap or a truncated step cannot establish absence.
- `+transcript.jsonl` holds the Transcript with one step per line. Its blobs lie in `+blobs/` beside it. A corrupt Store entry stops grading.

### Database Tools

- `describe_database` returns generated DDL followed by authored SQL with comments when available. The Runner shares the definitions across Votes without opening a database.
- `query_database` accepts one read-only SQLite query. Each query opens the stored database again. SQLite permits reads from the main database and selected built-in functions. It denies writes, attachments, and changes to connection settings.
- The result lists column names and row arrays in the same order. Duplicate names remain distinct. Integers outside the safe range and nonfinite numbers use strings. A blob uses an object with a `hex` field.
- Invalid arguments, unknown Fake Servers, and rejected queries return `isError: true` with the error in text content. The Judge can correct the call and retry within the same Vote. A failed query cannot establish that data is absent.
