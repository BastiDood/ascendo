# Ascendo Runner

The Runner discovers and checks the Suite. It copies the Plugin Source and keeps the Fake Servers with their databases. It plans the Sessions, reuses the Store, grades and scores the Runs, writes the reports, and keeps the Pins. It holds no Harness and no database adapter. It reaches both through the contracts in `@ascendo/core`.

These subsystems document their own contract:

- [Plugins](./src/run/plugin/ARCHITECTURE.md): the Plugin Source, the manifests, the listed files, the Plugin Copy, and the checks of each Plugin Scope.
- [Observation](./src/run/observe/ARCHITECTURE.md): how the reads of a Session become its Observation.
- [Scoring](./src/run/score/ARCHITECTURE.md): the scores, the Verdicts, and the Waves.
- [Pin](./src/run/pin/ARCHITECTURE.md): the Pin and its comparisons.

## Invocation Lifetime

List, clean, and run share the rules for Chain Keys and Generation reuse. Only run loads Session execution and scoring. Pin selection uses the tallies and Observations of a saved report. The next run compares them with the current Suite.

The inlined entries for run, list, and clean discover the Suite once in the caller's module cache. The CLI uses them once per process. A long-lived caller uses the isolated entry of each operation. Each Invocation gets a fresh worker so that discovery observes all transitive imports and hashes the source that actually executes. The caller enables Node text imports for Suite discovery.

Both entry points take the checkout lock in the caller. List and clean require exclusive access. A busy checkout rejects either operation before a worker starts. A run waits for shared access and holds it through presentation. Only the work that loads the Suite moves to the worker. The caller keeps its callbacks and forwards cancellation to the active Invocation.

A run accepts an abort signal and sends structured events for Pin conflicts and finished Runs. The caller owns presentation. It can write derived output while the shared checkout lock is held. The result includes each Harness report and the outcome across Harnesses. The Runner lists and reads persisted reports under a shared lock without loading the Suite. Report interpretation depends only on the persisted data. The optional `pinConflict` of a Harness report preserves the conflict found before its Sessions started.

## Suite

The file system defines the Suite. Discovery loads and checks the whole Suite before any Session. A subset of Cases therefore finds the same errors and gets the same digests as the whole Suite.

### Names

- A `+` prefix marks a file or a directory that Ascendo prescribes. Its name and its role are fixed. A `+` name is never an ID.
- The author creates every other name. Below a `+` directory, such a name is an ID in the context of its directory:
  - A server directory name is the server ID.
  - A Tool directory name is the Tool name.
  - The path of a Case directory below `+cases/` is the Case ID, such as `tracker/search/stale`.
  - A Grader file name is the Grader ID, such as `cites-issue.ts`.
  - A Conversation directory name is the Conversation ID.
  - A Turn file stem is the Turn ID.
- `+prompt.md` makes a directory below `+cases/` a Case. Any directory between `+cases/` and a Case is a Group. Groups nest to any depth.
- A directory is a Case or a Group, never both. A Case inside another Case fails the Run.
- A Group may hold a `+config.ts`. Discovery rejects a Group configuration next to a Case prompt or in a Group inside a Case. A `+` file or directory of a Case in a directory without `+prompt.md` fails the Run.
- Moving a Case changes its ID. Its Sessions then run again. A Pin leaves the Case out as `changed`.
- A `_` prefix marks a private file or directory. Ascendo ignores it. Other files can import it. A private Group hides every Case below it.
- The contents of `+workspace/` are data. Ascendo copies them and does not interpret them. A `+prompt.md` in a Workspace is therefore no Case.
- The Suite uses one Node subpath import in `package.json`: `"#evals/*": "./evals/*"`. The generated types use it.

### Configuration

`+config.ts` exports the configuration of the Suite. The Harness is mandatory. It carries its own settings.

