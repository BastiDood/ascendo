# Ascendo Runner

A Run can use a reply from another Invocation, give it a new grade, or continue it from a later message. These choices must lead to the same evaluation rules as fresh work. The Runner separates inputs that affect replies from those that affect grades or only the interpretation of results.

## Invocation Boundaries

[Suite discovery](./src/suite/discover/ARCHITECTURE.md) establishes Case identity and effective settings. [Plugin discovery](./src/plugins/ARCHITECTURE.md) establishes the snapshot and the dependencies that each Harness can observe. [Fake Servers](./src/servers/ARCHITECTURE.md) provide the same initial state to both Conditions. A long-lived caller needs a fresh module cache for each discovery. Otherwise a digest can describe different source from the code that runs. A one-shot CLI can discover in its own process.

Each Harness runs every selected Case. A shared Invocation gives them one Suite, one Plugin Copy, common database templates, and one report ID. Session homes, Chains, spending, reports, and Pins belong to one Harness each. A report reader needs no discovery. The caller owns cancellation and holds the checkout through its last write even when discovery runs in a worker. [Concurrency](./src/lock/ARCHITECTURE.md) explains why ownership cannot pass to that worker.

[Scoring](./src/score/ARCHITECTURE.md) determines when a Role has enough evidence. The [Scheduler](./src/schedule/ARCHITECTURE.md) requests the next Runs. [Stored Attempts](./src/attempts/ARCHITECTURE.md) decides which replies can serve them together. [Conversations](./src/run/conversation/ARCHITECTURE.md) fill the gaps and grade the replies. A new Observation can invalidate earlier replies. The decision must then include the new facts before the Runs count.

[Listing](./src/list/ARCHITECTURE.md) and [cleaning](./src/clean/ARCHITECTURE.md) use the same planning and reuse rules without starting a Harness. [Sync](./src/sync/ARCHITECTURE.md) derives the project types and sharing policy. A [Pin](./src/pin/ARCHITECTURE.md) preserves a comparison independently of the Store.

## Scheduling and Stops

Only ready Sessions compete for `concurrency` slots. A Vote costs a slot just like an agent Session. Code Graders have a separate processor-limited queue so that large Transcripts cannot accumulate without bound or keep Votes waiting.

Priority favors the longest remaining dependency path. At equal depth a queued Vote precedes an agent Session on the assumption that a Vote usually frees its slot sooner. The Runner does not measure durations for scheduling. Ties within each kind keep queue order.

Before filling available slots the Runner lets immediate continuations submit ready work. Otherwise a queued Vote could take the slot before a longer path that just became ready. A continuation that still needs I/O reserves no slot. Running Sessions keep their slots.

A Harness can delay other Attempts until the first Session ends or delay other Votes until the first succeeds. This can warm a provider cache. Neither policy enters a key or a Pin.

**Progress across Harnesses.** The Scheduler counts requested Runs as soon as it asks for them. A busy Conversation can accept them later. A Blocked or interrupted Run still supplies an outcome. Replacing an Attempt after a new Observation adds work even when its earlier outcomes disappear from the report.

A stop cancels queued work without occupying slots. Active work keeps its slots through cleanup. The first reason for each Harness survives in `stopped`. An `interrupt` or `error` stops the Invocation. A `rate_limit` stops only the affected Harness and its Votes. A rejected Vote belongs to the Harness whose Runs it grades.

A Code Grader exception or a Judge Session failure stops the Invocation before queued Votes can start. The report retains other Grader Errors from the same batch that arrive during cleanup. A missing or malformed Vote can instead leave just the affected Runs unscored. Independent work continues. The Scheduler cannot deepen a Role past a missing result. Omitting it could favor replies that were easier to grade. The affected report cannot establish a Verdict or a Pin.

An Errored Run differs from a stop. Attempts already underway can finish. No further Attempt starts for that Harness. The report keeps the grades and costs but gives no Verdict. A stopped report without an Errored Run can give provisional Verdicts from the Attempts that every Case of the Role finished. Unfinished Runs are `interrupted`. A later Invocation can reuse the completed work.

## Isolation and Snapshots

A Session gets an empty home, private working directory, and separate state outside the home. A search of the home must not discover Harness internals. The temporary directory sits outside the project even after resolving links. Otherwise tools that search ancestor directories could pick up project configuration. On shared systems the directory must belong to the current user and deny writes by others.

Resume Data can name the original paths. The temporary directory therefore has a stable location per project and user. A concurrent Invocation that cannot take its lock uses a fresh directory and cannot continue histories from the stable one. A private home cannot be reassigned while a continuation might still need it.

The Chain Key covers the initial Workspace by path and content. A link counts as its target. Copying a large Workspace on a complete reuse would waste I/O. The Runner defers the shared snapshot until the first consumer needs it and checks its bytes against the original digests. A mismatch stops the Invocation. Later edits cannot change that snapshot. Sessions and Judges work on private copies where needed. Copy-on-write reduces the cost on filesystems that support it.

