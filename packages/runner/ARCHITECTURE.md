# Ascendo Runner

The Runner discovers and checks the Suite. It copies the Plugin Source and keeps the Fake Servers with their databases. It plans the Sessions, reuses the Store, grades and scores the Runs, writes the reports, and keeps the Pins. It holds no Harness and no database adapter. It reaches both through the contracts in `@ascendo/core`.

These subsystems document their own contract:

- [Plugins](./src/plugins/ARCHITECTURE.md): the Plugin Source, the manifests, the listed files, the Plugin Copy, and the checks of each Plugin Scope.
- [Observation](./src/run/conversation/send/capture/observe/ARCHITECTURE.md): how the records of a Session become its Observation.
- [Scoring](./src/score/ARCHITECTURE.md): the scores and the Verdicts.
- [Scheduler](./src/schedule/ARCHITECTURE.md): how many Attempts each Case gets.
- [Pin](./src/pin/ARCHITECTURE.md): the Pin and its comparisons.
- [Fake Servers](./src/servers/ARCHITECTURE.md): the databases, the Tools, and the Resources of the Fake Servers.
- [Stored Attempts](./src/attempts/ARCHITECTURE.md): which stored Attempts of a Conversation count.
- [Conversations](./src/run/conversation/ARCHITECTURE.md): how an Attempt sends the messages of its Cases, when it is Blocked, and how a stored one resumes.
- [Grading](./src/run/conversation/grade/ARCHITECTURE.md): the Code Graders, the Judges, their evidence, and their requirements.
- [Concurrency](./src/lock/ARCHITECTURE.md): the locks and the order of operations.
- [Listing](./src/list/ARCHITECTURE.md): which Cases `asc list` finds.
- [Cleaning](./src/clean/ARCHITECTURE.md): what `asc clean` deletes.
- [Sync](./src/sync/ARCHITECTURE.md): the generated types and the Git setup of `.ascendo/`.

## Invocation Lifetime

List, clean, and run share the rules for Chain Keys and reuse. Only run loads Session execution and scoring. Pin selection uses the tallies and Observations of a saved report. The next run compares them with the current Suite.

The inlined entries for run, list, and clean discover the Suite once in the caller's module cache. The CLI uses them once per process. A long-lived caller uses the isolated entry of each operation. There, each Invocation gets a fresh worker so that discovery observes all transitive imports and hashes the source that actually executes. The caller enables Node text imports for Suite discovery.

Both entry points take the checkout lock in the caller. List and clean require exclusive access. A busy checkout rejects either operation before a worker starts. A run waits for shared access and holds it through presentation. Only the work that loads the Suite moves to the worker. The caller keeps its callbacks and forwards cancellation to the active Invocation.

A run accepts an abort signal and sends structured events for Pin conflicts and finished Runs. The caller owns presentation. It can write derived output while the shared checkout lock is held. The result pairs each Harness report with its findings and includes the outcome across Harnesses. The Runner lists and reads persisted reports under a shared lock without loading the Suite. Report interpretation depends only on the persisted data. The optional `pinConflict` of a Harness report preserves the conflict found before its Sessions started.

## Suite

The file system defines the Suite. Discovery loads and checks the whole Suite before any Session. A subset of Cases therefore finds the same errors and gets the same digests as the whole Suite.

### Names

- A `+` prefix marks a file or a directory that Ascendo prescribes. Its name and its role are fixed. A `+` name is never an ID.
- The author creates every other name. Below a `+` directory, such a name is an ID in the context of its directory:
  - A server directory name is the server ID.
  - A Tool directory name is the Tool name.
  - The path of a Case directory below `+cases/` is the Case ID, such as `tracker/search/stale`.
  - A Grader file name is the Grader ID, such as `cites-issue.ts`.
- `+prompt.md` makes a directory below `+cases/` a Case. Any directory between `+cases/` and a Case is a Group. Groups nest to any depth.
- A directory is a Case or a Group, never both. A Case inside another Case fails the Invocation.
- A Group may hold a `+config.ts`. Discovery rejects a Group configuration next to a Case prompt or in a Group inside a Case. A `+` file or directory of a Case in a directory without `+prompt.md` fails the Invocation.
- Moving a Case changes its ID. Its Sessions then run again. A Pin leaves the Case out as `changed`.
- A `_` prefix marks a private file or directory. Ascendo ignores it. Other files can import it. A private Group hides every Case below it.
- The contents of `+workspace/` are data. Ascendo copies them and does not interpret them. A `+prompt.md` in a Workspace is therefore no Case.
- A project can map the Suite with a subpath import in `package.json`, such as `"#evals/*": "./evals/*"`. The generated types then use it.

### Configuration

`+config.ts` exports the configuration of the Suite. The Harness is mandatory. It carries its own settings.