The Suite and Case use the same nested `session`, `judge`, and `grader` sections. Grader enforcement is nested under `grader.enforcement` in the Suite, Group, and Case settings. Grader and Judge definitions set `enforcement` directly. Each enforcement leaf inherits independently. Discovery resolves each default once. The judgement key and the [Case definition](./src/run/pin/ARCHITECTURE.md#contents) use the effective Vote count regardless of its source.

- `harness` is one Harness or a list of them (see [Harnesses](#harnesses)). The Runner holds no setting of a model. Each Harness defines its own settings and checks them.
- `harness.judge` is an optional field of a Harness. It names the Harness whose Sessions cast the Votes. It can be the same adapter with other settings or another adapter. Without it, the Harness judges its own Runs with its own settings.
- `database` is the optional database adapter of the Fake Servers (see [Fake Servers](#fake-servers)).
- `concurrency` is the most Sessions that run at the same time: agent Sessions, Votes, and Recordings together. It defaults to 1.
- `stopOnRecordingFailure` defaults to `false`. When enabled, the Runner resolves all selected Recordings across Harnesses before any Case Attempt starts. A failed assertion, Grader error, or Recording failure stops the Invocation. The reports retain completed checks and costs. No Case contributes a score. Successful Recordings are shared with the Waves.
- `maxRuns` is the most Runs of each Case in each Condition that the Waves of `full` plan for a Role. It defaults to 5. It is at least 3.
- `judge.votes` sets the default number of Votes per Judge per Run. It defaults to 1 and must be a positive integer.
- `grader.zeroOnFailure` defaults to `false`. It independently controls Run Score zeroing.
- `grader.enforcement.maxFailureRate` defaults to `null`. `grader.enforcement.baseline.minPassRateChange`, `grader.enforcement.pin.maxPassRateDrop`, and `grader.enforcement.pin.maxEffectDrop` are unset by default. Each leaf inherits independently. Set a leaf to `null` to clear only that requirement.
- `session.servers` sets the default Server Set. Omit it for all Fake Servers or use `[]` for none.
- `session.plugins` lists the Plugins that every Case loads together. It defaults to every Plugin of the Plugin Source. A name that the Plugin Source does not provide fails the Run.
- `dangerouslyDeclaredReads` declares what the scripts of each Plugin can read. It maps the name of a Plugin to a list of entries `{ files, reads }`. `files` selects scripts. `reads` names the files that running them can read. Ascendo trusts each declaration and shows every reuse that relies on it as a Disclosure. The rules of the entries are in [Declared Reads](./src/run/plugin/ARCHITECTURE.md#declared-reads).

The `harness` map in YAML front matter keys overrides by Harness ID. Cases and Turns use the IDs of the configured Harnesses. Judges use the IDs of the Harnesses that cast Votes. Discovery rejects unknown IDs and checks each entry with the corresponding override schema. Only the Case selects which Harnesses run. A Turn or Judge can override individual Harnesses without restricting the others.

### Group Configuration

A public Group below `+cases/` can default-export overrides in `+config.ts`. Discovery validates every public Group configuration. Each configured Group must contain at least one public Case at any depth. The allowed sections are `grader` for `zeroOnFailure` and enforcement defaults, and `judge` for `votes`. The Suite's `+config.ts` provides the defaults for top-level Groups and Cases.

Each Group inherits the effective settings of its immediate parent. Each authored key replaces that key independently. Both `false` and `null` are explicit values. An omitted key inherits. Enforcement leaves inherit independently. A Group without a configuration passes its parent's settings through. A Case uses its parent Group's settings and can override them in its front matter. Each Grader or Judge can then override its own settings. A continuation gets the same grading defaults as any other Case in its Group.

### Harnesses

The Harness can restrict its settings and accepted overrides for Votes. Built-in tool selection applies to agent Sessions and Recordings in both Conditions. It changes no Server Set. A Judge cannot override it. The settings of the run Harness enter the Chain Key. Only the settings that apply to Votes enter the Judge settings of a Pin and the judgement key.

Each Harness runs every Case that does not restrict itself with `harness` in its front matter. A Harness that runs no selected Case does not start and writes no report. The Harnesses run side by side on one scheduler. `concurrency` caps the Sessions of every Harness together.

Each Harness has an ID. The ID names the directories of the Harness below `.ascendo/` and below the directory of the Invocation. Discovery accepts only lowercase letters, digits, and inner hyphens. Two Harnesses with one ID fail the Run.

Each Harness keeps its own:

- settings, judge Harness, and Session homes
- Store, logs, report, and Pin below `.ascendo/`
- ledger: each report gives the tokens of its own Harness. It gives the cost only when the Harness prices its Sessions.
- stop for a rate limit (see [Stops](#stops))

The Harnesses share the discovered Suite, the template databases, the digests of the Suite, and one report ID. `asc pin set <harness> [id]` selects one Harness of that Invocation.

The reports of two Harnesses are not compared with each other. The Harnesses detect Triggers differently and can grade with different Judges. Each report therefore compares its own Conditions and its own Pin.

### Fake Servers

Each Fake Server has its own in-memory SQLite database on `node:sqlite`. The Runner creates, seeds, snapshots, and restores it. The database adapter gives the Runner the DDL of `+schema.ts`. It also inserts the rows of a World and wraps the database for user code. Without a database adapter, `db` is the raw SQLite database. Only an adapter can create the tables of `+schema.ts` and insert rows. A `+schema.ts` or a World with rows therefore fails the Run without one.

`+schema.sql` is optional. It holds the statements that the schema layer cannot define, such as FTS5 virtual tables and triggers. The Runner executes it after the DDL of `+schema.ts`. Use ordinary SQL comments in `+schema.sql` to document encoded values, units, and field meanings. For example, `-- kind = 7 identifies a library` explains a code that a table definition alone cannot convey. A comments-only file can accompany Drizzle tables in `+schema.ts`. The Runner retains generated statements from template creation in the `ddl` field of each Attempt and Recording. A continuation inherits these statements from its Recording. Grading never calls the database adapter to regenerate it.

Each public Tool directory in `+servers/<server>/` holds a manifest in `+tool.ts` and a handler in `+handler.ts`. Discovery imports both before it chooses a Generation. Discovery follows static imports from both files. Only a call runs the handler.

- The manifest in `+tool.ts` holds `description`, `input`, and optionally `output`. The directory supplies `name`. Both schemas implement Standard Schema and Standard JSON Schema.
- Ascendo advertises the input and output as JSON object schemas. A fault takes precedence over input validation. The handler imports the Tool from `+tool.ts`. Its helper infers the parsed input and the structured result. It returns the handler unchanged. The Tool never imports its handler. Ascendo validates each structured result against the optional output schema.
- The optional fields `title`, `annotations`, `icons`, and `_meta` are the fields of the MCP tool definition. Ascendo advertises them in `tools/list` as they are. Claude Code reads the hints in `annotations` for concurrency, retries, and auto-mode permissions. It reads the `anthropic/*` keys in `_meta` for tool search and the result size limit.
- An unknown key in `annotations` or `icons` fails the Run. Each value in `_meta` must be JSON.
- The Fake Server does not support tasks. A Tool therefore has no `execution` field.
- A result is a text, a structured value, a Tool error, or a file reference. A returned string is one text block. Ascendo does not parse it. A structured value becomes `structuredContent` and its serialized JSON as a text block. The Fake Server reads a referenced file when it answers. The file extension selects the block type: text, image, audio, or embedded resource. A plain object is no result. This prevents confusion between a content block and a row.
- Ascendo assumes stateless handlers. Violations have undefined behavior.
  - The same arguments and starting database state must produce the same result and database changes.
  - The only shared mutable state a handler may read or write is the Session database through `db`. This restriction applies to imported helpers too.
  - Tool modules and their imports must have no side effects at import time.

Discovery binds each Fake Server to the database adapter selected in `+config.ts` or to raw SQLite. Resource readers receive a read-only snapshot through that same provider.

An optional `+resources.ts` default-exports the Resource catalog of the Fake Server. The Harness advertises `resources/list`, `resources/templates/list`, and `resources/read` for this server.

- The `resources` map keys each fixed Resource by its exact URI. The entry holds metadata and a `text` or base64 `blob` payload. An exact URI takes precedence over every template.
- Each entry of `templates` declares its `baseUri`, literal `template`, metadata, and read callback. The base holds the scheme and authority. The template starts with a slash and accepts required named path arguments and declared query parameters. Literal path segments must be URL-encoded. The query name `__proto__` is reserved. Ascendo derives the advertised URI template and the types of `params` and `search` from it. The advertised template strings must be unique.
- Ascendo tries templates in their declaration order. The first template with valid path and query arguments handles the read. If a template matches the path but rejects the query, Ascendo tries the next template. An undeclared query name invalidates the query even if the decoder drops the name. If no template accepts a claimed path, the Resource is missing. The optional catalog-level `read` receives the original `uri` only when no fixed Resource or template claims it.
- Resource readers and their imports must be stateless. The same arguments and database snapshot must produce the same content. Loading the catalog must have no side effects.
- A reader can run synchronously or asynchronously. It returns `{ text }`, `{ blob }` with base64 data, or `undefined` for a missing Resource. It can carry `mimeType` and `_meta`. A missing result from a selected reader is final. A template reader uses its advertised MIME type if the result omits one. A thrown error or an invalid result ends the Session.
- Accessing `db` opens a read-only snapshot of the Session's Fake Server database. It sees changes by Tools and begins from the restored database when the Session continues a Recording. Each read reuses its snapshot until the reader settles. A reader can return an imported fixture without opening a snapshot.
- Discovery validates `+resources.ts` and compiles its templates once. Sessions treat shared listings and fixed Resource bodies as read-only. Each Harness gives its SDK independent copies of the listings and read results. The Fake Server digest covers its source and static imports, which can include text and binary fixtures. Resource results computed during the Session have no separate digest. Reuse depends on the same Chain Key and Recording as the rest of the Session.

A Case or Turn without `after` can set `session.servers` to replace the Suite Server Set.

- An ID that `+servers/` does not have fails the Run.
- A Case that continues a Turn and a child Turn get the Server Set of the Turn. Their front matter rejects the entire `session` section.
- A Fake Server outside the Server Set is absent from the Session and records no calls. In the trace, each of its Tools has an empty list of calls. A Grader that expects none of its calls therefore passes. `db` has no database of it.
- A Case may leave out a server that one of its Plugins declares. Its Sessions then model a user who has not signed in to the server of the Plugin.

### Cases

`+prompt.md` holds the first user message. The front matter is not part of the message. It holds only these keys:

- `role` (required): `target` or `canary`
- `judge.votes` sets a positive integer default for the Judges of this Case. It overrides the inherited default even when the Case continues a Turn.
- `grader.zeroOnFailure` overrides the inherited Run Score behavior for each Grader in this Case.
- `grader.enforcement` overrides the inherited requirements. The leaves are `maxFailureRate`, `baseline.minPassRateChange`, `pin.maxPassRateDrop`, and `pin.maxEffectDrop`. Each can be set to `null` to clear its inherited requirement.
- `session.plugins`: the Plugin Set. It defaults to `session.plugins` of `+config.ts`. A Case that continues a Turn loads the Plugin Set of the Turn. A name that the Plugin Source does not provide fails the Run.
- `session.servers`: the Server Set. A Case that continues a Turn gets the Server Set of the Turn.
- `triggers`: the skills and agents of the Plugins that the Case expects to fire, in the lists `skills` and `agents`. Each entry is a `plugin` and a `name` (see [Triggers](#triggers)).
- `after`: a Turn to continue, as `<conversation>/<turn>`
- `harness` selects the Harnesses that run the Case. Omit it for all. A nonempty list selects IDs with their defaults. A nonempty map selects exactly its keys. For example, `harness: { claude: { maxTurns: 20 }, codex: {} }` runs both Harnesses and overrides only Claude Code.

The front matter of a Case is either a root shape or a continuing shape. The root shape has no `after`. The continuing shape has `after` and rejects `session`.

`+world.ts` exports the World: the rows of each Fake Server database and the faults of each Tool. A fault replaces the result of a matching call with a Tool error. Its `attempt` names the one call of the Tool that fails. Without `attempt`, every call fails. Each Session numbers the calls of each Tool from 1 in dispatch order. Graders see the calls in that order even when a later call finishes first. Each call keeps the arguments as dispatched before validation. Grader evidence preserves the order of every block list, including a single text block. A returned string stays text.

- A Case has one World. To test a variation, create a separate Case.
- A World seeds only the Fake Servers that it names. The other Fake Servers of the Server Set start empty.
- Discovery rejects a World that names an unknown server, an unknown Tool, or an unknown table. A view takes no rows. Discovery therefore also rejects rows for a view of `+schema.ts`. A World that seeds a server outside the Server Set fails the Run.
- A Case with `after` starts from the state that its Turn left. It therefore has no `+world.ts` and no `+workspace/`. The World of its Conversation still supplies the faults.

### Conversations

A Conversation is a tree of Turns. Each `+conversations/<conversation>/<turn>/+prompt.md` holds one user message. Its front matter can set `after: <turn>` to continue another Turn of the same Conversation. It can also set the overrides of a Harness. A root Turn can set `session.plugins` and `session.servers`. A child Turn loads the Plugin Set and gets the Server Set of its parent.

Each Turn can have its own `+graders/`. Code Graders and Judges use the same files and evidence as a Case. They check only the selected Recording. A score of 1 passes. A Judge needs a strict majority of passing Votes. A code assertion accepts `check` and optional `cache`. A Judge accepts `votes` and `harness`. Discovery rejects `weight`, `zeroOnFailure`, and `enforcement` on either. The Runner checks the Recording once per Invocation before any descendant resumes it. A Turn without assertions needs no grading.

The scores of a Recording lie beside it and follow the same reuse rules as those of an Attempt. The Pin definition of a descendant includes the assertions of its ancestors. Editing an assertion does not require a new Session.

A failed assertion or Grader error keeps the Recording for inspection. It blocks all dependent Turns and Cases in that Condition. The Runner continues independent branches by default. Set `stopOnRecordingFailure` to `true` to stop before any Case runs. The report lists each assertion in `turnAssertions` with its Condition, Generation, checks, and blocked Case IDs. Under the default policy, affected Roles stop after the First Wave. They retain Case results and omit Role summaries and Verdicts for both live and Pin comparisons. A report with blocked Cases cannot become a Pin. No assertion contributes a Run or a score to a Case.

The first Turn identifies a start for [scoring](./src/run/score/ARCHITECTURE.md#assumptions). Every descendant Case shares that start. Separate root Turns in the same Conversation count as distinct starts. A common setup Turn can express dependence only when the task permits a preceding exchange. It runs in each Condition and becomes part of the history.

`+world.ts` and `+workspace/` of the Conversation are the start state of each root Turn. The World must seed only servers of the Server Set of each root Turn. Discovery rejects a reference to an unknown Turn and a cycle.

A Case that continues a Turn measures how the Plugins do after one particular reply of the agent. It does not cover every reply that the agent could give in that Turn. Every Attempt of a Chain therefore continues the same Recording. The ID of that Recording is part of the Chain Key. A new Recording of the Turn thus starts a new Chain for each Case that continues it. A child Turn continues its parent in the same way.

A Recording is a stored Session like an Attempt. Two of its parts matter to the Sessions that continue it:

- **Dependencies.** The Recording holds its Observation, its Pessimizations, and its Disclosures. What the recording Session read also affects every Session that continues it.
- **Resume Data.** This is the history as the Harness wrote it, the Workspace after the Turn, and the database of each Fake Server after the Turn. It also includes the usage totals of the recording Session. A Harness reports these totals again for each Session that continues the history. The Runner subtracts them so that each Session counts only its own usage.

The Chain Key of a Turn covers:

- the IDs of the Conversation and the Turn
- its prompt
- its overrides of the Harness
- the Recording of its parent or else `+world.ts` and `+workspace/` of the Conversation
- the shared inputs of the [Chain Key](#cache), the Condition included

#### Resuming a Recording

The history of a Recording contains the encrypted reasoning of the model. The provider accepts that reasoning only under certain conditions. A continued Session otherwise starts without it. Other conditions decide whether the provider can reuse its prompt cache. The columns for Claude Code and Codex say whether a condition applies to that Harness:

| Condition            | Claude Code | Codex | How Ascendo Meets It                                                                                                                      |
| -------------------- | ----------- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Unchanged History    | Yes         | Yes   | The Resume Data holds the exact bytes that the Harness wrote.                                                                             |
| Working Plugin Paths | Yes         | Yes   | Every Invocation of a project uses the same temporary directory. The Codex Harness also installs the Plugins again at each recorded path. |
| Known Workspace Path | Yes         | Yes   | The Claude Harness adds a message after the history that names the old and the new directory. Codex reports its working directory itself. |
| Same System Prompt   | Yes         | Yes   | The Runner ignores Resume Data that another version of the Harness wrote.                                                                 |
| Same Conversation ID | No          | Yes   | Each Session gets a copy of the history under the original ID in its own home.                                                            |
| Same Account         | Yes         | Yes   | Resume Data never leaves the machine that recorded it. The Claude Harness also reports when the API drops the reasoning.                  |

Several Sessions can continue one Recording at the same time. Each of them has its own Workspace and its own copy of the history. None of them changes the Recording.

Resume Data stays on its machine because a teammate usually has another account. The Sessions of that teammate would start without the recorded reasoning. Their scores would then not be comparable with those of the first machine.

#### Choosing a Recording

A Turn can have several Recordings. For example, two teammates can each record it. A Recording follows the same [reuse rules](#cache) as an Attempt. A single Recording is enough for a Turn. The Runner chooses one Recording for each Case and Condition in this order:

1. It takes a Recording that already has enough reusable Attempts of the Case. No Session has to start. The Recording can therefore come from any machine.
2. Otherwise, it looks at the Recordings that this machine can continue. It takes the one with the most reusable Attempts of the Case. This leaves the fewest Attempts to run.
3. Otherwise, it records the Turn again. Every Case that needs a new Recording shares this one.

A Case can move to another Recording this way. All of its Attempts then run again from that Recording. Attempts that continue different Recordings never count together.

The Claude Harness can report that the API dropped the reasoning of a history. This happens when the user changes the account on the same machine. The Runner then takes these steps:

1. It discards the Session.
2. It stops using the Resume Data of the Recording and of every Turn before it. The same account recorded all of them.
3. It records the Turns again. Each Case that needs a Session continues the new Recording.

The API could also drop the reasoning of a Recording that the same Invocation made. Another Recording would give the same result. The Runner therefore keeps the Sessions that continue it.

Git keeps no empty directory. If the Resume Data holds no Workspace, the Session starts from an empty one.

### Graders

Each `.ts` or `.md` file directly in `+graders/` is one Grader. The file name is the Grader ID. Any other file there belongs to the Graders, such as a fixture or a private helper. `Skill(ascendo-eval-suite-designs)` tells authors how to write good Graders.

Each Grader inherits `zeroOnFailure` and each `grader.enforcement` leaf independently from its Case. Use `false` to disable inherited zeroing. Set a leaf to `null` to clear that requirement. A ratio replaces the whole enclosing ratio. Ratio fields must be safe integers and `per` must be positive. `maxFailureRate.failures` must be between zero and `per` inclusive. The Baseline threshold is signed from -1 through 1. Pin pass-rate drops range from 0 through 1. Pin Effect drops range from 0 through 2. Discovery reduces ratios to lowest terms. The Case definition covers the effective weight and `zeroOnFailure` of each Grader. Changing inherited enforcement alone preserves the Pin comparison, stored grades, and Votes.

A score below 1 triggers `zeroOnFailure` in either Condition. It sets the Run Score to 0 even at weight 0. `enforcement.maxFailureRate` independently limits Plugin misses. The Baseline and Pin policies compare completed pass rates per Case and Grader. Enforcement leaves Run Scores, passes, Verdicts, caching, and Wave planning unchanged. Each selected Case in either Role and either Mode stands alone for each Harness.

After the final Wave, each Grader with a limit counts one opportunity per planned Plugin Attempt. A score below 1 is a miss even on an errored Run. A passing check on an errored Run and an interrupted Attempt leave incomplete evidence. Reuse, Trigger status, and the number of Votes do not change the count. The majority decision of a Judge counts once. Neither a Pin nor a Baseline Run is required.

A Grader exceeds its limit when its misses times `per` exceed its planned Plugin Attempts times `failures`. Both products are exact. A breach stands even if some evidence is incomplete. Otherwise, any gap leaves the decision unresolved. Only complete evidence within the limit passes. For example, `{ failures: 1, per: 3 }` allows one miss among five Runs and two among six. This checks the observed sample. It makes no claim about the underlying failure probability.

A `.ts` Grader default-exports a check function and its metadata: `weight` (default 1), `zeroOnFailure`, `enforcement`, and `cache`. The presets of core build the check function. They check the calls of a Fake Tool, the tool uses of the Harness, the runs of a skill, and the final reply. A missing reply fails a reply check. An explicit empty text block counts as a reply. Tool results in the main conversation retain their status even when they contain no text. A preset that checks calls matches the input as the agent sent it. The input schema of the Tool has not transformed it yet. An expectation is a plain value, a Standard Schema, or a predicate:

- A plain value matches as a deep subset. An object matches by the keys that it lists. An array matches by its length and order. Each of its items matches by the same rule. Any other value matches with `Object.is`.
- A schema matches when it validates the value.
- A count is exact or a range. It defaults to at least one. On a miss, the rationale names the closest call and its issues.

The request order preset checks the first matching use of each step. Intervening uses may occur. A later step that occurs too early fails unless the use also matches an earlier step. A missing Runtime mapping fails. A sequence can span one SDK stream or one native thread history. A selector for an agent requires the entire sequence within one instance. The stricter order requires a successful completion before the next request. The separate Fake Server order preset compares acceptance across all threads. It can also require a return before the next dispatch.

An execution represents a named operation or a Tool result with a known status and an unambiguous request. A model-facing output alone can describe a rejection. It contributes no execution. The trace indexes executions by completion event in source order. An execution can have several Harness-reported actions. A matching execution counts once. The strict execution order requires each preceding operation to succeed before the next starts. It compares the reported end and start times within one source. Without both times it requires a result before the next request.

A delegated thread selector includes every observed subagent at any depth. An ordered check must match in one instance. Counts span the selected threads. The agent count checks the parent against the selector and counts each distinct child once. An omitted agent name includes unnamed children.

Only a final assistant message can supply the reply. An error, a partial answer, or a message that requests a Tool supplies no reply. A trailing Tool result never promotes earlier progress text to a reply.

Each event has an identity separate from its native Tool ID. A missing native thread ID stays absent. A parent Tool ID alone does not identify a thread. The trace keeps source order within a log or transcript. It establishes no order between independent histories from their timestamps. A Fake Server call can link to a request only through an unambiguous native ID. The Harness resolves server and Tool names. Scripts stay opaque. An input keeps its JSON text only where the Harness supplies it.

A Grader receives:

- the Runtime of the Harness that ran the Session.
- the normalized trace with the main conversation, optional reply, observed events, threads, agents, Tool requests, executions, skill runs, Fake Server calls, and known gaps in the evidence.
- the output of each completed Tool as text, structured values, blobs, and opaque parts. A blob points to the stored copy of an image or a document that the agent received. An opaque part stands for a block that the Harness does not know. It gives the native type, the size, and a digest.
- the final Workspace and the list of changed paths. Ascendo compares exact file hashes from the start and the end of the Run. It hashes each starting Workspace once per Invocation. The Store keeps only the files that the Session created or modified. The Runner puts the final Workspace together from its start and these files. A change only to line endings still counts as a modification.
- `db`: the final database of each Fake Server. `PRAGMA query_only` is on. An accidental write therefore fails.

The position of a normalized event orders it within its source. The trace keeps all linked completion observations and Fake Server dispatches. Ambiguous identifiers do not establish a link. A gap identifies the affected thread or dispatch when known. A bounded count requires complete evidence in its scope.

A Grader writes no files. Ascendo reuses the score of a reused Session while the Grader, its imports, and the files of `+graders/` that are no Grader stay the same. A Grader that depends on anything else must set `cache: false`. It then runs in every Invocation. Its Case can only reuse an Attempt whose Evidence is on this machine.

A `.md` Grader is a Judge. Its body is the rubric. Its front matter can set `votes` (a positive integer that overrides the inherited count), `weight`, `zeroOnFailure`, `enforcement`, and a `harness` map of overrides for the judge Harness.

- Each Vote is a read-only Session of the judge Harness. The Judge thus cannot change the evidence.
- Every Judge of an Attempt shares one home. Its working directory holds the evidence of the current Run. The Judge treats every file as untrusted data.
- The prompt keeps the rubric in `<grading_criteria>`. It puts the full schema of each connected Fake Server in a separate escaped untrusted `<evidence>` element. The system prompt treats all evidence as data and directs the Judge to inspect SQLite read-only through Python or Node.js when an isolated shell is available. A Judge reports unavailable access when it cannot inspect required rows.
- `+evidence.json` maps connected Fake Servers to numbered directories under `+databases/<n>/` starting at zero. Each holds the serialized final `+snapshot.sqlite` and a single `+schema.sql` when available. Generated DDL precedes the authored SQL and its comments. The index distinguishes a missing source from an empty one. The Runner withholds a snapshot or schema file when it detects a current Harness credential or a Store location in its contents.
- The Session returns a structured verdict, `PASS` or `FAIL`, and a rationale.
- A Session that ends with an error or without a valid verdict stops the Invocation (see [Stops](#stops)).

`triggers` is no Grader. It is an assertion of the Plugin Condition that the report gives beside the score. The Baseline Condition can never fire a Trigger of the Plugin.

### Triggers

A Case declares which skills and agents it expects to fire during a Plugin Run. For example, a review Case can expect both the `triage` skill and the `code-reviewer` agent from the `probe` Plugin.

```yaml
triggers:
  skills:
    - plugin: probe
      name: triage
  agents:
    - plugin: probe
      name: code-reviewer
```

An Excerpt that a name invokes has a kind: a skill or an agent. A command is a skill. No name invokes any other Excerpt. A Plugin Scope names each skill and each agent within its Plugin. A skill and an agent can carry the same name.

The Harness reports each skill and each agent that a Session ran as a record of its kind. A name that resolves to an Excerpt of a Plugin under test gives the record its Plugin, its name within the Plugin, and its Excerpt. Any other record keeps the name as the Harness wrote it and has no Plugin.

- The skills of the Run are every record of a skill.
- The Triggers of the Run are the Excerpts that fired by their IDs, such as `probe:body:skills/triage/SKILL.md`. Each appears once. A Harness can name one Excerpt in several ways, such as by its directory and by the `name` of its front matter. Every name of an Excerpt therefore counts as the same Trigger.
- A Trigger of any loaded Plugin counts.

Discovery resolves each entry of `skills` and `agents` among the Excerpts of that kind in the Plugin Scope of every Harness that runs the Case. It looks only in the Plugins that the Case loads. A Trigger of a Plugin that the Case does not load fails the Run. So does a Trigger that names no Excerpt of its kind for one of the Harnesses. The error names that Harness.

The counts and the `MISSED` flag compare Excerpts. Each Trigger in the report has its Plugin, its kind, and its name. The report shows an expected Trigger by the name that the Case writes. It shows any other Excerpt that fired by the first name that the Plugin Scope of the Harness gives it. For each Case, the report shows how often each expected Trigger fired in the completed Runs of the Plugin Condition. It also shows which other skills or agents of the Plugin fired. A Case whose expected Trigger did not fire in every completed Run of the Plugin Condition has the flag `MISSED`.

A Run whose Trigger did not fire still counts toward the scores and the Verdict (intent-to-treat). The Verdict measures what installing the Plugin does. Leaving those Runs out would bias the Verdict toward the Plugin: the Runs that the Plugin handles badly are the ones that would leave.

## Run Lifecycle

1. Discover the Suite. Copy the Plugin Source and each `+workspace/` that a selected Case starts from. Derive and check the Plugin Scope of every Plugin for every Harness.
2. For each Fake Server, when a Run first needs it, create a template database once: execute the DDL of the database adapter and `+schema.sql`. Then serialize the database.
3. Plan the jobs: one Recording in each Condition for each Turn that a Case needs and one Attempt for each Run of the First Wave (see [Scheduling](#scheduling)).
4. For each Chain, take its lock, choose a Generation, and reuse what the Store holds (see [Cache](#cache) and [Concurrency](#concurrency)).
5. For each Attempt that runs a Session, wait for the home of its Session Key and empty it. Copy the start Workspace into the working directory. Reuse the content hashes of the start. Either deserialize a copy of each template and insert the rows of the World or deserialize the databases of the Resume Data.
6. Expose one MCP server for each Fake Server of the Server Set. It answers `tools/list` with the metadata of each Tool and the JSON Schema of `input` and `output`. It records every Tool call. It serves Resources if it has a catalog. The Harness maps native names to the Fake Server and Tool.
7. Start the Session of the Harness. In the Plugin Condition, it loads the Plugin Copy of each Plugin of the Plugin Set.
8. The Harness writes each message or event of the Session to the raw log as the Session runs. A Session that crashes thus still leaves its messages. A rerun of the Attempt replaces them. The raw log covers the SDK stream. It can name local paths, local settings, and the usage of the account. The original stays on this machine.
9. After the Session, turn its reads into its Observation (see [Observation](./src/run/observe/ARCHITECTURE.md)). Compute the Workspace changes. Let the Harness normalize its log and its thread histories into events. Store the Attempt with its Evidence: the events, the normalized main conversation, the changed files of the Workspace, and the serialized databases. The normalized main conversation keeps the text, thinking, tool use, and text tool results of the main thread. A Session that ends with an error result is still graded. Its Run is errored. No summary counts it. No later Invocation reuses it.
10. Grade the stored Attempt: the `.ts` Graders and the Votes of every Judge. The grading is the same whether the Session ran now or in an earlier Invocation. The databases close when the `.ts` Graders settle. The copy of the evidence for the Judges is made when the first Vote gets a slot.
11. Score the Runs. Plan and run the Second Wave of `full` (see [Scoring](./src/run/score/ARCHITECTURE.md)).
12. Write the report. Delete the temporary directory in all cases, an interrupt included.

`--refresh all` replaces the evidence of every selected Chain and of every Turn that it continues (see [Generations](#generations)). `--refresh baseline` and `--refresh plugin` restrict replacement to the named Condition. An affected Session runs again. An affected Turn records again. A change to the digest of its Recording changes the Chain Key of every Case that continues it in that Condition. This also applies to Cases outside the selected globs.

## Scheduling

Every Session takes a slot: an agent Session, a Vote, and a Recording. At most `concurrency` Sessions of every Harness together run at the same time. They share one queue. The `.ts` Graders take no Session slot. A separate queue limits the number of Attempts holding database images for Judges to `concurrency`. A waiting Vote can acquire a Session slot independently.

A job starts as soon as its dependencies finish and the two cache rules below let it:

- A Turn waits for its parent Turn.
- An Attempt waits for the Turn that it continues.
- A Vote waits for the Session of its Attempt.

Each Wave starts all its Chains together. Only ready Sessions enter the shared priority queue. A cached Attempt can start grading immediately. A fresh Attempt can start grading as soon as its Session is stored. Grading can overlap the next Run of the same Chain. Each Chain releases its own resources without waiting for other Chains.

The Harness that runs the Case controls when Runs of one Session Key can start. The Harness that casts the Votes controls when Votes of one Judge can start. These choices are independent. They do not affect the Store keys or Pins.

- Claude Code runs one Run of a Session Key at a time. The Runs use the same paths to let later requests reuse a cached prompt prefix. A Run waits for its turn before it asks for a slot. Each Judge waits for its first Vote to succeed before it submits the remaining Votes.
- Codex submits all Runs of a Session Key in the Wave independently. Each Judge submits all its Votes together. Each Session still needs a slot.
- A Harness that declares no scheduling policy follows the same rules as Claude Code.

A waiting Session on the longest remaining dependency path starts first. Each shared Turn counts its own Session, its longest sequence of dependent Votes, and the longest continuation through a selected Case. The Runner estimates that continuation from the First Wave until it opens the Generation. Within a Wave only fresh sequential Runs add steps to one another. Parallel Runs contribute one step. Each Judge of a Turn or Case adds a second step only when more Votes depend on its first Vote. Independent Judges can run together.

The preflight for `stopOnRecordingFailure` gives priority to the longest path from the opening Turn through validation of a selected Recording. Each path counts Recording Sessions and dependent Turn Votes. Later Sessions on equally long paths go first. Case Runs and Case Judges enter the schedule only after all starting Recordings pass.

A stop immediately removes the waiting Sessions of each affected Harness from the queue. They reject with the reason for the stop without taking a slot. A running Session keeps its slot through cleanup. The report orders the Runs by Case, Condition, and Attempt. The order in which the Runs finish does not change this order.

## Isolation

Runs must not depend on the machine they run on. They must not see each other. Each Harness isolates its Sessions from the host. The Runner gives each Session its directories:

- Each Invocation has one temporary directory below the temp directory of the OS. The path is `ascendo/<digest of the project path>/` on Windows and `ascendo-<user ID>/<digest of the project path>/` elsewhere.
  - **Stable path.** The recorded history of a Turn names files in this directory. A later Invocation can continue that history only if the same paths work again. The path therefore depends only on the user and the project.
  - **Concurrent Invocations.** An Invocation holds a lock file in `+locks/` beside the directory while it runs. If a second Invocation of the project starts meanwhile, it uses a directory with a random name. The recorded paths do not lead to that directory. The second Invocation therefore records its Turns again.
  - **Shared computers.** Several users can share one temp directory on Linux and macOS. The user ID in the path gives each of them a separate directory. The Runner stops with an error if another user owns that directory or can write to it. That user could otherwise replace files that a Session reads.
  - **Location outside the project.** Some tools search the parent directories for project files. The Runner therefore rejects a temp directory at or below the project root. It resolves links and junctions before this check.
- The temporary directory holds the Plugin Copy in `+plugins/` and the Workspace copies in `+workspaces/`. Each Harness also has a directory there that is named by its ID:
  - `+agents/` holds the homes of the agent Sessions and the Recordings.
  - `+judges/` holds the homes of the Votes.
  - `+finals/` holds the final Workspace of each Recording. It also holds the final Workspace of an Attempt while its Graders run.
- Each Session has a home of its own. A Session therefore never reads the configuration, the memory, or the sessions of the user or of another Session. The Runner creates the home and the working directory below it. It passes both to the Harness.
- Sequential Runs and Recordings use `<harness>/+agents/<first 16 characters of the key>/`. Parallel Runs append `-<attempt>` to the home name. After a Run gets a slot, the Runner creates an empty home and copies the starting Workspace into `+workspace/` below it.
- A Harness can include paths in the prompt. Stable paths help preserve a matching prefix. Cache routing and expiration also affect reuse.
- Each Session also has a state directory, `+state/<name of the home>/` beside its home. A shell command that searches `~` therefore does not reach it. The Runner empties it with the home before each Run. It removes both after the Run. A Harness that keeps state outside the home keeps it there.
- Each Run has its own databases. Tool modules, Resource modules, and Graders are shared. They therefore keep no mutable module-level state.
- The Votes of the Judges of one Attempt share one home and one state directory at `<harness>/+judges/<first 16 characters of the key>-<attempt>/`. Their working directory is `+run/` in the home. It holds `+transcript.jsonl` and the final Workspace copy in `+workspace/`. The Runner removes the shared directory when the judging of the Attempt ends.
- `+evidence.json` gives the rendering `version` and the sources of the current Run in `current`. Each source gives `available` and either a `value` or a scrubbed `reason`. An empty source differs from an unavailable one. The index marks `ancestors` unavailable.
- `current.native` indexes the main thread, thread IDs, parent IDs, parent Tool uses, and gaps. Each captured thread has a scrubbed transcript at `+native/<n>.jsonl`. Numbers start at zero in index order. A thread without a captured transcript has an unavailable source. The first `inherited` entries belong to earlier history. An absent count means the boundary is unknown. A corrupt Store entry or failed normalization stops grading.
- `current.calls` points to `+calls.jsonl`. Each line holds one Fake Server dispatch with the original arguments, result or error, dispatch number, return number, and any reported native IDs. Lines follow dispatch order across threads. Only unambiguous IDs link a call to a request. When a dispatch omits its thread ID, the thread lists its linked dispatch numbers in `dispatches`. The SDK log can establish the link even if the transcript is unavailable.
- Each home holds `+tmp/`. Each Vote uses a separate `+tmp/vote-XXXXXX/` until the Vote ends.
- The Runner requests copy-on-write for Workspace snapshots, Recording copies, and Judge evidence. Filesystems without that support use ordinary copies.

## Cache

Ascendo resumes by default. A Recording is stored in `.ascendo/store/<harness>/turns/<chain-key>/<generation>/`. A finished Attempt is stored in `.ascendo/store/<harness>/sessions/<chain-key>/<generation>/<attempt>/`. A later Invocation reuses either when its Chain Key matches and the Observations of its Generation still hold.

### Keys

The Chain Key covers what changes the Session:

- the evidence capture version and the Observation version
- the Condition
- in the Plugin Condition, the surface digest and the scope digest of each Plugin of the Plugin Set (see [Plugins](./src/run/plugin/ARCHITECTURE.md#digests))
- the Harness ID and the settings of the Harness
- the Server Set and the ordered Tool catalog of each Fake Server in it. Each manifest counts even if no Session called its Tool. A Turn and a Case that continues it count the Server Set of the root Turn.
- the Case ID
- the prompt
- the overrides of the Harness
- the start: `+world.ts` and `+workspace/` of the Case, or the Recording of the Turn that the Case continues

The Chain Key covers every `+tool.ts` and the files outside Tool directories and `_shared/` in each Fake Server. It covers their transitive imports and resolutions. This includes the database schema and all inputs of `+resources.ts`. Even a file inside a Tool directory counts when a manifest or Resource imports it. A new Tool, a removed Tool, or a catalog change therefore affects both Conditions.

Each Tool has a separate digest of the other files in its directory and their transitive imports and resolutions. A shared file that only handlers import counts for each of those handlers. This applies to `_shared/` at both the Fake Server and Suite levels and to other project imports. A Pin still includes the full Fake Server in the Case definition.

The Chain Key leaves out private Tool implementations and the on-demand Excerpts of the Plugins. The Generations of the Chain check them by the Observations of their Sessions. The scope digest covers the shape of the Plugin Scope and the declared reads of the Plugin: which Excerpts are on demand, the edges between them, which Excerpts run code, and the Roots. An adapter that classifies the same files differently thus starts new Chains. So does a `dangerouslyDeclaredReads` entry that reaches other files. No Observation of the old shape is reused.

The Session Key is the digest of the Chain Key and the Generation. It selects the home of a Session. Each grade key or judgement key combines the Session Key with the digest of one Grader. Attempts in the same Generation share grade keys. A judgement key also covers the index of the current Run, the exact native transcript contents, the ordered Fake Server calls, and the exact snapshot and schema bytes. These inputs belong to the Attempt. They do not enter the Case definition of a Pin. The Store keeps each Attempt's results in its own directory.

- Code Graders share a digest of the normalization version and the ordered Tool names of every Fake Server. The trace lists the Tools of a server outside the Server Set too. Each Code Grader combines this digest with its ID and the digest of its source, imports, and shared files in `+graders/`. A Code Grader with `cache: false` has no digest. It runs again on the stored Session.
- Judges on the same Harness share a digest of the rendering and normalization versions, system prompt, judge Harness, and its settings. Each Judge combines this digest with its ID, rubric, overrides for that Harness, and effective Vote count. Editing one rubric invalidates only its own Votes. The Store keeps each verdict and its rationale. Changing `weight`, `zeroOnFailure`, `enforcement`, or the rule that tallies the Votes runs no Judge again. Each of them applies to the stored verdicts. The same holds for a stored score.
- `role` and `triggers` are no part of any key. They change only the reading of the report.
- The globs are no part of any key. A subset reuses the Runs of the whole Suite. The whole Suite reuses the Runs of a subset.
- The keys hash relative paths and contents. They contain no absolute path and no time. Source files hash with LF line endings. Clones on different machines and operating systems therefore compute the same keys and Case definitions. A Pin thus compares in every clone.
- The digests of each Fake Server, `+world.ts`, and `+graders/` also cover the files that their modules import from elsewhere. An import counts directly or through other modules. Examples are a shared `_shared/dates.ts` and project code outside the Suite. Discovery records the resolved imports and the digests of the modules as it loads the Suite. The digests cover which module each import reached. A dependency first loaded during a call escapes that recording. The digests do not cover Ascendo, files below `node_modules`, or a file that a module reads without an import. A change there needs `--refresh`.
- Before any Session, the Runner copies each `+workspace/` that a selected Case starts from to `+workspaces/<index>/` of the temporary directory. It copies each one once per Invocation. The key covers the files of that copy. An edit during an Invocation thus changes neither a Session nor a key. A link is copied as what it points at. No Session thus reaches a file that its key does not cover. The copy keeps the permissions. A Session can thus write to its own copy of it.

No key covers the version of a Harness or of Ascendo. For the Claude Harness, that is the Agent SDK version, which pins Claude Code. An upgrade thus reuses the Store:

- Each stored Session and each Recording holds the version that ran it and those of the Turns that it continues. Each judgement holds the version that cast its Votes.
- A Run has a Version Mismatch when one of these versions is not the current one. An older or a newer version both count.
- A Plugin edit after an upgrade reruns only the Plugin Condition. The Verdict then compares it with a Baseline Condition with a Version Mismatch.
- A Version Mismatch changes no exit code and permits reuse. The warning remains until the affected Runs run again.

### Generations

Each stored Attempt records its Observation at the time of the Run in `observed` of its `session.json`: the Plugins that it observed Whole in `whole` and the digest of each Excerpt that it observed in `excerpts`. The same map holds the digest of each executed handler by its Suite path `+servers/<server>/<tool>/+handler.ts`. A fault or invalid input skips the handler. A handler that returns a Tool error still counts. A Recording stores the same evidence in `meta.json`. A Plugin that it observed Whole counts as the ID `<plugin>:*` with its full digest. The Attempt also records each Pessimization in `pessimized` and each Disclosure in `disclosed`.

A Generation is a number below its Chain: `1`, `2`, and so on. Its number says nothing about the state of the Plugins. The directory of a Chain lists its Generations. The Store therefore needs no index.

`--refresh` replaces the evidence of a Chain. Before the first Session of the Chain runs, it deletes every stored Generation of the Chain with the raw logs of its entries. The Chain then starts at Generation 1. No old Generation is left for a later Run to fall back to.

An Invocation chooses one Generation for each Chain. It memoizes the choice by Chain Key. Every Attempt of the Chain uses it, those of the Second Wave included:

1. Read the record of every stored Attempt of every Generation once. Errored Attempts count too. An errored Attempt runs again. It still ran. It may have read an Excerpt before it failed. Leaving it out would hide that Runs reach the Excerpt.
2. A Generation is **valid** when every observed Excerpt and every handler that ran in any of its Attempts still has the same digest. An Attempt whose record is unreadable leaves its Generation invalid.
3. In the Plugin Condition, a valid Generation also needs at least 3 completed Attempts: the First Wave. Errored Attempts do not count toward it.
4. The valid Generation with the most completed Attempts wins. A tie goes to the lower number.
5. Without a valid Generation, the Chain starts the Generation after the highest one. A new Generation starts empty. Sessions of two plugin states thus never mix.

A joining Attempt of the Second Wave observes the current digests. They equal those of the Generation because the Generation is valid.

The Baseline Condition loads no Plugin. Its Sessions still record executed handlers. Its Generations need no minimum of completed Attempts.

A Turn chooses the Generation of its Chain the same way, once for each Invocation (see [Conversations](#conversations)).

### Whole-Case Invalidation

An edit to an observed Excerpt or an executed handler invalidates the entire Generation of that Condition. If no other Generation matches, the Condition starts a new one. Rerunning only the affected Attempts would bias the Case toward the old Plugin. Whether a Run reads a file is decided before it sees the file. A fresh rerun of an affected Attempt may therefore skip the file. The edited path then ends up under-represented.

### The First Wave as a Minimum

Reuse still depends on the samples that it reuses. Take a Case whose Runs reach an Excerpt with probability $p$. Take an edit of that Excerpt. With $N$ stored Attempts, none of them read the Excerpt with probability $(1 - p)^N$. The Case is then reused. Its samples hold no Run of the edited branch. Over chance, its pass rate is off by

$$\text{bias} = (1 - p)^N \cdot p \cdot (q_{\text{skip}} - q_{\text{new}})$$

Here $q_{\text{skip}}$ is the pass rate of the Runs that skip the Excerpt. $q_{\text{new}}$ is that of the Runs that read the edited Excerpt. The worst case over $p$ is $\frac{1}{N+1} \left(\frac{N}{N+1}\right)^N |q_{\text{skip}} - q_{\text{new}}|$:

| N Attempts | 1    | 2    | 3     | 4    | 5    | 7    | 10   |
| ---------- | ---- | ---- | ----- | ---- | ---- | ---- | ---- |
| max bias   | 0.25 | 0.15 | 0.105 | 0.08 | 0.07 | 0.05 | 0.04 |

A Generation of the Plugin Condition is therefore reused only with the 3 completed Attempts of the First Wave. Its worst case of 0.105 is just above $\delta = 0.1$ of the Pin. It assumes the least favourable $p$ and an edit that turns the branch from always passing to always failing. In that worst case, a true drop of about 0.2 can still read `SUSTAINED`.

### Deliberate Invalidations

Each rule below makes more of a Case stale than its reads prove. Each one errs on the side of a rerun. The first three change the Chain Key. They show in no warning. The `inputs` of the report hold the current surface digest and scope digest of each Plugin. `generations` gives `new` as the reuse of each Chain that such a change started. Each other rule makes a Plugin Whole. The reporters show it as a Pessimization of the Run with its reason.

- A change of the Surface of a Plugin reruns every Case that loads it. The Surface reaches the context of every Session that loads the Plugin. No Observation can rule it out.
- A change of the scope digest starts new Chains for every Case of the Harness that loads the Plugin. The old Observations name Excerpts of the old shape. A reuse by them could miss a change.
- A Plugin that runs code in every Session, such as through hooks, makes every Plugin of the Plugin Set Surface in full. A process of the Plugin can read the files of every Plugin of the Session. Ascendo cannot see these reads.
- A Session that loads an Excerpt that runs code, such as a skill with an inline shell command, observes every loaded Plugin Whole (`executes`). The code can read every Plugin.
- A call or an output that names a file that is not inert observes every loaded Plugin Whole (`file`). The file can be a script or data that a script reads. A script that `dangerouslyDeclaredReads` declares is the exception. A mention that names a declared script and a file that no entry declares is still `file`.
- A marker that no path of a Plugin follows and a `..` after the start of a marker observe every loaded Plugin Whole (`unexplained`). Either can reach the Root of any Plugin.
- A call that names a Plugin through its Root, a directory, a glob, or a variable observes that Plugin Whole (`unexplained`). Ascendo cannot tell which files it reads. A Root without a separator after it also observes each Plugin whose Root extends it Whole, such as `tracker-v2/` for `tracker*`.
- A Plugin whose loaded content the Harness cannot map to an Excerpt is Whole (`unmapped`). A name of a skill or an agent that no Plugin Scope explains observes every loaded Plugin Whole (`unmapped`).
- An opaque Session observes every loaded Plugin Whole (`opaque`). The Harness cannot account for each of its tool calls.

Only `dangerouslyDeclaredReads` makes less of a Case stale than its reads prove. A Session that names a declared script observes the on-demand Excerpts of every file that the declaration reaches. It records a Disclosure with the call or the line of output (see [Attribution](./src/run/observe/ARCHITECTURE.md#attribution)). The reporters show each Disclosure as a warning of the Run. An edit of a file that the script reads but the declaration misses can cause Ascendo to reuse outdated evidence.

### Private Data

The Runner replaces values that it knows exactly in text that Ascendo writes. It never inspects or changes a Workspace file or a database. The author of the Suite decides what reaches those. The Runner replaces each value before the text reaches the Store:

- **Directories.** Placeholders replace the temporary directory of the Invocation, the working directory, the home, the state directory, the Plugin Roots, the home of the user, and the project directory. Each spelling of a path has a placeholder of its own. No directory is exempt except the root of a file system. The root is a part of every path.
- **Names.** Placeholders replace the user name and the host name as whole words in any letter case. The host name also counts without its domain.
- **Credentials.** `{{ascendo:credential}}` replaces the API key or the token that the Harness signs in with. This covers what the Harness reports, the record of each tool call, and what a Judge reports. The Harness replaces it in the raw log. A Tool handler still receives the arguments that the agent sent.

A reader gets the directories and the names of its own user back in the same spelling and the same letter case. An unusual letter case comes back as the name itself. Code Graders, Judges, and reports thus read real paths. The directories of the Session keep their placeholders for every reader. They no longer exist. Nothing brings the credential back.

The Resume Data has no placeholders. Any change in it would cost the reasoning. It never leaves its machine.

Evidence whose Workspace changes include `.git`, `.gitignore`, or `.gitattributes` goes to `.ascendo/+local/+evidence/`. Git interprets these names at every depth. It would then leave out other files of the Evidence.

The Runner replaces locations in the text of a Pessimization or a Disclosure before it writes the text as JSON. A path that the text escapes itself, such as one in a string of a script, is then still found.

### Writes

Every change of the Store becomes visible through one rename on the volume of the Store. A reader thus never sees half of an entry. Windows refuses to rename a directory that holds an open file. It also refuses to rename a file onto one that is open. The rules below keep every rename away from the open files of other processes. A virus scanner can still hold a new file open for a moment. Each move on Windows thus tries again for up to a minute while its destination stays absent. An earlier rule takes precedence over a later one:

1. A new entry is written below `staging/` of the Store. It then moves to a path that does not exist yet. Attempts, grades, judgements, Recordings, marks, and plans are written this way. No reader can hold such a path open.
2. Nothing replaces an entry that an Invocation reads without a lock. A plan is such an entry. Its key covers the marks of the Generations of its First Wave. `--refresh` thus stores its plan under a new key. Two Invocations can store one plan at once. The plan of the first one stays.
3. Only the holder of a lock that every reader of an entry takes replaces or deletes the entry. The old entry first moves below `staging/` and is deleted there. A replacement then moves the new entry into place. A reader sees the old entry, the new one, or none between the two moves.
4. An interrupted write leaves its entry below `staging/`. No listing of a Chain sees it. `asc clean` deletes it.

- Only finished Sessions and finished grades are stored. A Session is stored as soon as it ends. That is before grading. A stop during grading therefore keeps it. The next Invocation only grades it again.
- An Attempt whose Session ended with an error result is never reused. The next Invocation runs it again. Its error can come from the Harness, the API, or the network. The new Session replaces the Attempt, its grades included. A Plugin Generation with fewer than 3 completed Attempts is not reused at all. Its Chain starts a new Generation (see [The First Wave as a Minimum](#the-first-wave-as-a-minimum)).
- The stored Session of a Recording, the native evidence, the main conversation, and the record have the temporary directory of the Invocation, the working directory, the home, the state directory, and the Plugin Roots replaced by the placeholders of Recordings. A path above the temporary directory of the Invocation, such as the temp directory of the OS, keeps its spelling. Files that the agent wrote into the Workspace, rows in the databases, and the rationales of grades and judgements keep their paths.
- The call or the line of output of a Pessimization or a Disclosure is stored with the Attempt like its transcript. The Store scrubs its text of the locations of the Session before it writes the text as JSON. A path that the text escapes itself, such as one in a string of a script, is then still found.
- Nothing that Ascendo stores of a Session holds the credential of the Harness. A Session can still find it. `{{ascendo:credential}}` therefore replaces its exact value. The Runner replaces it in what the Harness reports, in the arguments of each tool call, in the files of the Workspace, and in what a Judge reports. This happens before the Graders run. The Harness replaces it in the raw log. An encoded credential, such as Base64, does not match.
- The raw SDK stream of each Recording, agent Session, and Vote goes to `.ascendo/+local/+logs/<harness>/`. Its path there is the path of its entry below `store/<harness>/`: `raw.jsonl` for a Recording or an Attempt and `<vote>.jsonl` for a Vote. The local logs remain available for debugging. Each Attempt and Recording stores a scrubbed copy of its stream in `log.jsonl`. Its `evidence.json` maps thread IDs to numbered files in `transcripts/` by array position. It also holds the skill runs and Fake Server calls. Attempts and Recordings store the main conversation in `messages.jsonl`. A Recording keeps a separate portable `session.jsonl` for resumption. A code Grader derives the trace in memory from the stored evidence.
- An Invocation deletes no entry that it does not replace, except the Generations of a Chain that `--refresh` replaces. An entry of an older Chain Key stays in the Store until `asc clean` deletes it (see [Results](#results)). No read finds it until its inputs return, such as after a revert or a switch of branches. Without `--refresh`, every Generation of a Chain stays too. The lookup finds an old one again when its Observations hold, such as after a revert.

## Listing Pending Cases

`asc list [globs...]` lists each Pending Case once. A Case is pending when a Harness needs a new agent Session in either Condition. This includes Cases that have never run. A Version Mismatch or regrading alone does not require a new agent Session.

The command applies the selection and Generation rules of `asc run full` without starting Sessions, grading, or writing evidence. A missing Recording makes every selected Case that continues it pending. The chosen Generation must hold a completed Attempt at each position of the First Wave and any stored Second Wave plan for the selection. The listing cannot predict a new Second Wave.

## Concurrency

Several commands can run in one checkout at the same time. Two Invocations of `asc run` share the Store. Each reuses what the other stored. `asc clean` and each change of Pin selection run alone. File locks of SQLite keep them apart. Only SQLite opens a lock file. A connection holds its lock in an open transaction. Closing the connection or ending the process releases the lock. The journal of each lock stays in memory. Each lock thus stays one file.

| Lock     | File                                        | Holder                                               | Mode      | Held                                                                                        |
| -------- | ------------------------------------------- | ---------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------- |
| Checkout | `.ascendo/+lock`                            | `asc run`                                            | shared    | from before its first read of the Store until after its last write, its HTML pages included |
| Checkout | `.ascendo/+lock`                            | `asc pin list`                                       | shared    | through the listing                                                                         |
| Checkout | `.ascendo/+lock`                            | `asc list`                                           | exclusive | through the inspection of all Chains                                                        |
| Checkout | `.ascendo/+lock`                            | Pin writers                                          | exclusive | through validation and publication of the selection                                         |
| Checkout | `.ascendo/+lock`                            | `asc clean`                                          | exclusive | from before it lists anything until after its last deletion                                 |
| Chain    | `store/<harness>/turns/<chain-key>/lock`    | the Turn of an Invocation                            | exclusive | from the read of its Generations until it copied its Recording                              |
| Chain    | `store/<harness>/sessions/<chain-key>/lock` | the Attempts of one Wave of a Chain of an Invocation | exclusive | from the read of its Generation until the Sessions and grades of the Wave are stored        |

- `asc run` and `asc pin list` wait for an exclusive holder to release the checkout.
- `asc list`, `asc clean`, and Pin writers fail at once if another command holds the checkout.
- A lock request of SQLite with a timeout blocks the event loop. Every wait therefore requests its lock with no wait. After each refusal it waits 1 s. On Windows, each refused request itself blocks the event loop for about 31 ms.
- Each Chain acquires one lock per Wave after its prerequisite Recording is available. It selects the Generation once and releases the lock after all its Sessions and grades settle. The lock is free between Waves.
- An Invocation reads the Chain right after each grant. The first grant chooses the Generation. `--refresh` deletes the old Generations inside it. The first grant also writes a random mark into the Generation unless it has one. A later grant, such as that of the Second Wave, reads the Attempts of the same Generation again. It checks the Observations of all newly stored Attempts before it reuses them. An unreadable or changed Observation stops the Invocation to prevent a mix of incompatible Attempts. Another Invocation can delete the Generation in between, such as with `--refresh`. It can also start a new one of the same number. Either way the mark differs. The Invocation then stops with an error. Its Waves would otherwise mix two Generations.
- A stored Session never changes. A continuing Case thus reads its Recording without a lock. An Invocation with `--refresh` can delete the Recording meanwhile. The Case stops with an error if it still needs a deleted file.
- Only `asc clean` deletes the lock file of a Chain, under its exclusive lock of the checkout. Nothing holds a lock of a Chain then. Nothing deletes the lock file of the checkout.
- The locks of SQLite hold on local disks only. `.ascendo/` must not lie on a network file system.

### Order of Operations

Each rule closes one race:

- A run takes the lock of the checkout before its first read of the Store. A run that read first could choose a Generation that a clean then deletes.
- A run releases the lock of the checkout only after its last write. A run that released it earlier could write into a Chain that a clean is deleting.
- A clean takes the lock of the checkout before it lists anything. A clean that listed first would delete by a listing that a run has changed since.

```mermaid
sequenceDiagram
    participant First as asc run
    participant Lock as .ascendo/+lock
    participant Clean as asc clean
    participant Later as later asc run
    First->>Lock: request shared
    Lock-->>First: granted
    Clean->>Lock: request exclusive with no wait
    Lock-->>Clean: refused
    Note over Clean: fails with an error
    First->>Lock: release after the last write
    Clean->>Lock: request exclusive with no wait
    Lock-->>Clean: granted
    Later->>Lock: request shared
    Lock-->>Later: refused
    Note over Later: waits 1 s after each refusal
    Clean->>Lock: release after the last deletion
    Later->>Lock: request shared
    Lock-->>Later: granted
```

Two runs of one Chain take turns. The second reuses what the first stored:

```mermaid
sequenceDiagram
    participant A as asc run A
    participant Lock as sessions/{chain-key}/lock
    participant Chain as sessions/{chain-key}
    participant B as asc run B
    A->>Lock: request exclusive
    Lock-->>A: granted
    A->>Chain: read the Generations and choose Generation 1
    B->>Lock: request exclusive
    Lock-->>B: refused
    Note over B: waits 1 s after each refusal
    A->>Chain: store Attempts 1 to 3 and their grades
    A->>Lock: release after the First Wave
    B->>Lock: request exclusive
    Lock-->>B: granted
    B->>Chain: read the Generations and choose Generation 1
    Note over B: reuses Attempts 1 to 3
    B->>Lock: release after the First Wave
```

### Deadlocks

- Take the lock of the checkout before any lock of a Chain.
- A job takes the lock of its Chain before it asks for a slot.
- A job holds at most one lock of a Chain. It never waits for another lock while it holds one.
- A Case that continues a Turn waits for the Recording of the Turn. The Turn takes its lock, records, copies its Recording, and releases the lock. Only then does the Case take the lock of its own Chain. A Turn that continues a Turn waits for its parent the same way.
- A job that holds a slot never waits for a lock.

Every holder of a lock of a Chain thus waits only for slots of its own process. No holder of a slot waits for a lock. No cycle of waits can form.

```mermaid
sequenceDiagram
    participant Case as Attempt of a Case
    participant Turn as Turn
    participant TurnLock as turns/{chain-key}/lock
    participant CaseLock as sessions/{chain-key}/lock
    Case->>Turn: wait for the Recording
    Turn->>TurnLock: request exclusive
    TurnLock-->>Turn: granted
    Note over Turn: reuses or records the Recording in a slot, then copies it
    Turn->>TurnLock: release
    Turn-->>Case: the Recording
    Case->>CaseLock: request exclusive
    CaseLock-->>Case: granted
    Note over Case: runs its Session in a slot, then grades it
    Case->>CaseLock: release
```

## Stops

A stop ends the Invocation early. The report is still written. It lists each Run as `completed`, `errored`, or `interrupted`. Its `stopped` field gives the reason. A Run is `interrupted` when the stop ended its Session or its grading.

The Verdicts of a stopped report count only the Runs that finished. A stop can drop single Runs or whole Cases. A partial Verdict can therefore differ from the final one in either direction. It is not final. The next Invocation reuses the finished Runs from the Store and completes the others. A rerun thus adds the missing Runs and draws no new sample of the finished ones. In the Plugin Condition, this holds only for a Generation with at least 3 completed Attempts. A Chain with fewer starts a new Generation and runs the First Wave again (see [The First Wave as a Minimum](#the-first-wave-as-a-minimum)).

- `interrupt`: Ctrl+C.
- `rate_limit`: a Session of a Harness reported that a rate limit rejected it. The stop ends only the Sessions of that Harness. No Session of it waits any longer. Its running Sessions end. The other Harnesses run on. The report gives the limit and its reset time. The next `asc run` repeats only what the stop cut off: the Sessions that had not finished and the grades of the Sessions that had. A Plugin Generation with fewer than 3 completed Attempts runs again as a whole.
- `error`: a failure in user code or in Ascendo. Every other Session of every Harness ends. The report carries the error.

## Results

Below each lifecycle of `.ascendo/`, each Harness has a directory of its own named by its ID. The HTML pages of every Harness sit below `+html/+harnesses/` beside the assets that they share:

```mermaid
flowchart TB
    root[".ascendo"]
    ignore[".gitignore: ignores everything but the pins"]
    checkout["lock: the lock of the checkout"]
    pins["pins/{harness}/: immutable Pins and current"]
    store["store/{harness}: the Store"]
    plans["plans/{plan-key}.json: the planned Runs of a Role"]
    turns["turns/{chain-key}/{generation}: the Recording of a Turn"]
    sessions["sessions/{chain-key}/{generation}/{attempt}: an Attempt"]
    marks["sessions/{chain-key}/{generation}/mark: the random ID of a Generation"]
    locks["turns/{chain-key}/lock and sessions/{chain-key}/lock: the lock of a Chain"]
    grades["grades/{grade-key}: a stored score"]
    judgements["judges/{judgement-key}: the Votes of a Judge"]
    staging["staging/{uuid}: an entry while it is written or deleted"]
    local["local: output that is cheap to rebuild"]
    types["types: the generated types"]
    reports["reports/{harness}/{startedAt}-{mode}-{id}.json"]
    pages["html/harnesses/{harness}/{startedAt}-{mode}-{id}.html"]
    assets["html/assets: the shared script and stylesheet"]
    logs["logs/{harness}: the raw SDK streams"]
    root --> ignore
    root --> checkout
    root --> pins
    root --> store
    root --> local
    store --> plans
    store --> turns
    store --> sessions
    store --> marks
    store --> locks
    store --> staging
    sessions --> grades
    sessions --> judgements
    local --> types
    local --> reports
    local --> pages
    local --> assets
    local --> logs
```

`.ascendo/.gitignore` ignores everything in `.ascendo/` but itself and `pins/`.

### Report

The suite report of each Harness is a versioned JSON document that `@ascendo/reporter` defines and validates. The consumer renders it.

- The report ID is 32 lowercase hexadecimal characters from 16 random bytes. It is random in every position. Any prefix of it is thus as unique as its length allows.
- `startedAt` is the start of the Invocation.
- The report holds the Mode and the globs that selected its Cases. The globs are empty for the whole Suite.
- `cases[].enforcement` retains the absolute failure-limit arrays and adds `comparisons` when nonempty. Each comparison records `grader`, Suite-relative `source`, leaf `policy`, normalized `limit`, and `decision` (`passed`, `failed`, `unresolved`, or `cleared`). Passed and failed comparisons include signed rate `change`. Unresolved comparisons include `reason`. A requirement that fails even at a perfect Plugin pass rate includes `reason: unattainable` and the maximum possible Change in `ceiling`. The ceiling for `minPassRateChange` is 1 minus the observed Baseline rate. For `maxEffectDrop`, subtract the pinned Plugin Effect from that ceiling. Unresolved reasons are `incomplete-plugin`, `incomplete-baseline`, `missing-pin`, `unmatched-case`, `missing-pinned-plugin`, and `missing-pinned-baseline`. Only completed Grader tallies count. A missing required tally or incomplete current evidence is unresolved. Findings do not change scoring, Verdicts, caching, or Waves.
- It holds every Run with every Grader score, rationale, and Vote. It holds the Triggers that fired.
- `generations` of each Case gives the Generation that each Condition used and `reuse`: the reason that the Invocation reused its stored Attempts or ran them again. The reuse `changed` lists in `excerpts` the changed Excerpts of the closest stored Generation as `<plugin>:<part>:<path>`. It names `<plugin>:*` for a Plugin that a Session observed Whole. A changed handler or one of its dependencies appears as `+servers/<server>/<tool>/+handler.ts`.
- `pessimized` of each finished Run gives every Pessimization of its Session and of each Recording that it continues: the Plugin and the reason. A Pessimization of the reason `unexplained` or `file` also gives its `cause`: the call or the line of output that caused it. The `kind` of a cause is `call` or `output`. Its `text` is redacted. A Pessimization of a Recording names the Turn as `<conversation>/<turn>`. Its cause is not in the transcript of the Run.
- `disclosed` of each finished Run gives every Disclosure of its Session and of each Recording that it continues: the Plugin, the declared scripts that the cause names in `files`, and the `cause`. The cause has the form of the cause of a Pessimization. A Disclosure of a Recording names the Turn the same way.
- `reused` of each finished Run and of each Grader score says whether the Session, the score, or the Votes came from the Store.
- `versions` of each finished Run gives the Harness versions that ran its Session and those that cast its Votes. `stale` indicates a Version Mismatch.
- The Session details of the agent and of each Vote give the model, the outcome, the turns, the duration, the errors, the cost, and the input, output, cache-read, and cache-creation tokens of each model. They hold only what every Harness reports. The cost appears only when the Harness prices the Session.
- The report holds the settings of each model. `settings.votes` gives the Suite default. The length of `votes` on each finished Judge grade gives the effective count.
- `versions` of the report gives the current versions of the run Harness and of the judge Harness. `stale` lists each Condition with a Version Mismatch. It gives the affected Run count, the finished Run count, and the other Harness versions.
- Each Case has its Role, its flags, its Trigger counts, its Baseline aggregates, and its difference.
- A Verdict that counts any Cases that continue a Turn gives their count in `recordings.cases`. Its `recordings.roots` counts distinct first Turns among those Cases. Each has one Recording per Condition. `recordings.largest` counts the most Cases that descend from any one first Turn. Its share of the Verdict uses all counted Cases as the denominator. Branches of the same first Turn share its Recording. Each comparison with a Pin counts only its own matched Cases with completed Runs on both sides.
- When counted Cases share a first Turn, the Verdict spans Newcombe and the [bound across starts](./src/run/score/ARCHITECTURE.md#shared-recordings). Otherwise it spans Newcombe and the paired interval when available. Each standalone Case counts as one start. Every Case keeps the same weight in `estimate`.
- Each expected or unexpected Trigger gives `fired` over completed Plugin Runs. The mean scores `firedMean` and `skippedMean` each appear only when their group has a completed Run. The difference between these means can reflect which Runs fired the Trigger. Every completed Run still counts toward the score of the Case.
- The aggregates cover each Grader, each Case, and each Role (see [Scoring](./src/run/score/ARCHITECTURE.md)). Targets must gain and Canaries must hold. No aggregate therefore mixes the two Roles. Every counted Case counts equally in the aggregates of its Role.
- `verdicts` gives each Role that has a Case its test, its margin, its counted and left-out Cases, the mean score of each side over the counted Cases, the estimate, the interval, the Verdict, `detectable`, and `waves`: the planned Runs per Case and the reason that the Waves of the Role stopped. A Role whose Harness stopped before the decision of its Role has no `waves`. With `max-runs`, `waves` also gives `needed`: the fewest Runs per Case whose predicted interval reaches the target. With `fell-short`, it gives `needed` when some number of Runs reaches the target.
- `confidence` is the confidence of each interval. `power` is the power at which each `detectable` is computed. `sizing` is the rule of the Waves: the First Wave, `maxRuns`, and the target. `maxRuns` is the First Wave in `lite`. The Verdict interval determines `detectable`. Wave planning also checks the paired spread when Cases share a start. The stop reason and `needed` refer to that potentially wider planning interval.
- `inputs` holds the Harness versions that ran the completed Sessions of each Condition and those that cast their Votes, the digests of each Plugin of the Plugin Source, the run settings, and the definition, the Plugin Set, and the shared files of each Case. A Pin of the report holds them. Of each Plugin, the Pin keeps only the full digest.
- With a Pin, `pin` gives the ID and `startedAt` of the pinned report, the inputs that changed, the `changed` Cases, and the Verdicts of each Condition against the Pin.
- `pin.graders` holds the available Grader tallies of matching Cases by ID. Each Condition lists the Grader ID, completed Runs, passes, and score total. The Changes Since Pin view compares each Condition when both evaluations have completed Runs for it. Comparing Plugin Effects requires completed Runs for both Conditions in both evaluations.
- `pin.cases` holds the Plugin tally for each matching Case by ID. Its optional `details` holds `passes`, `finished`, and `triggers`. Both reporters compare pass rates only with completed Runs on both sides. A passing majority is lost when more than half passed before and at most half pass now.
- `cost` is what this Invocation spent on agent Sessions, Votes, and Recordings. Each of the three kinds gives its input, output, cache-read, and cache-creation tokens.
  - The Votes count toward the report of the Harness whose Runs they grade. They run on the judge Harness. The agent Sessions and the Recordings run on the run Harness.
  - A Harness without a price for a model reports tokens and no dollars. Each kind therefore gives `costUsd` only when every Session of that kind reported a cost. A partial sum would understate it.
  - Every Session that ends with a result adds its own tokens and cost when it reports the result. This also holds for a Session whose Run a stop ends later, whose Vote fails, or whose Harness fails after the Session ends.
  - A Session can report a result more than once, such as when a background task wakes it after its first result. Each result is a running total. Each result thus adds only what the Session spent since the result before it.
  - A Session that continues a Recording counts only what it spent itself. The Recording is thus not counted twice. The Session details give the same own cost and tokens.

Each Invocation adds a report. Only the clean operation deletes one. It deletes reports, raw logs, and leftover Pin writes below `.ascendo/+local/`. It deletes every leftover below `staging/` of each Store. It keeps the Pins: they are the deliberate reference. Retaining a new Pin needs a local report. Listing and selecting retained Pins need neither reports nor the Store. Only the sync operation owns the generated types. The clean operation therefore keeps them.

### Cleaning

The clean operation never asks a question. Each kind names one thing to delete. The kinds go from what costs nothing to get back to what costs the most:

| Kind          | Deletes                                                                                                                                                                      |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `logs`        | everything in `.ascendo/+local/` except the Evidence, the Resume Data, and the generated types, each part of a Session without a record, and abandoned temporary directories |
| `unused`      | each Session whose Chain Key `asc run full` of the whole current Suite would not compute                                                                                     |
| `superseded`  | those and each Session of a Chain in use that the next Invocation would not reuse                                                                                            |
| `transcripts` | the Evidence and the Resume Data of every Session                                                                                                                            |

A plan lists the paths of a kind before anything is deleted. The measurement of all kinds reads the same plans. It thus shows what a deletion would free. `logs` names what it keeps. A new directory in `+local/` is therefore cheap to rebuild unless someone lists it.

A temporary directory with a random name holds its own lock file. `logs` deletes a temporary directory of any project when nothing holds its lock.

The operation keeps the Pins and the generated types. For `unused` and `superseded`, it computes the Chain Keys with the planning pass of `asc run`. It runs no Session and starts no Harness. A Case that continues a Turn has a Chain in use below each kept Recording of the Turn. A Harness that the configuration no longer lists has no Chain in use.

`superseded` gives up the reuse after a revert to free disk. The operation leaves what the deleted Sessions of a kept Chain observed in `+reached/`. In a shared cache, a deletion reaches the team with the next commit. A Session that a teammate still needs on another branch then runs again there.

## Generated Types

TypeScript cannot read the file system. The sync operation writes the declaration of the Fake Servers to `.ascendo/+local/+types/`. It augments the registry of servers in `@ascendo/core` with the schema module and the Tool modules of each Fake Server. The World, the Grader context, and the presets get their types from it. The declaration also references the default export of `+config.ts`. Its `database` determines the type of `db` for Tool handlers, Resource readers, and Graders. Omitting the adapter selects raw SQLite. A change to the adapter needs no new sync.

- The generator does not use the TypeScript API. It lists the server directories and their files. It writes `typeof import(...)` references.
- The generator uses the subpath imports of `package.json` for the specifiers when an entry covers the file. Otherwise it uses relative paths. The output is inside the project root. TypeScript therefore resolves its subpath imports against the project `package.json`.
- The project `tsconfig.json` must include `.ascendo/+local/+types/**/*.d.ts`.
- The types are not committed. `asc sync` rebuilds them in milliseconds.
- The sync operation fails when the Suite is not a directory.
- Each sync replaces the generated declaration atomically. If two syncs overlap, the last replacement wins.
- It also writes two files for Git. Every sync rewrites them. The author does not edit them.
  - `.ascendo/.gitignore` follows from `--share`.
  - `.ascendo/.gitattributes` keeps Git from changing line endings in the cache. It also marks the cache as generated. GitHub then collapses it in a diff.

## Errors

An error that a suite author can fix extends the base error of core. Any other error is a bug in Ascendo. Its message states what went wrong. Its `cause` holds the details. A failure in user code is wrapped with its context:

- A Grader names the Case, the Condition, the Attempt, and the Grader.
- A Tool handler names the server, the Tool, and the call.
- A Judge names the Judge and the Vote.

- A Tool handler that throws ends the Session. So does one that returns neither a string nor what the context helpers build. The error stops the Invocation instead of the agent seeing a Tool error.
- A Recording whose Session ended with an error stops the Invocation. Such a Turn cannot be the start of later Turns or Cases.
- A Plugin Scope that rejects a Plugin rejects it for its Harness only. The error names the Harness and the Plugin. Its cause is the rejection. A Suite without that Harness never sees the rejection.
- A broken Pin stops the Invocation before any Session. It therefore costs nothing.

The formatted chain gives the message of each error that the author can fix, a schema error as its readable issues, an operating system error as its message, and any other error with its stack. Such an error comes from user code or from a bug.
