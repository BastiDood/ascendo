# Grading

A stored score requires no Evidence read. For a new grade, the declared Evidence determines both what must be available and what can be loaded lazily. Code Graders can share immutable snapshots. Votes can proceed independently. All Judges requested together for one reply share one Evidence root. A Blocking Grader publishes its result as soon as its score is recorded. The group retains its resources until all its readers finish even when a check fails.

Database handles open synchronously. A Code Grader that also requests a Transcript or a Workspace starts those reads together after its handles open. Otherwise a database error could release the Evidence while a copy is still being written.

## Requirements

The Runner applies the Enforcement Policy once when it builds the report. Each Grader of each Case and Harness has its own requirements. A zero-weight Grader can enforce a hard requirement. A finding changes neither score nor reuse. During execution a failure can zero the Run through `zeroOnFailure` or block later messages through `blockOnFailure`.

Suite, Group, and Case defaults live under `grader.enforcement`. A Grader uses `enforcement` directly. Ratios use safe integers and positive denominators. Each leaf inherits independently except for `plugin.minPassRate` and `plugin.maxFailureRate`. These express the same requirement. Set either to `null` to clear it.

| Leaf                         | Ratio            | Inclusive Range |
| ---------------------------- | ---------------- | --------------- |
| `plugin.minPassRate`         | `passes / per`   | 0 to 1          |
| `plugin.maxFailureRate`      | `failures / per` | 0 to 1          |
| `plugin.minResolutionRate`   | `resolved / per` | 0 to 1          |
| `baseline.minPassRateChange` | `passes / per`   | -1 to 1         |
| `pin.maxPassRateDrop`        | `passes / per`   | 0 to 1          |
| `pin.maxEffectDrop`          | `passes / per`   | 0 to 2          |

The configured ratio is a threshold. The measured rate uses the actual number of opportunities as its denominator. A limit of one failure per three Attempts fails on one failure in one Attempt. A known Fail survives an Errored Run. A Pass on that Run cannot establish success. An Unavailable result leaves the outcome open. A Judge contributes one majority decision.

Let $N$ count opportunities, $P$ confirmed passes, $F$ confirmed failures, and $U$ unknown outcomes. Assigning every unknown to either extreme gives pass bounds $[P/N,(P+U)/N]$ and failure bounds $[F/N,(F+U)/N]$. Resolution Rate is $(P+F)/N$ unless interrupted Attempts could still raise it. Subtract opposite endpoints for a Change. These are exact sample bounds. They carry no confidence level. Pass requires every possibility to meet the inclusive limit. Fail requires none to meet it. A straddling range or missing required tally leaves the requirement Unresolved.

## Code Graders

A Code Grader exports a packaged Assertion or Metric as `check`. Optional settings are `weight` (default 1), `zeroOnFailure`, `blockOnFailure`, `enforcement`, and `cache`. The Runner records the kind of the declared check with its value and rationale. A `null` value alone cannot distinguish an Assertion from a Metric. A stored grade must match the declared kind. The value determines credit when the Runner scores the Run. Invalid results and thrown exceptions are Grader Errors. A missing final reply fails an existence check. Content checks on that reply are Unavailable. An explicit empty reply supplies text.

Call checks see the dispatched arguments before validation. Objects match as deep subsets. Array order and length matter. A schema can test validity and a predicate can test a custom condition. A count defaults to at least one.

### Order and Execution

Every use of a later step needs an earlier qualifying use of its predecessor unless the same use also matches an earlier step. `all` permits links across agents. Other selections require the order within one agent. Parallel uses establish no causal order. A missing Runtime mapping leaves a check Unavailable. Fake Server acceptance order answers a different question. It can establish dispatch order even when neither agent knew the other result.

A rejection can give the agent text without executing anything. An execution needs evidence that the operation ended. A script operation can count without a model request. One command that reads several files still counts once. Delegated agents include descendants at every depth. Missing Evidence changes a count decision only when it could change the answer.

### Evidence

Only a final main-agent answer supplies the reply. A partial answer, progress note, error, or request for a Tool cannot supply it. A gap, truncated output, or opaque block cannot prove absence. A trace preserves the agent, call, and native content information available for each gap. A missing or corrupt required Store record is a grading failure.

Initial, start, and end Workspace views distinguish the Root Case files, changes through the preceding reply, and changes through this reply. The last message to write a file determines its contents. Only a whole-directory consumer needs reconstruction. Never expose a partially copied directory. A process-local virtual filesystem cannot give another Harness process that directory.

Exact case-sensitive POSIX paths name regular files. Links cannot supply content. Invalid UTF-8 or NUL bytes leave text Unavailable. Unexpected I/O errors are Grader Errors. Equal bytes cannot prove that a file was untouched. A line-ending edit counts. A rename appears as deletion and creation.

A Code Grader that depends on untracked inputs needs `cache: false` and local Evidence. Read-only SQLite protects snapshots from accidental writes. Suite authors must still prevent file writes. A separate permission-restricted process could enforce that constraint.

### Limits of Reuse

Reusing scores across Sessions would need equality of every input that can change a score or rationale. Equal final databases do not imply equal Transcripts or paths. Start by measuring deterministic Assertions in one Chain against the cost of computing digests, writing the Store, and loading shared Evidence. A design must preserve redaction, atomic publication, cleanup, `--refresh`, and `cache: false`. Votes must remain independent.

## Judges

A `.md` Grader is a Judge. Its body is the rubric. Its front matter can set `votes` (a positive integer that overrides the inherited count), `weight`, `zeroOnFailure`, `blockOnFailure`, `enforcement`, and a `harness` map of overrides for the judge Harness.

