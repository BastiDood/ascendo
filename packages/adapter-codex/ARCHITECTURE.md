# Codex Harness

This package is the Harness of Codex through the Codex SDK. It derives the Plugin Scope of each Plugin as the skill loader of Codex reads it. It installs the Plugin Set into the Codex home of each Session in the cache layout that Codex loads plugins from. It reads the records and the Triggers of each Session from the rollouts that Codex writes.

## Settings

The Harness takes optional `model`, `effort`, `allowedDomains`, and the built-in tool settings below. Its `id` defaults to `codex`. A Suite that runs two Codex Harnesses gives each its own `id`. The Harness prices no Session. Its reports give tokens and no cost.

Agent Sessions default to `gpt-6.1-terra` with `medium` effort. Votes default to `gpt-6-luna` with `low` effort. Without `judge`, the Harness judges its own Runs with the Vote defaults. When a Suite sets `judge` to a Codex Harness, the options of that Harness can override `model` and `effort` for Votes.

`allowedDomains` lists exact hostnames for sandboxed shell commands. The Harness lowercases, deduplicates, and sorts the hostnames before execution and reuse checks. Without the setting, shell access is offline as with `[]`. A Case inherits the setting unless it replaces it for both Conditions. Set `null` to allow all public hosts through the proxy. Votes reject the setting.

A Case overrides each of these settings independently for both Conditions. Votes accept none of them.

