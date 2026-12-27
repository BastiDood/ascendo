# Claude Code Harness

This package is the Harness of Claude Code through the Claude Agent SDK. It derives the Plugin Scope of each Plugin as Claude Code reads it. It runs each Session in isolation against the Fake Servers. It reports the reads and the Triggers of each Session to the Runner.

## Settings

The Harness takes optional `model`, `effort`, `thinking`, `maxTurns`, `maxBudgetUsd`, `tools`, and `allowedDomains`. Its `id` defaults to `claude`. A Suite that runs two Claude Harnesses gives each its own `id`.

Agent Sessions default to `claude-sonnet-5-6` with `medium` effort. Votes default to `claude-haiku-5-5` with `low` effort. Without `judge`, the Harness judges its own Runs with the Vote defaults. When a Suite sets `judge` to a Claude Harness, the options of that Harness can override `model`, `effort`, `thinking`, `maxTurns`, and `maxBudgetUsd` for Votes. Votes keep their fixed built-in tools.

`allowedDomains` lists exact hostnames for sandboxed shell commands. The Harness lowercases, deduplicates, and sorts the hostnames before execution and reuse checks. Sandboxed shell commands default to offline access. A Case inherits the setting unless it replaces it for both Conditions. With `null`, the `auto` classifier reviews hosts that a command requests. Votes reject the setting.

An agent Session gets the `tools` of the Case whose message it answers in place of the selection of the Harness. Both Conditions use the same selection.

- Omission on the Harness or an explicit `default` leaves the Claude Code defaults in place.
- A list selects exactly those built-ins. An empty list removes them all. `{ except: [WebSearch, WebFetch] }` removes the named tools from the defaults.
- Only canonical built-in names from the Agent SDK catalog are accepted. Discovery rejects MCP names, wildcards, and permission rules. The Harness checks the selection against the tools in the initialization message. A mismatch fails the Invocation.

Selection leaves the Server Set and the permission mode unchanged. It grants no approval. A `WebSearch` or `WebFetch` call can send data outside the Session. The network restrictions on shell commands do not confine these tools. The transcript records main thread tool uses even when the call fails.

## Fake Servers

The Harness runs the Fake Servers in its own process. It registers each one as an in-process MCP server under its server ID. Its tools are therefore `mcp__<server>__<tool>`. The Harness serves the JSON Schemas of each Tool unchanged. If the Fake Server has a Resource catalog, the same server lists and reads its Resources.

## Plugin Condition

The Plugin Condition loads the Plugin Copy in place at no cost per Session:

- The settings of the Session name the Plugin Copy as a `directory` source in `extraKnownMarketplaces`. They enable each Plugin of the Plugin Set in `enabledPlugins`. Claude Code then applies the marketplace entries.
- `strictMcpConfig` keeps out every MCP server that the Plugins and their entries declare.
- A Plugin that no marketplace lists loads through `plugins` with `skipMcpDiscovery: true`. Claude Code then reads none of its MCP declarations.
- Claude Code skips a Plugin that it cannot load. A Session whose `init` message lacks a Plugin of the Plugin Set fails the Invocation. One cause is a marketplace with a name that Claude Code reserves, such as `claude-plugins-official`.
- The Harness rejects a Plugin without `.claude-plugin/plugin.json` and without a marketplace entry when its directory differs from its name. Claude Code names such a Plugin by its directory. A Suite that runs only the Codex Harness loads such a Plugin.

## Plugin Scope

The Plugin Scope reproduces the plugin loader of the Claude Code that the Agent SDK bundles. It reads the listed files and the marketplace entry. It runs nothing. When it cannot tell how Claude Code reads a file, it takes the wider reading: more Surface or code that runs.

The Plugin Scope is strict. It fails the Invocation on a source that Claude Code tolerates but reads otherwise than written:

- a manifest, `settings.json`, or a front matter that does not parse.
- a front matter value of the wrong shape.
- a skill directory with two spellings of `SKILL.md`.
- a spelling other than `SKILL.md` below `skills/`. The same holds at the plugin root when the Plugin has no `skills/`.
- a component file whose extension is not exactly `.md`.
- a preload or an `agent` setting that names no single skill, command, or agent of the Plugin.
- an agent with more preloads than Claude Code takes.
- `settings.json` or a component directory in another letter case.