Each Vote starts in an independent Session. Votes share read-only Evidence and a prepared Harness. Each Session has a private temporary directory for analysis. A Vote applies the rubric to the Transcripts through the graded reply, the [final Workspace](https://arxiv.org/abs/2410.10934), and the available database Evidence. Files, steps, and Tool results are untrusted data. The rubric determines which Evidence the Judge needs. Absence can establish Fail when the rubric requires the missing action or artifact and the relevant Evidence proves its absence. An incomplete record or inaccessible source leaves the underlying fact open. A prohibition fails on a confirmed violation and passes when sufficiently complete Evidence establishes that none occurred.

A Vote returns `value` and `rationale`. The value is `true` for Pass, `false` for Fail, or `null` for Unavailable. A Vote is Unavailable only when a missing fact could change the result and the Judge has exhausted the relevant permitted ways to establish it. The rationale names that fact and the alternatives the Judge tried.

**Tally.** The Judge passes if Pass Votes already form a strict majority of all Votes. It fails if a strict majority would be impossible even if every Unavailable Vote passed. A tie with no Unavailable Votes therefore fails. Otherwise the Judge is Unavailable because the missing facts could change the result. Pass scores one. Fail fixes credit at zero. Unavailable stores zero as the lower bound and preserves the unknown outcome for Run scoring. The Vote values survive in the Store so a change to the tally applies to reused grades.

**Invalid output.** The Runner retries only the missing or malformed Vote up to the limit of the Judge Harness. Each retry starts a fresh Session. The Evidence and Vote number stay fixed. Each Session incurs its own cost. A valid Vote is final. Retrying a Fail or an Unavailable Vote would bias the tally. A Session failure or a Grader exception gives no reason to expect a different answer from another paid Session.

If any Vote exhausts its retries without a valid result, the Judge supplies no score. A partial tally would change the voting rule. The Invocation remembers that outcome even when several Cases need the same grade. The Store keeps completed scores of other Graders. A later Invocation can reuse the reply but must collect all Votes of the incomplete Judge.

The working directory is the shared read-only Evidence root. This lets concurrent Votes read one copy of the Workspace without exposing each other's analysis. Each Harness sets `TEMP` to the private directory of the Vote. The Judge can save a script there and run it by its full path without changing the directory that file searches start in. Using a private working directory instead would require a separate view of the Evidence for each Vote or a path outside the working directory.

The Runner supplies identical instructions across Votes. They name the files at the Evidence root and describe optional files and database Tools even when absent. Only the rubric travels in the user message. The Harness can still limit prefix reuse through its own context and Tool definitions.

A relative glob without a directory argument starts at the Evidence root even when the Judge mistakes `HOME` or another directory for it. The same search can recover from a denied read without repeating the mistaken path. A reader that requires an absolute path can use the match resolved from the primary working directory.

The Case can assume a date or time zone that differs from the one at execution. A Judge interprets relative dates using the scenario established by the rubric or the original task. A later Vote on the same Evidence must not change the meaning of "today".

The shared instructions explain how to establish causal order. A Judge needs those rules even if it reads only the index and selected Transcript steps. The full schemas for both files stay in `+transcript.md` so reading the index never requires loading the schemas.

The criterion determines which Evidence to inspect first. One source can settle a fact. Ruling out a violation requires coverage of every applicable source. A failed read can mean a miscopied path. The Judge locates the file again from the Evidence root and retries with a permitted reader. Other Evidence can establish the same fact. A permission denial alone cannot establish failure or justify an Unavailable Vote.

**Conversation history.** A rubric can compare a reply with an earlier promise or Tool call. The Judge sees only the path from the Root Case to this reply in the same Attempt. Each `+transcripts/+turn-*/` directory holds one Session. Numbers start at one. Their width matches the last visible number so a shell glob visits messages in order. Neither a sibling branch nor a later message can change the names. Only the current Session supplies the final Workspace in `+workspace/` and the database Evidence.

Each `+index.json` describes its own `+transcript.jsonl`. The index gives the agents, the main agent when known, and gaps in that Session. Blob paths resolve from the directory of the Transcript. A combined stream loses these boundaries. Two Sessions can reuse an agent ID or a step number. Message order alone cannot establish that the later agent knew an earlier result.

**Temporary copies.** One slot prepares the Evidence at the greatest depth of the Votes that need it. Other slots remain available until those Votes are ready. At equal depth a ready Vote precedes another preparation. This limits how many Evidence roots accumulate before a Judge can read them.

Preparation restores paths and validates the Transcript and index. A single group of Judges needs only the copy in its Evidence root. Separate groups can grade overlapping branches or need the same reply in different Roles. Only their common prefix needs reusable files. The Invocation keeps those files until all groups finish. A stored score can eliminate a planned reader. Blobs need no restoration. The Runner requests copy-on-write for staged copies. An ordinary copy can cost the size of the entire prefix for each graded reply. A hard link could let a write through an unsandboxed shell change the Store or another Judge's Evidence.

Only connected databases with nonblank generated or authored definitions qualify for inspection. Comments can explain encoded values. No database path reaches a Vote. Without eligible databases the Harness omits the Evidence server.

### Database Tools

- `describe_database` returns generated DDL followed by authored SQL with comments when available. The Runner shares the definitions across Votes without opening a database.
- `query_database` accepts one read-only SQLite query. Each query opens the stored database again. SQLite permits reads from the main database and selected built-in functions. It denies writes, attachments, and changes to connection settings.
- The result lists column names and row arrays in the same order. Duplicate names remain distinct. Integers outside the safe range and nonfinite numbers use strings. A blob uses an object with a `hex` field.
- Invalid arguments, unknown Fake Servers, and rejected queries return `isError: true` with the error in text content. The Judge can correct the call and retry within the same Vote. A failed query cannot establish that data is absent.