The Suite and Case use the same nested `session`, `judge`, and `grader` sections. Grader enforcement is nested under `grader.enforcement` in the Suite, Group, and Case settings. Grader and Judge definitions set `enforcement` directly. Each enforcement leaf inherits independently. Discovery resolves each default once. The digest of the stored Votes and the [Case definition](./src/pin/ARCHITECTURE.md#contents) use the effective Vote count regardless of its source.

- `harness` is the list of Harnesses (see [Harnesses](#harnesses)). The Runner holds no setting of a model. Each Harness defines its own settings and checks them.
- `harness.judge` is an optional field of a Harness. It names the Harness whose Sessions cast the Votes. It can be the same adapter with other settings or another adapter. Without it, the Harness judges its own Runs. The built-in Harnesses use independent Vote defaults. Selecting a Judge Harness explicitly applies its authored Vote settings over its Vote defaults.
- `database` is the optional database adapter of the Fake Servers. Discovery binds every Fake Server to it or to raw SQLite.
- `concurrency` is the most Sessions that run at the same time: agent Sessions and Votes together. It defaults to 1.
- `maxRuns` is the most Attempts of each Case in each Condition. `full` stops there. `lite` stops at 3 or at a smaller `maxRuns`. It defaults to 5. It is at least 1.
- `judge.votes` sets the default number of Votes per Judge per Run. It defaults to 1 and must be a positive integer.
- `grader.zeroOnFailure` defaults to `false`. It independently controls Run Score zeroing.
- `grader.blockOnFailure` defaults to `false`. It decides whether a failed Grader ends every Run that would send another message.
- `grader.enforcement` enables no requirement by default. A Group or Case can set a Plugin reliability requirement, a minimum Resolution Rate, and Baseline or Pin comparisons.
- `session.servers` sets the default Server Set. Omit it for all Fake Servers or use `[]` for none.
- `session.plugins` sets the default Plugin Set of the Root Cases. It defaults to every Plugin of the Plugin Source. A name that the Plugin Source does not provide fails the Invocation.
- `dangerouslyDeclaredReads` declares what the programs of each Plugin can read. It maps the name of a Plugin to its programs. Each program has the list of files that running it can read. A listed Plugin must declare every program that a hook names and every program that a shell runs by its bare name. Ascendo trusts each declaration and shows every reuse that relies on it as a Disclosure. The rules are in [Declared Reads](./src/plugins/ARCHITECTURE.md#declared-reads).

The `harness` map in YAML front matter keys overrides by Harness ID. Cases use the IDs of the configured Harnesses. Judges use the IDs of the Harnesses that cast Votes. Discovery rejects unknown IDs and checks each entry with the corresponding override schema. Judge Harnesses that share an ID must use the same Vote override schema. Each authored field replaces the corresponding role setting. The Runner resolves these values on first use. The Chain Key or Judge digest and every corresponding Session use the same result. A section only overrides settings. A Harness without a section keeps its own.

### Group Configuration

A public Group below `+cases/` can default-export overrides in `+config.ts`. Discovery validates every public Group configuration. Each configured Group must contain at least one public Case at any depth. The allowed sections are `grader` for `zeroOnFailure`, `blockOnFailure`, and enforcement defaults, and `judge` for `votes`. The Suite's `+config.ts` provides the defaults for top-level Groups and Cases.

Each Group inherits the effective settings of its immediate parent. Each authored key replaces that key independently. Both `false` and `null` are explicit values. An omitted key inherits. Enforcement leaves inherit independently. A Group without a configuration passes its parent's settings through. A Case uses its parent Group's settings and can override them in its front matter. Each Grader or Judge can then override its own settings. A continuation gets the same grading defaults as any other Case in its Group.

### Harnesses

The Harness can restrict its settings and accepted overrides for Votes. Built-in tool selection applies to agent Sessions in both Conditions. It changes no Server Set. A Judge cannot override it. The Chain Key covers only the effective agent settings. The Judge digest covers only the effective Vote settings. A default hidden by an override affects neither digest.

Each Harness runs every selected Case. No setting limits a Case to some of them. The Harnesses run side by side on one scheduler. `concurrency` caps the Sessions of every Harness together.

Each Harness has an ID. The ID names the directories of the Harness below `.ascendo/` and below the directory of the Invocation. Discovery accepts only lowercase letters, digits, and inner hyphens. Two Harnesses with one ID fail the Invocation.

Each Harness keeps its own:

- settings, judge Harness, and Session homes
- Store, logs, report, and Pin below `.ascendo/`
- ledger: each report gives the tokens of its own Harness. It gives the cost of the Runs only when the run Harness prices its Sessions. The same holds for the Votes and the judge Harness.
- stop for a rate limit (see [Stops](#stops))

The Harnesses share the discovered Suite, the template databases, the digests of the Suite, and one report ID. `asc pin set <harness> [id]` selects one Harness of that Invocation.

The reports of two Harnesses are not compared with each other. The Harnesses detect Triggers differently and can grade with different Judges. Each report therefore compares its own Conditions and its own Pin.

### Fake Servers

Each directory `+servers/<server>/` defines one Fake Server. [Fake Servers](./src/servers/ARCHITECTURE.md) describes the database, the Tools, and the Resources of a Fake Server.

A Case without `after` can set `session.servers` to replace the Suite Server Set.

- An ID that `+servers/` does not have fails the Invocation.
- A Case with `after` gets the Server Set of its Root Case. Its front matter rejects the entire `session` section.
- Discovery rejects a Code Grader that requires a database outside the effective Server Set of its Case. This applies to every branch of a composite check, even one that evaluation can skip.
- A Fake Server outside the Server Set is absent from the Session and records no calls. A Grader that expects none of its calls therefore passes. The map of connected databases omits that Fake Server.
- A Case may leave out a server that one of its Plugins declares. Its Sessions then model a user who has not signed in to the server of the Plugin.

### Cases

`+prompt.md` holds one user message. The front matter is not part of the message. It holds only these keys:

- `role` (required): `target` or `canary`
- `judge.votes` sets a positive integer default for the Judges of this Case. It overrides the inherited default.
- `grader.zeroOnFailure` overrides the inherited Run Score behavior for each Grader in this Case.
- `grader.blockOnFailure` overrides the inherited setting for each Grader in this Case.
- `grader.enforcement` overrides the inherited requirements. The leaves are `plugin.minPassRate` or `plugin.maxFailureRate`, `plugin.minResolutionRate`, `baseline.minPassRateChange`, `pin.maxPassRateDrop`, and `pin.maxEffectDrop`. Each can be set to `null` to clear its inherited requirement. The first two share one inherited requirement.
- `session.plugins`: the Plugin Set. It defaults to `session.plugins` of `+config.ts`. A Case with `after` loads the Plugin Set of its Root Case. A name that the Plugin Source does not provide fails the Invocation.
- `session.servers`: the Server Set. A Case with `after` gets the Server Set of its Root Case.
- `triggers`: what the Session of this prompt should use of the Plugins, in the lists `skills`, `agents`, and `files`. An entry of `skills` or `agents` is a `plugin` and a `name`. An entry of `files` is a `plugin` and a `path` (see [Triggers](#triggers)).
- `after`: the ID of the Case whose reply this message answers
- `harness`: the overrides of the Case by Harness ID. For example, `harness: { claude: { maxTurns: 20 } }` changes the limit on Claude Code. Every other Harness runs the Case with its own settings.

The front matter of a Case is either a root shape or a continuing shape. The root shape has no `after`. The continuing shape has `after` and rejects `session`. Discovery rejects a Case without a Grader.

`+world.ts` exports the World: the rows of each Fake Server database and the faults of each Tool. A fault answers a matching call with a Tool error. The handler does not run. Its `attempt` names the one call of the Tool that fails. Without `attempt`, every call fails. Each Session numbers the calls of each Tool from 1 in dispatch order. Graders see the calls in that order even when a later call finishes first. Each call keeps the arguments as dispatched before validation. Grader evidence preserves the order of every block list, including a single text block. A returned string stays text.

- A Case has one World. To test a variation, create a separate Case.
- A World seeds only the Fake Servers that it names. The other Fake Servers of the Server Set start empty.
- Discovery rejects a World that names an unknown server, an unknown Tool, or an unknown table. A view takes no rows. Discovery therefore also rejects rows for a view of `+schema.ts`. A World that seeds a server outside the Server Set fails the Invocation.
- A Case with `after` starts from the state that the message before it left. Discovery rejects a `+world.ts` or a `+workspace/` in it. The World of its Root Case still supplies the faults.

### Conversations

The author links Cases with `after` when a message only makes sense after an earlier reply. Each Case of a Conversation is a full Case with a Role and Graders. Its own Runs measure its message.

An Attempt sends each message of the Conversation at most once. Every Case after a reply continues that same reply. Three Cases that follow each other thus need three Sessions for each Attempt. No two Attempts share a reply.

A Run gets its scores only from the Graders of its own Case. The Blocking Graders of the earlier Cases decide whether the message of the Case goes out. A score below one makes the Run Blocked. An Unavailable result does the same. This holds in both Conditions. A Blocked Run in the Plugin Condition also fails the command. One in the Baseline Condition does not. A Pin can hold both. Refusing them would leave only the luckiest reports to pin. The setting changes nothing in the Runs of its own Case.

All Cases of a Conversation load the Plugin Set and get the Server Set of the Root Case. Each Case keeps its own Role, `triggers`, `harness`, Graders, and grading defaults.

Discovery rejects a reference to an unknown Case and a cycle. Each message uses the `harness` overrides of its own Case.

[Conversations](./src/run/conversation/ARCHITECTURE.md) describes the order of the messages and how a stored Attempt resumes after an edit.

### Graders

Each `.ts` or `.md` file directly in `+graders/` is one Grader. The file name is the Grader ID. A file whose name starts with `_` or `+` is no Grader. Neither is a `.test.ts` or a `.d.ts` file. Any other file belongs to the Graders, such as a fixture.

A `.ts` file is a Code Grader. A `.md` file is a Judge. [Grading](./src/run/conversation/grade/ARCHITECTURE.md) describes their settings, their evidence, and the enforcement of their requirements.

### Triggers

`triggers` is no Grader. It is an assertion of the Plugin Condition that the report gives beside the score. The Baseline Condition can never fire a Trigger of the Plugin. The declaration also protects reuse. An edit of a declared skill, agent, or file reruns the Case even if no stored Session used it (see [The Bias of Reuse](#the-bias-of-reuse)).

A Case declares which skills and agents the Session that answers its prompt should fire. It can also declare which files of a Plugin the agent should open, such as a reference file of a skill. A Case with `after` inherits no declaration. It expects only what its own prompt should fire. For example, a review Case can expect the `triage` skill with its label reference, the `code-reviewer` agent, and a style guide outside every skill.

```yaml
triggers:
  skills:
    - plugin: probe
      name: triage
  agents:
    - plugin: probe
      name: code-reviewer
  files:
    - plugin: probe
      path: skills/triage/references/labels.md
    - plugin: probe
      path: shared/style.md
```

The three lists are independent. An empty list expects no Trigger of that kind. An omitted list leaves the kind unchecked. The report then flags nothing. An omitted `triggers` leaves every kind unchecked. `runs` of the report still lists every Trigger that fired.

An Excerpt that a name invokes has a kind: a skill or an agent. No name invokes any other Excerpt. A Plugin Scope names each skill and each agent within its Plugin. A skill and an agent can carry the same name.

The Harness reports each skill and each agent that a Session ran as a record of its kind. A name that resolves to an Excerpt of a Plugin under test gives the record its Plugin, its name within the Plugin, and its Excerpt. Any other record keeps the name as the Harness wrote it and has no Plugin.

- The skills of the Run are every record of a skill.
- The Triggers of the Run are the Excerpts that fired by their IDs, such as `probe:body:skills/triage/SKILL.md`. Each appears once. A Harness can name one Excerpt in several ways, such as by its directory and by the `name` of its front matter. Every name of an Excerpt therefore counts as the same Trigger.
- A Trigger of any loaded Plugin counts.

A `path` of `files` is a pattern in the syntax of `.gitignore`. It is relative to the root of the Plugin that `plugin` names. It matches with case on every system.

- It stands for every on-demand file that it matches and that no name invokes. The `SKILL.md` of a skill belongs into `skills`. A file of the Surface is in every Session.
- The entry fires when a tool call of the Session names one of these files by its path. The report then counts it once. A named file that no entry matches is unexpected.
- Each of these files belongs to the Reach. `skills/triage/**` thus reruns the Case for an edit of any reference file of the skill. That includes a file that the Plugin no longer has.
- A declared program also stands for what `dangerouslyDeclaredReads` lists for it. Any other file that is not Markdown stands for every loaded Plugin. It can be a script. Nothing tells what it reads. An edit of any loaded Plugin then reruns the Case.
- A path proves no read. A directory, a glob, or a relative path names no file. The entry can then appear as missed although the agent read the file (see [Named Files](./src/run/conversation/send/capture/observe/ARCHITECTURE.md#named-files)).

The files of a Workspace are no Triggers. The Chain Key covers the whole start Workspace. A Code Grader can check whether the agent read one.

Discovery resolves each entry of `skills` and `agents` among the Excerpts of that kind in the Plugin Scope of every Harness of the Suite. It resolves each pattern of `files` among the on-demand files of the same Plugin Scope. Discovery looks only in the Plugins that the Case loads. A Trigger of any other Plugin fails the Invocation. So does a Trigger that finds nothing on any Harness. The error names the Case.

The Harnesses differ in what they find. Codex loads no agents of a Plugin. A Harness that finds nothing for a Trigger leaves it out of the Reach and of its report. A pattern of `files` still covers the files that the Plugin lost. The other Harnesses still expect the Trigger.

The counts compare Excerpts. Each Trigger in the report has its Plugin, its kind, and its name. The report shows an expected Trigger by the name that the prompt writes. It shows an expected file by its pattern. It shows any other Excerpt that fired by the first name that the Plugin Scope of the Harness gives it. Any other file appears by its path. For each Case, the report shows how often each expected Trigger fired in the Completed Runs of the Plugin Condition. It also shows which other Triggers of a declared kind fired. These counts cover only the message of the Case. Each earlier message has its counts in its own Case.

A Run whose Trigger did not fire still counts toward the scores and the Verdict (intent-to-treat). The Verdict measures what installing the Plugin does. Leaving those Runs out would bias the Verdict toward the Plugin: the Runs that the Plugin handles badly are the ones that would leave. A missed Trigger never makes a Run Blocked. It changes no score, no Verdict, and no exit code.

## Run Lifecycle

1. Discover the Suite. Copy the Plugin Source. Hash each `+workspace/` that a selected Case starts from. Derive and check the Plugin Scope of every Plugin for every Harness.
2. For each Fake Server, when a Run first needs it, create a template database once: execute the DDL of the database adapter and `+schema.sql`. Then serialize the database.
3. Ask the [Scheduler](./src/schedule/ARCHITECTURE.md) which Attempts each Case needs next.
4. For each Conversation and Condition with a missing Run, take its lock. Reuse what the Store holds (see [Cache](#cache) and [Concurrency](#concurrency)). If a Session or a grade is missing, copy the start Workspace (see [Start Workspaces](#start-workspaces)). The next steps repeat for each message that an Attempt still lacks. After each reply, run the Blocking Graders before the next message.
5. For each Attempt that runs a Session, create an empty home. Copy the Workspace of the start into the working directory. Reuse its content hashes. Either deserialize a copy of each template and insert the rows of the World or deserialize the databases of the Resume Data.
6. Expose one MCP server for each Fake Server of the Server Set. It answers `tools/list` with the metadata of each Tool and the JSON Schema of `input` and `output`. It records every Tool call. It serves Resources if it has a catalog. The Harness maps native names to the Fake Server and Tool.
7. Start the Session of the Harness. In the Plugin Condition, it loads the Plugin Copy of each Plugin of the Plugin Set.
8. The Harness writes each message or event of the Session to the raw log as the Session runs. A Session that crashes thus still leaves its messages. A later Session writes a log of its own. The raw log covers the SDK stream. It can name local paths, local settings, and the usage of the account. The original stays on this machine.
9. After the Session, compute the Workspace changes. Let the Harness normalize its log and its thread histories into records. Turn the records into the Observation of the Session (see [Observation](./src/run/conversation/send/capture/observe/ARCHITECTURE.md)) and into its Transcript (see [Transcript](#transcript)). Store the Session with its Evidence: the Transcript, the changed files of the Workspace, and the serialized databases. A Session that ends with an error result is still graded. Its Run is errored. No summary counts it. No later Invocation reuses it.
10. Grade each reply for the Run of its own Case: the `.ts` Graders and the Votes of every Judge. The grading is the same whether the Session ran now or in an earlier Invocation. Each Grader reads the databases from the files in the Evidence. The copy of the evidence for the Judges is made when the first Vote gets a slot.
11. Score the Runs. Go back to step 3 until the Scheduler asks for nothing more.
12. Write the report. Delete the temporary directory in all cases, an interrupt included.

`--refresh all` replaces the Attempts of every selected Case. The Runner deletes them before the first step of the Scheduler, also those that this Invocation does not need again. `--refresh baseline` and `--refresh plugin` restrict replacement to the named Condition. A new Attempt starts at the first message. The replies to the earlier messages of a selected Case therefore go too. Every other Case that shares them gets new Sessions as well.

## Scheduling

Every Session takes a slot: an agent Session and a Vote. At most `concurrency` Sessions of every Harness together run at the same time. They share one queue. The `.ts` Graders take no Session slot. They have a queue of their own. It grades as many Sessions at the same time as the machine has processors. Only these Sessions hold their Transcript in memory. No Vote waits for that queue.

A Session starts as soon as its dependencies finish and the two cache rules below let it:

- A message waits for the reply before it in the same Attempt and for the Blocking Graders of that reply. The messages of several Cases after one reply go out side by side.
- A Vote waits for the reply that it judges. The Judges among the Blocking Graders go first.

The Scheduler starts every Conversation that lacks an Attempt at once. Only ready Sessions enter the shared priority queue. A stored reply can be graded immediately. A new one can be graded as soon as its Session is stored. Grading can overlap the next Attempt. Each Conversation releases its own resources without waiting for the others.

The Harness that runs the Case controls when the Attempts of one Conversation can start. The Harness that casts the Votes controls when Votes of one Judge can start. These choices are independent. They do not affect the Store keys or Pins.

- Claude Code sends the first Session of one Attempt of a Conversation first. The other Attempts start together when it ends. All of them send the same tools and the same system prompt. The later ones thus read that part from the cache of the provider. The working directory follows in a message of its own. Each Session can therefore have a directory of its own. Each Judge waits for its first Vote to succeed before it submits the remaining Votes.
- Codex submits all Attempts of a step independently. Each Judge submits all its Votes together. Each Session still needs a slot.
- A Harness that declares no scheduling policy follows the same rules as Claude Code.

A waiting Session on the longest remaining dependency path starts first. The path of a Session counts the messages that still follow it and the dependent Votes on the last of them. The first Session of a Conversation ranks one step higher when other Attempts wait for it. A Judge adds a second step only when more Votes depend on its first Vote. Independent Judges can run together.

A stop immediately removes the waiting Sessions of each affected Harness from the queue. They reject with the reason for the stop without taking a slot. A running Session keeps its slot through cleanup. The report orders the Runs by Case, Condition, and Attempt. The order in which the Runs finish does not change this order.

## Isolation

Runs must not depend on the machine they run on. They must not see each other. Each Harness isolates its Sessions from the host. The Runner gives each Session its directories:

- Each Invocation has one temporary directory below the temp directory of the OS. The path is `ascendo/<digest of the project path>/` on Windows and `ascendo-<user ID>/<digest of the project path>/` elsewhere.
  - **Stable path.** The history of a stored Session names files in this directory. A later Invocation can send the next message only if the same paths work again. The path therefore depends only on the user and the project.
  - **Concurrent Invocations.** An Invocation holds a lock file in `+locks/` beside the directory while it runs. If a second Invocation of the project starts meanwhile, it uses a directory with a random name. The stored paths do not lead to that directory. The second Invocation therefore cannot resume a stored Attempt. It starts new ones at the first message.
  - **Shared computers.** Several users can share one temp directory on Linux and macOS. The user ID in the path gives each of them a separate directory. The Runner stops with an error if another user owns that directory or can write to it. That user could otherwise replace files that a Session reads.
  - **Location outside the project.** Some tools search the parent directories for project files. The Runner therefore rejects a temp directory at or below the project root. It resolves links and junctions before this check.
- The temporary directory holds the Plugin Copy in `+plugins/` and the copies of the start Workspaces in `+workspaces/`. Each Harness also has a directory there that is named by its ID:
  - `+agents/` holds the homes of the agent Sessions.
  - `+judges/` holds the homes of the Votes.
  - `+finals/` holds the final Workspace of a Session for the checks that declare the whole Workspace. It stays only until those checks settle.
- Each agent Session has a home of its own. It therefore starts without the configuration, the memory, and the sessions of the user. The Runner creates the home and the working directory below it. It passes both to the Harness.
- An agent Session uses the home `<harness>/+agents/<first 16 characters of the key>-<number>/`. After a Session gets a slot, the Runner creates an empty home and copies the starting Workspace into `+workspace/` below it.
- Each Session also has a state directory, `+state/<name of the home>/` beside its home. A shell command that searches `~` therefore does not reach it. The Runner empties it with the home before each Run. It removes both after the Run. A Harness that keeps state outside the home keeps it there.
- Each Run has its own databases. Tool modules, Resource modules, and Graders are shared. They therefore keep no mutable module-level state.
- The Votes of the Judges of one Attempt share one home and one state directory at `<harness>/+judges/<first 16 characters of the Session ID>/`. Their working directory is `+run/` in the home. It holds `+evidence.md`, `+transcript.jsonl`, and the final Workspace copy in `+workspace/`. The Runner removes the shared directory when the judging of the Attempt ends.
- Each home holds `+tmp/`. Each Vote uses a separate `+tmp/vote-XXXXXX/` until the Vote ends.
- The Runner requests copy-on-write for Workspace snapshots and Judge evidence. Filesystems without that support use ordinary copies.

## Transcript

The records of a Harness are pieces. A Harness can report one tool call as a request, as the operation that ran, and as the text that the agent got back. The Runner joins these pieces into one step. It is the only place that does so for every Harness.

- **Steps.** A step is a message, a piece of reasoning, an attachment, a tool call, or a compaction. A message names who wrote it: the User, the model, another agent, or the Harness.
- **Instructions.** A Harness adds texts to the instructions of the model, such as its list of skills. Each one is a step with the label that the Harness gives it. The observation of Plugins ignores them. The Chain Key already covers what a Harness lists of a Plugin.
- **Operations of a script.** An agent can write a script that runs operations of its own. Each one is a step that the agent did not request itself. The Runner puts it at the time when it started.
- **Fake Server calls.** What a Fake Server received and returned is a part of the tool call that caused it. A call without a known tool call stays a step without an agent.
- **Two outputs.** A step keeps what the operation returned. It also keeps what the agent got back when the Harness reports that apart.
- **Details.** A Harness can tell more of a result than its output, such as the lines of a read or a separate error stream. The step keeps this in the shape of the Harness.

Beside the steps, the stored Evidence holds three more parts:

- **Agents.** Each agent has the periods in which it worked. An agent can end and go on later. A period has its start, its end, and the reason of the end.
- **Replies.** Each agent lists the calls of its model with the model, the tokens, the reason that the model stopped, and the time of the call. A step names the reply that it belongs to.
- **Session.** One summary tells how the Session went: its outcome, its errors, its duration, its cost, and its tokens.

### Moments of a Step

A step keeps a time for each of its moments. Each time has one meaning on every Harness. A time that the Harness does not report stays absent. The Runner never fills it in from another moment. The moments of one step have a fixed order:

| Step                         | Moments in Their Order                                                                                                  |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Message to an agent          | It began to wait -> the agent received it                                                                               |
| Text or reasoning of a model | The Harness called the model -> the model began it -> the model finished it                                             |
| Tool call                    | The model began the request -> it finished the request -> the operation started -> it ended -> the agent got the result |
| Operation of a script        | It started -> it ended                                                                                                  |

- **Waiting messages.** A message waits while the agent works. The agent can finish several more steps before it receives the message. It knows nothing of the message until then.
- **Ended operations.** An operation can end before the agent gets its result. The agent knows the result only when it gets it.
- **Operations that go on.** An agent can get a first output of an operation that still runs. The operation then ends after the agent got this output. The step never counts as known to the agent.

A Fake Server records when it accepted each call and when it had answered. Both lie between the start and the end of the operation.

### Reading Order

The Runner merges the threads by the time of each record. The steps of one agent always keep their own order. The times only decide between agents. Records of the same time keep the order of their arrival. This order is for reading. It never contradicts a proven order. It proves none by itself.

### Causal Order

A step comes before another one only when its result could have influenced it. Agents run in parallel. They synchronize only at three points:

1. **Start.** An agent knows what its parent knew when the parent started it.
2. **End.** A parent that learns of the end of an agent knows everything that this agent did. It learns so from the call that waited for the agent or from the message that ends a background call. This also holds for an agent that failed or was stopped.
3. **Message.** An agent learns what the sender knew when it sent the message. It learns so when it receives the message and not while the message waits.

Within one agent, the agent must have had the result of the first step when it requested, received, or wrote the second one. For an operation of a script, its start and its end count instead. Two parallel calls are therefore unordered. So is a call whose final result the agent never got.

These links chain across agents. A step of one subagent thus comes before every step of a second one that the parent started after it had learned of the end of the first. Any two other steps are unordered, whatever their times say. A missing link also leaves them unordered.

No Harness tells which sending a message came from. Messages of one sender to one receiver arrive in their order. The _n_-th message therefore came from the _n_-th possible sending or a later one. The receiver learns only what the sender knew at the _n_-th. The Runner can thus miss a link. It never invents one.

Each agent keeps what it knew of the others at each of these points. An order check needs only one lookup in it.

## Cache

Ascendo resumes by default. It stores every finished Session once. A later Invocation reuses it when its Chain Key matches and the reuse rule still holds.

### Keys

The Chain Key covers what changes the Session:

- the version of the stored Evidence and the Observation version
- the Condition
- in the Plugin Condition, the surface digest and the scope digest of each Plugin of the Plugin Set. (see [Plugins](./src/plugins/ARCHITECTURE.md#digests))
- the Harness ID, the Runtime, and the effective settings of the message
- the Server Set and the ordered Tool catalog of each Fake Server in it. The catalog preserves the order of Tools and the fields of each advertised schema. The Chain Key and the Pin share its digest. Each manifest counts even if no Session called its Tool. Every message counts the Server Set of the Root Case.
- the ID, the Role, and the prompt of the Case. Two Cases thus never share the reply to their own messages. A change of the Role starts new Sessions because the Runs that led to it cannot also confirm it.
- the start: `+world.ts` and `+workspace/` of the Root Case for the first message or else the Chain Key of the message before

The Chain Key covers every `+tool.ts` and the files outside Tool directories and `_shared/` in each Fake Server. It covers their transitive imports and resolutions. This includes the database schema and all inputs of `+resources.ts`. Both the Chain Key and the Pin cover the database adapter ID and its effective settings for each Fake Server in the Server Set. Raw SQLite has no adapter identity. An empty Server Set has no dependency on the database adapter. Even a file inside a Tool directory counts when a manifest or Resource imports it. A new Tool, a removed Tool, or a catalog change therefore affects both Conditions.

Each Tool has a separate digest of the other files in its directory and their transitive imports and resolutions. A shared file that only handlers import counts for each of those handlers. This applies to `_shared/` at both the Fake Server and Suite levels and to other project imports. A Pin still includes the full Fake Server in the Case definition.

The Chain Key leaves out private Tool implementations and the on-demand Excerpts of the Plugins. The reuse rule checks them by the Reach of the Chain.

The scope digest covers the shape of the Plugin Scope and the on-demand files that the declared reads of the Plugin reach. The shape consists of the Excerpts that a name invokes, the edges between them, those that run code, the programs that a shell runs by name, the reads of the hooks of each event, and the Roots. An adapter that classifies the same files differently thus starts new Chains. So does a `dangerouslyDeclaredReads` entry that reaches another file. An opaque Plugin has no declaration.

A score lies beside its Session. Its name is the digest of the Grader. The Session and its Evidence never change. The digest therefore covers only what the Grader adds:

- Each Code Grader covers its ID, its declared Evidence, the version of the scoring contract, and the digest of its source, imports, and shared files in `+graders/`. Only a check that declares the trace includes the normalization version. The stored Transcript already identifies the Tools of the Session. The current Tool catalog adds no dependency. A Code Grader with `cache: false` has no stored score digest. It runs again on the stored Session.
- Judges on the same Harness share a digest of the rendering and normalization versions, system prompt, generated Evidence reference, Judge Harness ID, and Runtime. Each Judge combines this digest with its ID, rubric, effective Vote settings, and effective Vote count. Editing one rubric invalidates only its own Votes. The Store keeps each verdict and its rationale. Changing `weight`, `zeroOnFailure`, `enforcement`, or the rule that tallies the Votes runs no Judge again. Each of them applies to the stored verdicts. The same holds for a stored score.
- `triggers` is no part of any key. It joins the Reach of the Chain and changes the reading of the report.
- The globs are no part of any key. A subset reuses the Runs of the whole Suite. The whole Suite reuses the Runs of a subset.
- Each digest uses SHA-256. A structured value uses canonical JSON with recursively sorted object keys. Array order counts unless the producer normalizes a set. Import resolutions, file inventories, declared Evidence sources, and the Reach are independent of discovery order. The Server Set, the messages of a Conversation, and the Tool catalog retain their execution order. The catalog also retains schema field order as the Harness sees it.
- The keys hash relative paths and contents. They contain no absolute path and no time. Source files hash with LF line endings. Clones on different machines and operating systems therefore compute the same keys and Case definitions. A Pin thus compares in every clone.
- The digests of each Fake Server, `+world.ts`, and `+graders/` also cover the files that their modules import from elsewhere. An import counts directly or through other modules. Examples are a shared `_shared/dates.ts` and project code outside the Suite. Discovery records the resolved imports and the digests of the modules as it loads the Suite. The digests cover which module each import reached. A dependency first loaded during a call escapes that recording. The digests do not cover Ascendo, files below `node_modules`, or a file that a module reads without an import. The User decides when an upgrade warrants fresh Sessions.
- Selecting an adapter in `+config.ts` does not add the source of its functions or its dependency versions to a digest. An implementation change under the same identity and effective settings can reuse earlier Sessions. Use `--refresh all` for fresh Sessions in both Conditions or `--refresh baseline` or `--refresh plugin` for one Condition. A Code Grader that imports a local helper still covers that helper through its source digest.
- The files of the start `+workspace/` count by path and content. A link counts as what it points at (see [Start Workspaces](#start-workspaces)).

No key covers the version of a Harness or of Ascendo. For the Claude Harness, that is the Agent SDK version, which pins Claude Code. An upgrade thus reuses the Store:

- Each stored Session holds the version that ran it. Stored Votes hold the version that cast them.
- A Run has a Version Mismatch when one of these versions is not the current one. An older or a newer version both count.
- A Plugin edit after an upgrade reruns only the Plugin Condition. The Verdict then compares it with a Baseline Condition with a Version Mismatch.
- A Version Mismatch changes no exit code and permits reuse. The warning remains until the affected Runs run again.
- A Harness that learns to normalize more changes only new Attempts. A Grader that needs the new steps requires `--refresh`.

### The Reuse Rule

Each stored Session holds the digest that every reachable dependency had when it ran. A dependency is an on-demand Excerpt, a Whole Plugin, or a Tool handler. The Session also holds which of them it observed. The body of a `SKILL.md` and each other file of its directory are dependencies of their own. So is an on-demand file outside every skill. A fault or invalid input skips the handler. A handler that returns a Tool error still counts.

An Invocation applies these steps when it reads a Chain and after each new Session:

1. Take the Reach of the Chain. An errored Session adds to it. It may have used a skill before it failed. In the Plugin Condition, the skills, the agents, and the files that `triggers` of the Case declares belong to it from the start.
2. A Session **agrees** when every member of the Reach had its current digest when the Session ran. The Session need not have observed the member itself.
3. The Chain offers every completed Session that agrees.
4. The Attempts of the Conversation consist of the Sessions that agree. [Stored Attempts](./src/attempts/ARCHITECTURE.md) describes which of them count.
5. The Conversation runs the Attempts that are missing. A new Session can add to the Reach and rule out an older one. The Conversation then runs one more Attempt.

```mermaid
flowchart TB
    subgraph chain["One Chain with an edit of skill B"]
        a1["Session 1: ran before the edit and used A"]
        a2["Session 2: ran before the edit and used A and B"]
        a3["Session 3: ran before the edit and used A"]
    end
    reach["Reach: A and B"]
    rule{"Did B have its current digest when the Session ran?"}
    none["No Session agrees. All three run again."]
    chain --> reach
    reach --> rule
    rule -->|No for each of them| none
```

The rule compares each Session only with the current files. It has these effects:

- Sessions of several machines can lie in one Chain.
- A revert brings the earlier Sessions back.
- A Session with an unreadable record could have observed anything. The Reach of its Chain then covers every dependency.
- A directory without a record is no Session. Git leaves one behind when it removes a shared Session with ignored Evidence.

Both Conditions follow the same rule. The Baseline Condition loads no Plugin. Its Sessions still observe executed handlers.

Each message of a Conversation has a Chain and a Reach of its own. An edit thus rules out the Sessions of the first message that it affects and everything after them. The Sessions before that message stay (see [Conversations](./src/run/conversation/ARCHITECTURE.md)).

Deleting a Session could shrink the Reach. An edit would then no longer rule out the Sessions that ran before it. The clean operation and `--refresh` therefore leave the Reach of the Chain behind. It keeps counting.

A machine without the Evidence of an Attempt can reuse it only when every needed score is stored. A fresh Judge or a fresh check that declares the start or end of the Workspace also needs the Evidence of every earlier message. The initial Workspace and the stored list of changes need no reconstruction of those messages.

`--refresh` deletes every Session of the Chains on the way to a selected Case before the first new one. No old Attempt is left for a later Run to reuse.

### Whole-Case Invalidation

An edit to anything in the Reach rules out every Session of the Chain from before the edit. This includes Sessions that never observed it. Rerunning only the affected ones would bias the Case toward the old Plugin. A Session decides to use a skill before it sees the edit. A new one may therefore skip the skill. The edited skill then ends up under-represented.

### The Bias of Reuse

Reuse still depends on the samples that it reuses. Take a Case whose Sessions use a file with probability $p$. Take an edit of that file. With $N$ stored Attempts, none of them used the file with probability $(1 - p)^N$. The Case is then reused. Its samples hold no Run of the edited file. Over chance, its pass rate is off by

$$\text{bias} = (1 - p)^N \cdot p \cdot (q_{\text{skip}} - q_{\text{new}})$$

Here $q_{\text{skip}}$ is the pass rate of the Runs that skip the file. $q_{\text{new}}$ is that of the Runs that use the edited file. The worst case over $p$ is $\frac{1}{N+1} \left(\frac{N}{N+1}\right)^N |q_{\text{skip}} - q_{\text{new}}|$:

| N Attempts | 1    | 2    | 3     | 4    | 5    | 7    | 10   |
| ---------- | ---- | ---- | ----- | ---- | ---- | ---- | ---- |
| max bias   | 0.25 | 0.15 | 0.105 | 0.08 | 0.07 | 0.05 | 0.04 |

A Role stops at its first Verdict. Many Chains therefore hold only one or two Attempts. The bias of a file that few Sessions use can then be large. In the simulation, 12% of the Sessions use a skill that an edit breaks. The Canaries still read `SUSTAINED` in about half of the reports.

**`triggers` closes this gap.** A declared skill, agent, or file is in the Reach before any Session uses it. Its edit always reruns the Case. A Case should therefore declare everything that it is meant to exercise. Ascendo cannot tell which other file a Session could have read. The bias remains for a file that a Case uses now and then without a declaration. `--refresh plugin` runs every selected Case again.

In a simulation, 40 Canaries read a reference file with a probability of 17%. An edit broke it. Without a declaration, the Role was `SUSTAINED` in 29% of the reports after that edit. With the file in `triggers` of each Case, that fell below 0.1%. No bias remains when a Case needs a file in nearly every Session or never.

The bias does not grow with further edits. Once a Session uses the file, it stays in the Reach of the Chain. A new Session that uses it also rules out the older ones.

### Deliberate Invalidations

Each rule below makes more of a Case stale than its reads prove. Each one errs on the side of a rerun. The first three change the Chain Key. They show in no warning. The `inputs` of the report hold the current surface digest and scope digest of each Plugin. `reuse` gives `new` for each Chain that such a change started. Each other rule makes a Plugin Whole. The reporters show it as a Pessimization of the Run with its reason.

- A change of the Surface of a Plugin reruns every Case that loads it. The Surface reaches the context of every Session that loads the Plugin. No Observation can rule it out.
- A change of the scope digest starts new Chains for every Case of the Harness that loads the Plugin. The old Observations name dependencies of the old shape. A reuse by them could miss a change.
- A Plugin that starts code without a call and that `dangerouslyDeclaredReads` does not list makes every Plugin of the Plugin Set Surface in full. A process of the Plugin can read the files of every Plugin of the Session. Ascendo cannot see these reads (see [Plugin Scope](./src/plugins/ARCHITECTURE.md#plugin-scopes)).
- A Session that loads a skill or an agent that runs unseen code, such as a skill with hooks in its front matter, observes every loaded Plugin Whole (`executes`). The code can read every Plugin.
- A call or an output that names a file that is not inert observes every loaded Plugin Whole (`file`). The file can be a script or data that a script reads. A program that `dangerouslyDeclaredReads` declares is the exception. A mention that names a declared program and a file that no entry declares is still `file`.
- A `..` after the start of a marker observes every loaded Plugin Whole (`unexplained`). It can reach the Root of any Plugin.
- A text that names a Root, a directory, or a glob observes each Plugin that it can reach Whole (`unexplained`). `tracker*` can reach `tracker-v2/`. A variable such as `${CLAUDE_PLUGIN_ROOT}` can stand for the Root of every Plugin. Ascendo cannot tell which files such a text reads. A plain path that no file has reaches nothing (see [Matching](./src/run/conversation/send/capture/observe/ARCHITECTURE.md#matching)).
- A Plugin whose loaded content the Harness cannot map to an Excerpt is Whole (`unmapped`). A name of a skill or an agent that no Plugin Scope explains observes every loaded Plugin Whole (`unmapped`).
- An opaque Session observes every loaded Plugin Whole (`opaque`). The Harness cannot account for each of its tool calls.

Only `dangerouslyDeclaredReads` makes less of a Case stale than its reads prove. A Session that names a declared program observes the on-demand Excerpts of every file that the declaration reaches. A hook observes the same way in each Session that ran a hook of its event. What code reads whose runs the Harness does not report is Surface instead. Each of them records a Disclosure. That of a named program holds the call or the line of output (see [Attribution](./src/run/conversation/send/capture/observe/ARCHITECTURE.md#attribution)). The reporters show each Disclosure as a warning of the Run. An edit of a file that a program reads but the declaration misses can cause Ascendo to reuse outdated evidence.

### Start Workspaces

The Runner hashes each start `+workspace/` when it computes the keys. It copies the directory only when the Store lacks something that needs it. An Invocation that finds everything in the Store thus copies nothing.

- The first Conversation that needs the start requests the copy. Every other Conversation and every Harness shares it. The copy lies in `+workspaces/<index>/` of the temporary directory.
- The Runner hashes the copy and compares it with the hashes from the start of the Invocation. A difference stops the Invocation with an error that names the Case. No Session thus runs under a key that does not cover its files.
- An edit after the copy changes neither a Session nor a grade. An edit between the hash and the copy stops the Invocation. Authors should therefore leave a `+workspace/` alone until the first Session of the Case runs.
- A link is copied as what it points at. No Session thus reaches a file that its key does not cover. The copy keeps the permissions. A Session can thus write to its own copy of it.

### Entries

A stored Session is a directory with a random ID below its Chain Key:

| Part                    | Place                                            | Content                                                                                                                                                                               |
| ----------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `+session.json`         | `+cache/`                                        | The start time, the outcome, the usage, the Harness version, the Triggers, the Observation, the state of every dependency, and the ID of the Session that answered the message before |
| `+scores/<digest>.json` | `+cache/`                                        | One score of a Code Grader or the Votes of one Judge                                                                                                                                  |
| `+evidence/`            | `+cache/`, or `+local/+evidence/` with Git files | `+transcript.jsonl`, `+evidence.json`, `+databases/`, `+workspace/`, `+blobs/`, `+details.json`, and `+scores/`                                                                       |
| Resume Data             | `+local/+resume/`                                | `+resume.json`, `+history.jsonl`, `+workspace/`, and `+databases/` of a Session that another message can follow                                                                       |

A Blocked Attempt has no reply to the messages after its last one. `+blocked/<digest>.json` in the Chain of each Case that it missed records that it counts there. It holds the ID of the Blocked Session, the state of every dependency, and the digests of the Graders of the messages that the Attempt missed.

- Only finished Sessions and finished scores are stored. A Session is stored as soon as it ends. That is before grading. A stop during grading therefore keeps it. The next Invocation only grades it again.
- A Session that ended with an error result is never reused. Its error can come from the Harness, the API, or the network. It stays in the Store since its Observation counts.
- The Evidence of a Session has these parts. A Code Grader derives the trace in memory from them.
  - `+transcript.jsonl` holds the Transcript with one step per line. It points to inline files in `+blobs/` by a relative path. A blob has its digest as its name.
  - `+evidence.json` holds the agents with their skill runs, the known gaps, and the names of the connected Fake Servers.
  - `+workspace/` holds only the files that the Session created or modified. A large file of the start is never copied.
- Nothing in `+cache/` is compressed. Git compresses it and finds equal files itself.
- The raw logs of a Session go to `.ascendo/+local/+logs/<harness>/`. They hold the SDK stream and the native history of each thread. No Grader and no Judge reads them.
- The Resume Data shares its history with the raw logs and its databases with the Evidence through hard links. Nothing changes these files. The history stays when `asc clean` deletes the logs.
- The Harness reads a log line by line. The Runner stores each inline file at once. It holds the steps in memory until the Session is stored.

### Private Data

The Runner replaces directories before the Harness normalizes the log and histories. The Harness uses the Workspace placeholder to recognize file reads. The Runner then replaces machine names in payloads so that matching protocol keys and tags stay intact. The Runner replaces each of these values before a text reaches the Store:

- **Directories.** Placeholders replace the temporary directory of the Invocation, the working directory, the home, the state directory, the Plugin Roots, the home of the user, and the project directory. Each spelling of a path has a placeholder of its own. No directory is exempt except the root of a file system. The root is a part of every path.
- **Names.** Placeholders replace the user name and the host name as whole words in any letter case. The host name also counts without its domain.
- **Credentials.** `{{ascendo:credential}}` replaces the API key or the token that the Harness signs in with. This covers what the Harness reports, the record of each tool call, and what a Judge reports. The Harness replaces it in the raw log. A Tool handler still receives the arguments that the agent sent.

A text can itself spell the start of a placeholder. The Runner then writes `{{ascendo::` in place of `{{ascendo:`. It does so in the same pass that hides the directories. No reader thus takes such a text for a placeholder of Ascendo. A reader gets the original text back.

A reader gets the directories and the names of its own user back in the same spelling and the same letter case. An unusual letter case comes back as the name itself. Code Graders, Judges, and reports thus read real paths. The directories of the Session keep their placeholders for every reader. They no longer exist. Nothing brings the credential back.

The history in the Resume Data keeps every directory and name. A change would cost the reasoning. Only the credential is replaced there.

Evidence with a written `.git`, `.gitignore`, or `.gitattributes` goes to `.ascendo/+local/+evidence/`. Git interprets these names at every depth. It would then leave out other files of the Evidence.

The Runner replaces locations in the text of a Pessimization or a Disclosure before it writes the text as JSON. A path that the text escapes itself, such as one in a string of a script, is then still found.

### Writes

A stored Session and a score become visible through one rename on the volume of the Store. A reader thus never sees half of one. Windows refuses to rename a directory that holds an open file. A virus scanner can hold a new file open for a moment. Each move on Windows thus tries again for up to a minute while its destination stays absent.

1. A new entry is written below `.ascendo/+local/+staging/`. It then moves to a path that does not exist yet. Its private parts move first. A reader that sees the Session thus finds the rest.
2. Nothing changes a stored Session. A new score is a new file beside it. Only the holder of the lock of the Chain adds one.
3. A score with the texts of a Grader moves into the Evidence before the shared one without them appears. A reader takes the shared score as the proof that the other one is complete.
4. A deleted entry first moves to `+staging/` and is deleted there.
5. The record of what deleted Sessions observed is written in place. The Sessions move away only after that. An interrupted write thus loses nothing.
6. If publication fails, the Runner moves each private part it placed back to staging for cleanup. A process crash can leave staged files or private parts without a Session. No listing of a Chain sees them. `asc clean logs` removes these leftovers.

Two machines write the same path in only one case. Both add a score to a shared Session under the same digest. Git then reports a conflict when both added different Votes. Either side is valid.

An Invocation deletes the Attempts that `--refresh` replaces. It also deletes the entry point to the Resume Data of a Session when a continued one lost its reasoning. Everything else stays. An entry of an older Chain Key stays until `asc clean unused` deletes it (see [Listing and Cleaning](#listing-and-cleaning)). No read finds it until its inputs return, such as after a revert or a switch of branches.

## Listing and Cleaning

`asc list` finds the Pending Cases. `asc clean` deletes stored files. Both compute the Chain Keys with the planning pass of `asc run`. They run no Session and start no Harness. [Listing](./src/list/ARCHITECTURE.md) and [Cleaning](./src/clean/ARCHITECTURE.md) describe the commands.

## Concurrency

Two Invocations of `asc run` can run in one checkout at the same time. Each reuses what the other stored. `asc list`, `asc clean`, and each change of the Pin selection run alone. [Concurrency](./src/lock/ARCHITECTURE.md) describes the locks and their order.

## Stops

A stop ends the Invocation early. The report is still written. It lists each Run as `completed`, `blocked`, `errored`, or `interrupted`. Its `stopped` field gives the first reason that stopped the Harness. A later one, such as a rate limit after Ctrl+C, does not replace it. A Run is `interrupted` when the stop ended one of its Sessions or its grading. It is also `interrupted` when its Attempt never started because another Run is Errored.

The Verdicts of a stopped report read the Attempts that every Case of the Role finished before the stop. Without such an Attempt, the Verdict is `INCONCLUSIVE`. A partial Verdict can therefore differ from the final one in either direction. It is not final. The next Invocation reuses the finished Sessions from the Store and runs the others.

An Errored Run is no stop. The Attempts that already sent a message finish. No other one starts, even when it already waits for a slot. The Scheduler asks for no more. The command fails.

- `interrupt`: Ctrl+C.
- `rate_limit`: a Session of a Harness reported that a rate limit rejected it. The stop ends the Runs of that Harness and their Votes. A rejected Vote stops the Harness whose Runs it grades. No Session of it waits any longer. Its running Sessions end. The other Harnesses run on. The report gives the limit and its reset time. The next `asc run` repeats only what the stop cut off: the Sessions that had not finished and the grades of the Sessions that had.
- `error`: a failure in user code or in Ascendo. Every other Session of every Harness ends. The report carries the error.

## Results

Below each lifecycle of `.ascendo/`, each Harness has a directory of its own named by its ID. The HTML pages of every Harness sit below `+html/+harnesses/` beside the assets that they share:

```mermaid
flowchart TB
    root[".ascendo"]
    ignore[".gitignore and .gitattributes: which files to commit"]
    checkout["+lock: the lock of the checkout"]
    pins["+pins/{harness}: immutable Pins and +current"]
    subgraph shared["+cache: the same on every machine"]
        chain["{harness}/{chain-key}"]
        session["{id}/+session.json"]
        scores["{id}/+scores/{digest}.json"]
        evidence["{id}/+evidence: the Evidence and every quoted text"]
        reached["+reached/{digest}.json: the Reach of deleted Sessions"]
        blocked["+blocked/{digest}.json: a Blocked Attempt that counts for this Chain"]
        chain --> session
        chain --> scores
        chain --> evidence
        chain --> reached
        chain --> blocked
    end
    subgraph local["+local: only for this machine"]
        private["+evidence/{harness}/{chain-key}/{id}: Evidence with Git files"]
        resume["+resume/{harness}/{id}: Resume Data"]
        locks["+locks/{harness}/{chain-key}"]
        staging["+staging/{harness}: an entry while it is written or deleted"]
        pinning["+pin-staging: a Pin while it is written"]
        logs["+logs/{harness}/{chain-key}/{id}: raw logs"]
        reports["+reports/{harness}/{startedAt}-{mode}-{id}.json"]
        pages["+html/+harnesses/{harness}/{startedAt}-{mode}-{id}.html and +html/+assets"]
        types["+types: the generated types"]
    end
    root --> ignore
    root --> checkout
    root --> pins
    root --> shared
    root --> local
```

Ascendo marks each name that it fixes below `.ascendo/` with a `+` prefix as in the Suite. Every other name is an ID, a key, a digest, or a report. Only the files that Git itself prescribes have no prefix.

`.ascendo/.gitignore` ignores everything but itself, `.gitattributes`, `+pins/`, and what `asc sync --share` adds: `+cache/` without `+evidence/` for `results` and all of `+cache/` for `transcripts`. It includes each file of the cache again. An ignore pattern of the project, such as `*.db`, thus cannot split a Session.

`+session.json` and `+scores/` hold no text that an agent, a Tool, or a Grader wrote. A fixed notice stands in its place. `+evidence/+details.json` holds the errors, the causes of warnings, the changed files, and the database definitions of the Session. `+evidence/+scores/` holds each score with its rationale. A reader takes the full version when the machine has the Evidence. The full score is written first.

### Report

The suite report of each Harness is a versioned JSON document that `@ascendo/reporter` defines and validates. The consumer renders it.

- The report ID is 32 lowercase hexadecimal characters from 16 random bytes. It is random in every position. Any prefix of it is thus as unique as its length allows.
- `startedAt` is the start of the Invocation.
- The report holds the Mode and the globs that selected its Cases. The globs are empty for the whole Suite.
- `cases[].enforcement` groups absolute requirements by decision. Each finding includes the Grader, source, policy, limit, the number of Attempts in `runs`, confirmed failures in `misses`, and Unresolved Attempt numbers in `incomplete`. `interrupted` counts the Attempts that a stop or an Errored Run cut off. Any of them could have ended either way. The `unavailable` array identifies the subset whose checks returned Unavailable. The `comparisons` list gives each Baseline and Pin comparison. It is empty without one. Each signed `change` contains `lower` and `upper` bounds. A comparison whose range straddles the limit has reason `uncertain`. A missing required sample or Pin leaves the comparison Unresolved. An unattainable requirement reports its ceiling and counts as a Fail.
- It holds every Run with every Grader score, rationale, and Vote. It holds the Triggers that fired.
- `reuse` of each Case gives for each Condition the reason that the Invocation reused its stored Attempts or ran them again:
  - `reused` means that stored Attempts hold. `new` means that the Chain has no stored Session. `forced` means that `--refresh` replaced them. `unreadable` means that no record of the Chain can be read.
  - `changed` lists in `dependencies` what changed since the closest stored Session. The body of a skill or an agent appears as `<plugin>:body:<path>`. Any other file appears as `<plugin>:file:<path>`. A Plugin that a Session observed Whole appears as `<plugin>:*`. A handler or one of its dependencies appears as `+servers/<server>/<tool>/+handler.ts`.
  - `errored` means that every matching Session ended with an error.
  - `unscored` means that no stored Attempt counts since each one lacks a needed score. Their Evidence is on another machine.
  - `stranded` means that no stored Attempt finished the current Conversation. This machine cannot continue them.
  - For a Conversation, the reason comes from the message after the longest stored Attempt that goes on. A shorter Attempt can run earlier messages again. A Blocked Attempt that was reused does not hide the reason.
- `changes` of each finished Run lists the files that the Session changed. It is absent when only the results came from another machine. Each quoted text then holds the notice.
- `messages` of each finished Run lists its Sessions from the Root Case on. The Runs of one Attempt repeat the Sessions that they share. Each has its Session ID, the Case of its message, its Triggers, its Session details, its directory, the Votes on its reply in `judgeSessions`, and in `checks` the grade of each Blocking Grader. The last one tells where a Run ended early.
- `pessimized` of each Session gives its Pessimizations: the Plugin and the reason. A Pessimization of the reason `unexplained` or `file` also gives its `cause`: the call or the line of output that caused it. The `kind` of a cause is `call` or `output`. Its `text` is redacted.
- `disclosed` of each Session gives its Disclosures: the Plugin and the `reason`. The reason `script` adds the declared programs that the cause names in `files` and the `cause`. The reason `hooks` stands for code that started without a call. It adds nothing. The cause has the form of the cause of a Pessimization.
- `reused` of each Session and of each Grader score says whether the Session, the score, or the Votes came from the Store.
- `versions` of each finished Run gives the Harness version that ran its Sessions and those that cast its Votes. `stale` indicates a Version Mismatch.
- The Session details of the agent and of each Vote give the model, the outcome, the turns, the duration, the time to the first token, the context window, the errors, the cost, and the input, output, cache-read, and cache-creation tokens of each model. They hold only what every Harness reports. The cost appears only when the Harness prices the Session.
- `settings` holds `concurrency` and the ID, Runtime, and resolved Suite settings of each Harness role. Case and Judge overrides apply only to their own Sessions. `settings.votes` gives the Suite default. Each grade of a finished Run has a `kind`. A `check` grade can have a `rationale`. A `judge` grade has its `votes`. Their length gives the effective count.
- `versions` of the report gives the current versions of the run Harness and of the judge Harness. `stale` lists each Condition with a Version Mismatch. It gives the affected Run count, the finished Run count, and the other Harness versions.
- Each Case has its Role, its flags, its Trigger counts, its Baseline aggregates, and its difference. The flag of the `kind` `SATURATED` marks a Saturated Target.
- `checked` of the Trigger counts lists the kinds that the prompt declares. Only these can be unexpected. `runs` gives the Completed Runs of the Plugin Condition. Only these received the message of the Case. `before` of a Case lists the Cases before it from the Root Case on.
- Each expected or unexpected Trigger gives `fired` over these `runs`. The mean scores `firedMean` and `skippedMean` each appear only when their group has a Completed Run. The difference between these means can reflect which Runs fired the Trigger. Every Completed Run still counts toward the score of the Case.
- The aggregates cover each Grader, each Case, and each Role (see [Scoring](./src/score/ARCHITECTURE.md)). Targets must gain and Canaries must hold. No aggregate therefore mixes the two Roles. Every counted Case counts equally in the aggregates of its Role.
- `verdicts` gives each Role that has a Case its test, its margin, the number of its Cases, the Verdict, the number of `attempts` that it used, and `measured`. `measured` holds the mean score of each side over the counted Cases, the `estimate`, and the `interval`. It leaves out a mean that no Counted Run supplies, such as that of a Baseline that the Canaries did not need. It is absent when the Verdict used no Attempt. `withinMargin` marks a proven loss that is also proven to be below the margin. `verdicts` is empty when a Run errored.
- `confidence` is the confidence of each interval. `attemptLimit` is the most Attempts that the Mode allows. `settings.maxRuns` is the authored limit of `full`.
- `inputs` holds the Harness versions that ran the Counted Runs of each Condition and those that cast their Votes, the digests of each Plugin of the Plugin Source, the run settings, and the definition, the Plugin Set, the Observations, and the shared files of each Case. A Pin takes its inputs from here. It keeps only the full digest of each Plugin. It leaves out the shared files.
- With a Pin, `pin` gives the ID and `startedAt` of the pinned report, the inputs that changed, the `changed` Cases, and the Verdicts of each Condition against the Pin. `excluded` of such a Verdict lists the Cases that have too few new Runs for it. A Role is absent when the Pin has no Run of its Cases in the Condition.
- `pin.graders` holds the available Grader tallies of matching Cases by ID. Each Condition lists the Grader ID, Counted Runs, passes, and score total. The Changes Since Pin view compares each Condition when both evaluations have Counted Runs for it. Comparing Plugin Effects requires Counted Runs for both Conditions in both evaluations.
- `pin.cases` holds the Plugin tally for each matching Case by ID. Its `fresh` counts the finished Runs of each Condition that did not end with a pinned Session. Its optional `details` holds `passes` and `triggers`. Both reporters compare pass rates only with Counted Runs on both sides.
- `cost` is what this Invocation spent on agent Sessions and Votes. Each of the two kinds gives its input, output, cache-read, and cache-creation tokens.
  - The Votes count toward the report of the Harness whose Runs they grade. They run on the judge Harness. The agent Sessions run on the run Harness.
  - A Harness without a price for a model reports tokens and no dollars. Each kind therefore gives `costUsd` only when every Session of that kind reported a cost. A partial sum would understate it.
  - Every Session that ends with a result adds its own tokens and cost when it reports the result. This also holds for a Session whose Run a stop ends later, whose Vote fails, or whose Harness fails after the Session ends.
  - A Session can report a result more than once, such as when a background task wakes it after its first result. Each result is a running total. Each result thus adds only what the Session spent since the result before it.
  - A Session that continues a Conversation counts only what it spent itself. The Session details give the same own cost and tokens.

Each Invocation adds a report. Only the clean operation deletes one. Retaining a new Pin needs a local report. Listing and selecting retained Pins need neither reports nor the Store.

## Generated Files

`asc sync` writes the types of the Fake Servers and the Git setup of `.ascendo/`. [Sync](./src/sync/ARCHITECTURE.md) describes both.

## Errors

An error that a suite author can fix extends the base error of core. Any other error is a bug in Ascendo. Its message states what went wrong. Its `cause` holds the details. A failure in user code is wrapped with its context:

- A Grader names the Case, the Condition, the Attempt, and the Grader.
- A Tool handler names the server, the Tool, and the call.
- A Judge names the Judge and the Vote.

- A Tool handler or a Resource reader that throws ends the Session. So does a handler that returns neither a string nor what the context helpers build. The error stops the Invocation instead of the agent seeing a Tool error.
- A Session that ends with an error at any message ends its Run as errored. The Invocation goes on. No summary counts the Run.
- A Harness can reject a Plugin when it derives the Plugin Scope. This stops every Invocation of a Suite with that Harness. The error names the Harness and the Plugin.
- A broken Pin stops the Invocation before any Session. It therefore costs nothing.

The formatted chain gives the message of each error that the author can fix, a schema error as its readable issues, an operating system error as its message, and any other error with its stack. Such an error comes from user code or from a bug.