The error names the Plugin and the file. The Plugin Scope checks a Plugin that runs code too.

A Plugin passes through the Plugin Scope in four steps:

1. **Startup.** Claude Code can start code of a Plugin without a call of the agent. The Plugin Scope lists each such command:
   - the command and the arguments of each shell hook in `hooks/hooks.json`, a manifest, and the marketplace entry
   - a hook file that does not parse, one that names the JavaScript of a mod, and a hook of an unknown kind. No text describes them.
   - `.lsp.json` and a `lspServers` key of a manifest or the marketplace entry, which start language servers
   - a `settings` key of a manifest or the marketplace entry, which can load the body of an agent into every Session

   The files right in `bin/` are the programs that a shell runs by name. A hook that calls an MCP Tool, asks a model, or calls a URL reads no file of a Plugin. The Session reports the tool calls of a hook that starts an agent. The Plugin Scope ignores every other key. Monitors never start under the Agent SDK. A Plugin that names its `skills`, `commands`, or `agents` by path keeps those files Surface. A path that only repeats the scan of the default directory changes nothing. This is the directory itself, a command or an agent right in it, or one skill in it without another `SKILL.md` below. Its files stay on demand. Their names resolve to a Trigger only where they match those of the default directory. A `commands` or an `agents` key of a manifest replaces the default directory. A file that Claude Code then skips has no name.