## Transcript

A request, an operation, and the output the agent receives can describe a single tool call. A Transcript step preserves their distinct times and outputs. A script can start operations without model requests. An unmatched Fake Server call remains unattributed. Unknown times stay absent. A model can request two operations together even when the servers accept them one after the other.

Reading order preserves each agent's sequence. Time breaks ties between threads. It cannot establish what an agent knew. A waiting message and a completed operation convey nothing until delivery. An early output cannot establish knowledge of a still-running operation.

### Causal Order

A step comes before another one only when its result could have influenced it. Parallel agents synchronize at three points.

1. **Start.** An agent knows what its parent knew when the parent started it.
2. **End.** A parent that learns of the end of an agent knows everything that this agent did. It learns so from the call that waited for the agent or from the message that ends a background call. This also holds for an agent that failed or was stopped.
3. **Message.** An agent learns what the sender knew when it sent the message. It learns so only on receipt.

Within one agent, the agent must have had the result of the first step when it requested, received, or wrote the second one. For an operation of a script, its start and its end count instead. Two parallel calls are therefore unordered. So is a call whose final result the agent never got.

These links chain across agents. A step of one subagent thus comes before every step of a second one that the parent started after it had learned of the end of the first. Any two other steps are unordered, whatever their times say. A missing link also leaves them unordered.

Neither Harness reliably pairs a delivery with its send event. For one sender and receiver, messages arrive in order. The $n$th delivery can therefore correspond only to the $n$th possible send or a later one. Attributing knowledge as of the earliest possible send can miss a causal link but cannot invent one.

## Store Identity

The Chain Key identifies the inputs that can affect every Session of a message. The Reach accounts for dependencies that only some Sessions observe. Score digests separate grades from the reply. The Pin answers a stricter question about whether two Cases measure the same behavior.

| Boundary         | What Must Agree                                                                                                                                                            | Reason                                                                                                                       |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Chain            | Evidence and Observation versions, Condition, Harness ID, Runtime, effective agent settings, Case ID, Role, prompt, and initial World and Workspace or preceding Chain Key | A changed premise can affect every later message. A Role chosen from earlier results needs fresh Runs to test it.            |
| Plugin Condition | Surface and scope digests of the Plugin Set. Opaque startup substitutes every full digest for its surface digest.                                                          | A change to what loads automatically or how reads are attributed makes the old Observations insufficient.                    |
| Both Conditions  | Ordered Server Set and advertised catalogs, schemas, Resource inputs, shared server inputs, and effective database adapter identity and settings                           | Even an unused Tool can change a choice. No connected server means no adapter dependency.                                    |
| Reach            | On-demand Excerpts, Whole Plugins, and private Tool implementations                                                                                                        | Only a handler that ran can have affected the reply. A fault or rejected input skips it. A returned Tool error still counts. |
| Code Grader      | ID, declared Evidence, scoring contract, source, imports, and shared Grader files. Trace consumers include the normalization version.                                      | The Session fixes the Evidence. `cache: false` requires evaluation again.                                                    |
| Judge            | ID, rubric, system prompt, Evidence reference, rendering and normalization versions, Judge Harness ID, Runtime, effective settings, and Vote count                         | Each Judge can reuse its own Votes independently of weights, tally rules, and enforcement.                                   |

A Tool's private inputs include its directory and transitive imports. A dependency used only by handlers counts for each affected handler. A catalog or Resource import makes even a private file part of the Chain Key. A Pin covers the full Fake Server. A selection glob changes neither Session nor score identity.

### Portable Digests

Digests use SHA-256 over relative paths, contents, and canonical structured data. Source line endings normalize to LF. Object keys and unordered inventories have stable order. Execution order matters for messages, servers, Tools, and the schema fields that the agent sees. Absolute paths and timestamps would prevent identical checkouts from sharing results.

Discovery records imports and their resolutions while it loads the Suite. Late imports, untracked file reads, installed packages, and adapter implementations under unchanged identities can escape the digests. Neither an Ascendo upgrade nor a Harness upgrade alone invalidates a Session. A Version Mismatch warns about Sessions and Votes in either direction. New normalization cannot recover steps missing from old Evidence. Use `--refresh` when those differences matter.

### Whole-Case Invalidation

Every Session records the digests of **all** potential dependencies at capture. It agrees only if every member of the current Reach had its current digest then. This test includes dependencies first observed later. An unreadable record expands the Reach to everything. A directory without a record can be leftover Evidence after a Git operation. It supplies no Session.

An edit rules out every earlier Session that disagrees even when it skipped the file. Selecting only Sessions that read the file for replacement would keep every skip and add fresh skips. The edited file would be underrepresented. A changed reply also invalidates its continuations. Earlier messages can survive. Reverting an edit can recover the original Sessions.

