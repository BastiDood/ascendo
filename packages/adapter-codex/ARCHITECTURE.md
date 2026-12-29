# Codex Harness

Codex runs in a child process. Each Fake Server therefore uses a separate loopback endpoint over Streamable HTTP. Its Tools and Resources share that endpoint. Each Session approves the installed Fake Servers. Judges of one Session can share a read-only Evidence listener because each request has independent protocol state.

## Settings

The Harness takes optional `model`, `effort`, `allowedDomains`, and the built-in tool settings below. Its `id` defaults to `codex`. A Suite that runs two Codex Harnesses gives each its own `id`. The Harness prices no Session. Its reports give tokens and no cost.

Agent Sessions default to `gpt-6.1-terra` with `medium` effort. Votes default to `gpt-6-luna` with `low` effort. Without `judge`, the Harness judges its own Runs with the Vote defaults. When a Suite sets `judge` to a Codex Harness, the options of that Harness can override `model` and `effort` for Votes.

An empty `allowedDomains` list keeps shell access offline. Explicit `null` permits all public hosts through the proxy.

A Case overrides each of these settings independently for both Conditions. Votes accept none of them.

- `webSearchMode` defaults to `disabled`. The other [web search modes](https://learn.chatgpt.com/docs/config-file/config-basic#web-search-mode) are `cached`, `indexed`, and `live`. The provider can receive queries even in `cached` mode.
- `shellTool` and `viewImage` control the native shell tools and local image viewer. `updatePlan` controls the plan tool. Each takes a boolean. Omission preserves the Runtime defaults.

Codex exposes individual switches. The SDK supplies no complete inventory to verify availability. Hosted search operates independently of the shell proxy. A search record establishes a request. Only a reported result establishes what came back.

## Installation

Codex loads enabled Plugins from its own cache. A directory link or junction can make it skip a Plugin. Each Session gets real directories under `plugins/cache/ascendo/<plugin>/local/`. Hard links share the read-only files of the Plugin Copy. Server configuration is an exception. A link to the original manifest could start a real server. Each recognized manifest is a fresh copy without `mcpServers`. Standalone MCP configuration stays out. A fixed local version avoids a dependency on the manifest version.

An Agent Plugin takes precedence. Otherwise Codex prefers its own manifest, then the Claude and Cursor formats. Only a Plugin without a recognized manifest uses its marketplace entry. The entry must supply a component after removing `source`, `policy`, and `mcpServers`. Codex ignores `metadata.pluginRoot`. A source must be `.` or start with `./` and cannot traverse a parent.

## Plugin Scope

Codex lists skill descriptions so that the model can choose by the same text it sees on Claude Code. The skill front matter and `agents/openai.yaml` therefore belong to the Surface. A listed body loads on demand. A name comes from `name` or the skill directory. Duplicate names fail discovery.

- A custom `skills` root must lie strictly inside the Plugin. Apply Windows drive and separator rules on every host so a checkout cannot silently lose skills on another machine. Hidden descendants are skipped. Nested `SKILL.md` files can define separate skills. Agent Plugins recognize only direct children of `skills/`.
- Manifests, the Codex overlay, hook and app metadata, and component paths outside `skills` and `source` stay Surface. An extension can name an asset even without a `./` prefix. A component can live inside a skill directory.
- Codex requires UTF-8 front matter delimited by whole trimmed `---` lines. A delimiter inside a scalar can end the shared split earlier. The entire skill must then stay Surface even though its name can fire a Trigger.
- Discovery requires a description, a name of at most 64 characters when present, and textual metadata where expected. Codex can coerce scalars or retry malformed YAML. Ascendo requires explicit quoting. A YAML merge can supply fields that Codex ignores. Null `metadata` can pass discovery even when Codex skips the skill.

Codex has no Plugin agents, skill shell expansion, or automatic skill includes. It adds no Plugin programs to the shell path. Hooks need a trusted hash that the SDK cannot supply. Sessions therefore measure no hook behavior. Supporting hooks would require both trust configuration and a way to account for their reads.

## Observation and Triggers

The SDK stream covers only the main thread. Treating every subagent as opaque would invalidate all Plugins even when the agent never read one. Native rollouts recover calls across threads. Their format is internal. An unreadable line or malformed known item stops the Invocation. Reconsider conservative invalidation if the format no longer supports reliable attribution.

- Use native call identity within a thread. SDK display IDs do not identify model calls. A completed operation can lack a request. A shell command can read several files yet supply only one status and duration. Resolve reported reads against its working directory.
- An inherited prefix belongs to the earlier Session or parent thread. Counting it again would duplicate work and Triggers. An unknown fork boundary leaves a gap. Earlier subagent protocols without lifecycle records are unsupported. Encrypted messages cannot supply text.
- A code-mode script can build a path dynamically. Recorded shell and MCP calls expose the resulting arguments even when the script hides the output. Rely on those calls alone only when they account for the script. Other scripts, unparseable scripts, and subagent scripts count as calls themselves. Text sent through `write_stdin` can be missing.
- A main-thread command that never finishes can appear only in the stream. It makes the Session opaque. A subagent has no such stream. Codex can also drop a command start under load. Redacted output and output at the 64 KiB limit count as truncated because the middle can be missing without a flag.
- The install Root starts at `plugins/cache/ascendo/` so a relative path or a reference through `CODEX_HOME` still matches. Alias-based skill tools would bypass it. They require alias resolution before use.

A prompt can load a skill by name or path. A successful shell read can also fire it when the output contains its `name: <skill>` line and the installed path identifies the Plugin. A probe for existence, a glob alone, or a description alone cannot establish use. Each skill counts once per thread.

A rollout separates operation times from model requests and results. It cannot establish queue delay, model call time, or a permission decision from a plain failure. An interrupted reply can lack an ID. The SDK reports main-thread tokens only. Subagent usage must be added separately after removing earlier usage.

## Isolation

`CODEX_API_KEY` is required before execution. A ChatGPT login would require copying credentials into each isolated profile without letting tokens reach logs or Resume Data. The Session retains the host search path for installed programs. Shell filtering excludes credentials. On Windows the sandbox also needs `SystemDrive` and `LOCALAPPDATA`.

`CODEX_HOME` lives outside the Session home so a search of `~` cannot discover the Plugin installation. Project discovery stops at the Workspace. Project instructions, memory, and bundled skills are disabled. Windows can still discover profile skills through the account folder despite home overrides. Those skills need explicit disabling. The Harness lists their paths without reading their contents.

Agents may write their Workspace and temporary directory. Votes get read-only Evidence, private temporary storage, and no web search or shell network. Shared Vote settings must be complete before concurrent threads start. Long instructions can exceed the Windows command-line limit. The SDK can stage a Vote schema in the system temporary directory. The Windows sandbox and shell can leave state in `LOCALAPPDATA`.

## Continued Conversations

A continuation restores the original thread ID in a private Codex home. The provider uses that ID for prefix caching. Codex supplies the new working directory itself. Earlier skill paths still name the previous homes. The same Plugins must be installed there again and remain readable. Native paths, escaped Windows paths, and `file:` URLs can all identify the same location in stored text.

Codex reports neither lost reasoning after an account change nor a distinct rate-limit rejection from `codex exec`. A continuation can therefore lose reasoning silently. A rejected agent Session yields an Errored Run. A rejected Vote stops the Invocation. Only an otherwise successful turn with a missing answer or malformed JSON reports invalid output to the Runner. Attempts and Votes can start independently without waiting for a first reply.

## Sources

The [Codex configuration reference](https://developers.openai.com/codex/config-reference/) describes native tool switches and sandbox settings. The [Codex SDK](https://github.com/openai/codex/tree/main/sdk/typescript) defines the process and thread boundary.
