# Ascendo Architecture

Ascendo measures what installing a Plugin Set changes for a user who already has the servers. Both Conditions start from the same World and Workspace with the same Fake Servers. Only the Plugin Condition loads the Plugin Set. This keeps the comparison meaningful even when a Plugin supplies instructions for a Tool available in both Conditions.

The Suite author chooses the Cases and what counts as success. Ascendo spends Sessions on the questions those Cases ask. It cannot compensate for omitted behaviors by collecting more Runs of the same Cases.

The unit of comparison is the installed Plugin Set. Disabling an individual skill can leave it callable by slash command. A stored Plugin version would answer a different question. The User selects the Plugin Source and can compare each Condition with a Pin.

[Defined Terms](#defined-terms) apply throughout this hierarchy.

## Packages

The frontends supply the project paths and host environment. The Runner owns the evaluation policy. A Suite selects adapters through `+config.ts` so it needs only the SDKs it uses. Adapters exchange plain records and operations in the shared contracts. SDK objects stay inside their adapters.

| Boundary                                                                                                                                        | Responsibility                                                                                           |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| [`@ascendo/cli`](./packages/cli/ARCHITECTURE.md) and [`@ascendo/mcp`](./packages/mcp/ARCHITECTURE.md)                                           | Commands, flags, and exit codes for a shell. Tools, Tasks, and report Resources for a long-lived client. |
| [`@ascendo/core`](./packages/core/ARCHITECTURE.md)                                                                                              | Contracts for Suite authors and adapters. Logic of checks with missing Evidence.                         |
| [`@ascendo/runner`](./packages/runner/ARCHITECTURE.md)                                                                                          | Suite layout, Invocation lifetime, Store, scheduling, grading, statistical decisions, and Pins.          |
| [`@ascendo/adapter`](./packages/adapter/ARCHITECTURE.md)                                                                                        | Common interpretation of Plugin syntax and stored text.                                                  |
| [`@ascendo/adapter-claude`](./packages/adapter-claude/ARCHITECTURE.md) and [`@ascendo/adapter-codex`](./packages/adapter-codex/ARCHITECTURE.md) | What each Harness loads, isolates, observes, and can resume.                                             |
| [`@ascendo/state-drizzle`](./packages/state-drizzle/ARCHITECTURE.md)                                                                            | Typed access to the SQLite databases that the Runner owns.                                               |
| [`@ascendo/reporter`](./packages/reporter/ARCHITECTURE.md)                                                                                      | Saved report fields, their interpretation, and the outcome across Harnesses.                             |
| [`@ascendo/reporter-ansi`](./packages/reporter-ansi/ARCHITECTURE.md) and [`@ascendo/reporter-html`](./packages/reporter-html/ARCHITECTURE.md)   | Terminal and optional HTML views of the same report. Neither needs the Suite or the Store.               |
| [`@ascendo/format`](./packages/format/ARCHITECTURE.md) and [`@ascendo/ui`](./packages/ui/ARCHITECTURE.md)                                       | Number formatting and visual conventions independent of report interpretation.                           |
| [`@ascendo/web`](./packages/web/ARCHITECTURE.md)                                                                                                | Public documentation and interactive examples.                                                           |

## Data Flow

```mermaid
stateDiagram-v2
    direction TB
    state "CLI" as cli {
        args: Parse the Mode, the globs, and the base directories
    }
    state "Runner" as runner {
        discover: Discover and check the Suite
        copy: Copy the Plugin Source
        plan: Ask for the Attempts that a Role still needs
        lookup: Choose the Attempts that each Chain can reuse
        observe: Turn the records of each Session into its Observation and Transcript
        store: Store each Session
        grade: Grade each Run
        score: Score the Runs and look for a Verdict
        report: Write the report
    }
    state "Harness Adapter" as harness {
        scope: Derive the Plugin Scope of each Plugin
        session: Run each Session against the Fake Servers
    }
    state "Reporters" as reporters {
        render: Render the report as terminal lines and an HTML page
    }
    args --> discover
    discover --> copy
    copy --> scope
    scope --> plan
    plan --> lookup
    lookup --> session: Chains with too few reusable Attempts
    lookup --> grade: Reused Attempts
    session --> observe
    observe --> store
    store --> grade
    grade --> score
    score --> plan: No Verdict and Attempts left
    score --> report: Every Role decided or at its limit
    report --> render
```

The SDK stream can omit events that survive in a native history. The reverse can also happen. Each Harness reconciles its own formats. The Runner combines the records with the calls that the Fake Servers accepted. Graders can then read the same Evidence on a later Invocation without replaying a Session or interpreting a native log.

**What counts as success.** A Target asks for improvement. A Canary protects behavior that already works. Pooling them could hide damage to one behind gains in the other. A Verdict answers the question for a Role. A Grader requirement can still fail on a single Case. An error supplies no score and cannot justify a Pin.

**What counts as a dependency.** A Harness must account for content that it loads automatically and report what a Session could reach on demand. When attribution fails, broad invalidation costs Sessions. Narrow invalidation can silently reuse stale Evidence. A Pessimization explains the former. A Disclosure identifies reliance on the User's `dangerouslyDeclaredReads`.

## Threat Model

Ascendo protects the machine that runs a Suite from what Ascendo itself writes and shares. It cannot find everything private in a Session. Its rule is simple. **Ascendo replaces values that it knows exactly in text that it writes. It leaves Workspace files and databases intact.**

| Responsibility                 | Owner                   | What It Covers                                                                                                                                                                                                                                 |
| ------------------------------ | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Text That Ascendo Writes       | Ascendo                 | Transcripts, tool calls, errors, rationales, and the causes of warnings hold no directory of the user, no user name, no host name, and no API key or token that the Harness signs in with. Ascendo knows each of these values without a guess. |
| What a Shell Command Can Reach | The host                | A Session uses the sandbox of its Harness where one exists. The host must isolate everything else.                                                                                                                                             |
| Databases and Workspace Files  | The author of the Suite | They are stored, shared, and shown to a Judge byte for byte. The Plugin, the Fake Servers, and the start of the Case decide what reaches them.                                                                                                 |
| Anything Else That Is Private  | The author of the Suite | This includes secrets of the author, customer data, and names of other people. Ascendo does not search for them.                                                                                                                               |
| Who Sees the Cache             | The team                | `asc sync --share` sets which files the team commits.                                                                                                                                                                                          |

Exact replacement also catches a common user name such as `node`. It misses encoded secrets. Pattern matching cannot reliably distinguish public names from private data. The User must review the Evidence before sharing it. Resume Data stays local because another account can lose the reasoning in a history. Raw logs and reports can name the machine.

Offline evaluation applies to the Fake Servers. The models can incur charges. Built-in web tools can send data outside the Session and return answers that change independently of the Suite. The Harness keeps its own defaults. Suite code runs with the permissions of the host.

## Limits Across Harnesses

- Both built-in Harnesses accept `allowedDomains` for sandboxed agent shells in both Conditions. Exact hostnames are lowercased, deduplicated, and sorted for execution and reuse. The default is offline where a sandbox exists. Each Harness defines what `null` permits. Votes reject the setting.
- The Harnesses can detect different Triggers and use different Judges. Each Harness compares its own Conditions and its own Pin. A cross-Harness ranking would confound these differences.
- There is no common per-Case iteration limit. Claude Code can stop at `maxTurns`. Codex treats a whole prompt as one turn. Counting calls to Fake Servers would miss work done with built-in tools. There is no Invocation budget either.
- Ascendo does not pass through gateway, proxy, or certificate settings such as `ANTHROPIC_BASE_URL`. A host must provide its own isolation where the Harness cannot.
- A Plugin with commands fails discovery. Claude Code [treats commands as skills](https://code.claude.com/docs/en/skills). Codex converts only some and can rename them. Ascendo cannot fake Plugin language servers or exercise the UI of an MCP App.

## Defined Terms

These terms have the same meaning throughout Ascendo.

| Defined Term       | Definition                                                                                                                                                                                                                                                         |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Suite              | The Cases, Fake Servers, and settings of one directory. The author writes it. Ascendo only reads it.                                                                                                                                                               |
| Group              | A directory below `+cases/` that can hold Cases and other Groups. It can set Grader and Judge defaults for them.                                                                                                                                                   |
| Case               | One evaluation with a message, a Role, and Graders. A Case with `after` names the Case before it. Every other Case is a Root Case.                                                                                                                                 |
| Root Case          | A Case without `after`. It supplies the World, Workspace, Plugin Set, and Server Set of its Conversation. It is the unit of independence. Only Cases with the same Root Case share replies.                                                                        |
| Pending Case       | A Case that needs a new agent Session in at least one Condition for any Harness.                                                                                                                                                                                   |
| Version Mismatch   | A difference between the current Harness version and the version that ran a Session or cast a Vote.                                                                                                                                                                |
| Role               | The question that a Case asks of the Plugins. A Target is a Case that the Plugins should make pass. A Canary is a Case that passes without them. The Plugins must not break it.                                                                                    |
| Saturated Target   | A Target whose Runs all pass in both Conditions. The Plugin cannot improve it.                                                                                                                                                                                     |
| World              | The initial database rows and Tool faults of the Fake Servers.                                                                                                                                                                                                     |
| Workspace          | The files in the working directory of the agent at the start of a Session.                                                                                                                                                                                         |
| Conversation       | A Root Case with every Case that follows it. Each Case adds one message after that of the Case before it.                                                                                                                                                          |
| Blocking Grader    | A Grader with `blockOnFailure`. A score below one ends the Attempt for every Case after the graded reply.                                                                                                                                                          |
| Fake Server        | A stand-in for an MCP server that the user installed. It has its own database and can expose Tools and Resources.                                                                                                                                                  |
| Server Set         | The Fake Servers that the Sessions of a Case get. Both Conditions get the same Server Set.                                                                                                                                                                         |
| Tool               | One operation of a Fake Server including its schemas, MCP metadata, and handler.                                                                                                                                                                                   |
| Resource           | Content that a Fake Server can serve at an MCP URI. It can come from a fixture or be computed from Session state.                                                                                                                                                  |
| Grader             | One check of a finished Run. Its score is between zero and one.                                                                                                                                                                                                    |
| Code Grader        | A Grader whose check is an Assertion or a Metric.                                                                                                                                                                                                                  |
| Assertion          | A check that returns Pass, Fail, or Unavailable.                                                                                                                                                                                                                   |
| Metric             | A measurement between zero and one or an Unavailable result.                                                                                                                                                                                                       |
| Pass               | Evidence establishes that a check or requirement holds.                                                                                                                                                                                                            |
| Fail               | Evidence establishes that a check or requirement does not hold. A measured score below one fails a full-credit requirement.                                                                                                                                        |
| Unavailable        | The check ran but its Evidence could not establish a result. It receives zero credit.                                                                                                                                                                              |
| Grader Error       | Evaluation could not run correctly. It supplies no result.                                                                                                                                                                                                         |
| Completed          | A Run that sent every message and whose Sessions finished without errors.                                                                                                                                                                                          |
| Blocked            | A Run that a Blocking Grader ended before the message of its Case. A Target scores zero. A Canary has no score because nothing tested it. One in the Plugin Condition fails `asc run`.                                                                             |
| Counted            | A Completed Run or a Blocked Run of a Target. These Runs contribute to summaries.                                                                                                                                                                                  |
| Errored            | A Run whose last Session ended with an error. Its scores never count. It fails `asc run` and leaves the report without a Verdict.                                                                                                                                  |
| Resolved           | A Grader outcome or requirement decision established as Pass or Fail.                                                                                                                                                                                              |
| Unresolved         | Missing Evidence could change a Grader outcome or requirement decision.                                                                                                                                                                                            |
| Resolution Rate    | The fraction of planned Attempts with a Resolved outcome for this Grader.                                                                                                                                                                                          |
| Judge              | A Grader that a model runs against a Markdown rubric. Each of its Votes is a Session of its own.                                                                                                                                                                   |
| Vote               | One verdict of a Judge on one Run.                                                                                                                                                                                                                                 |
| Harness            | A Runtime with its settings that runs Sessions, such as Claude Code through the Claude Agent SDK or Codex through the Codex SDK. An adapter package provides each Harness.                                                                                         |
| Runtime            | The agent program of a Harness. It names the built-in tools. Claude Code has the key `claude`. Codex has the key `codex`. Several Harnesses can share one Runtime.                                                                                                 |
| Plugin             | A directory under test supplied by a Plugin Source.                                                                                                                                                                                                                |
| Plugin Source      | The marketplace directory or the single Plugin that an Invocation evaluates.                                                                                                                                                                                       |
| Plugin Set         | The Plugins that the Sessions of a Case load together in the Plugin Condition.                                                                                                                                                                                     |
| Plugin Copy        | The read-only snapshot of the Plugin Source for one Invocation. Every digest of the Plugins comes from it.                                                                                                                                                         |
| Condition          | Whether a Session loads the Plugin Set. The Baseline Condition loads no Plugin. The Plugin Condition loads the Plugin Set.                                                                                                                                         |
| Mode               | The Attempt limits of `asc run`. `lite` allows 1 to 3. `full` allows 3 through `maxRuns`.                                                                                                                                                                          |
| Session            | One execution of a Harness to answer a message or cast a Vote.                                                                                                                                                                                                     |
| Run                | The result of one Case in one Attempt.                                                                                                                                                                                                                             |
| Attempt            | One execution of a Conversation in one Condition. It sends each message at most once. Its Cases share the replies before their own messages. No two Attempts share a Session. Nothing changes a stored one except a new score.                                     |
| Scheduler          | Decides which Runs each Role still needs from the Attempts so far.                                                                                                                                                                                                 |
| Change             | The signed difference between a value and its reference. A Change from 80% to 75% is -5 percentage points.                                                                                                                                                         |
| Drop               | The nonnegative magnitude of a decrease. A Change of -5 percentage points gives a Drop of 5 percentage points. A zero or positive Change gives a Drop of zero.                                                                                                     |
| Reliability        | The chance that at least one of `k` Runs passes (`pass@k`) and the chance that all `k` pass (`pass^k`). Both use all Counted Runs of each Case in each Condition.                                                                                                  |
| Enforcement Policy | The Grader requirements that the Runner applies to the final results of each Case for each Harness. The findings inform the exit code and reporter advisories. They never request another Attempt.                                                                 |
| Verdict            | The statistical decision for one Role about the Change in mean score against a reference.                                                                                                                                                                          |
| Pin                | An immutable snapshot of the tallies and Observations of a complete `full` report of the whole Suite. Later Invocations compare both Conditions with the current Pin of each Harness.                                                                              |
| Trigger            | A skill or an agent of a Plugin that a name invoked in a Session or an on-demand file of a Plugin that a tool call named by its path.                                                                                                                              |
| Plugin Scope       | A Harness's account of one Plugin's Excerpts, Surface, connections between Excerpts, automatic execution, and Roots.                                                                                                                                               |
| Excerpt            | A whole file of a Plugin or the front matter or the body of one of its Markdown files. Only a file whose body a name invokes, such as a skill, is split. Its ID is `<plugin>:<part>:<path>` with the part `file`, `front`, or `body`.                              |
| Surface            | Every Excerpt of a Plugin that the Harness loads into every Session. Every other Excerpt enters a Session on demand through a name, an include, a mention, or a declared read.                                                                                     |
| Root               | An additional location or token through which a Session can reach a Plugin besides its Plugin Copy. Examples include a Harness installation and an environment variable.                                                                                           |
| Observation        | The on-demand Excerpts and the Whole Plugins that can reach a Session plus the Tool handlers that ran.                                                                                                                                                             |
| Whole              | The Observation of a Plugin when Ascendo cannot tell which of its parts a Session reached. It counts as a read of every file of the Plugin.                                                                                                                        |
| Pessimization      | The reason a Session observed a Plugin Whole. It includes the triggering call or output when available.                                                                                                                                                            |
| Disclosure         | A reuse that trusts `dangerouslyDeclaredReads`. Either the Session named declared programs or code of a Plugin started without a call, such as a hook. For a named program, it holds the call or the line of output that named it. Ascendo trusts the declaration. |
| Chain              | The Sessions that answered the message of one Case in one Condition under one set of inputs. Its Chain Key identifies it.                                                                                                                                          |
| Chain Key          | The digest of what changes a Session besides the on-demand Excerpts of the Plugins and private Tool implementations. It covers the Chain Key of the message before. It also names the home of the Session.                                                         |
| Store              | The Attempts that later Invocations reuse. A team can share it through Git. Some parts stay on one machine.                                                                                                                                                        |
| Evidence           | The Transcript, databases, and changed Workspace files available for grading a Session.                                                                                                                                                                            |
| Transcript         | Every step of every agent of a Session in one list. A tool call is one step from its request to its result.                                                                                                                                                        |
| Resume Data        | The native history, Workspace, and databases needed to continue an Attempt after a reply. Several Cases can continue the same one. It never leaves the machine that ran the Session.                                                                               |
| Reach              | Every on-demand Excerpt, Whole Plugin, and Tool handler that any Session of a Chain observed or that `triggers` of its Case declares. Errored and deleted Sessions count too.                                                                                      |
| Invocation         | One operation from a frontend such as `asc` or the MCP server.                                                                                                                                                                                                     |

**Selective Confirmation** means collecting extra Runs for Cases chosen by their earlier results to check a suspected failure. Pooling those Runs with the original Runs can bias the estimated gain.

## Design References

The [Claude Code evaluation model](https://code.claude.com/docs/en/plugin-evals.md) separates Trigger checks from the score. The distinction between Targets and Canaries follows the two groups of tests in [SWE-bench](https://arxiv.org/abs/2310.06770).
