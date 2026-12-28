# Ascendo Architecture

Ascendo evaluates Claude Code and Codex plugins. It replaces each MCP server of the Plugins under test with an offline Fake Server that keeps its state in a SQLite database. It runs each Case through a Harness, normalizes what the Session did into a trace, and grades that trace.

This document gives the overview of the system and its data flow. Each package and some subsystems have an `ARCHITECTURE.md` of their own (see [Packages](#packages)). These documents form a hierarchy. Each one assumes that its reader knows the documents of the directories above it. It does not repeat them. Keep every document current. Change it when a decision changes. Remove text that is no longer true.

The words **must**, **must not**, **shall**, **should**, and **may** express requirement strength.

## Defined Terms

A capitalized term in this document has the exact meaning assigned in this section. Every `ARCHITECTURE.md` of the repository uses these terms with the same meaning. Each definition states the role of the concept, not its representation in code.

| Defined Term     | Definition                                                                                                                                                                                                                                                         |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Suite            | The Cases, Fake Servers, and settings of one directory. The author writes it. Ascendo only reads it.                                                                                                                                                               |
| Group            | A directory below `+cases/` that can hold Cases and other Groups. It can set Grader and Judge defaults for them.                                                                                                                                                   |
| Case             | One evaluation: a message, a Role, and Graders. A Case with `after` names the Case before it. Every other Case is a Root Case.                                                                                                                                     |
| Root Case        | A Case without `after`. It supplies the World, Workspace, Plugin Set, and Server Set of its Conversation. It is the unit of independence: only Cases with the same Root Case share replies.                                                                        |
| Pending Case     | A Case that needs a new agent Session in at least one Condition for any Harness.                                                                                                                                                                                   |
| Version Mismatch | A difference between the current Harness version and the version that ran a Session or cast a Vote.                                                                                                                                                                |
| Role             | The question that a Case asks of the Plugins. A Target is a Case that the Plugins should make pass. A Canary is a Case that passes without them. The Plugins must not break it.                                                                                    |
| Saturated Target | A Target whose Runs all pass in both Conditions. The Plugin cannot improve it.                                                                                                                                                                                     |
| World            | The start state of the Fake Server databases: rows and faults.                                                                                                                                                                                                     |
| Workspace        | The files in the working directory of the agent at the start of a Session.                                                                                                                                                                                         |
| Conversation     | A Root Case with every Case that follows it. Each Case adds one message after that of the Case before it.                                                                                                                                                          |
| Blocking Grader  | A Grader with `blockOnFailure`. A score below one ends the Attempt for every Case after the graded reply.                                                                                                                                                          |
| Fake Server      | A stand-in for an MCP server that the user installed. It has its own database and can expose Tools and Resources.                                                                                                                                                  |
| Server Set       | The Fake Servers that the Sessions of a Case get. Both Conditions get the same Server Set.                                                                                                                                                                         |
| Tool             | One tool of a Fake Server: its schemas, its MCP metadata, and its handler.                                                                                                                                                                                         |
| Resource         | Content that a Fake Server can serve at an MCP URI. It can come from a fixture or be computed from Session state.                                                                                                                                                  |
| Grader           | One check of a finished Run. Its score is between zero and one.                                                                                                                                                                                                    |
| Code Grader      | A Grader whose check is an Assertion or a Metric.                                                                                                                                                                                                                  |
| Assertion        | A check that returns Pass, Fail, or Unavailable.                                                                                                                                                                                                                   |
| Metric           | A measurement between zero and one or an Unavailable result.                                                                                                                                                                                                       |
| Pass             | Evidence establishes that a check or requirement holds.                                                                                                                                                                                                            |
| Fail             | Evidence establishes that a check or requirement does not hold. A measured score below one fails a full-credit requirement.                                                                                                                                        |
| Unavailable      | The check ran but its Evidence could not establish a result. It receives zero credit.                                                                                                                                                                              |
| Grader Error     | Evaluation could not run correctly. It supplies no result.                                                                                                                                                                                                         |
| Completed        | A Run that sent every message and whose Sessions finished without errors.                                                                                                                                                                                          |
| Blocked          | A Run that a Blocking Grader ended before the message of its Case. A Target scores zero. A Canary has no score because nothing tested it. One in the Plugin Condition fails `asc run`.                                                                             |
| Counted          | A Run that the summaries read: a Completed one or a Blocked one of a Target.                                                                                                                                                                                       |
| Errored          | A Run whose last Session ended with an error. It is never a result. It fails `asc run` and leaves the report without a Verdict.                                                                                                                                    |
| Resolved         | A Grader outcome or requirement decision established as Pass or Fail.                                                                                                                                                                                              |
| Unresolved       | Missing Evidence could change a Grader outcome or requirement decision.                                                                                                                                                                                            |
| Resolution Rate  | The fraction of planned Attempts with a Resolved outcome for this Grader.                                                                                                                                                                                          |
| Judge            | A Grader that a model runs against a Markdown rubric. Each of its Votes is a Session of its own.                                                                                                                                                                   |
| Vote             | One verdict of a Judge on one Run.                                                                                                                                                                                                                                 |
| Harness          | A Runtime with its settings that runs Sessions, such as Claude Code through the Claude Agent SDK or Codex through the Codex SDK. An adapter package provides each Harness.                                                                                         |
| Runtime          | The agent program of a Harness. It names the built-in tools. Claude Code has the key `claude`. Codex has the key `codex`. Several Harnesses can share one Runtime.                                                                                                 |
| Plugin           | A plugin under test: a directory that a Plugin Source provides.                                                                                                                                                                                                    |
| Plugin Source    | The marketplace directory or the single Plugin that an invocation evaluates.                                                                                                                                                                                       |
| Plugin Set       | The Plugins that the Sessions of a Case load together in the Plugin Condition.                                                                                                                                                                                     |
| Plugin Copy      | The read-only snapshot of the Plugin Source that every Session of an invocation loads. Every digest of the Plugins comes from it.                                                                                                                                  |
| Condition        | Whether a Session loads the Plugin Set. The Baseline Condition loads no Plugin. The Plugin Condition loads the Plugin Set.                                                                                                                                         |
| Mode             | What `asc run` allows: `lite` stops at 3 Attempts, and `full` stops at `maxRuns`.                                                                                                                                                                                  |
| Session          | One run of a Harness: the answer of an agent to one message or a Judge Vote.                                                                                                                                                                                       |
| Run              | The result of one Case in one Attempt.                                                                                                                                                                                                                             |
| Attempt          | One execution of a Conversation in one Condition. It sends each message at most once. Its Cases share the replies before their own messages. No two Attempts share a Session. Nothing changes a stored one except a new score.                                     |
| Scheduler        | Decides when each Session and Grader runs. It gives each Role without a Verdict one more Attempt of all its Cases at a time. It sends a message only after every Blocking Grader of the reply before it passed.                                                    |
| Change           | The signed difference between a value and its reference. A Change from 80% to 75% is -5 percentage points.                                                                                                                                                         |
| Drop             | The nonnegative magnitude of a decrease. A Change of -5 percentage points gives a Drop of 5 percentage points. A zero or positive Change gives a Drop of zero.                                                                                                     |
| Verdict          | The statistical answer for one Role: whether the Plugin Condition improved, sustained, or regressed its score against a reference.                                                                                                                                 |
| Pin              | An immutable snapshot of the tallies and Observations of a complete `full` report of the whole Suite. Later Invocations compare both Conditions with the current Pin of each Harness.                                                                              |
| Trigger          | A skill or an agent of a Plugin that a name invoked in a Session or an on-demand file of a Plugin that a tool call named by its path.                                                                                                                              |
| Plugin Scope     | How the Sessions of one Harness consume one Plugin: its Excerpts, its Surface, the edges between its Excerpts, the code that it can start on its own, and its Roots. Each Harness derives it from the files of the Plugin.                                         |
| Excerpt          | A whole file of a Plugin or the front matter or the body of one of its Markdown files. Only a file whose body a name invokes, such as a skill, is split. Its ID is `<plugin>:<part>:<path>` with the part `file`, `front`, or `body`.                              |
| Surface          | Every Excerpt of a Plugin that the Harness loads into every Session. Every other Excerpt enters a Session only on demand: through a name, an include, a mention, or a declared read.                                                                               |
| Root             | A place besides the Plugin Copy where a Session reaches the root of a Plugin, such as the install of a Harness or a variable of its environment.                                                                                                                   |
| Observation      | The on-demand Excerpts and the Whole Plugins that can reach a Session plus the Tool handlers that ran.                                                                                                                                                             |
| Whole            | The Observation of a Plugin when Ascendo cannot tell which of its parts a Session reached. It counts as a read of every file of the Plugin.                                                                                                                        |
| Pessimization    | The reason that a Session observed a Plugin Whole, with the call or the line of output that caused it.                                                                                                                                                             |
| Disclosure       | A reuse that trusts `dangerouslyDeclaredReads`. Either the Session named declared programs or code of a Plugin started without a call, such as a hook. For a named program, it holds the call or the line of output that named it. Ascendo trusts the declaration. |
| Chain            | The Sessions that answered the message of one Case in one Condition under one set of inputs. Its Chain Key identifies it.                                                                                                                                          |
| Chain Key        | The digest of what changes a Session besides the on-demand Excerpts of the Plugins and private Tool implementations. It covers the Chain Key of the message before. It also names the home of the Session.                                                         |
| Store            | The Attempts that later Invocations reuse. A team can share it through Git. Some parts stay on one machine.                                                                                                                                                        |
| Evidence         | What the Graders read of a Session: the Transcript, the databases, and the Workspace files that the Session changed.                                                                                                                                               |
| Transcript       | Every step of every agent of a Session in one list. A tool call is one step from its request to its result.                                                                                                                                                        |
| Resume Data      | What a Harness needs to send the next message of an Attempt: the unchanged history with the Workspace and the databases after the last message. Several Cases can continue the same one. It never leaves the machine that ran the Session.                         |
| Reach            | Every on-demand Excerpt, Whole Plugin, and Tool handler that any Session of a Chain observed or that `triggers` of its Case declares. Errored and deleted Sessions count too.                                                                                      |
| Invocation       | One command of `asc` from its start to its report.                                                                                                                                                                                                                 |

**Selective Confirmation** means collecting extra Runs for Cases chosen by their earlier results to check a suspected failure. Pooling those Runs with the original Runs can bias the estimated gain. The Scheduler gives every Case of a Role the same number of Attempts and does not perform Selective Confirmation.

## Session Evidence

The SDK log records the stream that a Harness receives. A native history holds the conversation that the Harness persisted for one thread. Both can contain evidence absent from the other. Each Harness reads its own formats once when the Session ends. The Runner joins them with the calls accepted by the Fake Servers into the Transcript and stores it. The native formats remain in the raw logs and in the Resume Data.

Each Code Grader selects the Evidence it needs. The Runner loads it when evaluation reaches the corresponding check. All readers share the stored Transcript. A Judge reads:

- the Transcript
- the final Workspace
- read-only Tool results from the final SQLite snapshots and schema definitions of connected Fake Servers
- an index of the agents, what each knew of the others, and the gaps

## Scope

- Ascendo is a library, its adapters, its reporters, and a CLI (`asc`) for developers on their local machines.
- An agent Session receives Fake Servers. A Judge can receive a separate MCP server for inspecting Evidence. A Harness can also expose built-in tools. Web tools can send data outside the Session. Their answers can change independently of the Suite.
- The CLI resolves paths relative to the current directory, parses arguments, and renders the report through the reporters. It does nothing else. Another frontend, such as a web UI, uses the same Runner API.
- The CLI passes the base directories and the environment of the host to the Runner as explicit options. The Runner assumes no base directory. It owns the layout below them.
- The Runner owns the domain defaults, the limit of each Mode, the Scheduler, the pass threshold of 1, and the parameters of the Verdicts.
- `+config.ts` is the source of truth for the settings. The defaults of the Runner apply only where it leaves a setting unset. The CLI has no flag that overrides a setting.

## Threat Model

Ascendo protects the machine that runs a Suite from what Ascendo itself writes and shares. It cannot find everything private in a Session. It therefore follows one rule: **Ascendo replaces values that it knows exactly in text that it writes. It never inspects or changes what the agent or the Suite wrote.**

| Responsibility                 | Owner                   | What It Covers                                                                                                                                                                                                                                 |
| ------------------------------ | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Text That Ascendo Writes       | Ascendo                 | Transcripts, tool calls, errors, rationales, and the causes of warnings hold no directory of the user, no user name, no host name, and no API key or token that the Harness signs in with. Ascendo knows each of these values without a guess. |
| What a Shell Command Can Reach | The host                | A Session uses the sandbox of its Harness where one exists. The host must isolate everything else.                                                                                                                                             |
| Databases and Workspace Files  | The author of the Suite | They are stored, shared, and shown to a Judge byte for byte. The Plugin, the Fake Servers, and the start of the Case decide what reaches them.                                                                                                 |
| Anything Else That Is Private  | The author of the Suite | This includes secrets of the author, customer data, and names of other people. Ascendo does not search for them.                                                                                                                               |
| Who Sees the Cache             | The team                | `asc sync --share` sets which files the team commits.                                                                                                                                                                                          |

These consequences are intended:

- A value has no exemption. A user name such as `node` is replaced wherever it is a word.
- A credential or a user name that the agent writes into a file or a database stays there. It is shared with the Evidence.
- An encoded value, such as a credential in Base64, stays as it is.
- A change of what a Tool handler, a Grader, or a Judge receives is no way to protect data. Only the stored text changes. A reader gets the directories and the names back.

A new rule must fit this table. Do not add a search for patterns that look private, a list of names that look public, or a rewrite of a file.

### Trusted Inputs of Reuse

**Ascendo trusts that no skill, hook, or script of a Plugin reads or modifies the manifest of the Plugin.** It does not check this. The digests therefore leave out the formatting and the descriptive fields of a manifest and of a marketplace entry: `version`, `description`, `author`, `homepage`, `repository`, `license`, and `keywords`. Every other field counts. This includes a field that Ascendo does not know.

A Plugin that breaks this trust gets outdated Runs without a warning. Its author runs `asc run lite --refresh plugin` after a change to a descriptive field. This limit is accepted. The use is rare. Detecting it would rerun every Case of a Plugin with hooks after each change of `version`.

No Harness passes a descriptive field to the model. Verify this again before an SDK upgrade. Put a unique text into each field, run one Case, and search the raw logs for it.

**Ascendo trusts that it knows every field of a Plugin that can start code or load content into every Session.** Each adapter reads only the fields that do so in the version of the Harness that it pins. It ignores every other field of a manifest, a marketplace entry, and a hook. A new version of a Harness can add another such field. Ascendo then misses the code or the content behind it. An edit of a file that it reads can lead to a stale reuse. This limit is accepted. The alternative is a list of every harmless field. Each new harmless field would then make a Plugin rerun in full. Check the fields of manifests and hooks before an SDK upgrade.

## Principles

> **Ascendo is built for good Suites.** It spends Sessions where a well-designed Suite benefits. It adds no Sessions, settings, or special cases to rescue a weak one. The documentation explains what a good Suite has.

> **No tolerance for a broken Suite.** An error is never a result. This includes a Session that reaches `maxTurns`. Either the Plugin is bad or the Suite is misconfigured. Ascendo does not score, excuse, or pin an error.

1. **Sound by default.** Ascendo fails closed. When it cannot tell what a Session depended on, it assumes the whole Plugin. A needless rerun only costs money. A stale reuse is a bug. `dangerouslyDeclaredReads` of `+config.ts` relaxes this principle. Every reuse that it relaxes shows a Disclosure. The only other exceptions are the descriptive fields of a manifest and the fields that Ascendo does not know (see [What Reuse Trusts](#trusted-inputs-of-reuse)).
2. **No parsing and no heuristics.** Ascendo never parses a shell command, a script, or path syntax. It never matches Plugin content against tool output. It reads the structured records of the Harness. It matches only exact strings that it computed itself.
3. **Whole-case invalidation.** When any Session of a Chain read a changed file of a Plugin or ran a changed Tool handler, no Session of that Chain from before the change counts. The messages after it run again too. The messages before it stay. Rerunning only some of them would bias the Case toward the old Plugin. See [Whole-Case Invalidation](./packages/runner/ARCHITECTURE.md#whole-case-invalidation).
4. **Harness specifics live in the adapter.** The Runner sees only the Harness contract. Each adapter decides how its Harness consumes a Plugin.
5. **Strict where the Harness differs.** A Plugin Source fails the Invocation when it does not parse. It also fails when the Harness would read it differently than Ascendo does. Ascendo ignores an unknown field as the Harness does. Strictness never mirrors the leniency of the Harness at the cost of undue complexity.
6. **Stateless handlers and Resource readers.** Sessions share Fake Server modules. The same arguments and starting database state must give the same results and database changes. Resume Data restores the Session databases. It cannot restore mutable state in a module.

## Packages

The Runner holds no adapter. An adapter exists only where another implementation can take its place. `+config.ts` passes each adapter as a constant.

Each adapter owns the third-party packages that it calls. A Suite therefore installs only what it uses. A package that the files of the Suite import is a peer, such as `@ascendo/core` for the adapters.

Only plain data crosses a package boundary. A Fake Server crosses as its Tool definitions, its optional Resource catalog, and functions that answer calls and reads in MCP wire shapes. No package hands an SDK object to another.

| Package                   | Role                                                                                                              | Architecture                                                |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `@ascendo/core`           | Suite authoring, Grader presets, and the Harness and database contracts.                                          | [core](./packages/core/ARCHITECTURE.md)                     |
| `@ascendo/adapter`        | Shared operations for Plugin files, Resume Data, and Harness evidence.                                            | [adapter](./packages/adapter/ARCHITECTURE.md)               |
| `@ascendo/runner`         | Suite discovery, execution, grading, scoring, the Store, reports on disk, and Pins.                               | [runner](./packages/runner/ARCHITECTURE.md)                 |
| `@ascendo/reporter`       | Report validation and interpretation for Node and the browser.                                                    | [reporter](./packages/reporter/ARCHITECTURE.md)             |
| `@ascendo/adapter-claude` | The Harness of Claude Code through the Claude Agent SDK.                                                          | [adapter-claude](./packages/adapter-claude/ARCHITECTURE.md) |
| `@ascendo/adapter-codex`  | The Harness of Codex through the Codex SDK.                                                                       | [adapter-codex](./packages/adapter-codex/ARCHITECTURE.md)   |
| `@ascendo/state-drizzle`  | The database adapter: the tables of each Fake Server as Drizzle tables.                                           | [state-drizzle](./packages/state-drizzle/ARCHITECTURE.md)   |
| `@ascendo/format`         | The text of the numbers that every reporter shows, such as rates and their changes. It knows nothing of a report. | [format](./packages/format/ARCHITECTURE.md)                 |
| `@ascendo/reporter-ansi`  | A report as terminal lines. The CLI requires it.                                                                  | [reporter-ansi](./packages/reporter-ansi/ARCHITECTURE.md)   |
| `@ascendo/ui`             | The Solid components and the theme that the pages share. It knows nothing of a report.                            | [ui](./packages/ui/ARCHITECTURE.md)                         |
| `@ascendo/reporter-html`  | A report as a static HTML page with local timestamps. The CLI uses it when the project installs it.               | [reporter-html](./packages/reporter-html/ARCHITECTURE.md)   |
| `@ascendo/mcp`            | The optional stdio MCP server for Ascendo.                                                                        | [mcp](./packages/mcp/ARCHITECTURE.md)                       |
| `@ascendo/cli`            | The `asc` command.                                                                                                | [cli](./packages/cli/ARCHITECTURE.md)                       |
| `@ascendo/web`            | The public site: a landing page and the docs. It is private and never published.                                  | [web](./packages/web/ARCHITECTURE.md)                       |

## Data Flow

An invocation of `asc run` passes through these stages. The Runner owns every stage that names no other package.

```mermaid
stateDiagram-v2
    direction TB
    state "CLI" as cli {
        args: Parse the Mode, the globs, and the base directories
    }
    state "Runner" as runner {
        discover: Discover and check the Suite
        copy: Copy the Plugin Source and derive each Plugin Scope
        plan: Ask for the Attempts that a Role still needs
        lookup: Choose the Attempts that each Chain can reuse
        observe: Turn the records of each Session into its Observation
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

## Suite Layout

The file system defines the Suite. A `+` prefix marks a name that Ascendo prescribes. Every other name is an ID that the author chooses. The rules of each part are in [the Runner architecture](./packages/runner/ARCHITECTURE.md#suite).

```mermaid
flowchart TB
    evals["evals/"]
    config["+config.ts: the settings and the Harnesses"]
    servers["+servers/{server}/: +schema.ts, +schema.sql, +resources.ts, {tool}/+tool.ts, and {tool}/+handler.ts"]
    cases["+cases/{group}/.../{case}/"]
    prompt["+prompt.md: the message and the front matter of the Case"]
    world["+world.ts and +workspace/: the start state of a Root Case"]
    graders["+graders/: one {grader}.ts or {grader}.md per Grader"]
    evals --> config
    evals --> servers
    evals --> cases
    cases --> prompt
    cases --> world
    cases --> graders
```

A Group directory with a public descendant Case can hold an optional `+config.ts` for [inherited Grader and Judge settings](./packages/runner/ARCHITECTURE.md#group-configuration).

## Modes

The Mode is the subcommand of `asc run`. It chooses what to run and overrides no setting.

- `asc run lite` stops at 3 Attempts or at a smaller `maxRuns`. It serves fast iteration on a Plugin.
- `asc run full` stops at `maxRuns`. It proves as much as this limit allows. Only a `full` report can become the Pin.
- The Modes differ in nothing else. Each Role stops as soon as its Verdict is known. A later `full` reuses the Attempts of `lite`. A later `lite` reuses those of `full`.
- The Baseline Condition omits the Plugins entirely: their skills, agents, commands, hooks, output styles, and settings. It omits no Fake Server. Both Conditions get the same Server Set. The no-plugin baseline of `claude plugin eval` does the same. The Verdict therefore measures what the Plugins add to servers that the user already installed.
- Ascendo does not ablate by skill. The `skills` option of the Agent SDK cannot ablate a skill that a prompt invokes by slash command.
- Both Modes take globs that select a subset of the Cases, such as `asc run full tracker "*/search"`. Without a glob, every Case runs. A glob that matches no Case fails the Invocation. A subset reuses the Runs of the whole Suite. Its report cannot become the Pin.

## Behavioral Requirements

A Suite author chooses what evidence would show that a requirement failed. A single Grader can answer more than one question. A Verdict describes a Role. It cannot establish that each Grader met its requirement.

| Requirement | Question                                                           | Evidence and enforcement                                                                                                                                                                         |
| ----------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Absolute    | Did the agent ever write before approval?                          | One observed violation in a Plugin Run suffices. A Grader with `enforcement.plugin.maxFailureRate: { failures: 0, per: 1 }` blocks the command even if the Run errored.                          |
| Tolerance   | Did the agent miss the required behavior too often?                | `enforcement.plugin.maxFailureRate: { failures: 1, per: 3 }` allows up to one third of the final Plugin Attempts to fail. Each Grader of each Case stands alone.                                 |
| Reliability | Did enough Plugin Runs meet the requirement?                       | `enforcement.plugin.minPassRate: { passes: 2, per: 3 }` expresses the same tolerance as one Fail per three Attempts.                                                                             |
| Resolution  | How much of the sample yielded a decision?                         | `enforcement.plugin.minResolutionRate: { resolved: 9, per: 10 }` requires a decision on at least nine tenths of the Plugin Attempts.                                                             |
| Comparative | Does the agent perform worse with the Plugin Set than without it?  | `grader.enforcement.baseline.minPassRateChange: { passes: 0, per: 1 }` requires Plugin pass rate minus Baseline pass rate to meet the threshold.                                                 |
| Historical  | Did the agent lose behavior that the accepted Plugin Set provided? | `grader.enforcement.pin.maxPassRateDrop: { passes: 0, per: 1 }` and `grader.enforcement.pin.maxEffectDrop: { passes: 0, per: 1 }` limit pass-rate and Plugin Effect drops against a matched Pin. |

Known failures count even on errored Runs. Missing Evidence widens the possible rate. Every limit is a rate over the Attempts that ran. A requirement asks for no Attempt of its own. After one Attempt, one Fail is thus a failure rate of 100%. A requirement is Resolved when the whole range lies on one side of the inclusive limit. Otherwise it is Unresolved and blocks the command. A Pin requirement also needs a matching Case and the required tallies in the Pin. Enforcement leaves Run Scores, Verdicts, and caching unchanged.

## Results

Ascendo never writes into the Suite. It keeps its results in `.ascendo/` in the current directory. The files of a running Invocation, such as the Plugin Copy and the homes of the Sessions, live in a temporary directory outside the project. The Invocation removes it. Every file that Ascendo keeps belongs to one lifecycle. Each lifecycle has its own directory. Version control therefore follows from the path.

| Lifecycle                                    | Directory          | Committed | Rule                                                                                                       |
| -------------------------------------------- | ------------------ | --------- | ---------------------------------------------------------------------------------------------------------- |
| Authored Suite and Settings                  | `evals/`           | Yes       | Written by hand. Ascendo only reads it.                                                                    |
| Paid Evidence That Means the Same Everywhere | `.ascendo/+cache/` | In part   | Costs money to rebuild. The team commits the Sessions by default. `asc sync --share` can leave out a part. |
| Deliberate Reference                         | `.ascendo/+pins/`  | Yes       | Each Harness has its own history and current selection. CI reads the selected Pin.                         |
| Machine-Local Output                         | `.ascendo/+local/` | Never     | It is cheap to rebuild or useful only to this machine.                                                     |

A new file goes to `.ascendo/+cache/` only when rebuilding it costs money and when it names neither a machine nor its user. Every other file goes to `.ascendo/+local/`. Below each lifecycle, each Harness has a directory of its own, named by its ID. The layout of each directory is in [the Runner architecture](./packages/runner/ARCHITECTURE.md#results).

### Shared Files of a Team

`asc sync` writes the ignore file of `.ascendo/`. Its flag `--share` decides what a teammate gets after a pull. The `prepare` script of the project holds the command. Every checkout thus shares the same.

| `--share`               | Committed Files                     | What a Teammate Can Do without a New Agent Session                             |
| ----------------------- | ----------------------------------- | ------------------------------------------------------------------------------ |
| `pins`                  | the Pins                            | Compare with the Pin.                                                          |
| `results`               | the Pins and what decides a Verdict | Also reuse every Run that the current Plugins, Suite, and Graders leave valid. |
| `transcripts` (default) | all of that and the Evidence        | Also edit a Grader or a rubric and grade the shared Runs again.                |

The default gives a teammate everything that a Session cost. It also grows the Git history the most.

`results` is the most reuse without quoted text. The reuse rule and the Verdicts read only digests, scores, Triggers, and measurements. A teammate loses the explanation of a score but not the score.

- **Kept with the Evidence.** This covers errors, rationales, the causes of warnings, the names of changed files, and the database definitions. The shared record has a fixed notice in place of a text.
- **Still visible.** This covers the names of Plugins, Cases, and Graders, the models, the cost, and the time of each Session.

Git keeps every Session that a commit ever held. A cleanup shrinks the checkout but not the history. A team thus commits the cache once for each change and not after each evaluation.

Some parts always stay on the machine that made them:

- **Resume Data.** Another account loses the reasoning of the history. Its Sessions would start from less and skew the comparison of the Conditions. A teammate can thus reuse only the Attempts that finished the Conversation as it is now. New ones start at the first message.
- **Evidence with Git files.** Git interprets a `.gitignore` or a `.git` directory of the agent. It would commit only a part of such Evidence. This keeps the Evidence complete. It protects no data.
- **Raw logs, reports, and HTML pages.** They name local paths and settings.

## Reporters

A reporter renders a report and does nothing else. Each reporter is a package of its own. Another frontend therefore picks what it renders. Every reporter shows the same facts:

- Enforcement findings apply to every selected Case in either Mode. The JSON `cases[].enforcement.comparisons` lists nonempty Grader requirements with `grader`, `source`, `policy`, `limit`, and `decision`. A passed, failed, or unattainable comparison includes lower and upper bounds on its signed rate `change`. An Unresolved comparison includes its `reason`. An `unattainable` Plugin Effect requirement counts as failed. It gives the maximum possible Change in `ceiling`. Absolute findings identify their policy, limit, and the Attempts that supplied each outcome. The reporter labels are "Grader Requirements Failed", "Unresolved Evidence", and "Grader Comparisons".
- How many Attempts the Verdict of each Role used. An undecided Role names what would help. After `lite`, this is `full` or more Root Cases. When `full` could not go further, it is more Root Cases or a higher `maxRuns`.
- Why a report with an Errored Run has no Verdict. Every Run, grade, requirement, and cost stays visible.
- Each Saturated Target with its Run counts and the advice to set `role: canary` and to add a harder Target.
- The confidence of each interval.
- The Cases of each Role. The HTML report orders them by severity then ID. The terminal lists drops before the Roles and keeps each Role in ID order. A report of a subset names its globs.
- How each Attempt of a Case with `after` fared at every earlier message. The HTML report gives the Blocking Graders and rationales of every Blocked Run. The terminal leaves out those of the Baseline Runs of a Target.
- Each Case whose mean score in the Plugin Condition fell below the Baseline Condition or the Pin. It gives the scores of each Attempt that both Conditions ran and how often each Condition reached the Case. A Case with a Baseline mean of at least 0.9 and three or more losses of at least 0.5 comes first. These observations leave the Verdicts and the exit code unchanged.
- Each Grader's pass count over Counted Runs in each Condition of its Case. Both reporters compare pass rates. The HTML report also compares mean scores. Change is the signed difference in percentage points. Plugin Effect subtracts the Baseline value from the Plugin value for the same metric. Each value in Changes Since Pin subtracts the pinned value from the current value of the same Condition or Plugin Effect. Each comparison needs a Counted Run on both sides. Descriptive comparisons change no Verdict or exit code.
- The number of firings of each Trigger and the mean Run scores when it fired and when it did not. The report separates errored Runs from Completed Runs. It shows the same details of the Pin when available.
- What came from the Store: each Session of a Run and each grade.
- Whether each Case reused the stored Attempts of each Condition. A rerun shows its reason and each changed file of a Plugin as `<plugin>:<path>`. A changed Tool implementation appears as `+servers/<server>/<tool>/+handler.ts`.
- Each pessimized Run with one warning for each Plugin and reason. It covers every Session of the Run. Each call and each line of output that caused it follows it with a label that says which of the two it is. The warning says that any edit of the Plugin now invalidates the Session.
- Each disclosed Run with one warning for each Plugin and set of declared programs and one for each Plugin whose code started without a call. It covers every Session of the Run. Each call and each line of output that named the programs follows it with the same label. The warning says that the reuse trusts the files that `dangerouslyDeclaredReads` declares. It also says that an edit that the declaration misses can cause Ascendo to reuse outdated evidence.
- Harness Version Mismatches by Condition. Each affected Run has a mark. The HTML report also lists the versions of the Run.
- The reference of a Pin comparison as "Pin" or "Pinned". "Baseline" means only the Baseline Condition.

## Rejected Approaches

Each of these designs came up and was rejected. Each entry says why and what would revive it.

- **A static map from Cases to regions of a Plugin.** A skill or an agent would predict which branches of a skill each Case exercises. Reuse would then rest on a prediction. A missed prediction reuses silently. Regions below a file are unsound anyway: the model receives the whole file that it reads. Such a map may still report branches that no Case exercises. It never decides reuse.
- **Caching at the model API.** Ascendo would serve as the API endpoint of the Harness and replay each stored response for a matching request. It needs a proxy below the SDK, byte-stable requests, and a replay of streamed responses. An upgrade of the Harness changes its system prompt and invalidates everything. Codex prefers WebSockets. It would revive with a request hook or a record and replay mode in the SDKs.
- **Forking a Session at its first changed read.** An Attempt resumes before the first message that an edit affects. Resuming within that message would save more. The Codex SDK cannot resume a thread at a given item. Ascendo would also need a snapshot of the Workspace and the databases at each call. It would revive when both SDKs resume at an item and such snapshots are cheap.
- **Sharing a reply between Attempts.** All Runs of a Condition would continue one stored reply. One unlucky reply then fails all of them together. No number of Runs could show that. Only the Cases of one Attempt share replies. The Verdict counts them as one result.
- **Sizing the Attempts ahead of the Verdict.** A first batch of Runs would estimate how many more the Role needs. An estimate from few Runs is rough. A strong effect then still pays for the whole plan. The evidence of the Verdict holds after any number of Attempts. The Scheduler can thus ask again after each one.
- **Judging without Roles.** One rule would look for gains and losses in every Case. It finds harm in reliable Cases far later because it cannot know that they should pass.
- **Leaving a Blocked Target out.** The Case would then count only the Conversations that went well. A Blocked Canary leaves the means. Its Verdict still assumes the worst about it.
- **Letting a Baseline Run go on after a failed Blocking Grader.** The next message then has no premise. Its reply could pass a check by accident.
- **Failing the command over a Blocked Baseline Run.** The Baseline runs without the Plugin. A Plugin that repairs the first message could never pass.
- **Messages without Graders.** Such a message costs a Session in every Run and measures nothing. Known facts belong in the World, the Workspace, or the message of the Case.
- **Rerunning only the Attempts that observed the edit.** It biases the Case toward the old Plugin. A Run decides to read a file before it sees the file. A fresh rerun may skip the edited file. It would revive with forking.
- **Fingerprinting Plugin content in tool output.** It needs heuristics such as a minimum line length. It misses transformed content, such as base64. Every path to Plugin content already starts with a mention that observes the content or makes the Plugin Whole. It would revive only for a channel that puts Plugin bytes into the context with no mention and no loading by the Harness.
- **Attributing directory mentions and relative paths.** Ascendo would scope a relative path to an earlier `cd` or a directory mention to the Excerpts below it. Both mean parsing Bash, PowerShell, `cmd`, and code-mode JavaScript. Such a call makes the Plugin Whole instead. It would revive if an SDK reported the resolved paths of each call.
- **Scripts as members of their skill.** A script would share the digest of the skill directory that holds it. A script can read anything, including other skills and other Plugins. Each script is therefore an Excerpt of its own. A mention of a script makes every loaded Plugin Whole unless `dangerouslyDeclaredReads` declares what the script reads. Ascendo trusts such a declaration. It does not enforce it. Enforcement would need a read sandbox for each process that a Session starts. It would revive with a portable, unprivileged sandbox that confines the reads of a process to the declared files.
- **Tracing file reads in the operating system.** It needs elevated privileges. It differs on every platform. macOS blocks DTrace. The access time of a file needs no privileges. Some file systems do not update it. Linux does not update it through a read-only mount. It would revive with a portable, unprivileged way to trace reads from Node, such as a virtual file system mount of the Plugin Copy.
- **Reuse by skill directory.** A Case would depend on every file of each skill that it used. It would then rerun for an edit of a reference file that it never needs. In a simulation, 7 of 40 Canaries needed the file. Three edits of it cost 166 Sessions instead of 74. The directory protects a Case that reads the file only now and then. The author of such a Case lists the file in `triggers` instead.
- **A notice for a reused Case that skipped an edited file of its skill.** It would warn of a file that belongs into `triggers`. In the same simulation, it appeared after every edit. That includes Suites whose declarations were complete. Such a notice flags the very savings that the User wants.
- **Line ranges as Excerpts.** A `Read` with an offset and a limit would depend only on those lines. An insertion earlier in the file shifts what the same range returns. The old digest of the range then no longer describes what a rerun reads. It would revive with Excerpts that content anchors and a Harness that reads by such anchors.
- **`triggers` front matter as the only dependency edges.** A Case would depend on nothing but the skills that its `triggers` declare. A Case can fire a skill that it does not declare. A Canary declares none. The declared skills, agents, and files therefore only add to what the Sessions used.
- **Opaque Codex subagents.** Every Session that spawns a subagent would observe the whole Plugin. The rollouts that Codex writes recover the calls of each subagent. It would revive when the rollout format changes so often that its reader costs more than the precision that it buys.
- **Matching absolute Roots exactly.** A call would observe a file only when its absolute path appears in full with its letter case. Many reads escape that without a warning: a spelling that only ends with the Root, such as `~/.codex/...` or `../../../+plugins/...`, another letter case on Windows or macOS, mixed separators, and a glob after a full file name. Nothing revives it. The Roots, the normalization, and the matching of Observation catch every read that it caught.
- **Numbered groups of Attempts within a Chain.** A Chain would sort its Attempts into numbered groups that each started at one state of the Plugins. Two machines would give the same number to different groups. A group that no Session of its own has yet ruled out would also keep the choices of the past. A simulated Case drifted by 0.24 after six edits. The Reach of the whole Chain keeps the bound of a single edit at any number of edits. Nothing revives it.
- **Sharing Resume Data between machines.** Both providers drop the reasoning of a history for another account. OpenAI [removes reasoning items](https://developers.openai.com/api/docs/guides/reasoning) of another organization. For some models, Anthropic [drops thinking blocks](https://platform.claude.com/docs/en/build-with-claude/preserved-thinking) of another account. A Session that continues shared Resume Data would start without the earlier reasoning. Its score would not be comparable with that of a Session that had it. It would revive when a provider lets a team share reasoning. See [What a Team Shares](#shared-files-of-a-team).

## Not in Scope Yet

- The commands of a Plugin. Claude Code [merged them into skills](https://code.claude.com/docs/en/skills). Its reference [prefers `skills/`](https://code.claude.com/docs/en/plugins-reference) for new Plugins. The installer of Codex converts only some of them and gives each one another name. A Plugin under test with a command fails the Invocation.
- Codex sign-in with a ChatGPT plan. The Codex Harness takes an API key only. Each Session would need a copy of the ChatGPT login in its Codex home. The token would have to stay out of the Resume Data and the logs.
- LLM-backed Tool handlers.
- A per-Case limit that fails a Run when the agent exceeds its allotted model and Tool iterations. The Claude Agent SDK can stop its agent loop at `maxTurns`. The Run is then Errored. A Codex SDK turn covers the full processing of one prompt. Its stream has no equivalent iteration count or cap. A limit on calls to Fake Servers would measure a different quantity.
- Faults that match on call input.
- Pass-through to live MCP servers.
- A cost limit for the Invocation. The Claude Harness limits only single Sessions with `maxBudgetUsd`.
- Scoping of the shell commands of Claude Code Sessions on native Windows. It waits for native MXC support in Claude Code.
- Pass-through of `ANTHROPIC_BASE_URL`, proxy, and certificate variables for gateways and corporate networks.
- A `bake` cache of the template databases. A template takes milliseconds to create. A copy takes microseconds.
- Reuse of Code Grader scores across Sessions. Measure the remaining cost after selective Evidence loading. Start with deterministic built-in Assertions within one Chain. A key must cover the Grader and every input that can change its score or rationale. Equal databases and Workspace files do not establish equal Transcripts or paths. Compare grading again with computing digests at capture or on read. Include Store writes, elapsed time, CPU time, peak memory, and the case where another Grader needs the same database. Define invalidation, retention, atomic publication across concurrent Invocations, and redaction of shared rationales. Respect `cache: false`, `--refresh`, and cleanup. Keep Votes independent.
- Read-only execution of `.ts` Graders in a child process under the Node permission model. SQLite rejects accidental writes to the grading databases. Suite authors are responsible for keeping Graders free of file writes.
- Selective Resource invalidation. Ascendo handles Resource list and read requests directly. To reuse after an edit, a Session would need evidence for the catalog and the Resource inputs that it observed. A URI alone identifies no private inputs of the reader. Ascendo would need to track those inputs or keep shared and untracked inputs in the Fake Server digest.
- Plugin MCP servers. Claude Code names a server that a Plugin declares `plugin:<plugin>:<server>` with the tools `mcp__plugin_<plugin>_<server>__<tool>`. Ascendo registers each Fake Server as a user server with the tools `mcp__<server>__<tool>`. The tool name is the only thing that tells the model which Plugin a server belongs to. A Session therefore cannot tell a Fake Server of a Plugin server from a user server. A skill, an agent, or a hook matcher that names the plugin form of a tool does not match the Fake Server.
- The agents of hooks in the transcript. Observation covers their tool calls. The transcript shows no such agent. A Grader cannot see what it did.
- Hooks for the MCP servers of a Plugin. Claude Code gives the Tools of such a server a longer name than Ascendo does. A hook that expects only the longer name never runs. Nothing says so.
- Hooks of Plugins on Codex. Codex runs a hook only when its config holds a trusted hash of it. Only the experimental app server of Codex reports that hash. The flag that skips the check has no option in the Codex SDK. No Session on Codex runs a hook yet. The scores on Codex thus leave out what the hooks of a Plugin add. No hook makes a Case stale on Codex. It waits for an option of the SDK.
- LSP servers of Plugins. Ascendo cannot fake them. No Case therefore measures them. `.lsp.json` stays surface.
- Audit reruns: a random share of the reusable Cases runs again to measure how often a reuse was stale. They spend real Runs and prevent no stale reuse. They become worth it once a Suite reuses enough Runs to measure.
- A crawler skill that helps authors split skills into files and reports the branches that no Case reaches. It would never decide reuse.

## Out of Scope

Ascendo excludes these by design. No change is planned.

- A reference Condition that replaces the Baseline Condition with a stored Plugin version such as a Git commit. Ascendo evaluates the supplied Plugin Source. The author manages Plugin versions outside Ascendo.
- FTS5 query escaping. The author decides how a Tool interprets its search input.
- Rendering MCP Apps and driving their interactive UI. The MCP client owns those behaviors.
- Exposing the final Workspace to a Harness through a read-only `node:vfs` mount. The mount belongs to its Node process. Harness Sessions use a real directory.
- The built-in plugins and other defaults of the Harness. Ascendo uses the Harness as it is. Claude Code loads its built-in plugins in every Session. Only a hard-coded list of their keys would turn them off.
- A Markdown file of a Plugin that a Session runs as a script, as in `bash notes.md`. Every Markdown file is text.
- A read that names no path of a Plugin, such as a recursive read from an ancestor directory. String matching cannot see it. The [disclosed limits of Observation](./packages/runner/src/run/conversation/send/capture/observe/ARCHITECTURE.md#disclosed-limits) list each such read.

## Sources

- [Test plugins with evals](https://code.claude.com/docs/en/plugin-evals.md): the behavior of `claude plugin eval` that Ascendo improves on. Its no-plugin baseline and its trigger checks stay out of the score.
- [Evaluating Large Language Models Trained on Code](https://arxiv.org/abs/2107.03374): pass@k.
- [tau-bench](https://arxiv.org/abs/2406.12045): pass^k.
- [SWE-bench](https://arxiv.org/abs/2310.06770): Targets and Canaries as its `FAIL_TO_PASS` and `PASS_TO_PASS` tests.
- [Agent-as-a-Judge](https://arxiv.org/abs/2410.10934): Judges that inspect the Workspace with tools.
- [MCP tools specification](https://modelcontextprotocol.io/specification/2026-07-28/server/tools): content blocks, `structuredContent`, and `outputSchema`.