Deletion must preserve the observations of a live Chain. Otherwise deleting the only reader would silently validate earlier skips. `--refresh` removes all stored Attempts along the selected paths before replacement. Other Cases sharing those replies lose them too. Numbering generations within a Chain would let two machines assign the same number to different inputs. It would also preserve earlier selection bias. A simulated Case drifted by 0.24 after six edits under that rule.

### Residual Bias

Suppose each of $N$ independent Attempts reads a file with probability $p$ before seeing the edit. Let $q_{\text{skip}}$ and $q_{\text{new}}$ be the pass probabilities for skipping it and using the edited version. With probability $(1-p)^N$ every old Attempt skipped it. Reuse then estimates $q_{\text{skip}}$ instead of the mixture. Otherwise fresh Attempts estimate the mixture. The resulting bias is

$$\text{bias} = (1 - p)^N \cdot p \cdot (q_{\text{skip}} - q_{\text{new}})$$

The magnitude peaks at $p=1/(N+1)$ since the derivative of $p(1-p)^N$ is $(1-p)^{N-1}(1-(N+1)p)$. Early Verdicts can leave very few Attempts. Once the Reach includes the file, further edits cannot repeat this selection. A `triggers` declaration puts the file there from the start. Declarations alone would miss unexpected reads.

In a simulation of 40 Canaries with a 17% chance of reading a broken reference, 29% of reports still said `SUSTAINED` after the edit. Declaring the file reduced that share below 0.1%. Invalidating whole skill directories buys protection at a cost. When only 7 of 40 Canaries needed a reference, three edits cost 166 Sessions instead of 74. Warning on every skipped file also flags deliberate savings. Random audit Runs could estimate the residual risk once enough Runs are reused to measure it.

### Alternatives to Session Reuse

A static prediction of which branches a Case exercises cannot establish what reached the model. Such a map could highlight gaps in a Suite. It cannot justify reuse. Replaying model requests would require byte-stable requests and an SDK hook that can reproduce streamed responses across transports. A system prompt change alone could invalidate the entire recording.

## Publication and Recovery

The Store separates shareable results, quoted Evidence, and machine-local state. A Session becomes visible before grading so an interruption can cost only the unfinished work. A missing score needs the corresponding Evidence. Reconstructing an earlier Workspace for a Judge or a check can require Evidence all the way back to the Root Case.

| Path Below `.ascendo/`                                                 | Contract                                                                                                                                                             |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `+cache/<harness>/<chain-key>/<id>/+session.json`                      | Immutable Session with a random ID, predecessor, usage, outcome, Triggers, Observation, and dependency state                                                         |
| `+scores/<digest>.json` beside the Session                             | One Code Grader result or the Votes of one Judge. A fixed notice replaces private text.                                                                              |
| `+evidence/` beside the Session                                        | `+transcript.jsonl`, `+evidence.json`, `+blobs/`, `+databases/`, and changes in `+workspace/`. `+details.json` and `+scores/` restore quoted details and rationales. |
| `+reached/<digest>.json` and `+blocked/<digest>.json` within the Chain | Observations that survive deletion and records for messages without a reply                                                                                          |
| `+local/+evidence/<harness>/<chain-key>/<id>/`                         | Evidence with `.git`, `.gitignore`, or `.gitattributes` anywhere. Git could silently omit parts of it.                                                               |
| `+local/+resume/<harness>/<id>/`                                       | `+resume.json`, `+history.jsonl`, `+workspace/`, and `+databases/` for continuations                                                                                 |
| `+local/+logs/<harness>/<chain-key>/<id>/`                             | SDK streams and native histories for diagnosis. Grading never needs these logs.                                                                                      |
| `+local/+reports/<harness>/<startedAt>-<mode>-<id>.json`               | One local report per Invocation and Harness                                                                                                                          |
| `+local/+html/+harnesses/<harness>/` and `+local/+html/+assets/`       | Optional pages and their shared assets                                                                                                                               |

Fixed names use `+` except for Git metadata. The Suite stays outside `.ascendo/` and Ascendo never writes to it. Git already compresses and deduplicates the shared files. Immutable histories and databases can use hard links locally so removing logs leaves Resume Data intact.

**Publication order.** Stage on the same volume in `+local/+staging/<harness>/`. Publish private parts before the Session record and quoted scores before their shared counterparts. One rename to an absent path then proves completeness to a reader. Scores accumulate beside a Session. Two machines can add different Votes under the same digest. Either side of that Git conflict is valid.

**Deletion order.** Record the Reach before moving a Session back to staging for deletion. A crash can leave extra observations or invisible private files. It cannot expose a partial Session or lose the only record of a read. Windows can temporarily refuse a move while a scanner holds a file open. Retry only while the destination is absent.

**Portable text.** Replace paths before JSON escaping and before native normalization needs to recognize Workspace paths. Replace user and host names only in payloads so protocol keys survive. Escape literal `{{ascendo:` as `{{ascendo::` in the same pass. Readers can restore their own names and paths. Expired Session locations stay placeholders. `{{ascendo:credential}}` is irreversible even in Resume Data. A Tool still receives its original arguments.