- `webSearchMode` defaults to `disabled`. The other [web search modes](https://learn.chatgpt.com/docs/config-file/config-basic#web-search-mode) are `cached`, `indexed`, and `live`. The provider can receive queries even in `cached` mode.
- `shellTool` and `viewImage` control the native shell tools and local image viewer. `updatePlan` controls the plan tool. Each takes a boolean. Omission preserves the Runtime defaults.

Codex has no general built-in allowlist or separate fetch switch. The model and provider determine which requested tools are available. The SDK supplies no inventory to check. The transcript records each completed main thread `web_search` item once. It keeps the query and the action. An action can hold multiple queries, a page open, or a find on a page. Only a reported result becomes a tool result.

## Fake Servers

Codex runs as a child process. The Harness therefore serves the Fake Servers of a Session over Streamable HTTP. Each Fake Server listens on a loopback port of its own. The config of the Session names one URL for each server and approves every call of it. A user approves a server that they installed in the same way. The trace keeps the server and Tool names separately. If the Fake Server has a Resource catalog, the same endpoint lists and reads its Resources.

## Plugin Condition

The Plugin Condition installs each Plugin of the Plugin Set into the Codex home of the Session. The install does not run `codex plugin add`. It writes the files that Codex loads itself:

- Codex loads a Plugin only from `plugins/cache/<marketplace>/<plugin>/<version>/` of its home. It loads no Plugin whose directory there is a symbolic link or a junction. Each Session therefore gets real directories at `plugins/cache/ascendo/<plugin>/local/`. Each file there is a hard link to a read-only file of the Plugin Copy. `node_modules/` is linked as in the Plugin Copy.
- Codex loads `local` whatever version the manifest names.
- The Session loads no MCP server of a Plugin. The install leaves out `.mcp.json` and `mcp.json`. It writes each manifest that Codex reads as a new read-only file without `mcpServers`: `plugin.json`, `.codex-plugin/plugin.json`, `.claude-plugin/plugin.json`, and `.cursor-plugin/plugin.json`. Codex therefore starts no server of a Plugin.
- The Harness prepares the manifest text from the same snapshot it uses for the Plugin Scope. Each Session and continuation install writes that text without reopening a manifest from the Plugin Copy.
- A Plugin without a manifest that Codex reads gets its marketplace entry as `.codex-plugin/plugin.json` without `source`, `policy`, and `mcpServers`. Codex ignores the entry of any other Plugin. An entry cannot become the `plugin.json` of an Agent Plugin. That format has no field for skills.
- The install refuses a Plugin whose source is neither `.` nor starts with `./`. It also refuses one whose source contains a `..` segment. Codex reads no `metadata.pluginRoot`. That covers every source below it. It also refuses a Plugin without a manifest whose entry has nothing besides a name, a source, and a `policy`. Codex would load no such Plugin. Such a Plugin fails the Invocation.
- The config enables each Plugin as `<plugin>@ascendo` and configures no marketplace. Codex loads an enabled Plugin from its cache. `codex exec` refreshes no cache from a local marketplace.

## Plugin Scope

The Plugin Scope follows the skill loader of Codex:

- A **skill root** is a `skills` path of the manifest that Codex reads. Codex reads the root `plugin.json` of an Agent Plugin, else the first of `.codex-plugin`, `.claude-plugin`, and `.cursor-plugin`, else the marketplace entry. The install writes that entry as `.codex-plugin/plugin.json`. Without `skills`, the skill root is `skills`.
- Codex ignores a `skills` path that does not start with `./`, is `./` alone, starts with `/` after it, or has a `..` segment. It also ignores a value that is no path and no list of paths. Codex on Windows also ignores a path that starts with a drive letter. It splits a path at `\` too. The Plugin Scope applies both Windows rules on every host. A `skills` value or path that Codex ignores fails the Invocation.
- Ascendo does not support the plugin root as a skill root. A path of the plugin root itself, such as `./.`, fails the Invocation. An Agent Plugin always has `skills`.
- A **skill directory** is the directory of a `SKILL.md` below a skill root. A nested `SKILL.md` starts its own skill directory. In an Agent Plugin, only a direct child of a skill root is a skill directory. Codex skips a `SKILL.md` below a hidden directory of a skill root. Any other `SKILL.md` is a plain file. The Plugin Scope does not parse it.
- The body of the `SKILL.md` of each skill directory is an Excerpt that the name of its skill invokes. Its name is `<plugin>:<name>` by the `name` of its front matter, else by its directory. The install reports a Trigger by the same rule. Two skills with one name fail the Invocation. Its front matter is Surface. Codex lists the skill by it in every Session.
- `agents/openai.yaml` of a skill directory is Surface in any letter case. Codex probes its case aliases. It reads its policy, interface, and dependencies when it loads the skill into every Session.
- Every manifest is Surface. So is everything at or below `.codex-plugin/`, `hooks/`, `.mcp.json`, `mcp.json`, and `.app.json` in any letter case. `.codex-plugin/` holds the overlay and `migrated-command-skills/`. Codex reads `hooks/hooks.json` only for a Plugin whose manifest has no `hooks`. The Plugin Scope keeps `hooks/` Surface in every case.
- Every other file is a whole Excerpt on demand. That holds for the scripts, the data, and the other Markdown files of a skill directory. It holds for the files outside the skill directories too. A mention or a declared read observes such a file.
- The startup is always empty. Codex runs a hook only when a person has trusted it. No Session of Ascendo runs one. Codex starts no language server and no monitor of a Plugin. It puts no `bin/` on the shell path. It loads nothing for the `commands`, `agents`, and `settings` keys of a manifest.
- Codex has no plugin agents. It substitutes no `${...}` variable, expands no `@path`, and runs no inline shell command of a skill. A skill body therefore loads no other file and runs no code.
- A manifest or the marketplace entry can place a component anywhere below the plugin root, such as `apps` or an interface asset. Every path that it names outside `skills` and `source` stays Surface with every file below it. That holds even inside a skill directory. Codex takes such a path only with `./`. The Plugin Scope also takes every text below `extensions` as a path without `./`. That covers `extensions["com.openai"].onboardingSkill`.
- A manifest that does not parse as a JSON object fails the Invocation.
- The Root is the install below the Codex home: the marker `plugins/cache/ascendo/` with the path `<plugin>/local/`. The marker starts below the Codex home. It thus also matches a call that spells the install as `$CODEX_HOME/plugins/...`, `$env:CODEX_HOME\plugins\...`, or a relative path from the Codex home. The shell of the agent gets `CODEX_HOME`.

Codex finds the front matter of a `SKILL.md` by lines. Its first line trims to `---`. The next line that trims to `---` closes it. A `SKILL.md` that Codex skips fails the Invocation:

- a `SKILL.md` that is no UTF-8
- a front matter that is missing or empty or that does not parse
- a front matter without `description`
- a `name` of more than 64 characters
- a `metadata` that is no mapping, or a `short-description` in it that is no text

Codex reads any scalar as text. The Plugin Scope still rejects a `name`, a `description`, or a `short-description` that YAML reads as no text, such as `7`. It accepts a `metadata` of `~` or `null`. Codex skips a skill with such a value. It merges `<<`. Codex reads `<<` as a plain key. A `name` or a `description` from a merge key therefore differs from Codex. Codex retries YAML that does not parse with some values quoted. The Plugin Scope rejects that YAML. Its author then quotes the values.

Codex lists a skill by its front matter in every Session. The shared Markdown split can end the front matter earlier, such as at a `---` inside a value. Such a `SKILL.md` stays Surface as a whole. The Plugin Scope still lists its body for the name of its skill.

## Observation

Observation needs the records of every thread. Codex writes one rollout for each thread. The stream of the SDK carries only the main thread. The Harness therefore reads every rollout after the turn, before the Runner removes the state directory:

- In code mode, Codex runs each shell command inside a script. The records hold the script, each command that it ran with its working directory, and the output of that command. A command that hides its output from the script therefore still counts. A script has no file system of its own. Observation therefore reads the recorded calls of the main thread instead of the text of the script. The text can build a path from a variable. The recorded command spells it.
- The Harness parses the JavaScript of a script to find the tools that it uses. Observation reads the recorded calls only when each of them is a shell command or an MCP tool. Codex records those with their input. It keeps no record of what `write_stdin` types into a running command. The text of any other script counts as a call. So does a script that does not parse. Codex can reject a patch or an image without a record. Its error shows the agent no content of the file.
- A command that never ends leaves no record. The stream of the SDK tells about one of the main thread. The Session is then opaque. No stream tells about one of a subagent. The scripts of a subagent therefore count as calls.
- Codex redacts what looks like a secret in the record of a command that the sandbox seems to have denied at once. The agent still gets the output. Such a record counts as cut.
- One rare loss remains. Under load, Codex can drop the event that starts a command.
- A rollout keeps at most 64 KiB of the output of a command. It drops the rest from the middle. No field tells so. An output that fills the limit therefore counts as cut.
- Codex adds the path and the text of each skill that a prompt mentions to the thread. It labels such a message. That skill counts as invoked. A mention by the name `$<plugin>:<skill>` and a mention by a path count the same.
- A line of a rollout that does not parse stops the Invocation with an error that names the rollout and the line. So does a tool item of a known type that does not parse.
- Codex writes a rollout for every thread. Ascendo never turns on the guardian review that encrypts the input of a call.
- A Session that continues a Conversation appends to the restored rollout. The records leave out the restored part. The Session that wrote it already observed its calls. The same holds for the part that a subagent inherits from its parent.

## Triggers

The Harness reports each skill whose text Codex added to a thread. It also reports a skill for each `SKILL.md` that a successful shell command printed:

- Codex lists its skills to the model. The model runs a skill by reading its `SKILL.md`.
- Codex names a skill by the `name` of its front matter. Without a `name`, it names the skill by its directory. The Harness reports the skill of a Plugin by the same name.
- A skill counts only when the output of the command holds the line `name: <skill>` of its front matter. A command that only tests for the file does not count. A glob names no skill. A `SKILL.md` outside the Plugins names its skill by its directory.
- The full path of the `SKILL.md` of a skill directory of an installed Plugin names that Plugin. Any other `SKILL.md` names a skill without a Plugin.
- Codex has no plugin agents. The Harness therefore reports no agents.
- Only the part of a rollout after its inherited prefix counts. Each skill counts once per thread. Applying a description alone fires no Trigger.

## Isolation

The Harness reads the API key from `CODEX_API_KEY` when the invocation starts. Without it, `asc run` fails before any Session.

A Codex process serves one Session. The config of a Codex process applies to all its threads. The environment of a Session is:

- `CODEX_API_KEY`.
- `CODEX_HOME` set to the state directory of the Session beside its home. A shell command that searches `~` therefore does not reach the installed Plugins. Codex reads its Plugins and writes its rollouts there. All Votes on one graded Session share a single `CODEX_HOME` and `config.toml`. The Harness finishes writing the file before it starts any of those Votes. Windows limits the length of a command line. The instructions of a Vote or a long list of skills could exceed it.
- `HOME` and `USERPROFILE` set to the home of the Session.
- `TMPDIR`, `TMP`, and `TEMP` set to the temporary directory of the Session. On Windows, MXC redirects `TEMP` and `TMP` for sandboxed commands to its own temporary directory. `TMPDIR` still names the directory in the Session home.
- `PATH` of the host. The shell commands of the agent find their programs through it.
- `SystemDrive` and `LOCALAPPDATA` of the host on Windows. The native sandbox of Windows requires them.

The config of every Session sets:

- `windows.sandbox = "mxc"` on Windows. MXC is the native sandbox of Windows. It needs no setup. It changes no account, ACL, or firewall rule of the host.
- `project_root_markers = []`. The working directory is then the root of the project. Codex reads no `.codex/config.toml` and no `.agents/skills/` of a parent directory. That holds even when a parent directory has a `.git`.
- `project_doc_max_bytes = 0`. Codex then reads no `AGENTS.md`.
- `memories.use_memories = false` and `memories.generate_memories = false`.
- `shell_environment_policy.ignore_default_excludes = false`. The shell commands of the agent then get no variable whose name holds `KEY`, `SECRET`, or `TOKEN`, such as `CODEX_API_KEY`. The default of Codex passes them on.
- `skills.bundled.enabled = false`. Codex then lists none of its bundled skills.
- `features.omit_skill_descriptions = false`. Codex then lists the `description` of each skill beside its name and path. The default of Codex lists only the name and path. Its model then picks a skill by its name. The model of Claude Code sees each `description`. Both Agent Runtimes thus pick skills from the same text.
- On Windows only, a `skills.config` rule with `enabled = false` for each `SKILL.md` below `.agents/skills/` of the profile of the user. On Windows, Codex finds `~/.agents/skills` through the profile folder of the account. `HOME` and `USERPROFILE` do not change it. No setting removes that root. The Harness lists the files once per invocation. It reads no file. A root without an enabled skill does not appear in the prompt. The prompt and the history thus name no path of the user. On Linux and macOS, Codex finds the root through `HOME`. The root is then in the home of the Session.

Subagents of Codex stay enabled. Ascendo uses the Harness as it is.

Every thread has `approvalPolicy: "never"` and `skipGitRepoCheck: true`. A named permission profile grants minimal system reads. Agent Sessions can write the Workspace and their temporary directory. They can read the installed Plugins. A Vote has read-only Workspace access and no web search. A nonempty list or `null` enables the experimental network proxy for the agent. The profile disables upstream proxy chaining. Hosted web search is independent.

Codex creates no `apply_patch` alias on the shell path when its home lies below the temp folder. It warns and goes on. The `apply_patch` tool applies a patch inside Codex and needs no alias. A file change thus still reaches the transcript as `apply_patch`.

Two writes leave the directory of the invocation:

- The Codex SDK writes the output schema of a Vote to a file in the temp folder of the OS. It removes the file when the Vote ends.
- The shell of the agent and MXC keep state below `LOCALAPPDATA` of the host.

## Judges

The permission profile keeps the Evidence read-only and the native shell offline. Every Vote can write to its private `TMPDIR`. The host supplies any installed runtimes. When database Tools are available, all Judges of the same Session share one loopback listener for Streamable HTTP. Each request has its own MCP protocol instance. The listener closes when grading ends. Each Vote starts a fresh thread with its own overrides. The Harness passes the system prompt of the Judge as the developer instructions of the Session. An output schema constrains the final message. The verdict is the JSON of that message.

## Session Evidence

The Harness uses the file reads that Codex identifies in a completed command. It resolves relative paths against the command directory. It never parses shell text. A command can describe several reads. The status and timing apply to the whole command. The original item retains every classification.

A rollout is the native JSONL history of one thread. The Harness reads each rollout into records when the Session ends. They keep the input, the output, the status, the exit code, and the reads of an operation.

An unknown block in the output that the model receives becomes an opaque part.

SDK display IDs do not identify model calls. The Harness reads requests and outputs by native call ID within a rollout. Completed items give additional command, patch, MCP, and subagent evidence. A completed command need not have a separate model request. The Harness infers no request from such a completion. The Transcript shows such an operation as a step that the agent did not request. It keeps the original function argument string even when Codex rejects the request before dispatch. It also retains available reasoning text, agent interactions, and interruptions.

The Harness completes the records from the rollouts:

- **Times.** Codex writes a time on every line. One process writes every rollout. It also gives the start and the end of each operation in milliseconds. These are apart from the times of the request and of the result that the model got. It gives the start of each text and each reasoning block too. Codex does not tell how long a message waited or when it called the model.
- **Periods.** Each thread works in turns. Codex reports the start and the end of each turn and why one was cut off.
- **Replies.** Codex names a reply only after its last block. The Harness holds the blocks back until then. An interrupted reply gets no ID.
- **Instructions.** Codex labels each part of the instructions that it adds.
- **Messages between threads.** The report of a subagent stays in the thread that receives it and names the sender. Codex reports each start, each message, and each end of a subagent with the IDs of both. A model with the earlier subagent tools of Codex is not supported. Its rollouts hold no such reports. Codex can encrypt such a message. Its text then stays unreadable.
- **Prompt.** Codex labels the kind of each user message. Only one with a typed text is the prompt. Codex itself adds other user messages, such as the environment, the text of a skill, or the report of a subagent.
- **Tokens.** Each reply of the model leaves its tokens in the rollout. The SDK reports only the tokens of the main thread. The Harness reports those of the subagents separately. The Runner adds them after it subtracts what the earlier messages spent.
- **Permissions.** Codex reports a call that the sandbox blocks as a plain failure. The Transcript therefore gives no permission.

The main thread excludes the restored part from grading. A delegated thread excludes the prefix before its first owned ordinal. A fork without a known boundary contributes no requests and leaves a gap. Spawn records link parent Tool IDs to child threads.

## Continued Conversations

The history in the Resume Data is the rollout of its thread. Only a printed credential is replaced in it. Codex writes a location of the Session in several spellings. The Harness names each of them for the placeholders of stored text:

- the native path
- its JSON-escaped form in the arguments of a tool call. A rollout escapes a Windows path there twice.
- a `file:` URL

In stored text, the forward-slash form of a Session directory shares the placeholder of its native form. The Codex home is the state directory of the Session. Its placeholder therefore also covers the Plugins that the Harness installs below it.

A Session that continues a Conversation gets an unchanged copy of the rollout in a Codex home of its own. It resumes the original thread ID. OpenAI finds the cached prefix by this ID. The Resume Data thus stays unchanged. An edit can continue it again later.

The history names each skill of a Plugin at its path in the Codex home of the Session that answered the message. The Harness installs the Plugins again in the Codex home of every earlier message. The Sessions that continue the history can read these directories. Observation recognizes them as Roots.

Codex tells the model the new working directory itself.

Codex reports no lost reasoning. After a change of the account, a continued Session can thus start without the earlier reasoning and without a warning.

## Rate Limits

The Harness never stops for a rate limit. `codex exec` reports a failed request only as a message without its kind. A Run that a limit rejects is therefore errored. The next Invocation runs it again. A rejected Vote stops the Invocation.

## Sources

- [Configuration reference](https://developers.openai.com/codex/config-reference/) and [Codex tool registration](https://github.com/openai/codex/tree/rust-v0.179.0/codex-rs/core/src/tools): native tool switches and hosted search.
- [Codex SDK](https://github.com/openai/codex/tree/main/sdk/typescript), [Codex configuration](https://github.com/openai/codex/blob/main/docs/config.md), and [Codex sandbox](https://github.com/openai/codex/blob/main/docs/sandbox.md): threads, the config of a Codex process, plugins, and the sandbox modes.