2. **Excerpts.** Each file becomes what Claude Code loads it as. The body of each skill, command, and agent is an Excerpt that its names invoke. The body of a skill is that of its `SKILL.md`. A command is a skill. The front matter of each of them is Surface. Every file that Claude Code loads on its own is Surface (see [Load Paths](#load-paths)). Every other file is a whole Excerpt on demand. That holds for the scripts, the data, and the other Markdown files of a skill directory. A mention or a declared read observes such a file.
3. **Front matter.** The Plugin Scope reads the front matter of each skill, command, and agent as Claude Code does. It reads `skills` only for an agent.
4. **Code and context.** A skill runs unseen code when its front matter declares hooks. A skill or a command can also embed a shell command that Claude Code runs before the model sees the body. The Session reports each of these commands. Claude Code ignores the hooks of a command and of a plugin agent. An agent includes the skills and commands that it preloads. It can preload only one that the model can invoke and that has a `description` or a `when_to_use`.

The fourth step also decides what loads in every Session:

- A body that Claude Code can load without its name is Surface. Claude Code describes a skill or a command by its body when it has neither a `description` nor a `when_to_use`. It loads one with `paths` on its own. No record tells which Session it entered. The other files of that skill stay on demand.
- The agent that `agent` in the plugin settings names is in every Session. Its body is Surface. Every other agent keeps its body on demand.
- The Plugin Scope still lists each of these bodies as a Surface Excerpt with its names. A name that invokes it thus still resolves to a Trigger. The surface digest covers the body.
- Without `skills/`, Claude Code loads the `SKILL.md` at the plugin root as a skill. The whole file is Surface.
- Two skills or commands that carry one name fail the load. So do two agents. Claude Code would load only one of them. A skill and an agent can carry one name. Claude Code looks them up apart.
- A skill or a command that loads for its `paths` and that declares hooks or embeds a shell command joins the startup. So does a root `SKILL.md` that declares hooks.

### Load Paths

Claude Code reads these files on its own into every Session. Each of them is Surface. Each path matches in any letter case:

- the front matter of every skill, command, and agent
- the bodies that the fourth step makes Surface
- everything at or below `.claude-plugin/`, `plugin.json`, `settings.json`, `.mcp.json`, `.lsp.json`, `hooks/`, `monitors/`, `output-styles/`, `themes/`, and `workflows/`
- every file at or below a `./` path that a manifest or the marketplace entry names outside `source` unless it only repeats the scan of a default directory
- the `SKILL.md` at the plugin root when the Plugin has no `skills/`

A live probe of the Claude Code that the Agent SDK bundles shows what a skill body loads:

- Claude Code reads nothing in a skill directory except `SKILL.md`. Every other file of the directory enters a Session only through a tool call or an `@path` of the typed prompt.
- It substitutes `${CLAUDE_PLUGIN_ROOT}` and `${CLAUDE_SKILL_DIR}` in the body of a `SKILL.md`. No spelling escapes the substitution. `\${...}`, `$${...}`, code spans, and fenced blocks are all substituted. A bare `$CLAUDE_PLUGIN_ROOT` is not substituted.
- The binary also substitutes `${CLAUDE_PLUGIN_DATA}`, `${CLAUDE_PROJECT_DIR}`, `${CLAUDE_SESSION_ID}`, `${CLAUDE_EFFORT}`, `${user_config.*}`, and `$ARGUMENTS`.
- It does not expand `@path` in a skill body.

A substituted path reaches the model as a path below the Plugin Copy. A call that uses it names the Root of the Plugin Copy.

The Roots are the shell spellings of the plugin root and of the skill directory. Claude Code exports neither to a shell of the agent.

## Inline Shell Commands

Claude Code runs a shell command that a skill or a command embeds before the model sees the body. The Session reports each command that ran (see [Observation](#observation)). A body that loads for its `paths` is an exception. No live probe has covered such a load. The Plugin Scope therefore looks for the commands in such a body itself. It finds each one as Claude Code does:

- The block form is the text between ` ```! ` and the next ` ``` `.
- The inline form is a `!` at the start of a line or after whitespace, followed by a command in backticks. Claude Code first blanks every one-line code span that does not follow `!` or a backtick. The command can span lines.
- A fenced code block exempts neither form.

A `!` after a backslash starts no command.

## Observation

The records hold the messages of every thread, subagents included. Claude Code attaches a file that `@path` names in the prompt without a tool call. The prompt thus counts as a call.

Claude Code sends the report of a subagent and the notification of a background command to a thread as a message. The Harness names the sender of each. Observation reads only such a message as an output. A `Workflow` starts agents without an `Agent` tool use. A `SubagentStart` hook names each of them. The Session observes the body of such an agent when a Plugin provides it.

The message stream leaves out three things that can read a Plugin. The Harness gets them in other ways and writes them to the raw log:

- **Shell commands of skills.** A `PreSkillShellCommand` hook reports each shell command that a skill or a command embeds. The paths of the command are filled in. The Session observes the files that the command names. The other files stay on demand.
- **Agents of hooks.** A hook of the type `agent` starts an agent. The `PreToolUse`, `PostToolUse`, and `PostToolUseFailure` hooks report its tool calls. Claude Code gives that agent an ID with the prefix `hook-agent-`. When it loads a skill, every loaded Plugin is Whole.
- **Shell hooks.** The option `includeHookEvents` adds a message to the stream for each hook that runs. The message names the event and not the hook. When any hook of an event runs, the reads of every hook of that event therefore count. The stream leaves out `PreCompact`, `PostCompact`, `StopFailure`, and `Interrupt`. A hook of the Harness reports each of these events.

Nothing reports the hooks of `InstructionsLoaded` and `SessionEnd`. The reads of such a hook count in every Session. The same holds for an event that no live probe has covered, such as `Notification`. The documentation of the SDK claims that the stream reports every event. The probes show otherwise. One table lists every event of the SDK with the source of its report. An SDK upgrade that adds an event fails the type check until the table lists it.

A turn that `CronCreate` or `ScheduleWakeup` schedules never starts. The Session ends with the answer to its only prompt.

`Task` is another name of `Agent`. Each `Skill` tool use and each slash command names a skill or a command. Each `Agent` tool use names an agent. Claude Code looks up skills and agents apart. A name therefore resolves only among the names of its kind, in this order:

1. A name that the Plugin Scope of a loaded Plugin lists observes that Excerpt. The Plugin Scope lists names that Claude Code does not show, such as the `name` of the front matter of a skill.
2. A name that only the `init` message of the Session lists, outside the namespace of every loaded Plugin, belongs to Claude Code or to one of its built-in plugins. It observes nothing. Inside the namespace of a loaded Plugin, a name that its Plugin Scope does not list can still load one of its Excerpts.
3. Any other name observes every loaded Plugin Whole. Claude Code resolves a name that it does not find by its suffix across Plugins.

## Triggers

The Harness reports these records:

- a `Skill` tool use by its `skill` on every thread, subagents included
- an `Agent` tool use by its `subagent_type`
- a slash command that Claude Code expands before the model sees it

A prompt that starts with `/<plugin>:<skill>` runs the skill without a `Skill` tool use. The message stream does not show that expansion. Every Session therefore registers a `UserPromptExpansion` hook. The hook writes the expansion to the raw log and returns nothing. The hooks of the Plugin thus decide as they would without it.

Claude Code names the skill or the agent of a Plugin `<plugin>:<name>`. A command in a subdirectory of `commands/` adds each directory to its name, such as `<plugin>:git:push`. The Harness looks up the whole name among the names of the Plugin Scope. A match gives the record its Plugin and its name within the Plugin. Any other record keeps the whole name. A built-in agent such as `general-purpose` or a built-in command such as `compact` thus has no Plugin.

Claude Code answers a tool use that it rejects or that throws with an error result. Such a tool use is no record when its name matches no Excerpt, such as a skill name without its Plugin. Its name still observes as the Observation describes. A match stays a record. Its call can throw after the subagent has run.

## Isolation

The Harness reads the credential from `ANTHROPIC_API_KEY` or `CLAUDE_CODE_OAUTH_TOKEN` (from `claude setup-token`) when the invocation starts. An API key wins. It also wins in Claude Code. Without either variable, `asc run` fails before any Session.

A Session receives no other variable from the host. The host variables of a desktop app, such as the account e-mail, never reach the model. The environment of a Session is:

- The credential. `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1` keeps it out of the shell commands, the hooks, and the stdio MCP servers of the Session.
- `HOME` and `USERPROFILE` set to the home of the Session. Without them, Claude Code gives its tools the profile of the user. `~` would then reach it.
- `CLAUDE_CODE_TMPDIR`, `TMPDIR`, `TMP`, and `TEMP` set to the temporary directory of the Session. Git Bash on Windows can still mount the host temp directory at `/tmp`.
- `CLAUDE_CONFIG_DIR` set to `.claude/` in the home. This matches the machine of a user.
- `CLAUDE_CODE_PROJECT_DIR_NAME` set to the constant `session`. A home serves one agent Session at a time. The Votes that share a home save no session file. The constant therefore never collides. The session file thus sits at a known path.
- `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`: no feature flags, telemetry, error reporting, or auto-update. A feature flag can pick another system prompt variant. Two Runs on one machine could then get different prompts.
- `CLAUDE_CODE_DISABLE_REFUSAL_FALLBACK=1`: a refusal does not switch the Session to a fallback model. Every score thus comes from the configured model.
- `CLAUDE_CODE_DISABLE_TERMINAL_TITLE=1`: no small-model request names the Session. This saves its cost in every Run.
- `CLAUDE_CODE_SYNC_PLUGIN_INSTALL=1`: the first turn waits for the Plugins of the marketplace. Otherwise, Claude Code can install them after the Session starts.

Every Session has `settingSources: []`, `strictMcpConfig: true`, and `persistSession` for agent Sessions. Its `settings` set `autoMemoryEnabled: false`, `disableBundledSkills: true`, and the marketplace of its Plugins. The Harness keeps nothing in the state directory of the Session.

These settings keep the tools of each Session out of the Plugin Copy and the directories of other Sessions:

- `permissions.workingDirectoriesAsGiven` pins the working directory. `permissions.blockReadsOutsideWorkingDirectories` and `permissions.blockWritesOutsideWorkingDirectories` restrict the file tools to that directory. Claude Code still reads the files it needs itself, such as its config directory.
- Each agent Session grants read access to its own private temporary directory. In the Plugin Condition, the agent also gets read access to each root of its Plugin Set. The Harness lists these directories in `permissions.blockReadsExemptPaths` and adds a `Read` rule for each in `permissions.allow`. The `//` in a rule such as `Read(//c/Users/.../tracker/**)` anchors it at the root of the file system. Claude Code matches the drive form of a Windows path. The exemptions grant no file writes and exclude parent directories.
- A `Read` rule grants access to the path. Claude Code can still ask the `auto` classifier to assess a shell command that uses the path, such as `node ../+tmp/analysis.mjs`.
- On every platform but native Windows, the sandbox of Claude Code runs every shell command. `sandbox.enabled`, `failIfUnavailable`, and no `allowUnsandboxedCommands` make a Session fail where the sandbox cannot start. `network.strictAllowlist` enforces an explicit list or the offline default. `filesystem.denyRead` hides the host home and the machine temp folder. `filesystem.denyWrite` protects the Plugin roots. `filesystem.allowRead` opens the home, the state directory, and the roots of the Plugin Set again. The temp directory of the sandbox then holds no other Session. The sandbox still lets every command write `/tmp/claude/`. On macOS that folder lies outside the temp folder of the machine. A command can therefore leave files there for another Session.
- On native Windows, an omitted setting or `null` leaves the shell unsandboxed. Any list (including `[]`) requires a sandbox and fails before the Session starts.
- Claude Code supports no sandbox on native Windows. Its sandboxing guide sends such a machine to WSL2. There the read block alone limits shell commands. A program that opens files itself, such as a script, still reads every file of the user, the Plugin Copy and other Sessions included.

The network rules follow `allowedDomains`. That setting enters the Chain Key. Ascendo sets every other isolation setting itself. None of those enters the Chain Key.

An agent Session also has:

- `mcpServers` with the Fake Servers of the Server Set only
- `systemPrompt: { type: 'preset', preset: 'claude_code' }`
- the permission mode `auto`

Auto mode refuses an action that its safety check could not judge. The Session then ends with an error. Its Run is thus errored. An outage of the check therefore never lowers a score. The errors name each such action with the reason: `no_verdict` when the check gave no verdict, or `no_check_in_session` when the check did not run in the Session.

`excludeDynamicSections` stays off. It moves only the text about the auto memory out of the system prompt. Sessions have no auto memory. The tools and the system prompt are thus the same in every directory. Claude Code names the working directory in a message after them.

## Judges

A Vote uses its own system prompt and the permission mode `dontAsk`. It requests `Read`, `Grep`, `Glob`, `Write`, `Edit`, and `Bash` on every platform. When the Runner supplies the Evidence server, the Harness permits its `describe_database` and `query_database` tools by name. An in-process MCP server accepts one active transport. Each Vote opens its own server and closes it when the Vote ends.

Only the private temporary directory of the Vote joins the Evidence directory as a working directory. An `Edit` rule permits `Write` and `Edit` there. Another denies writes to Evidence. The Vote receives the literal relative path for its scripts. It saves a script with `Write` before it runs the script with `Bash`. The host supplies the shell and runtimes. On native Windows, `Bash` runs without a sandbox. The host must protect Evidence, isolate Vote directories, and block network access. On other platforms, the native sandbox blocks network access and writes to Evidence. It permits writes to the private Vote directory.

## Session Evidence

A Read request identifies the file by its input path. The matching Tool result supplies the execution and its status. A resumed agent keeps its thread identity.

The SDK forwards subagent text and thinking alongside Tool requests and results. A shared response ID groups blocks from the same response. A Tool result can arrive after a later request. A background launch result does not end the subagent.

The stream leaves out some messages that reach the model: the notifications of background work and the threads of a `Workflow`. When the Session ends, the Harness asks the Agent SDK for the conversation of each thread. It appends each message whose ID the stream lacks to the raw log. The history gives the time, the origin, and the place of each. The model can get a message several calls after it was queued. The history has a separate line that tells when the message left the queue. The appended message keeps both times. It also names the message that follows it in the history. The Transcript puts it there. The origin names the subagent or the background task that sent it. The stream stays the base for two reasons. The SDK returns nothing from before the last compaction. It also returns the earlier messages of a continued Conversation again. The Harness therefore reads the part before each compaction separately and skips every message before the prompt of the Session. The raw log thus holds the completed conversation. It also holds the prompt, which the stream never returns.

The SDK finds a history by an environment variable of the process. Sessions run in parallel. The Harness therefore hands it the entries of the history through a session store. The Agent SDK marks this option as alpha.

The Harness marks a message that Claude Code explicitly replaces as withdrawn. An interrupted response remains visible as a partial answer. A later response has its own blocks. The log retains the original emissions.

The first launch of a task determines the parent thread unless Claude Code supplies the parent directly. Run IDs tell the first launch even when its record arrives late.

The Harness reports the main session file and the available agent files. The Runner keeps them. The Transcript uses the stream for the current Session so a resumed conversation does not count earlier work twice. Task IDs identify subagents across resumes. A result keeps its model-facing content and whether the call was interrupted. The loaded Tool catalog resolves an MCP name only when the name identifies one Tool.

The Harness completes the records from several sources:

- **Reasoning.** The Transcript keeps it only where the provider shows it. The number of reasoning tokens stays on the thread.
- **Replies.** The stream reports a reply before it ends. Its token counts are too low at that point. The Harness therefore reads the final tokens and the stop reason from the history of the thread. A reply that stops for a Tool call is commentary. A reply that ends its turn is a final answer.
- **Permissions.** The result of the Session lists every denied call. A separate message gives the reason. Each Tool result tells what allowed its call. The step keeps the decision, its source, and its reason.
- **Background subagents.** Claude Code adds the report of a subagent as a message to the thread that started it. The origin of the message names the subagent. A notification also ends the background call that started the task.
- **Times.** The history holds times that the stream lacks. It tells when Claude Code called the model and how long the model wrote each reasoning block and each request. The start of a block is its end minus this duration. It tells when a prompt was sent and when Claude Code took it. The Harness gives the prompt an ID so that the history names it. Before a Tool that can change something, Claude Code writes that the call started. It writes no such line for other Tools. It never tells when an operation ended.
- **Periods.** A task reports its start and its end. The agents of a `Workflow` report theirs in its progress. The main thread works once for each result of the Session.
- **Instructions.** The history holds each text that Claude Code adds for the model, such as the skills, the agents, and the reminders. The Harness appends them to the raw log like the missed messages.
- **Results.** Claude Code gives most Tools a structured result beside the text for the model. The step keeps it without the parts that repeat the output or the input.
- **Workflows.** The progress reports of a `Workflow` name each of its agents and tell when it is done. They link these agents to the call. The notification of the `Workflow` ends all of them. The origin of a notification names the run of its background task.
- **Prompt.** The SDK gives a typed message the origin `human`. Only that message is the prompt. The first message of a subagent is the prompt of that subagent. Claude Code itself adds other user messages, such as the text of a skill or a notification.

## Continued Conversations

The history in the Resume Data is the session file of Claude Code. Only a printed credential is replaced in it. Claude Code writes a location of the Session in several spellings. The Harness names each of them for the placeholders of stored text:

- the native path
- the drive form `/c/Users/...` in the Git context of each tool call
- the form that its Bash tool prints on Windows

On Windows, the Bash tool is Git Bash. The default mount table of Git for Windows mounts the temp folder of the user as `/tmp` and every other path by its drive. A working directory therefore prints as `/tmp/...`. On Linux and macOS every form is the native path.

A Session that continues a Conversation gets an unchanged copy of the history in the config directory of its home under the original session ID. It resumes the copy with `forkSession`. The Resume Data thus stays unchanged. An edit can continue it again later.

The history must not change by a single byte. Claude models drop the thinking blocks after a change. The prompt cache misses from the changed place on.

The history still names the working directory of each earlier Session. Claude reuses such an absolute path in its next tool call. The Harness therefore adds a context message with the old directories and the new one. The message comes after the history. It costs neither the reasoning nor the cached prefix.

The API reports on its first reply when it dropped thinking blocks from the history. The Harness reports the reasoning as lost. This happens after a change of the account.

## Rate Limits

A `rate_limit_event` whose status is `rejected` stops the Harness whose Runs the Session serves. When this Harness only casts the Votes, that is the Harness of the Runs.

## Sources

- [Control tool access](https://code.claude.com/docs/en/agent-sdk/custom-tools#control-tool-access) and [Tools reference](https://code.claude.com/docs/en/tools-reference): built-in selection, permissions, and web access.

- [Agent SDK: TypeScript](https://code.claude.com/docs/en/agent-sdk/typescript.md) and [Modifying system prompts](https://code.claude.com/docs/en/agent-sdk/modifying-system-prompts.md): the Session options and the default system prompt.
- [Work with sessions](https://code.claude.com/docs/en/agent-sdk/sessions.md): `resume`, `forkSession`, and moving session files.
- [Extend agents with skills](https://code.claude.com/docs/en/agent-sdk/skills.md): a `/<name>` prompt runs a skill that the `skills` option omits.
- [How Claude Code uses prompt caching](https://code.claude.com/docs/en/prompt-caching.md): the cache scope and the TTL of each request.
- [Environment variables](https://code.claude.com/docs/en/env-vars.md): `CLAUDE_CODE_OAUTH_TOKEN`, `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB`, `CLAUDE_CONFIG_DIR`, and `CLAUDE_CODE_PROJECT_DIR_NAME`.
- [How Claude remembers your project](https://code.claude.com/docs/en/memory.md): `autoMemoryEnabled`.
