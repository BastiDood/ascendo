# Ascendo Architecture

Ascendo runs offline evaluations of Claude Code plugins. It replaces each MCP server of the plugins under test with a fake server that uses a SQLite database for its state. It runs the plugin through a harness, such as Claude Code through the Claude Agent SDK, records the transcript, and grades the result.

Ascendo has two modes:

- `asc run lite` runs the first wave of `full`: every case 3 times with and 3 times without the plugin. It gives a statistical verdict on what the plugin contributes.
- `asc run full` continues from the first wave with a second wave, sized so that each verdict has enough power.

This document records the current design.

Keep it current. Change it when a decision changes. Remove text that is no longer true.

## Scope

- Ascendo is a library (`@ascendo/core`), its adapters, and a CLI (`@ascendo/cli`, command `asc`) for developers on their local machines.
- The CLI resolves paths relative to the current directory and parses arguments. It prints and writes the reports through the reporters (see [Reporters](#reporters)). It does nothing else.
- The CLI passes the base directories and the environment of the host to core as explicit options. The harness takes its credentials from that environment.
- Another frontend, such as a web UI, uses the same core API.
- Core does not assume base directories. Core owns the layout below them (for example `<root>/package.json` and `<root>/.ascendo/`) and traverses it by its conventions.
- Core also owns:
  - The domain defaults: the concurrency, `maxRuns`, the grader weight, judge votes, and the harness itself as the judge harness when it names none.
  - The conditions of each mode and the rule that sizes its waves.
  - The pass threshold. It is always 1.
  - The parameters of the verdicts.
- `+config.ts` is the source of truth for the settings. The defaults of core apply only where it leaves a setting unset. The CLI has no flags that override settings.
- Evaluations are offline. Only the fake servers are available to the agent.

## Packages

Core holds no adapter. An adapter exists only where another implementation can take its place. `+config.ts` passes each adapter as a constant.

Each adapter owns the third-party packages that it calls. A suite thus installs only what it uses.

A package that the files of `evals/` import is a peer: `@ascendo/core` of every other package and `drizzle-orm` of `@ascendo/drizzle`. `@ascendo/core/adapter` exports the interfaces that the adapters implement.

| Package                   | Role                                                                                                                             | Owns                                                                                                                                                                                       |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `@ascendo/core`           | Discovery, fake tool servers, the SQLite databases, planning, the cache, grading, scoring, reports, pins.                        | `zod`, `type-fest`, `@standard-schema/spec`, `p-queue`, `yaml`, `ignore`, `d3-array`, `@stdlib/stats-base-dists-t-quantile`                                                                |
| `@ascendo/adapter-claude` | `claude()`, the harness: Claude Code through the Claude Agent SDK.                                                               | `@anthropic-ai/claude-agent-sdk`, `@anthropic-ai/sdk`, `@modelcontextprotocol/sdk`                                                                                                         |
| `@ascendo/adapter-codex`  | `codex()`, the harness: Codex through the Codex SDK.                                                                             | `@openai/codex-sdk`, `@modelcontextprotocol/server`, `@modelcontextprotocol/node`                                                                                                          |
| `@ascendo/drizzle`        | `DRIZZLE`, the database adapter: the tables of `+schema.ts` and a Drizzle `db`.                                                  | `drizzle-kit`                                                                                                                                                                              |
| `@ascendo/reporter-ansi`  | `reportLines` and `progressLine`: a report as terminal lines. The CLI requires it.                                               | `d3-array`                                                                                                                                                                                 |
| `@ascendo/reporter-html`  | `loadDocument` and `buildAssets`: a report as a static HTML page with interactive islands. The CLI uses it when it is installed. | `solid-js`, `@solidjs/web`, `@solidjs/compiler`, `rolldown`, `postcss`, `tailwindcss`, `@tailwindcss/postcss`, `@iconify/tailwind4`, `@iconify-json/lucide`, `zod`, `d3-array`, `d3-scale` |
| `@ascendo/cli`            | The `asc` command.                                                                                                               | `commander`                                                                                                                                                                                |

The harness runs the tool servers in this process. `claude()` exposes each one as an in-process MCP server.

Codex runs as a child process. `codex()` therefore serves the tool servers of a session over Streamable HTTP. `toNodeHandler` of `@modelcontextprotocol/node` adapts each MCP handler to `node:http`. Each tool server of a session listens on a loopback port of its own. The config of the session names one URL for each server. It approves every call of a server. A user approves a server that they installed in the same way.

The Agent SDK requires `@modelcontextprotocol/sdk` in any case. The harness therefore owns it.

Each harness has an `id`, such as `claude` for `claude()`. The ID names the directories of the harness below `.ascendo/` and below the directory of the invocation. Discovery accepts only lowercase letters, digits, and inner hyphens.

Only plain data crosses a package boundary: a tool server is its tool definitions and a `call` function in MCP wire shapes. No package hands an SDK object to another.

## Terms

| Term         | Meaning                                                                                                                                                                                                    |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Server       | A fake MCP server: an optional schema and one tool module per tool.                                                                                                                                        |
| Tool         | One tool of a server: input schema, optional output schema, description, MCP metadata, and handler.                                                                                                        |
| Case         | One evaluation: a prompt, a role, a world, a workspace, and graders.                                                                                                                                       |
| Role         | `target` is a case that the plugin should make pass. `canary` is a case that passes without it.                                                                                                            |
| World        | The start state of the server databases: rows and faults.                                                                                                                                                  |
| Workspace    | The files in the working directory of the agent at the start of a run.                                                                                                                                     |
| Conversation | A tree of turns. A case can continue a turn instead of starting from a world.                                                                                                                              |
| Turn         | One user message of a conversation. It is recorded once and resumed by every case that continues it.                                                                                                       |
| Grader       | One check on a finished run. It returns a score from 0 to 1.                                                                                                                                               |
| Judge        | A grader that a model runs from a Markdown rubric.                                                                                                                                                         |
| Condition    | `baseline` runs without the plugins under test. `plugin` runs with them.                                                                                                                                   |
| Run          | One execution of one case in one condition. The mode sets the conditions and the runs of each case.                                                                                                        |
| Pooled       | The runs of one condition across the cases of a role, taken as one sample without regard to their case.                                                                                                    |
| Mode         | Both modes run both conditions in waves. `full` runs two waves: a first wave of 3 runs sizes the second, so that each role has a verdict of enough power. `lite` runs only the first wave.                 |
| Trigger      | A skill or an agent of the plugin that fired during a run.                                                                                                                                                 |
| Plugin scope | How the sessions of one harness consume a plugin: its units, its surface, whether it runs code, and its roots. Each harness derives it from the files of the plugin (see [Plugin Scopes](#plugin-scopes)). |
| Group        | A directory of cases and other groups. It only names them.                                                                                                                                                 |
| Suite        | All cases and conversations of one directory.                                                                                                                                                              |

## File System Conventions

The file system defines the suite. The rules are:

- A `+` prefix marks a file or directory that Ascendo prescribes. Its name and its role are fixed. A `+` name is never an ID.
- The user creates every other name. Below a `+` directory, such a name is an ID in the context of its directory:
  - A server directory name is the server ID.
  - A tool file stem is the tool name.
  - The path of a case directory below `+cases/` is the case ID, such as `tracker/search/stale`.
  - A grader file name is the grader ID, such as `cites-issue.ts`.
  - A conversation directory name is the conversation ID.
  - A turn file stem is the turn ID.
- `+prompt.md` makes a directory below `+cases/` a case. Any directory between `+cases/` and a case is a group. Groups nest to any depth.
  - A directory is a case or a group, never both. A case inside another case is a `NestedCaseError`.
  - A group has no `+` file of its own, so its cases inherit nothing from it. A `+` file or directory of a case in a directory without `+prompt.md` is a `MissingPromptError`.
  - Moving a case changes its ID. Its sessions then run again, and a pin leaves the case out as `changed`.
- A `_` prefix marks a private file or directory. Ascendo ignores it. Other files can import it. A private group hides every case below it.
- The contents of `+workspace/` are data. Ascendo copies them and does not interpret them. A `+prompt.md` in a workspace is therefore no case.
- Ascendo never writes into the suite. Everything that it writes goes to `.ascendo/` (see [Results](#results)).

```text
evals/
├── +config.ts
├── +servers/
│   └── <server>/
│       ├── +schema.ts
│       ├── +schema.sql
│       └── <tool>.ts
├── +conversations/
│   └── <conversation>/
│       ├── +world.ts
│       ├── +workspace/
│       └── <turn>.md
└── +cases/
    └── <group>/
        └── <case>/
            ├── +prompt.md
            ├── +world.ts
            ├── +workspace/
            └── +graders/
                ├── <grader>.ts
                └── <grader>.md
```

Use one Node subpath import for the suite in `package.json`: `"#evals/*": "./evals/*"`. Ascendo uses it in generated types.

## Configuration

`evals/+config.ts` exports a `Config`. The harness is mandatory. It carries its own settings.

```ts
import { claude } from '@ascendo/adapter-claude';
import type { Config } from '@ascendo/core';
import { DRIZZLE } from '@ascendo/drizzle';

export default {
	harness: claude({
		model: 'claude-sonnet-5-5',
		effort: 'high',
		judge: claude({ model: 'claude-opus-5-5' }),
	}),
	database: DRIZZLE,
	concurrency: 5,
} satisfies Config;
```

- `harness` runs the sessions with its settings (see [Packages](#packages)). It is one harness or a list of them. Several harnesses run the suite side by side on one scheduler (see [Harnesses](#harnesses)).
  - Core holds no setting of a model. Each harness defines its own settings and checks them.
  - `claude()` takes `model`, `effort`, `thinking`, `maxTurns`, and `maxBudgetUsd`.
  - `codex()` takes `model` and `effort`.
- `judge` (optional, a field of the harness) is the harness whose sessions vote for the judges. It can be the same adapter with other settings or another adapter. Without it, the harness judges its own runs with its own settings.
- `database` (optional) is the schema layer of the fake servers (see [Servers](#servers)).
- `concurrency` (default 1) is the most sessions that run at the same time: agent sessions, judge votes, and turn recordings together.
- `maxRuns` (default 10, at least 3) is the most runs of each case in each condition that the waves of `full` plan for a role (see [Waves](#waves)).

The YAML front matter of `+prompt.md` and of a turn can override the settings of the harness in a section named by the harness ID, such as `claude: { maxTurns: 20 }`. A judge `.md` front matter can override the settings of the judge harness the same way.

Discovery takes each section out of the front matter and checks it with the `overrides` schema of its harness:

- A section that the schema rejects is an `InvalidOverridesError`.
- A section for a harness that the suite does not run is an unknown key. The strict front matter rejects it.

## Harnesses

`harness` in `+config.ts` lists one harness or several. Each harness runs every case that does not restrict itself with `harness` in its front matter. A harness that runs no selected case does not start and writes no report.

The harnesses run side by side on one scheduler. `concurrency` caps the sessions of every harness together.

Each harness keeps its own:

- Settings, judge harness, and session homes. The homes are below the directory of the harness in the directory of the invocation.
- Store, logs, report, and pin below `.ascendo/` (see [Results](#results)).
- Ledger. Each report gives the tokens of its own harness. It gives the cost only when the harness prices its sessions. `codex()` prices none.
- Stop for a rate limit (see [Stops](#stops)).

The harnesses share the discovered suite, the template databases, the digests of the suite, and one report ID. `asc pin <id>` therefore pins the reports of every harness of one invocation together.

Two harnesses of one suite need two IDs. `claude({ id })` sets the ID of a Claude harness. `codex({ id })` sets the ID of a Codex harness. Two harnesses with one ID are a `DuplicateHarnessError`.

The reports of two harnesses are not compared with each other. The harnesses detect triggers differently and can grade with different judges. Each report therefore compares its own conditions and its own pin.

## Plugins

`asc run` takes a plugin source with `--marketplace <dir>`. The option defaults to the current directory. A source is a directory with `.claude-plugin/marketplace.json` or else one plugin.

The `plugins` of the marketplace list each plugin by `name` and by a local `source` path. The entries follow these rules:

- An offline run cannot fetch a remote source. A marketplace entry with a remote source is therefore rejected.
- A source path is `.` or starts with `./`. With `metadata.pluginRoot`, any other path is below that directory. Without it, no harness loads such a path, so it is rejected.
- A plugin is at the marketplace or below it.
- The name of each entry must match the manifests of its plugin.
- No name may appear twice.

An entry can also declare components of its plugin, such as `skills` and `hooks`. Core does not read them. Each harness combines them with the plugin as it does outside Ascendo.

Ascendo supports three plugin formats:

| Format       | Manifest                     | MCP servers                                                                                                                                                              |
| ------------ | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Agent Plugin | `plugin.json` at the root    | `mcp.json` at the root with `mcpServers`                                                                                                                                 |
| Codex        | `.codex-plugin/plugin.json`  | The same as a Claude manifest                                                                                                                                            |
| Claude       | `.claude-plugin/plugin.json` | `.mcp.json` at the root (as `{ "mcpServers": { … } }` or as the server map itself) and `mcpServers` of the manifest (servers inline or the path of a configuration file) |

A root `plugin.json` is an Agent Plugins manifest only when its `$schema` starts with `https://agent-plugins.org/schemas/`. Codex reads it by the same rule. Any other root `plugin.json` is no manifest. Codex 0.172.0 refuses an Agent Plugins manifest and loads nothing of the plugin in these cases: a `$schema` other than the one of version 1.0.0, a `name` that breaks the name rule of Codex, a `version`, `description`, `author`, `homepage`, `repository`, or `license`, or a field of `author`, that is `null` or of another type, an `author` with a key other than `name`, `email`, or `url`, and `keywords` that are no list of texts. Each of these cases fails the run. So does an `extensions` or `extensions["com.openai"]` that is no object, which Codex drops. Any field that Codex does not read passes. Beside an Agent Plugins manifest, Codex reads no name and no server of `.codex-plugin/plugin.json`. Discovery then reads neither. It still requires that file to be part of the plugin, because Codex reads its hooks and apps.

A directory with none of these manifests is a plugin only when a marketplace lists it. A plugin can have several manifests. Each harness reads the manifest of its own format. Discovery therefore reads every manifest that exists, in the order of the table, which is the order of Codex. It reads `.mcp.json` of every plugin, as Claude Code does:

- Every manifest must give the plugin the same name. A manifest that names another plugin is an `InvalidPluginFileError`.
- The plugin declares the servers of every manifest and of its marketplace entry, whose `mcpServers` is that of a Claude manifest. Each of them needs a fake.
- Claude Code needs no manifest. The scope of `claude()` checks the directory of such a plugin (see [Plugin Scopes](#plugin-scopes)).

Only the bundle names its servers. A manifest that points `mcpServers` at an MCPB bundle or a URL is therefore rejected. A configuration file that the manifest names must exist.

The digest of a plugin covers each of its files that no rule ignores. Discovery lists them with the `ignore` package and runs no Git. The rules apply in this order. The last pattern that matches a path wins:

1. The defaults ignore `.git`, `node_modules/`, `.DS_Store`, and `Thumbs.db`.
2. Every `.gitignore` from the Git repository of the plugin down, also outside the plugin. Without a repository, the first one is in the project directory. For a plugin outside the project directory, it is in the plugin.
3. `.ascignore` in the project directory, which is optional. It has the syntax of `.gitignore`. It applies to the plugins inside the project directory. Its negated patterns restore what Git ignores, such as `!dist/` for build output that a hook loads.

The suite and `.ascendo/` are never part of a plugin. No pattern restores them. `asc pin` and an edit of a grader therefore never change the plugin.

The list differs from that of Git in these ways:

- Patterns match with case on every system. Clones on different systems therefore agree.
- `.git/info/exclude`, the global ignore file, and the index are not read. A tracked file that a `.gitignore` ignores is therefore left out.
- A link counts as the file or the directory that it points to. A harness follows it too.
- When Git ignores the plugin as a whole, only the `.gitignore` files inside the plugin apply.

A manifest that a rule ignores is a `PluginSourceError`. An ignored MCP file is no part of the plugin. It declares no server. A manifest that names one is a `PluginSourceError` too.

Core copies the plugin source once for the invocation, before any session, to `+plugins/` in the directory of the invocation. The copy has the structure of the source: `.claude-plugin/marketplace.json` as it is, and the listed files of each plugin at the path of its entry. One plugin without a marketplace is at `+plugins/<directory>/`. Every session of every harness loads that copy. Core then reads the bytes of each plugin from the copy, once. The plugin scopes and every digest of the keys come from that one snapshot. An edit of a plugin during an invocation thus changes no scope, no key, and no session.

- Sources can overlap, such as `./` and `./plugins/a`. Each file is copied once. It counts for every plugin that contains it.

- The copy is read-only. A session that writes to a file of its plugin fails. A plugin keeps its state in `CLAUDE_PLUGIN_DATA`, as Claude Code documents.
  - Each file has no write permission. Its execute permission stays. The digest does not cover that permission, so a change of it alone needs `--force`.
  - Each directory has no write permission. Windows ignores this permission of a directory. There, a session can add files to the copy or delete files from it.
- What a session copies out of its plugin can take over these permissions. An agent that edits such a file then has to change its permission first.
- A deletion that a directory without write permission refuses restores the permissions of the tree and runs again. This covers the copy, the homes, and what they leave in the store.
- `copyFile` clones each file where the volume supports it. A hard link to the source would pass on an edit in place.
- An ignored `node_modules/` is linked into the copy, so that hooks can import its packages. No key covers the packages. They stay writable.
- Of the marketplace, the copy has only these files. A plugin can reach another plugin by a relative path, as in the marketplace. Its digest does not cover that plugin.
- `claude()` loads the copy in place, at no cost per session. `codex()` links it into `CODEX_HOME` of each session (see below).

`plugins` in `+config.ts` lists the plugins that every case loads together. It defaults to every plugin of the source.

A case or a root turn can set its own `plugins` in its front matter. A case that continues a turn and a child turn load the plugins of the turn that they continue. They therefore cannot set `plugins`.

The plugin condition of `claude()` loads the plugins of its set in place:

- The settings of the session name the copy as a `directory` source in `extraKnownMarketplaces` and enable each plugin of the set in `enabledPlugins`. Claude Code then applies the entries. `strictMcpConfig` keeps out every MCP server that the plugins and their entries declare.
- A plugin that no marketplace lists is in `plugins` with `skipMcpDiscovery: true`. Claude Code then reads none of its MCP declarations.
- Claude Code skips a plugin that it cannot load. A session whose `init` message lacks a plugin of the set is a `PluginLoadError`. One cause is a marketplace with a name that Claude Code reserves, such as `claude-plugins-official`.

The plugin condition of `codex()` installs each plugin of its set into `CODEX_HOME` of the session. The install matches `codex plugin add`:

- Codex loads a plugin only from `plugins/cache/<marketplace>/<plugin>/<version>/` of `CODEX_HOME`. It loads no plugin whose directory there is a symbolic link or a junction.
  - Each session therefore gets real directories at `plugins/cache/ascendo/<plugin>/local/`. Each file there is a hard link to a read-only file of the copy. `node_modules/` is linked as in the copy.
  - Codex loads `local` whatever version the manifest names.
- The session loads no MCP server of a plugin. `codex()` leaves out `.mcp.json` and `mcp.json`. It writes each manifest that Codex reads as a new read-only file without `mcpServers`: `plugin.json`, `.codex-plugin/plugin.json`, `.claude-plugin/plugin.json`, and `.cursor-plugin/plugin.json`. Codex therefore starts no server of a plugin. `strictMcpConfig` has the same effect in Claude Code.
- A plugin without any manifest gets its marketplace entry as `.codex-plugin/plugin.json`, without `source`, `policy`, and `mcpServers`. `codex plugin add` writes the same file. Codex ignores the entry of any other plugin.
  - An entry cannot become the `plugin.json` of an Agent Plugin. That format has no field for skills.
- `codex plugin add` does not install a plugin whose source is below `metadata.pluginRoot`, or a plugin without a manifest whose entry has only a name and a source. A session with such a plugin is a `PluginLoadError`.
- The config enables each plugin and names no marketplace. Codex loads an enabled plugin from its cache. `codex exec` refreshes no cache from a local marketplace.

Every MCP server is a user server. A fake in `+servers/` stands for a server that the user installed before the run. Both conditions therefore open the same fakes: the set of the case (see [Servers](#servers)).

Ablating the plugins removes their skills, agents, commands, hooks, output styles, and settings. It removes no server. The verdict then measures what the plugins add to servers that are already installed.

Discovery matches each server that a plugin under test declares to the fake of the same name. This holds for a remote server too. It fails with `MissingFakeServerError` when `+servers/<server>/` does not exist. A case can still leave such a server out of its set. Its sessions then model a user who has not signed in to the server of the plugin.

One fake serves every plugin that declares a server of its name. The fake keeps its user-server tool names `mcp__<server>__<tool>` (see [Not in Scope Yet](#not-in-scope-yet)).

### Plugin Scopes

Each harness decides how its sessions consume a plugin. Core never interprets the plugin conventions of a harness. The `scope` of a harness takes the plugin as `PluginFiles`: its name, the name of its directory, the bytes of each listed file by POSIX path, and its marketplace entry. It returns a `PluginScope`:

- A **unit** is a part of the plugin that enters the context of a session only on demand, such as a skill. Its anchor is the file that names it. Its members are whole files or the front matter or the body of a Markdown file. The unit also lists the names by which the harness invokes it, the units that a session observes together with it, and whether observing it runs code of the plugin.
- The **surface** is every part that no unit claims, plus the marketplace entry. The harness loads it into every session. Anything that the adapter places in no unit therefore stays surface.
- `executes` marks a plugin that runs code in every session, such as hooks. All of such a plugin is surface. A process of a plugin can read the files of every plugin of the session. When any plugin of a set runs code, every plugin of the set therefore counts as surface in full.
- `roots` are the places besides the copy where a session reaches the plugin root: the installs of the harness and the tokens of its environment.
- A Markdown file (`.md`) is inert. Any other file can be a script or data that a script reads. Its bytes therefore do not decide what enters the context.

Discovery calls the scope of every harness of the suite for every plugin before any session. It passes the bytes that core read from the copy (see [Plugins](#plugins)) and returns the plugin scopes that it checked. The keys and the observations of each harness use them. Each session also receives the scope of every plugin that it loads. Its adapter takes the unit of each skill that the session invoked from these scopes. A scope that throws `PluginSourceError` rejects the plugin for its harness. Discovery throws a `PluginRejectedError` with the harness, the plugin, and the rejection as its `cause`. A suite without that harness never sees the rejection.

Discovery also checks each scope. Every anchor and every member is a listed file. No part belongs to two units. No two units share an anchor or a name. Every unit that a unit includes is a unit of the plugin. Only a Markdown file is split into front matter and body. A violation is a bug of the adapter.

Core turns every CRLF into LF. It then splits a Markdown file as Claude Code does. The front matter runs from a leading `---` to the next `---` anywhere. It ends with the whitespace after that `---`. The front matter and the body together are the whole text. An edit anywhere therefore changes one of them. Core also has the one YAML parser of every front matter. Each harness parses the front matter of a plugin with it. So does discovery for a suite file. It merges `<<` as Claude Code does. It rejects YAML that does not parse, a duplicate key, and a front matter that is no mapping. Each adapter keeps the rules of its harness on top of it, such as how the harness finds the front matter.

The scope of `codex()` follows the skill loader of Codex 0.172.0:

- A **skill root** is a `skills` path of the manifest that Codex reads. Codex reads the root `plugin.json` of an Agent Plugin, else the first of `.codex-plugin`, `.claude-plugin`, and `.cursor-plugin`, else the marketplace entry, which the install writes as `.codex-plugin/plugin.json`. Without `skills`, the skill root is `skills`. Codex ignores a path that does not start with `./`, is `./` alone, starts with `/` after it, or has a `..` segment. It also ignores a value that is no path and no list of paths. Codex on Windows also ignores a path that starts with a drive letter. It splits a path at `\` too. The run applies both Windows rules on every host. A `skills` value or path that Codex ignores fails the run. Ascendo does not support the plugin root as a skill root. A path of the plugin root itself, such as `./.`, fails the run. An Agent Plugin, which a root `plugin.json` with the Agent Plugins `$schema` makes, always has `skills`.
- A **skill directory** is the directory of a `SKILL.md` below a skill root. A nested `SKILL.md` starts its own skill directory. In an Agent Plugin, only a direct child of a skill root is a skill directory. Codex skips a `SKILL.md` below a hidden directory of a skill root. Any other `SKILL.md` is a plain file, which the scope does not parse.
- A `skill` unit holds the body of its `SKILL.md` plus every non-Markdown file of its skill directory. Its name is `<plugin>:<name>` by the `name` of its front matter, else by its directory. The installer reports a trigger by the same rule. Two skills with one name are a `SkillNameError`.
- A `doc` unit is each other Markdown file of a skill directory, body only. It has no name. Only a path mention observes it.
- `agents/openai.yaml` of a skill directory is surface. Codex reads its policy, interface, and dependencies when it loads the skill into every session.
- Codex finds the front matter of a `SKILL.md` by lines. Its first line trims to `---`. The next line that trims to `---` closes it. Codex skips a skill whose `SKILL.md` is no UTF-8. It also skips one whose front matter is missing or empty, does not parse, has no `description`, has a `name` of more than 64 characters, or has a `metadata` that is no mapping with a text `short-description`. Such a `SKILL.md` fails the run. Codex reads any scalar as text. The scope still rejects a `name`, a `description`, or a `short-description` that YAML reads as no text, such as `7`. It takes a `metadata` of `~` or `null`, which Codex skips. The scope merges `<<`, which Codex reads as a plain key. A `name` or a `description` from a merge key therefore differs from Codex. Codex retries YAML that does not parse with some values quoted. The scope rejects that YAML, so that its author quotes them.
- Codex lists a skill by its front matter in every session. The split of core can end the front matter earlier, such as at a `---` inside a value. Such a `SKILL.md` stays surface as a whole.
- Every file outside skill directories is surface, and so is every manifest. Codex has no plugin agents.
- A manifest that does not parse as a JSON object is a `PluginSourceError`.
- A manifest or the marketplace entry can place a component anywhere below the plugin root, such as `apps` or an interface asset. Every path that it names outside `skills` and `source` stays surface with every file below it, even inside a skill directory. Codex takes such a path only with `./`. The scope also takes every text below `extensions` as a path without `./`, which covers `extensions["com.openai"].onboardingSkill`.
- The plugin runs code in every session if it declares hooks. It declares them in `hooks/hooks.json` or as a `hooks` key in a manifest or in its marketplace entry.
- The root is the install below `CODEX_HOME`: the marker `plugins/cache/ascendo/` with the path `<plugin>/local/`. The marker leaves out `.codex/`, so that it also matches a call that spells the install as `$CODEX_HOME/plugins/…`, `$env:CODEX_HOME\plugins\…`, or a relative path from `CODEX_HOME`. The agent's shell gets `CODEX_HOME`.

#### Claude Code

The scope of `claude()` reproduces the plugin loader of the Claude Code that the Agent SDK bundles. It reads the listed files and the marketplace entry. It runs nothing. When it cannot tell how Claude Code reads a file, it takes the wider reading: more surface or code that runs.

The scope is strict. It fails the run on a source that Claude Code tolerates but reads otherwise than written: a manifest, `settings.json`, or a front matter that does not parse, a front matter value of the wrong shape, a skill directory with two spellings of `SKILL.md`, a spelling other than `SKILL.md` below `skills/` or at the plugin root, a component file whose extension is not exactly `.md`, a preload or an `agent` setting that names no single unit of the plugin, an agent with more preloads than Claude Code takes, and `settings.json` or a component directory in another letter case. The error names the plugin and the file. The scope checks a plugin that `executes` too.

A plugin passes through the scope in four steps:

1. **Processes.** Claude Code starts code of a plugin in every session through hooks, monitors, language servers, and executables that it puts on the shell path. A manifest key that the scope does not understand counts too. Such a key can load components from places that the scope does not read. A new feature of Claude Code then falls on the safe side. In either case, the scope declares no units. The plugin then `executes`.
2. **Units.** Otherwise, each file becomes what Claude Code loads it as. A skill holds its main file and the scripts and data of its directory. Every other Markdown file of a skill directory is a doc. No name invokes a doc. A command or an agent holds its own file. Every other file is surface. So is every file that a manifest or the entry names. Claude Code loads such a file on its own.
3. **Front matter.** The scope reads the front matter of each unit as Claude Code does. It reads `skills` only for an agent.
4. **Code and context.** A skill runs code when its front matter declares hooks. A skill or a command runs code when its body embeds a shell command that Claude Code runs before the model sees the body. Claude Code ignores the hooks of a command and of a plugin agent. An agent includes the skills and commands that it preloads. It can preload only one that the model can invoke and that has a description. A body that Claude Code can load without its name is surface. Claude Code describes a skill or a command without a description by its body. It loads one with matching paths on its own. The agent that `agent` in the plugin settings names is in every session. Its body is surface. Every other agent keeps its body. Without `skills/`, Claude Code loads the `SKILL.md` at the plugin root as a skill. Its body is surface. Two units that share a name lose it. The plugin `executes` when a unit that runs code loads in every session or loses its name. It also `executes` when the root `SKILL.md` runs code.

The roots are the shell spellings of the plugin root and of the skill directory. Claude Code exports neither to a shell of the agent.

`claude()` rejects a plugin without `.claude-plugin/plugin.json` and without a marketplace entry when its directory differs from its name. Claude Code names such a plugin by its directory. A suite that runs only `codex()` loads such a plugin.

### Observation

A session observes a unit when its context can hold the unit. It observes a plugin **whole** when Ascendo cannot tell which parts of the plugin it reached. Ascendo never parses a command, a script, or a path. It matches the text of each tool call against strings that it computed itself, and it assumes the whole plugin wherever that match explains nothing. Over-invalidation is acceptable. A stale reuse is a bug.

The harness reports what a session read as `AgentOutcome.observed`, a `SessionReads`:

- `units`: the units that the harness loaded without a path, as `<plugin>:<anchor>`, such as an invoked skill, an agent, or an expanded command.
- `whole`: the plugins whose loaded content the adapter could not map to a unit.
- `calls`: the input of each tool call of every thread, subagents included, as text: the tool name and its full input, with the working directory where the harness records one.
- `outputs`: the output of each tool call that can name the paths that it touched, such as `rg -l`, `Get-ChildItem -Recurse`, Claude's `Grep` and `Glob`, and the report of a subagent.
- `opaque`: the adapter could not account for every tool call of the session.

`Invoked.unit` names the unit that the name of an invoked skill or agent resolves to.

The Claude harness reads the messages of every thread, subagents included. Each tool use is a call, and the text of each tool result is an output. Any tool can print paths, such as a subagent that reports the files that it found. A session that uses a tool whose work can reach the model outside the message stream is `opaque`: `Monitor`, whose output arrives as notifications, `Workflow`, which runs scripted subagents, and `CronCreate`, `ScheduleWakeup`, and `RemoteTrigger`, which start later turns. `Task` is another name of `Agent`. Each `Skill` and `Agent` tool use and each slash command names a skill, an agent, or a command, which resolves in this order:

1. A name that the scope of a loaded plugin lists observes that unit. The scope lists names that Claude Code does not show, such as the `name` of the front matter of a skill.
2. A name that only the `init` message of the session lists, outside the namespace of every loaded plugin, belongs to Claude Code or to one of its built-in plugins. It observes nothing. Inside the namespace of a loaded plugin, a name that its scope does not list can still load one of its units, such as a name that two of its units share.
3. Any other name observes every loaded plugin whole. Claude Code resolves a name that it does not find by its suffix, across plugins.

The Codex harness takes the reads of a session from the logs that Codex writes in its state directory, one for each thread. The stream of the SDK carries only the main thread. The adapter therefore reads every log after the turn, before core removes that directory:

- Each tool call of every thread is a call with its full input. The threads of subagents count too. Each tool output is an output. Codex cannot tell a listing from any other output. Every output therefore counts.
- In code mode, Codex runs each shell command inside a script. The script, each command that it ran with its working directory, and the full output of that command all count. A command that hides its output from the script therefore still counts.
- A skill that the prompt mentions by its qualified name `$<plugin>:<skill>` is a unit. Codex injects that skill into the context. A mention by a path observes every loaded plugin whole.
- A line of a log that does not parse stops the run with an error that names the log and the line. So does a tool item of a known type that does not parse.
- `opaque` is `false`. Codex writes a log for every thread. Ascendo never turns on the guardian review that encrypts the input of a call.
- A session that continues a turn appends to the restored recording. The log of that thread skips the recording. The session that recorded it already observed its calls. A subagent that forks the thread repeats these calls. That only observes more.

`observeSession` in `packages/core/src/run/observe/` takes the loaded plugins with their scopes and the reads of a session. It is pure and returns the whole plugins, the observed units, and a pessimization for each plugin that became whole, with its reason and the offending call or line of output:

1. An `opaque` session observes every loaded plugin whole (`opaque`).
2. Each plugin in `whole` is whole (`unexplained`). The `units` are closed over `includes`, as an agent preloads its skills. When one of them runs code, every loaded plugin is whole (`executes`), because a process can read the files of every plugin.
3. Each call is matched against the roots of every plugin (below).
4. Each line of each output is matched the same way, against the roots with a path only. A token of the environment appears only in a command. A printed path ends at its line, so a `..` on one line cannot continue a marker on an earlier one. A call stays one text, because a `..` after a `cd` into a root climbs from that root.

A unit or a plugin of `SessionReads` that the session did not load is a bug of the adapter, and `observeSession` throws.

Core stores what each attempt and each recording observed with the digests of that time (see [Cache](#cache)). The call that made a plugin whole is stored with the attempt like its transcript: core redacts the credential in what the harness reports, and the store replaces the locations of the session by placeholders. The store scrubs each call before it writes the call into JSON. A path that the call escapes itself, such as one in a string of a script, is then still found.

**Roots.** Each plugin has the root of its copy, the marker `+plugins/` with the path of its entry, such as `tracker/`, and the roots of its scope. A marker is the text that every plugin of the place shares, such as `plugins/cache/ascendo/` or `${CLAUDE_PLUGIN_ROOT}`. A root matches every spelling that ends with it: an absolute path, `~/…`, `$HOME/…`, and a relative path such as `../../../+plugins/tracker/`.

**Normalization.** Each call, each marker, each path, and each file path pass through one normalization, a loop over the characters without a `RegExp`: Unicode NFC, `toLowerCase()`, and one `/` for every run of `/` and `\`. A JSON-escaped Windows path then reads like a POSIX path. A second copy of each call has every `%XX` escape decoded, so that a `file:` URL with `%2B` for `+` matches. Both copies are scanned.

**Matching.** For each occurrence of a marker:

- When a `..` follows the start of the marker anywhere in the call or the line, every loaded plugin is whole. A `..` after a root can climb into the root of any plugin, as in `cat …/+plugins/tracker/../other/skills/ping/SKILL.md`. A `..` before the marker only climbs to the directory that holds the root.
- When no plugin's path follows the marker, every loaded plugin is whole. That covers a root that a quote splits, such as `+plugins/"tracker"/…`, the root of the marketplace, and a root without a separator after it.
- Otherwise, each plugin whose path follows the marker is a candidate. A token has an empty path, so every plugin is a candidate. From the end of the root, a trie of the normalized paths of the listed files of the candidate is walked along the text. The first file that the walk reaches is collected, together with every file whose path extends it. That covers a glob or a brace expansion after a full file name, such as `…/notes.md*`.

**Attribution.** For each candidate:

- An inert file observes each unit that it anchors or is a member of. An inert file of the surface observes nothing.
- A file that is not inert makes every loaded plugin whole (`file`). It can be a script, or data that a script reads. Ascendo never analyses scripts.
- When nothing is collected, the candidate is whole (`unexplained`). The text names its root, a directory, a glob before a file name, or a variable.

A `cd` into a plugin, a working directory inside it, and a relative path from there therefore make the plugin whole. What a `cd` does is never worked out.

**Known gaps.** A call can reach a plugin without any root in its text or its output. String matching cannot see these reads:

- A recursive read from an ancestor directory that prints no path, such as `grep -rh label ../../..` or `find ../../.. -name '*.md' -exec cat {} +`. No plugin is below `HOME`, so `~` reaches none.
- A `cd` into an ancestor of a root, followed by a relative path below it.
- A path in the 8.3 short form of Windows, such as `_PLUGI~1` for `+plugins`.
- An encoded or assembled command, such as `-EncodedCommand` or `$(echo /run/+plu)gins/…`.

Running a Markdown file of a plugin as a script, as in `bash notes.md`, is out of scope by design. Every `.md` file is text.

## Modes

The mode is the subcommand of `asc run`. It chooses what to run and overrides no setting.

| Mode   | Conditions          | Runs per condition            | Output                                                                                                                               |
| ------ | ------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `lite` | baseline and plugin | 3, the first wave             | The graders, the triggers, the scores of each case in both conditions, a verdict for each role, and both conditions against the pin. |
| `full` | baseline and plugin | 3 to `maxRuns`, for each role | The same as `lite`, after a second wave that sizes each verdict to the target. Only a `full` report can be pinned.                   |

- The baseline condition omits the plugins entirely and with them the fakes of their servers. The no-plugin baseline of `claude plugin eval` does the same (see [Plugins](#plugins)). Both conditions get the same user servers: the set of the case (see [Servers](#servers)).
  - The `skills` option cannot ablate a skill that a prompt invokes by slash command. Ascendo therefore does not ablate by skill.
- `lite` is `full` with `maxRuns` equal to the first wave. It has no code path of its own: its runs are attempts 1 to 3 of each condition of `full`, with the same cache entries. A later `full` reuses them and runs only its second wave, and a later `lite` reuses the first wave of `full`.
- Both modes take globs that select a subset of the cases, such as `asc run full tracker "*/search"`. Without a glob, every case runs.
  - A glob selects a case when `path.posix.matchesGlob` matches the case ID or one of its groups. `tracker` thus selects every case of that group.
  - A glob that matches no case is an `UnmatchedGlobError`.
  - Discovery loads and checks the whole suite first. A subset therefore finds the same errors and gets the same digests as the whole suite.
  - The globs are not part of any key. A subset reuses the runs of the whole suite, and the whole suite reuses the runs of a subset.
  - The verdicts, the waves, and the exit code cover the selected cases. The report holds the globs, and it cannot be pinned (see [Pin](#pin)).
- `full` sizes the runs of each role in two waves (see [Waves](#waves)). A verdict gains more power from distinct cases than from runs (see [Power](#power)).
- Both modes give each role its verdict with its `detectable`, and compare both conditions with the pin. Only a `full` report can be pinned (see [Pin](#pin)).
- Both modes exit with 2 when the plugin condition regressed against the pin, and with 1 on a conflict with the pin (see [Changes of Cases and Plugins](#changes-of-cases-and-plugins)).

## Servers

Each server has its own in-memory SQLite database on `node:sqlite`. Core creates, seeds, snapshots, and restores it. The database adapter only reads `+schema.ts` and wraps the database for user code:

- With `database: DRIZZLE`, `+schema.ts` defines the Drizzle tables of the server (Drizzle ORM v1). Table names have no prefix.
  - `db` is a Drizzle database. `@ascendo/drizzle` registers the type of `db`.
  - `asc sync` types the rows of each world from the tables.
- Without a database adapter, `db` is the `DatabaseSync` itself. Only an adapter can create the tables of `+schema.ts` and insert rows. A `+schema.ts` or a world with rows therefore fails with `MissingAdapterError`.

`+schema.sql` is optional. It holds the statements that the schema layer cannot define, such as FTS5 and `vec0` virtual tables and triggers. Ascendo executes it after the DDL of `+schema.ts`.

Declare each virtual table in `+schema.ts` as `sqliteView(...).existing()` to query it with Drizzle.

A tool file exports a `Tool` as its default export:

```ts
import type { Tool } from '@ascendo/core';
import { eq } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-orm/zod';
import { z } from 'zod';

import { issues } from './+schema.ts';

const input = z.object({ id: z.number().int() });
const output = createSelectSchema(issues);

export default {
	description: 'Fetch one issue by its ID.',
	input,
	output,
	handler: ({ input, db, structured, error }) => {
		const issue = db.select().from(issues).where(eq(issues.id, input.id)).get();
		return issue ? structured(issue) : error(`Issue ${input.id} not found.`);
	},
} satisfies Tool<typeof input, typeof output>;
```

Rules for tools:

- `input` and `output` implement Standard Schema and Standard JSON Schema. Zod 4.2+ and ArkType implement both. Wrap a Valibot schema with `toStandardJsonSchema`.
- Ascendo advertises `input` as `inputSchema` and `output` as `outputSchema`. It validates the input of each call and the value of each `structured()` result.
- The optional fields `title`, `annotations`, `icons`, and `_meta` are the fields of the MCP `Tool` definition. Ascendo advertises them in `tools/list` as they are. Therefore, copy the values of the real server.
  - Claude Code reads the hints in `annotations` (such as `readOnlyHint` and `destructiveHint`) for concurrency, retries, and auto-mode permissions.
  - Claude Code reads the `anthropic/*` keys in `_meta`, such as `anthropic/searchHint` and `anthropic/alwaysLoad` for tool search and `anthropic/maxResultSizeChars` for the result size limit.
- An unknown key in `annotations` or `icons` is an error. Each value in `_meta` must be JSON.
- The fake server does not support tasks. A tool therefore has no `execution` field.
- A returned string is one text block. Ascendo does not parse it.
- `structured(value)` returns `structuredContent` and the serialized JSON as a text block.
- `error(message)` returns a tool execution error.
- `file(specifier)` returns a reference to a file URL or an absolute path. The fake server reads the file when it answers. The file extension selects the block type: text, image, audio, or embedded resource.
- A plain object is not a valid result. This prevents confusion between a content block and a row.
- A tool module keeps no module-level mutable state. Ascendo imports each module once. Concurrent runs share it.
- All state of a run lives in `db`.

A case or a root turn lists the fake servers that its sessions get, such as `servers: [docs]` or `servers: []`. This list is the set of the case. Without the key, the set is every server of `+servers/`.

- An ID that `+servers/` does not have is an `UnknownServerError`.
- A case that continues a turn and a child turn get the set of the turn. Their front matter rejects `servers` in the same way as `plugins`.
- A server outside the set is absent from the session and records no calls. In the transcript, each of its tools has an empty list of calls. A grader that expects none of its calls therefore passes. `db` has no database of it.

## Cases

`+prompt.md` contains the first user message. Its YAML front matter contains only these keys:

- The section of the harness. It overrides the settings of the harness (see [Configuration](#configuration)).
- `role` (required): `target` or `canary`. The role selects the test of the verdict (see [Scoring](#scoring)).
  - A target is a case that the plugin should make pass.
  - A canary is a case that passes without the plugin. The plugin must not break it.
- `plugins`: the plugins that the case loads together. They default to `plugins` of `+config.ts` (see [Plugins](#plugins)). A case that continues a turn loads the plugins of the turn.
- `servers`: the fake servers that the case gets. They default to every server of `+servers/` (see [Servers](#servers)). A case that continues a turn gets the servers of the turn.
- `triggers`: the skills and agents of the plugins that the case expects to fire, as `<plugin>:<name>`.
- `after`: a turn to continue, as `<conversation>/<turn>`.
- `harness`: the IDs of the harnesses that run the case. Without it, every harness runs it.
  - An ID that `+config.ts` does not list is an `UnknownHarnessError`.
  - A case that only one harness can run names it, such as a prompt that starts with a slash command of `claude()`.

The front matter is not part of the message.

`+world.ts` exports a `World`: the rows of each server database and the faults of each tool. A fault replaces the result of a matching call with a tool error.

```ts
import type { World } from '@ascendo/core';

export default {
	tracker: {
		rows: {
			issues: [{ id: 4820, title: 'Login fails on Safari 19', priority: 'high', assignee: 'lee' }],
		},
		faults: { get_issue: [{ attempt: 1, error: '503 Service Unavailable' }] },
	},
} satisfies World;
```

A case has one world. To test a variation, create a separate case.

A world seeds only the servers that it names. The other servers of the set start empty.

Discovery rejects a world that names an unknown server, an unknown tool, or an unknown table. A view cannot take rows. Discovery therefore also rejects rows for a view of `+schema.ts`. A world that names a server outside the set of its sessions is an `ExcludedServerError`.

A case with `after` starts from the state that its turn left. It therefore has no `+world.ts` and no `+workspace/`. The world of its conversation still supplies the faults.

## Conversations

A conversation is a tree of turns. Each `<turn>.md` holds one user message.

The front matter of a turn can set `after: <turn>` to continue another turn of the same conversation. It can also set the overrides for the harness.

A root turn can set `plugins` and `servers`. A child turn loads the plugins and gets the servers of its parent (see [Plugins](#plugins) and [Servers](#servers)).

`+world.ts` and `+workspace/` of the conversation are the start state of each root turn. The world must seed only servers of the set of each root turn. Discovery rejects a reference to an unknown turn and a cycle.

A turn is recorded once for each generation of its chain and resumed by every case that continues it. A recording in `.ascendo/store/<harness>/turns/<chain-key>/<generation>/` holds:

- `session.jsonl`: the session of the harness, such as the session file of Claude Code or the rollout of Codex.
  - The harness replaces the working directory, the home directory, the root of each loaded plugin, and the session ID by placeholders.
  - The config directory of `claude()` sits in the home. The placeholder of the home therefore covers it.
  - The state directory of the session sits outside the home. It gets a placeholder of its own. `CODEX_HOME` of `codex()` is that directory, so the placeholder also covers the plugins that Codex installs below it.
  - The placeholders make the recording portable. The harness restores them for each session that continues the turn.
  - The harness replaces each path in every spelling that it writes the path in. Each spelling gets a placeholder of its own. The harness restores each spelling as it was.
  - Core reads the forward-slash form of a path as the path itself. That form therefore comes back in the native form. Windows reads both.
  - `claude()` writes the native path, the drive form `/c/Users/…` in the Git context of each tool call, and the form that its Bash tool prints on Windows.
    - On Windows, its Bash tool is Git Bash. The default mount table of Git for Windows mounts the temp folder of the user as `/tmp` and every other path by its drive. A working directory therefore prints as `/tmp/…`.
    - On Linux and macOS every form is the native path.
  - `codex()` writes the native path, its forward-slash form in PowerShell commands, and a `file:` URL.
    - A session that continues a turn writes the rollout under a new thread ID. It then resumes that thread. The recording thus stays the same for every session that continues it.
- `meta.json`: `versions` (the harness versions that recorded the turn and the turns that it continues), the recording time (`recordedAt`), and `carried`: the cost and the tokens that the recording session reported. A session that resumes or forks a transcript reports its totals again. Each session that continues the turn therefore subtracts `carried` and counts only its own spend. It also holds what the recording session observed of its plugins and its pessimizations, as an attempt does (see [Cache](#cache)). The store scrubs the call of each pessimization of the locations of the session.
- `workspace/`: the files after the turn.
- `databases/<server>.db`: each serialized database after the turn.

The raw SDK stream of the recording session goes to `.ascendo/local/logs/<harness>/turns/<chain-key>/<generation>/raw.jsonl`. It is for debugging.

`asc run` records a turn when the generation that it chooses holds no recording (see [Cache](#cache)). A generation of a turn is valid when its recording exists and every unit that the recording observed has the same digest now. No minimum of attempts applies. A recording is a fixed start, like the workspace of a case, and no tally counts it. A turn thus records once, and records again only when its own observations no longer hold.

What a case that continues a turn measures is therefore conditional on its recorded start: how the plugin does after this recorded turn, not over every way that the turn could go. A new recording changes the start digest of every case that continues it, which starts a new chain for each. The chain key of a turn covers:

- the IDs of the conversation and the turn
- its prompt
- its overrides for the harness
- the recording of its parent (or `+world.ts` and `+workspace/` of the conversation)
- the shared inputs of the [chain key](#cache), the condition included

A changed turn records under a new chain key.

A run of a case that continues the turn passes the recording to the harness as `continues`. The harness restores it itself. `claude()` copies the recording into the config directory in the home of the session under a new session ID, restores the placeholders, and resumes it with `forkSession`.

The recording thus stays unchanged. Every run of the case resumes the same recorded sample of the turn.

A child turn records itself the same way. It is a fork of its parent.

Git keeps no empty directory. A recording without `workspace/` therefore starts from an empty workspace.

A recording is stale when it misses the database of a server. A stale recording is recorded again into its generation. A recording whose metadata is unreadable leaves its generation invalid, so that the turn records into a new generation.

The counters of the faults restart in each session.

## Graders

Each `.ts` or `.md` file directly in `+graders/` is one grader. The file name is the grader ID. Any other file there belongs to the graders, such as a fixture or a private helper.

A `.ts` grader exports a `Grader` object as its default export. A preset from `@ascendo/core/presets` returns a `check` function. The grader object sets the metadata.

```ts
import type { Grader } from '@ascendo/core';
import { called } from '@ascendo/core/presets';

export default {
	weight: 2,
	check: called({ server: 'tracker', tool: 'get_issue', input: { id: 4820 }, times: 1 }),
} satisfies Grader;
```

The presets are:

- `called({ server, tool, input?, result?, times? })`: the calls of a fake tool. `input` matches the arguments as the agent sent them. The input schema of the tool has not transformed them yet.
- `used({ tool, input?, times? })`: the tool uses of the harness, such as `Bash`.
- `skillUsed({ plugin?, skill, times? })`: the runs of one skill.
  - `plugin` names the plugin of the skill. Without it, the preset counts a skill that belongs to no plugin.
  - A run is any run of the skill that the harness reports. This is the same source that [trigger detection](#triggers) reads.
- `replyMatches({ pattern })`: the final reply.

An expectation (`input` or `result`) is a plain value, a Standard Schema, or a predicate:

- A plain value matches as a deep subset.
  - An object matches by the keys it lists.
  - An array matches by its length and order. Each of its items matches by the same rule.
  - Any other value matches with `Object.is`.
- A schema matches when it validates the value.

`times` is a count or `{ min?, max? }` (default `{ min: 1 }`). On a miss, the rationale names the closest call and its issues.

A grader receives a `GradeContext`:

- `transcript`: the normalized transcript, the calls of each fake tool (`calls`), every run of a skill (`skills`), and two indexes (`reply`, `toolUses`). Ascendo computes each index on first access, freezes it, and shares it with all graders of the run.
- `workspace`: the copy of the final workspace (`root`) and the list of changed paths (`changes`). Ascendo compares content hashes from the start and the end of the run.
- `db`: the final database of each server. `PRAGMA query_only` is on. An accidental write therefore fails.

A grader does not write files.

Every `.ts` grader runs in every invocation, so that a change of anything that it reads takes effect. `cache: true` reuses the score of a reused session while the grader, its imports, and the files of `+graders/` that are no grader stay the same. Such a grader must depend on nothing else.

A `.md` grader is a judge. The body is the rubric. The YAML front matter can set `votes` (default 3), `weight`, `required`, and a section of the judge harness that overrides its settings for this judge (see [Configuration](#configuration)).

Each vote is a read-only session of the harness. The judge thus cannot change the evidence. `claude()` gives it only the `Read`, `Grep`, and `Glob` tools. `codex()` runs it in the `read-only` sandbox of Codex.

`codex()` passes the system prompt of the judge as the developer instructions of the session. An output schema constrains the final message. The verdict is the JSON of that message.

Every judge of the run shares one home (see [Isolation](#isolation)). Its working directory is `run/` in that home. `run/` holds a copy of `transcript.jsonl` and a copy of the final workspace as `workspace/`.

The prompt contains only the rubric. The system prompt tells the judge that the first message of `transcript.jsonl` is the task of the agent. The session returns a structured verdict (`PASS` or `FAIL`) and a `rationale`.

A session that ends with an error or without a valid verdict is a `JudgeError`. A `JudgeError` stops the invocation (see [Stops](#stops)).

`triggers` is not a grader. It is an assertion of the plugin condition that the report gives beside the score.

The baseline condition can never fire a trigger of the plugin. A grader that only the plugin condition can pass would inflate the difference between the conditions. A rule that both conditions can meet, such as "must never invoke X", is a grader: `skillUsed({ plugin: 'P', skill: 'X', times: 0 })`.

## Triggers

The harness reports each skill and each agent that a session ran as a record: its kind (`skill` or `agent`), its plugin, its name as the transcript shows it, and the unit that the name resolves to. A skill or an agent that belongs to no plugin has no plugin. One that belongs to no plugin under test has no unit.

Core reads two things from the records:

- The skills of the run are every record of a skill, by name.
- The triggers of the run are the units that fired. Each appears once. A harness can name one unit in several ways, such as by its directory and by the `name` of its front matter. Every name of a unit therefore counts as the same trigger.

A trigger of any loaded plugin counts.

The front matter writes a trigger as `<plugin>:<name>`. Discovery resolves it through the names of the plugin scope of every harness that runs the case. It looks only in the plugins that the case loads. A trigger of a plugin that the case does not load fails the run. So does a trigger that names no unit for one of the harnesses. The error names that harness.

The counts and `MISSED` compare units. The report shows an expected trigger as the case writes it. It shows any other unit that fired as `<plugin>:<anchor>`.

`claude()` reports these records:

- A `Skill` tool use by its `skill` on every thread (subagents included).
- An `Agent` tool use by its `subagent_type`.
- A slash command that the harness expands before the model sees it. A prompt that starts with `/<plugin>:<skill>` runs the skill without a `Skill` tool use.
  - Every session therefore registers a `UserPromptExpansion` hook. The hook writes the expansion to `raw.jsonl` and returns nothing. The hooks of the plugin thus decide as they would without it.
  - Only a command whose source is a plugin names a plugin.

Claude Code names the skill or agent of a plugin `<plugin>:<name>`. `claude()` reads the plugin from the text before the first `:`.

The Codex adapter reports each skill that the prompt mentions and a skill for each `SKILL.md` that a successful shell command printed:

- Codex lists its skills to the model. The model runs a skill by reading its `SKILL.md`.
- Codex names a skill by the `name` of its front matter. Without a `name`, it names the skill by its directory. `codex()` reports the skill of a plugin by the same name.
- A skill counts only when the output of the command holds the line `name: <skill>` of its front matter. A command that only tests for the file does not count. A glob names no skill.
  - A `SKILL.md` outside the plugins names its skill by its directory.
- The full path of the `SKILL.md` of a skill directory of an installed plugin names that plugin. Any other `SKILL.md` names a skill without a plugin.
- Codex has no plugin agents. `codex()` therefore reports no agents.
- The stream of a thread holds no item of a subagent of Codex. A skill that only a subagent runs therefore does not count. Nor does a skill that the model applies from its description without reading its `SKILL.md`.
- Codex injects a skill that the prompt names as `$<plugin>:<skill>` into the context. The adapter reports that skill as invoked. A mention by a path is not a trigger. Its path depends on where the install lives on the machine.

For each case, the report shows how often each expected trigger fired in the completed plugin runs and which other skills or agents of the plugin fired. A case whose expected trigger did not fire in every completed plugin run has the flag `MISSED`.

A run whose trigger did not fire still counts toward the scores and the verdict (intent-to-treat). The verdict measures what installing the plugin does. Leaving those runs out would bias the verdict toward the plugin: the runs that the plugin handles badly are the ones that would leave.

## Scoring

- A grader score is a number from 0 to 1. Presets and judges return 0 or 1.
  - A judge returns 1 when more than half of its votes are PASS. A tie therefore fails.
- The run score is the weighted mean of the grader scores.
- A required grader with a score below 1 sets the run score to 0.
- A grader passes in a run when its score is at or above the threshold of 1. A run passes when its score is at or above the threshold.
- A run counts when its session completed without errors. The summaries count only completed runs.
  - An errored run is graded and reported. No summary counts it.
- The report gives the mean score, pass@k, and pass^k for each grader, each case, and the suite. pass^k measures reliability: the chance that $k$ runs all pass.
- The report gives the Wilson interval of the pass rate of each condition of each case.
- The suite aggregates count only the cases with at least one completed run.
  - A case whose sessions all error does not enter the mean as a 0 that no run produced. It does not empty pass@k either.
  - The report lists the left-out cases in `excluded`.
  - A summary without a completed run has no `mean`.

### Verdicts

The report of either mode gives one verdict for each role that has a case.

The verdict compares the mean run scores of the conditions, not the pass rates. A run score keeps partial credit. It carries more information than a pass.

`weight` and `required` decide how much each grader counts.

For case $i$ of a role, let $\bar s^{\text{plugin}}_i$ and $\bar s^{\text{baseline}}_i$ be the mean scores of its completed runs in each condition. A case without a completed run in each condition leaves the verdict. The report lists it in `excluded`.

The difference of case $i$ is:

$$d_i = \bar s^{\text{plugin}}_i - \bar s^{\text{baseline}}_i$$

The estimate of the verdict is the mean $\bar d$ over the $N$ counted cases. Each case counts equally.

The verdict tests a null hypothesis about the true mean difference $\mu_d$:

| Role     | Test            | Null hypothesis $H_0$                                   | Verdict when the interval rejects $H_0$ |
| -------- | --------------- | ------------------------------------------------------- | --------------------------------------- |
| `target` | superiority     | $\mu_d \le 0$: the plugin does not help                 | `IMPROVED`: $L > 0$                     |
| `canary` | non-inferiority | $\mu_d \le -\delta$: the plugin costs at least $\delta$ | `SUSTAINED`: $L > -\delta$              |

$L$ and $U$ are the bounds of the 95% interval of $\mu_d$. The margin is $\delta = 0.1$.

A test can never show that the plugin has no effect. A canary shows instead that the plugin costs less than $\delta$.

A role is `REGRESSED` when $U < -\delta$. Here $\delta = 0$ for a target.

A role is `INCONCLUSIVE` when the interval decides neither way. `INCONCLUSIVE` means that the suite cannot tell. It is not evidence that the plugin has no effect.

The interval is the union of two 95% intervals, clipped to $[-1, 1]$:

- The paired interval over the cases measures the spread between the cases. With $s_d$ as the standard deviation of the $d_i$, it is:

$$\bar d \pm t_{0.975,\,N-1} \cdot \frac{s_d}{\sqrt N}$$

- The Newcombe interval over the pooled runs measures the sampling of the runs. It takes the sum of the run scores of each condition as a count of fractional passes. It combines the Wilson interval of each condition.
  - A run score lies in $[0, 1]$. Its variance is therefore at most $\mu(1 - \mu)$, the variance of a pass with the same mean. The interval is thus conservative.

The paired interval collapses to a point when every $d_i$ is equal. This happens when every canary passes every run in both conditions. The paired interval also needs at least two cases.

The Newcombe interval stays wide at 0% and 100%. The union keeps a verdict from claiming more than either source supports.

For example, 12 canaries that pass every run in both conditions give $L = -0.096$ and `SUSTAINED`. 8 such canaries give $L = -0.138$ and `INCONCLUSIVE`.

Every verdict with an interval also gives `detectable`: the smallest distance from the null bound that a test of this width detects with 80% power. The null bound is $0$ for a target and $-\delta$ for a canary.

A canary is `SUSTAINED` with at least 80% power when $\mu_d \ge -\delta + \text{detectable}$. A canary is `REGRESSED` with at least 80% power when $\mu_d \le -\delta - \text{detectable}$.

$$\text{detectable} = h \left(1 + \frac{z_{0.8}}{z_{0.975}}\right) \approx 1.43\,h$$

Here $h = \max(\bar d - L, U - \bar d)$, the longer side of the union before the clip. The Newcombe interval is asymmetric near 0% and 100%. The longer side therefore keeps the value from understating the effect.

The ratio $t_{0.8,\,N-1} / t_{0.975,\,N-1}$ grows with the degrees of freedom up to the normal ratio $z_{0.8} / z_{0.975}$. Whichever interval sets the width, the normal ratio therefore never understates the effect.

A large value tells the author to add cases.

The $t$ quantiles of the paired interval come from `@stdlib/stats-base-dists-t-quantile`. The means, sums, and sample variances come from `d3-array`.

### Flags

A case can carry these flags:

- `SATURATED`: a target whose baseline mean score is at least 0.9. The baseline already passes it.
  - The plugin has no room to show a gain there. Its $d_i$ near 0 dilutes the gain of the other targets.
  - Make the case harder. Or make it a canary and add a harder target in its place.
  - A role change chosen from the result skews the remaining targets. The cached baseline keeps the same data. The gain of the targets therefore tends to shrink on fresh data.
- `MISSED`: an expected trigger did not fire in every completed plugin run (see [Triggers](#triggers)).

### Power

The variance of a mean over $N$ cases with $K$ runs each is $(\sigma^2_{\text{between}} + \sigma^2_{\text{within}} / K) / N$. More runs shrink only the second term. More cases shrink both.

A suite therefore gains more power from distinct cases than from runs.

Variants of one scenario tend to pass or fail together. Cases that continue the same recorded turn share its sample. Both count for less than distinct cases.

Each role is tested on its own cases. Graders add no data points: all the graders of a run read the same session.

### Waves

`full` runs each role in at most two waves. `lite` runs only the first. A wave gives every case of the role the same number of new runs in each condition. The roles of a harness run their waves side by side on the shared scheduler.

1. The first wave plans 3 runs per case, the usual trial count of skill benchmarks such as [SkillsBench](https://arxiv.org/abs/2602.12670). Three runs estimate the run noise of a case well enough to size the second wave.
2. The planner then reads the completed runs of the role, once. The role stops when the union interval of its verdict already detects an effect of $\delta = 0.1$ with 80% power, that is, when `detectable` is at most $\delta$.
3. Otherwise the planner predicts the union interval at more runs per case. The second wave goes to the fewest runs whose prediction meets the target, or else to `maxRuns`.
4. After the second wave, the verdict reads every completed run. No further wave follows.

The store keeps the planned runs of a role. The key covers the role, the session keys of its first wave, the runs of that wave, and `maxRuns`, which `lite` caps at the first wave. An invocation that reuses these sessions thus plans the same runs, also after an edit of a grader. `--force` plans again. A stopped harness stores no plan. The reason that the waves stopped is not stored. It follows from the current scores.

This is a two-stage design with an internal pilot: the first wave sizes the run, and the second wave completes it. The planner decides only once. Deciding again after every wave would let the stop follow the estimate, which inflates the false verdicts. In the simulation, a canary at the margin got a false `SUSTAINED` in 2.7% of invocations when the planner re-decided after each wave, and in 2.1% with two stages.

The prediction splits the variance of the $d_i$ into the spread between the cases and the noise of the runs. This is the method-of-moments estimate of a one-way random-effects model:

- $v^{\text{plugin}}$ and $v^{\text{baseline}}$ are the variance of one run score in each condition: the mean sample variance over the cases with at least two completed runs in that condition. Without such a case, it is the bound $\mu(1 - \mu)$ of the pooled mean $\mu$. This bound only sizes the waves. The verdict never uses it.
- $n_i$ is the number of completed runs of case $i$ in a condition. With equal run counts, the sum below is the mean noise of the cases. With errored runs, each case adds the noise of its own runs.

$$\hat\sigma^2_{\text{between}} = \max\left(0,\ s_d^2 - \frac{1}{N} \sum_i \left(\frac{v^{\text{plugin}}}{n^{\text{plugin}}_i} + \frac{v^{\text{baseline}}}{n^{\text{baseline}}_i}\right)\right)$$

At $K$ runs per case, the paired part has the variance $\hat\sigma^2_{\text{between}} + (v^{\text{plugin}} + v^{\text{baseline}}) / K$. The Newcombe part keeps the pooled rate of each condition over $N \cdot K$ runs. The prediction combines both parts with the same union and `detectable` as the verdict.

A first wave estimates the spread between the cases too roughly to give up on more runs. A role whose prediction misses the target at every run count therefore runs its second wave to `maxRuns`. Each run only narrows the interval.

The waves of a role stop for one of four reasons:

| Reason        | Meaning                                                                                                          | Action                                          |
| ------------- | ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| `reached`     | The verdict detects the target with 80% power.                                                                   | None.                                           |
| `fell-short`  | The second wave ran the predicted runs below `maxRuns`, and the verdict fell just short of the target.           | None. The verdict stands with its `detectable`. |
| `max-runs`    | The role reached `maxRuns`. More runs would meet the target.                                                     | Raise `maxRuns`. After `lite`, run `full`.      |
| `needs-cases` | The role has fewer than two counted cases, or at `maxRuns` the spread between its cases alone misses the target. | Add cases to the role.                          |

The stop reads only the width of the interval, never the verdict.

The runs of a role count planned attempts, errored ones included. The second wave never runs an errored attempt again. It starts at the next attempt number.

`pnpm --filter @ascendo/core simulate` runs the waves and the verdict of core on synthetic pass/fail runs. A simulated rate is itself an estimate, so the check gives each false-verdict rate with its 95% interval. It exits with 1 when the whole interval of a rate lies above 2.5%.

### Pin

A pin is a deliberate reference: the score tallies of a complete `full` report of the whole suite that the author chose. Each later invocation of either mode compares both conditions with it.

`asc pin` selects a report by these rules:

- `asc pin` pins the newest complete `full` report of the whole suite.
- `asc pin <id>` pins the report whose ID starts with `<id>`. Git takes a commit the same way. `asc run` prints the first 8 characters of the ID in its last line.
- A prefix that more than one report shares is rejected with the full IDs of the matches.
- A `lite` report, a stopped report, and a report of a subset cannot be pinned. A `lite` report stops before its verdicts reach the target. A pin of a subset would drop the tallies of every other case.
- An unknown or unpinnable ID is rejected with the five newest complete `full` reports of the whole suite. The message gives the ID, `startedAt`, and plugin verdicts of each. The author picks one from the message.

`asc pin` skips `lite` reports by their file name, reads the `full` reports one at a time, newest first, and stops at the first one it needs.

Each harness has its own pin, `.ascendo/pins/<harness>.json`. `asc pin` reads the reports of each harness in `local/reports/<harness>/` and pins each harness that has a report to pin:

- A harness without one keeps its pin.
- When no harness has one, the error gives the rejection of each harness.
- When one harness has a conflict (see [below](#changes-of-cases-and-plugins)), no harness gets a pin.

Only `asc pin` writes the pins. A regressed run therefore never becomes the reference unless the author pins it.

The pin holds the ID and `startedAt` of its report, the inputs that may change, and the definition, the tally, and the observations of each condition of each case. The inputs of a case fall into two groups:

| Input               | Against the pin                                          | Contents                                                                                                                                                                                                                                                                                                                 |
| ------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Case definition** | Must match. Otherwise the case is left out as `changed`. | The prompt and its overrides, the start (`+world.ts` and `+workspace/`, or the conversation and the turns that the case continues), the plugins that the case loads, the set of servers of the case and each server in it, `+graders/`, and of each judge the judge harness, its settings, its overrides, and its votes. |
| **May change**      | May differ. The report names each one that differs.      | The contents of each plugin, the harness versions that ran the completed sessions of each condition and cast their votes, and the settings of the harness.                                                                                                                                                               |

The harness versions of a condition differ when the invocation has one that the pin lacks for that condition. The versions of the sessions and those of the votes are compared on their own. A pin without votes has none to compare. Fewer versions are no difference: `lite` reads only the first wave of the pinned runs.

A harness that judges its own runs judges with its own settings. A change of those settings then also changes how its cases are graded. They therefore show as `changed`.

For each role, the comparison uses the same differences, union interval, clip, and `detectable` as the verdicts. The pinned tally takes the place of the baseline condition. The comparisons are:

- **The plugin condition against the pinned plugin condition.** This is the gate.
- **The baseline condition against the pinned baseline condition.** This shows what an upgrade did without the plugin, once the baseline runs ran again on the new version. It does not affect the exit code.

One rule with $\delta = 0.1$ applies to both roles:

| Verdict        | Rule           |
| -------------- | -------------- |
| `REGRESSED`    | $U < -\delta$  |
| `IMPROVED`     | $L > 0$        |
| `SUSTAINED`    | $L > -\delta$  |
| `INCONCLUSIVE` | any other case |

This is a non-inferiority test that also reports superiority when the interval lies above 0. Both read the same interval.

This is a closed test procedure. Neither therefore needs a correction for multiplicity.

A plugin change should make no role worse. The role therefore does not change the rule.

In both modes, an invocation whose plugin condition is `REGRESSED` against the pin in any role exits with 2 (see [Stops](#stops)). A role that holds shows a false `REGRESSED` in at most about 2.5% of invocations. This is the one-sided error of the 95% interval.

To move the reference, run `asc pin` again and commit `.ascendo/pins/`. `git log` on the pin of a harness shows each re-pin.

### Changes of Cases and Plugins

A pin cannot compare a case whose definition changed. When the pinned runs of the case observed a part of a plugin that changed too, nothing measures what the plugin change did to the case. Ascendo treats such a case as a conflict.

For each condition of each case, the pin holds the union of what its pinned runs observed, together with the turns that they continue (see [Observation](#observation)). For each plugin of the set of the condition, it holds the surface digest and the scope digest of the plugin in its set, and the digest of each observed unit. A plugin that a run observed whole counts as the unit `<plugin>:*` with its full digest. A pinned case conflicts when its definition changed and any of these digests differs from the current plugins. The check reads only the pin and the current plugins, never the store. `asc pin` takes the current digests from the `inputs` of the new report.

A conflict has these effects:

- `asc run` prints it before any session. A complete invocation then exits with 1, unless the plugin condition regressed, which exits with 2.
- `asc pin` throws a `PinConflictError` and writes no pin.
- The message gives the order that keeps every comparison: restore the pinned plugin, run and pin the changed cases, and then reapply the plugin change.
- To accept a new reference without a comparison, the author deletes the pin of the harness and runs `asc pin`. A pin that Ascendo cannot read has to be restored or deleted too.

A change of a case alone, an edit of a plugin that its pinned runs did not observe, a new case, a removed case, and a plugin that the pin does not hold are no conflict.

A suite can import a file that also belongs to a plugin. Every edit of that file changes both. The message then names the file. A file that only the suite needs belongs into `.ascignore`. A file that the plugin needs should not be an import of the suite. The `inputs` of a report therefore hold the shared files of each case.

`lite` compares the first wave of each condition with the pinned runs. Its intervals are wider than those of `full`, whose second wave sizes each verdict to the target. Each comparison therefore reports its `detectable`: the drop that it detects with 80% power. A `SUSTAINED` of `lite` rules out only drops larger than that.

The cache keeps `lite` cheap during iteration. A baseline session loads no plugin, so a plugin edit never invalidates it, and the first `lite` of a suite pays for the baseline once. When the plugin is unchanged, `lite` reuses the first wave of both conditions from the store and costs nothing.

## Run Lifecycle

1. Discover the suite from the file system.
2. For each server, when a run first needs it, create a template database once: get the DDL of `+schema.ts` from the database adapter (`DRIZZLE` uses `drizzle-kit/payload/sqlite`), execute it, execute `+schema.sql`, and serialize the database.
3. Plan the jobs from the conditions and the runs of the mode: one recording in each condition for each turn that a case needs and one attempt for each run of each case. See [Scheduling](#scheduling).
4. For each attempt, compute its keys and reuse what the store holds. See [Cache](#cache).
5. For each attempt that runs a session: wait for the home of its session key, empty it, copy the start workspace (see [Cache](#cache)) into `workspace/` of the home, and record the content hash of each file. Either deserialize a copy of each template and insert the rows of the world or deserialize the databases of the recording of the turn.
6. Create one tool server for each server.
   - Each tool server answers `tools/list` with the MCP metadata of each tool and the JSON Schema of `input` and `output`. It also records every call.
   - The harness exposes each tool server itself: `claude()` registers an in-process MCP server under the server ID. The tool names are thus `mcp__<server>__<tool>`.
   - The `tool()` helper of the Agent SDK accepts only Zod shapes. `claude()` therefore converts the schemas itself.
   - `codex()` serves each tool server over Streamable HTTP. Its transcript also names each call `mcp__<server>__<tool>`.
7. Start the session of the harness. See [Isolation](#isolation) for the options of each harness.
   - In the plugin condition of `claude()`, the session loads the copy of each plugin of the case (see [Plugins](#plugins)).
   - In the plugin condition of `codex()`, `CODEX_HOME` of the session holds an install of each plugin of the case (see [Plugins](#plugins)).
8. The harness writes each message or event of the session to the raw log.
   - The message stream does not show a slash command that the harness expanded. The harness therefore also writes each such command to the raw log as `{ "type": "hook", "input": … }`.
   - The raw log of an attempt is `.ascendo/local/logs/<harness>/sessions/<chain-key>/<generation>/<attempt>/raw.jsonl`. It is written there outside the staging directory as the session runs.
   - A session that crashes thus still leaves its messages. A rerun of the attempt replaces it.
   - Write the normalized transcript to `transcript.jsonl`.
   - The raw log is the complete record. The SDK stream names local paths, local settings, and the usage of the account. The raw log therefore stays on this machine.
   - The normalized transcript keeps the text, thinking, tool use, and text tool results of the main thread.
9. After the session, compute the workspace changes, copy the final workspace and the serialized databases into the attempt, and write `session.json` (what every reuse reads, with the harness versions) and `trace.json` (the tool calls and the skill runs, read only by grading).
   - A session that ends with an error result is still graded. Its run is `errored`. No summary counts it. No later run reuses it (see [Cache](#cache)).
10. Grade the stored attempt: the `.ts` graders and the votes of every judge. The grading is the same whether the session ran now or in an earlier invocation.
    - The databases close when the `.ts` graders settle.
    - The copy of the evidence for the judges is made when the first vote gets a slot.
11. Write the report. Delete the temporary directories in all cases. This includes an interrupt.

The CLI commands are `asc run lite` and `asc run full` (see [Modes](#modes)). Each passes the current directory as the root, `./evals` (or `--suite <dir>`) as the suite, and the current directory (or `--marketplace <dir>`) as the plugin source. The positional arguments are the globs.

`--force` starts a new generation of every selected chain and of every turn that it continues (see [Cache](#cache)). Every selected session thus runs again, and every turn that it continues records again. Ctrl+C stops the invocation.

The recording of a turn is part of the chain key of every case that continues it (see [Cache](#cache)). After `--force` with globs, the cases outside the subset that continue a turn that was recorded again therefore run again too.

## Scheduling

Every session takes a slot: an agent session, a judge vote, and a turn recording. At most `concurrency` sessions of every harness together run at the same time. They share one queue (`p-queue`).

Each harness sees the queue through its own stop. A waiting session of a stopped harness throws when it gets a slot. It thus frees the slot without work.

The `.ts` graders take no slot.

A job starts as soon as its dependencies finish and the two cache rules below let it:

- A turn waits for its parent turn.
- An attempt waits for the turn it continues.
- A vote waits for the session of its attempt.

Two rules let later sessions read the prompt cache that an earlier one wrote. A request can read a cache entry only after an earlier request wrote it. Identical sessions that start together therefore all miss.

The rules are:

- The runs of one session key take turns in one working directory (see [Isolation](#isolation)). Run 2 of a case and condition starts after run 1 ends. It reads the cached prefix of run 1.
  - A run waits for its turn before it asks for a slot. A waiting run thus holds no slot.
  - Different cases and conditions still run in parallel. A suite with fewer session keys than `concurrency` therefore leaves slots empty.
- The first vote of a judge runs alone. The other votes start once it ends.
  - The votes share their prompt. The later votes therefore read it from the cache.

A stop rejects the waiting sessions of the harnesses that it stops. A running session keeps its slot until it ends.

A waiting session with a higher priority starts first. The priority is the length of the longest chain of sessions through the job. The deeper job wins a tie.

Deep conversations therefore finish early. Judging counts as two steps of a chain: the first vote, then the others.

A wave gives every case of a role the same number of runs. The runs of one session key therefore add the same length to every case of the role. They change no order.

The report orders the runs by case, condition, and attempt. The order in which the runs finish does not change this order.

## Isolation

Runs must not depend on the machine they run on. They must not see each other.

The harness owns the isolation of its sessions. `claude()` isolates them as follows:

- It reads the credentials from `ANTHROPIC_API_KEY` or `CLAUDE_CODE_OAUTH_TOKEN` (from `claude setup-token`) when the invocation starts. An API key wins. It also wins in Claude Code.
  - Without either variable, `asc run` fails with `MissingCredentialsError` before any session.
- A session receives no other variable from the host. The host variables of a desktop app (for example the account e-mail) never reach the model.
- The environment of a session is:
  - The credential. `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1` keeps it out of the shell commands, the hooks, and the stdio MCP servers of the session.
  - `HOME` and `USERPROFILE` set to the home of the session. Without `HOME` and `USERPROFILE`, Claude Code gives its tools the profile of the user. `~` would then reach it.
  - `CLAUDE_CONFIG_DIR` set to `.claude/` in that home.
  - `CLAUDE_CODE_PROJECT_DIR_NAME` set to the constant `session`.
  - Four switches of the harness. The switches are:
    - `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`: no feature flags, telemetry, error reporting, or auto-update. A feature flag can pick another system prompt variant. Two runs on one machine could then get different prompts.
    - `CLAUDE_CODE_DISABLE_REFUSAL_FALLBACK=1`: a refusal does not switch the session to a fallback model. Every score thus comes from the configured model.
    - `CLAUDE_CODE_DISABLE_TERMINAL_TITLE=1`: no small-model request names the session. This saves its cost in every run.
    - `CLAUDE_CODE_SYNC_PLUGIN_INSTALL=1`: the first turn waits for the plugins of the marketplace. Otherwise, Claude Code can install them after the session starts.
- Each invocation has one temporary directory, `ascendo-XXXXXX` in the temp directory of the OS. It is the only directory that `mkdtemp` creates.
  - The temporary directory holds the plugin copies in `+plugins/`, the workspace copies in `+workspaces/`, and one directory for the harness, named by its `id`. No ID has a plus sign. That directory holds the home of every session in `agents/` and `judges/`.
  - Each session has a home of its own. A session therefore never reads the configuration, the memory, or the sessions of the user or of another session.
  - Core creates the home and the working directory below it. Core passes both to the harness.
  - `claude()` keeps its state in `.claude/` of the home. This matches the machine of a user.
  - A home serves one session at a time. The constant `CLAUDE_CODE_PROJECT_DIR_NAME` therefore never collides and the session file of a recording sits at a known path.
- Every session has `settingSources: []`, `strictMcpConfig: true`, `persistSession` only for a turn recording, and `settings` with `autoMemoryEnabled: false`, `disableBundledSkills: true`, and the marketplace of its plugins (see [Plugins](#plugins)).
- An agent session and a turn recording also have `mcpServers` with the fake servers only, `systemPrompt: { type: 'preset', preset: 'claude_code' }`, and the permission mode `auto`. A judge vote has no MCP servers, its own system prompt, and the permission mode `dontAsk` (see [Graders](#graders)).
  - `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` starts every session in the mode `default`, whatever `permissionMode` says. `claude()` therefore calls `setPermissionMode` before it sends the prompt.
  - Auto mode refuses an action that its safety check could not judge, and the session ends with an error. Its run is thus `errored`, so an outage of the check never lowers a score. The errors name each such action with the reason: `no_verdict` when the check gave no verdict, or `no_check_in_session` when the check did not run in the session.
- Each session key has one home for the invocation. The home is at `<harness>/agents/<first 16 characters of the key>/` in the directory of the invocation. Its working directory is `workspace/` in the home.
  - Each session also has a state directory, `+state/<name of the home>/` beside its home. A shell command that searches `~` therefore does not reach it. Core empties it with the home before each run and removes both after the run. A harness that keeps state outside the home keeps it there, such as `CODEX_HOME` of `codex()`. `claude()` leaves it empty.
  - The working directory is announced in every conversation. The runs of one case and condition therefore send the same prefix and can share the prompt cache.
  - The runs take turns in the home. Core empties the home before each run and copies the start workspace into `workspace/`. The paths stay the same on every run.
  - The config directory and the home are not part of the cached prefix.
  - Each run has its own databases. Tool modules and graders are shared. They therefore keep no module-level state.
- The votes of the judges of one attempt share one home and one state directory. The home is at `<harness>/judges/<first 16 characters of the key>-<attempt>/`. Their working directory is `run/` in the home (see [Graders](#graders)).
  - Core removes the home and the state directory when the judging of the attempt ends.
- `excludeDynamicSections` of `claude()` stays off. It would make the system prompt the same across paths.
  - But it moves the context of the session into the first user message. The agent would then see its context in another place than in Claude Code.
  - The stable working directory gives the cache hits without it.

`codex()` isolates its sessions as follows:

- It reads the API key from `CODEX_API_KEY` when the invocation starts. Without it, `asc run` fails with `MissingCredentialsError` before any session.
- A Codex process serves one session. The config of a Codex process applies to all its threads.
- The environment of a session is:
  - `CODEX_API_KEY`.
  - `CODEX_HOME` set to the state directory of the session, beside its home.
    - A shell command that searches `~` therefore does not reach the installed plugins.
    - Codex reads its plugins and writes its rollouts there. Its config needs no file, because `codex()` passes the config as overrides.
    - Core empties the directory before the session and removes it after the run. The votes of the judges of one attempt share one.
  - `HOME` and `USERPROFILE` set to the home of the session.
  - `PATH` of the host. The shell commands of the agent find their programs through it.
  - `SystemDrive` and `LOCALAPPDATA` of the host on Windows. The native sandbox of Windows requires them.
- The config of every session sets:
  - `windows.sandbox = "mxc"` on Windows. MXC is the native sandbox of Windows. It needs no setup. It changes no account, ACL, or firewall rule of the host.
  - `project_root_markers = []`. The working directory is then the root of the project. Codex reads no `.codex/config.toml` and no `.agents/skills/` of a parent directory, even when a parent directory has a `.git`. `settingSources: []` has the same effect in Claude Code.
  - `project_doc_max_bytes = 0`. Codex then reads no `AGENTS.md`.
  - `memories.use_memories = false` and `memories.generate_memories = false`.
  - `shell_environment_policy.ignore_default_excludes = false`. The shell commands of the agent then get no variable whose name holds `KEY`, `SECRET`, or `TOKEN`, such as `CODEX_API_KEY`. The default of Codex passes them on.
  - `skills.bundled.enabled = false`. Codex then lists none of its bundled skills. `claude()` also disables its bundled skills.
  - A `skills.config` rule with `enabled = false` for each `SKILL.md` below `.agents/skills/` of the profile of the user, on Windows only.
    - On Windows, Codex finds `~/.agents/skills` through the profile folder of the account. `HOME` and `USERPROFILE` do not change it. No setting removes that root.
    - `codex()` lists the files once per invocation. It reads no file. A root without an enabled skill does not appear in the prompt. The prompt and the recording thus name no path of the user.
    - On Linux and macOS, Codex finds the root through `HOME`. The root is then in the home of the session.
- Subagents of Codex stay enabled. Ascendo uses the harness as it is.
- Every thread has `approvalPolicy: "never"`, `networkAccessEnabled: false`, `webSearchMode: "disabled"`, and `skipGitRepoCheck: true`.
- An agent session and a turn recording run in the `workspace-write` sandbox. A judge vote runs in the `read-only` sandbox.
- Codex refuses to create its `apply_patch` helper below the temp folder. The agent then writes files through the shell.
- Two writes leave the directory of the invocation:
  - The Codex SDK writes the output schema of a judge vote to a file in the temp folder of the OS. It removes the file when the vote ends.
  - The shell of the agent and MXC keep state below `LOCALAPPDATA` of the host.

## Cache

Ascendo resumes by default. A turn recording is stored in `.ascendo/store/<harness>/turns/<chain-key>/<generation>/` (see [Conversations](#conversations)). A finished attempt is stored in `.ascendo/store/<harness>/sessions/<chain-key>/<generation>/<attempt>/`.

A later invocation reuses either when its chain key matches and the observations of its generation still hold.

- The chain key covers what changes the session:
  - the condition
  - in the plugin condition, the surface digest and the scope digest of each plugin of the set (see [Plugin Scopes](#plugin-scopes))
  - the harness ID and the settings of the harness
  - the set of servers and each server in it (see [Servers](#servers)). An edit of a server outside the set reuses the chain. A turn and a case that continues it count the set of the root turn.
  - the case ID
  - the prompt
  - the overrides for the harness
  - the start: `+world.ts` and `+workspace/` of the case, or the recording of the turn that the case continues
- The chain key leaves out the units of the plugins. The generations of the chain check them by what their sessions observed (see [Observation](#observation)).
  - The scope digest covers the shape of the plugin scope: how it splits the plugin into units, which parts run code, and its roots. An adapter that classifies the same files differently thus starts new chains. No observation of the old shape is reused.
- Each stored attempt records what its session observed: the plugins that it observed whole, and the digest of each unit that it observed, at the time of the run. A plugin that it observed whole counts as one unit with its full digest. The attempt also records each reason that made a plugin whole, with the call or the line of output that caused it.
- A generation is a number below its chain: `1`, `2`, and so on. Its number says nothing about the state of the plugins. The directory of a chain lists its generations, so the store needs no index.
- `--force` starts the generation after the highest one. Before its first session runs, it marks that generation as forced in the directory of the chain. The highest forced generation is the **floor** of the chain. A forced generation counts even before it holds an attempt.
- An invocation chooses one generation for each chain. It memoizes the choice by chain key. Every attempt of the chain uses it, those of later waves included:
  1. It reads the record of every stored attempt of every generation at or above the floor, once. Older generations are no candidates, so no later run undoes `--force`. Errored attempts count too. An errored attempt runs again, but it ran, and it may have read a unit before it failed. Leaving it out would hide that runs reach the unit.
  2. A generation is **valid** when every unit that any of its attempts observed has the same digest now. An attempt whose record is unreadable leaves its generation invalid.
  3. In the plugin condition, a valid generation also needs at least 3 completed attempts, the first wave (see below). Errored attempts do not count toward it.
  4. The valid generation with the most completed attempts wins. A tie goes to the lower number.
  5. Without a valid generation, the chain starts the generation after the highest one. A new generation starts empty, so sessions of two plugin states never mix.
- A joining attempt of a later wave observes the current digests. They equal those of the generation, because the generation is valid.
- The baseline condition loads no plugin. Its sessions observe nothing, and its generations need no minimum. Its chain thus keeps the one generation `1`, unless `--force` starts another.
- A turn chooses the generation of its chain the same way, once for each invocation (see [Conversations](#conversations)).

- The session key is the digest of the chain key and the generation. The home of a session, the grade key, and the judgement key cover it. A reused generation thus reuses its grades and votes.
- `role` and `triggers` are not part of the key. They change only the reading of the report.
- No key covers the version of a harness (for `claude()`, the Agent SDK version: the SDK pins Claude Code) or of Ascendo. An upgrade thus reuses the store.
  - Each stored session and each recording holds the version that ran it, and those of the turns that it continues. Each judgement holds the version that cast its votes.
  - A run is stale when one of these versions is not the current one. An older or a newer version both count.
  - A plugin edit after an upgrade reruns only the plugin condition. The verdict then compares it with a stale baseline condition.
  - Staleness stops no run and changes no exit code. The reports and the reporters warn about it until every stale run ran again, such as with `--force`.
- Core copies each `+workspace/` that a selected case starts from once for the invocation, before any session, to `+workspaces/<index>/` in the directory of the invocation. The key covers the files of that copy. An edit during an invocation thus changes neither a session nor a key.
  - A link is copied as what it points at. No session thus reaches a file that its key does not cover.
  - The copy keeps the permissions, so that a session can write to its own copy of it.
- The grade key of a `.ts` grader with `cache` covers the session key, the grader ID, the grader, its imports, the files of `+graders/` that are no grader, and the tool names of every server. The transcript lists the tools of a server outside the set too. It keys the score of that grader. Every other `.ts` grader runs again on the stored session. It has no key.
- The judgement key of each judge covers the session key, the judge ID, the system prompt of judges, its rubric, the judge harness and its settings, the overrides that the judge gives it, and its votes. It keys the votes of that judge.
  - Editing one rubric or the judge settings votes only the judges that it changes again.
  - `judgement.json` stores each verdict and its rationale, not a score. Changing `weight`, `required`, or the rule that tallies the votes runs no judge again. Each of them applies to the stored verdicts. The same holds for a stored score.
- The keys hash relative paths and contents. The keys contain no absolute path and no time. Text files hash with LF line endings.
  - Clones on different machines and operating systems therefore compute the same keys and case definitions. A pin thus compares in every clone.
- The digests of each server, `+world.ts`, and `+graders/` also cover the files that their modules import from elsewhere. An import counts directly or through other modules. Examples are a shared `_shared/dates.ts` and project code outside the suite. Discovery records these imports with `module.registerHooks` while it loads the suite.
  - The digests do not cover Ascendo, files below `node_modules`, or a file that a module reads without an import. A change there therefore needs `--force`.
- An attempt, a grade, a judgement, and a recording are written into a staging directory and moved into place. An interrupted write is thus never read.
  - Only finished sessions and finished grades are stored.
  - A session is stored as soon as it ends. This happens before grading.
  - A stop during grading therefore keeps it. The next invocation only grades it again.
  - An attempt whose session ended with an error result is never reused. The next invocation runs it again, because its error can come from the harness, the API, or the network. The new session replaces the attempt, its grades included.
- `full` after `lite` reuses the first wave and runs only its second wave. `lite` after `full` runs nothing that `full` ran.
- `session.jsonl` of a recording, `transcript.jsonl`, `session.json`, and `trace.json` have the working directory, the home, the state directory, and the plugin roots replaced by the placeholders of recordings. Files that the agent wrote into the workspace, rows in the databases, and the rationales in `grade.json` and `judgement.json` keep their paths.
- Nothing that Ascendo stores of a session holds the credential of the harness. A session can still find it, so `{{ascendo:credential}}` replaces its exact value.
  - Core replaces it in what the harness reports, in the arguments of each tool call, in the files of the workspace, and in what a judge reports. This happens before the graders run.
  - The harness replaces it in the raw log.
  - An encoded credential, such as Base64, does not match.
- The raw SDK stream of each turn recording, agent session, and judge vote goes to `.ascendo/local/logs/<harness>/`. Its path there is the path of its entry below `store/<harness>/`: `raw.jsonl` for a recording or an attempt and `<vote>.jsonl` for a judge vote.
  - The SDK decides its fields. They name local paths, local settings, and the usage of the account.
  - Nothing reads the logs back. They record what happened for debugging.
- An invocation deletes no entry that it does not replace. An entry of an older chain key stays in the store, where no read finds it until its inputs return, such as after a revert or a switch of branches. Every generation of a chain stays too. The lookup finds an old one at or above the floor again when its observations hold, such as after a revert.

**Whole-case invalidation.** When one attempt of a case observed a changed unit, every attempt of the case runs again in a new generation. Rerunning only the affected attempts would bias the case toward the old plugin. Whether a run reads a file is decided before it sees the file. A fresh rerun of an affected attempt may therefore skip the file, and the edited path ends up under-represented.

**The first wave as a minimum.** Reuse still depends on the samples that it reuses. Take a case whose runs reach a unit with probability $p$, and an edit of that unit. With $N$ stored attempts, none of them read the unit with probability $(1 - p)^N$. The case is then reused, and its samples hold no run of the edited branch. Over chance, its pass rate is off by

$$\text{bias} = (1 - p)^N \cdot p \cdot (q_{\text{skip}} - q_{\text{new}})$$

where $q_{\text{skip}}$ is the pass rate of the runs that skip the unit and $q_{\text{new}}$ that of the runs that read the edited unit. Its worst case over $p$ is $\frac{1}{N+1} \left(\frac{N}{N+1}\right)^N |q_{\text{skip}} - q_{\text{new}}|$:

| N attempts | 1    | 2    | 3     | 4    | 5    | 7    | 10   |
| ---------- | ---- | ---- | ----- | ---- | ---- | ---- | ---- |
| max bias   | 0.25 | 0.15 | 0.105 | 0.08 | 0.07 | 0.05 | 0.04 |

A generation of the plugin condition is therefore reused only with the 3 completed attempts of the first wave. Its worst case of 0.105 is just above $\delta = 0.1$ of the pin. It assumes the least favourable $p$ and an edit that turns the branch from always passing to always failing. In that worst case, a true drop of about 0.2 can still read `SUSTAINED`.

## Stops

A stop ends the invocation early. The report is still written.

The report lists each run as `completed`, `errored`, or `interrupted`. Its `stopped` field gives the reason. A run is `interrupted` when the stop ended its session or its grading.

The verdicts of a stopped `full` report count only the runs that finished. A stop can drop single runs or whole cases.

A partial verdict can therefore differ from the final one in either direction. It is not final.

The next invocation reuses the finished runs from the store and completes the others. A rerun thus adds the missing runs and draws no new sample of the finished ones.

- `interrupt`: Ctrl+C. The CLI exits with 130.
- `rate_limit`: a session received a `rate_limit_event` whose status is `rejected`.
  - The stop ends only the sessions of that harness. No session of it waits any longer. Its running sessions end.
  - The other harnesses run on.
  - The report gives the limit and `resetsAt`. The CLI exits with 1.
  - The next `asc run` repeats only what the stop cut off: the sessions that had not finished and the grades of the sessions that had.
  - `codex()` never stops for a rate limit. `codex exec` reports a failed request only as a message, without its kind. A session that a limit rejects is therefore an errored run. The next invocation runs it again (see [Cache](#cache)).
- `error`: a failure in user code or in Ascendo. Every other session of every harness ends.
  - The report carries the error in `stopped.message`.
  - The CLI prints the summary, the report path, and the error. It then exits with 1.

A run that fails its graders is a result, not a stop. In either mode, `asc run` exits with 2 only when a complete invocation has a role of the plugin condition of any harness that is `REGRESSED` against the pin of that harness (see [Pin](#pin)). Otherwise, a complete invocation with a conflict exits with 1 (see [Changes of Cases and Plugins](#changes-of-cases-and-plugins)).

A stop of any harness keeps its own exit code. An interrupt exits with 130 over every other code. Otherwise, `asc run` exits with 0.

## Results

Ascendo writes results to `.ascendo/` in the current directory. It holds one directory for each lifecycle.

Below each lifecycle, each harness has a directory of its own. Its `id` names the directory. `local/html/` holds these directories in `harnesses/`, beside the assets that every harness shares:

```mermaid
flowchart TB
    root[".ascendo"]
    ignore[".gitignore: ignores everything but pins"]
    pins["pins/{harness}.json: the reference that asc pin writes, which a team commits"]
    store["store/{harness}: paid evidence that later invocations reuse"]
    plans["plans/{plan-key}.json: the planned runs of a role"]
    turns["turns/{chain-key}/{generation}: session.jsonl, meta.json, workspace, databases/{server}.db"]
    sessions["sessions/{chain-key}/{generation}/{attempt}: transcript.jsonl, session.json, trace.json, workspace, databases/{server}.db"]
    grades["grades/{grade-key}/grade.json"]
    judgements["judges/{judgement-key}/judgement.json"]
    local["local: output that is cheap to rebuild"]
    types["types/servers.d.ts"]
    reports["reports/{harness}/{startedAt}-{mode}-{id}.json"]
    pages["html/harnesses/{harness}/{startedAt}-{mode}-{id}.html: with @ascendo/reporter-html"]
    assets["html/assets: report-{hash}.js, report-{hash}.css"]
    logs["logs/{harness}"]
    turnLogs["turns/{chain-key}/{generation}/raw.jsonl"]
    sessionLogs["sessions/{chain-key}/{generation}/{attempt}: raw.jsonl, judges/{judgement-key}/{vote}.jsonl"]
    root --> ignore
    root --> pins
    root --> store
    root --> local
    store --> turns
    store --> sessions
    store --> plans
    sessions --> grades
    sessions --> judgements
    local --> types
    local --> reports
    local --> pages
    local --> assets
    local --> logs
    logs --> turnLogs
    logs --> sessionLogs
```

### Persistence

Every file that Ascendo keeps below `evals/` and `.ascendo/` belongs to one lifecycle. Each lifecycle has its own directory.

Version control then follows from the path alone. It needs no ignore pattern for single files.

| Lifecycle                        | Directory         | Committed | Rule                                                                                                      |
| -------------------------------- | ----------------- | --------- | --------------------------------------------------------------------------------------------------------- |
| Authored suite and settings      | `evals/`          | Yes       | Written by hand. Ascendo only reads it.                                                                   |
| Paid evidence                    | `.ascendo/store/` | Never     | Costs money to rebuild. Later invocations in this checkout reuse it.                                      |
| Deliberate reference             | `.ascendo/pins/`  | Yes       | Changes only when the author runs `asc pin`. Commit it. CI then compares with the same reference.         |
| Derived and machine-local output | `.ascendo/local/` | Never     | Cheap to rebuild, only for debugging, or names local paths, local settings, and the usage of the account. |

`.ascendo/.gitignore` ignores everything in `.ascendo/` but itself and `pins/`.

A new file goes to `store/` only when rebuilding it costs money. Every other file goes to `local/`. Ascendo never writes into `evals/`.

`local/reports/<harness>/<startedAt>-<mode>-<id>.json` is the suite report, a versioned JSON document (`version: 1`) that core exports as the `Report` type. The consumer renders it (see [Reporters](#reporters)).

- `id` is 32 lowercase hexadecimal characters from 16 random bytes. It is random in every position. Any prefix of it is thus as unique as its length allows.
- `startedAt` is the start of the invocation.
- The report contains:
  - the mode
  - `globs`, the globs that selected its cases, empty for the whole suite
  - every run with every grader score, rationale, and judge vote
  - the triggers that fired
  - `generations` of each case: the generation that each condition used and `reuse`, the reason that the invocation reused its stored attempts or ran them again. A rerun names the changed units of the closest stored generation as `<plugin>:<path>`. It names `<plugin>:*` for a plugin that a session observed whole.
  - `pessimized` of each finished run: each plugin that its session or a recorded turn that it continues observed whole, the reason, and the redacted call when a call caused it. A warning of a recorded turn names the turn as `<conversation>/<turn>`. Its call is not in the transcript of the run.
  - `reused` of each finished run and of each grader score: whether the session, the score, or the votes came from the store
  - `versions` of each finished run: the harness versions that ran its session and those that cast its votes. `stale` says whether one of them is not the current one.
  - the session details of the agent and of each judge vote (the model, the outcome, the turns, the duration, the errors, the cost, and the input, output, cache-read, and cache-creation tokens of each model: only what every harness reports, and the cost only when the harness prices the session)
  - the settings of each model
  - the aggregates of each grader, each case, and each role
- `versions` has the current versions of the run harness and of the judge harness. `stale` has an entry for each condition with a stale run: the stale runs, the finished runs, and the versions of the stale runs that are not current (see [Cache](#cache)).
- Each case has its role, its flags, its trigger counts, its `baseline` aggregates, and its `difference`.
- `roles` has the aggregates of each role that has a case: the mean, pass@k, and pass^k of each condition. Targets must gain and canaries must hold, so no aggregate mixes the two.
- Every report has a `verdicts` entry for each role that has a case: the test, the margin, the counted and left-out cases, the mean score of each side over the counted cases, the estimate, the interval, the verdict, `detectable`, and `waves`: the planned runs per case and the reason that the waves of the role stopped. A role whose harness stopped before the decision of its role has no `waves`.
- Every report has `confidence`, the confidence of each interval, and `power`, the power at which each `detectable` is computed.
- Every report has `sizing`, the rule of its waves: the first wave, `maxRuns` (the first wave in `lite`), and the target.
- Every report has `inputs`. A pin of the report holds them: the harness versions that ran the completed sessions of each condition and those that cast their votes, the digest of each plugin of the source, the `run` settings, and the definition, the plugins, and the shared files of each case. The pin itself holds only the definition of a case.
- With a pin, a report of either mode has `pin`:
  - the ID and `startedAt` of the pinned report
  - the inputs that changed
  - the `changed` cases
  - the verdicts of the plugin condition against the pin
  - the verdicts of the baseline condition against the pin
- `cost` is what this invocation spent on agent sessions, judge votes, and turn recordings. Each of the three kinds gives its input, output, cache-read, and cache-creation tokens.
  - The judge votes count toward the report of the harness whose runs they grade. They run on the judge harness, which `settings.judge` names. The agent sessions and the recordings run on the harness of `settings.run`.
  - A harness without a price for a model reports tokens and no dollars. Each kind therefore gives `costUsd` only when every session of that kind reported a cost. A partial sum would understate it.
  - Every session that ends with a result adds its own tokens and cost when it reports the result. This also applies to a session whose run a stop ends later, whose vote fails, or whose harness fails after the session ends.
  - A session that continues a recorded turn counts only what it spent itself. The recording is thus not counted twice.
  - The session details give the same own cost and tokens.
- Every counted case counts equally in the aggregates of its role.
- Each invocation adds a report. Only `clean` deletes one.
- `clean(root)` from `@ascendo/core` deletes `<root>/.ascendo/local/reports/` and `<root>/.ascendo/local/logs/`.
  - `clean` keeps the store and the pins. They are paid evidence and the deliberate reference.
  - `asc pin` reads the reports. After `clean`, it therefore needs another `full` invocation, which reuses the store.
  - Only `sync` owns the generated types. `clean` therefore keeps them.
  - The CLI command is `asc clean`. It passes the current directory as the root. It also deletes the HTML pages in `<root>/.ascendo/local/html/`, which the CLI owns.

### Reporters

A reporter renders a `Report` and does nothing else. Each reporter is a package of its own, so that another frontend picks what it renders.

- `@ascendo/reporter-ansi` gives the lines that `asc run` prints. The CLI depends on it.
- Both reporters disclose how the waves sized each role: the runs per case, the reason that its waves stopped, and `detectable` at 80% power against the target. After `lite`, a role that needs more runs points to `full` instead of `maxRuns`. Both label each interval with the confidence of the report. The HTML page also lists the power, the first wave, `maxRuns`, and the target in its settings.
- Both reporters list the cases of a role by ID, so that the cases of a group stay together. Both name the globs of a subset.
- Both reporters mark what came from the store: the session of a run and each grade.
- Both reporters show whether each case reused the stored attempts of each condition. A rerun shows its reason and the changed units.
- Both reporters warn about each pessimized run. The warning names the reason. It also names the recorded turn and the call when they apply. It says that any edit of the plugin now invalidates the case.
- Both reporters warn about the stale runs of each condition, name their harness versions, and mark each stale run. `asc pin` warns when the pin mixes sessions or votes of several harness versions.
- Both reporters call the reference of a pin comparison "Pin" or "Pinned". "Baseline" means only the condition without the plugins.
- `@ascendo/reporter-html` is an optional peer of the CLI.
  - When the project installs it, `asc run` also writes a page of each JSON report to `local/html/harnesses/<harness>/`, with the same name and the extension `.html`.
  - Without it, `asc run` writes no page. A missing module skips the pages too. Any other failure to load the reporter fails the invocation before the suite runs.

The pages of one reporter version share one script and one stylesheet in `local/html/assets/`:

- Each name carries the hash of its contents, such as `report-{hash}.js`. A page of another version thus never loads them.
- Each page links them relatively (`../../assets/…`). `local/html/` therefore stays portable as a whole. A single page without the directory does not.
- The script is a classic script, because a page that the browser opens from the file system cannot load a module script.
- `buildAssets` builds both on each invocation. Rolldown bundles `html/client/index.tsx`, which imports `html/client/report.css`. A Rolldown plugin runs Tailwind on the stylesheet and emits it as an asset. The stylesheet takes its classes from `html/client/` alone (`source('.')`).
- `html/client/` holds everything that the browser script bundles, and every component whose classes the stylesheet needs. `html/index.tsx` is the only module outside it: the server entry, which renders `client/page.tsx` into the document.
- Each section of the page owns its folder below `html/client/`: `summary/` (the strip and its usage), `verdicts/` (one table with a header for each comparison, the baseline against the plugin and then each condition against the pin, and a line for each role under it), `cases/`, and `settings/`. `page.tsx` composes them, and `ui/` holds what several sections share. A section reaches `ui/` through the subpath `#html/client/ui/…`, never through `../`.
- `cases/` discloses from the role down: a role opens into its pass@k and pass^k and the shift of the score and the cost of each of its cases, then its cases. A case opens into its attempts, and a grader of an attempt into its votes or its rationale. A folded role still shows its pass^k at the deepest k that both conditions reached.
- `report.css` names the class sets that many elements repeat, such as `badge`, its tones, and the popover panel. Each element then carries one short class. The tones read theme tokens, so that each color has one source.

Each page is static HTML. Its popovers use the `popover` attribute with CSS anchor positioning, and its sections and cases fold with `<details>`. Its hover cards are CSS. Only its islands run in the browser:

- `html/index.tsx` renders the whole document as JSX under `<NoHydration>`, in one line without indentation.
- `html/client/islands.ts` names each island and pairs its component with a `zod/mini` schema of its props.
- `<Island>` marks each interactive part with its name and an ID from `createUniqueId`. The marker is `display: contents`, so that it adds no box to the layout. It writes the props to the hydration registry of Solid under that ID with `getHydrationWriter`, which serializes them with seroval.
- The browser script takes the props of each marker with `takeHydrationValue` and parses them with the schema of its island. It then hydrates the marker with the component, the props, and the ID as the `renderId`. A marker whose island this version lacks stays static.
- Both sides spread the props as a plain object. Any other spread compiles to `mergeProps`, which takes a hydration key. A spread on one side only thus moves the keys of the browser, which then creates new elements instead of claiming the server markup.
- The `DateTime` island (`date-time.tsx`) shows each point in time: the start of the report, the start of the pin, and the reset of a usage limit. The server knows neither the locale nor the time zone of the reader, so it renders UTC. The browser hydrates that markup, then shows the local time with the name of its zone.
- The browser script bundles every island with its imports. An island therefore imports nothing that needs Node, such as `@ascendo/core`.

The reporter compiles its components from their sources on each invocation, in the same way in the workspace and in the published package. A change to a component thus takes effect on the next invocation, and no build output goes stale:

- `loadDocument` imports `html/index.tsx` after it registers a load hook. The hook compiles each component as Node loads it: Solid compiles the JSX for the server, and Rolldown strips the types. Node does not strip types below `node_modules`, so the hook handles every `.ts` and `.tsx` file of `html/`. Node resolves the imports of the components as usual, and nothing reaches the disk.
- The hook applies to the whole process, so that only the first render registers it. Node runs the hooks of `registerHooks` synchronously, so the hook compiles synchronously.
- The reporter is a composite TypeScript project that emits only declarations, and the CLI references it. A consumer thus checks against those declarations and never reaches the components, which need JSX and the DOM. `loadDocument` therefore imports the page by its path, with its full type.
- The package ships `src/html/` beside `dist/`, and every module reaches the components through the subpath `#html/…`, which resolves to `src/html/` in the workspace and in the published package alike. tsdown keeps `#html/` out of the bundle.
- The compilers are native binaries, which work only as installed dependencies. `deps.onlyBundle: []` therefore fails the build when tsdown would bundle a dependency.

## Errors

Every error that a suite author can fix extends `AscendoError`. Any other error is a bug in Ascendo.

The message states what went wrong. `cause` holds the details.

A failure in user code is wrapped with its context:

- `GraderError`: the case, the condition, the attempt, and the grader. It also wraps `InvalidScoreError` and `JudgeError`.
- `FakeToolError`: the server, the tool, and the call. A tool handler that throws ends the session. The error stops the invocation instead of the agent seeing a tool error.
- `JudgeError`: the judge and the vote.
- `TurnRecordingError`: a turn whose session ended with an error. Such a turn cannot be the start of later turns or cases.

The plugin source and the plugin sets have their own errors:

- `PluginManifestError`: a plugin without a marketplace entry has neither `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, nor `plugin.json` with an Agent Plugins `$schema`.
- `InvalidPluginFileError`: a manifest or a marketplace is not valid JSON or does not match its format. The error also covers a manifest that gives the plugin another name than its other manifests or its entry.
- `PluginSourceError`: a marketplace entry has a remote source, a path that no harness loads, a path outside the marketplace, or a path that does not exist. The error also covers a marketplace that lists a name twice, a plugin whose manifest `.gitignore` or `.ascignore` ignores, a manifest that names an MCP file that is no listed file of the plugin, and the reason why a harness rejects a plugin. A subclass carries the fields of its reason. `PluginParseError` gives the path of a file of the plugin that does not parse, such as an MCP file. It also covers a front matter value that the harness rejects or reads otherwise than written. `PluginDirectoryError` of `claude()` gives the directory of a plugin that Claude Code would name by that directory. `PluginFileError` of `claude()` gives the path of a file that Claude Code tolerates but reads otherwise than written.
- `PluginRejectedError`: a harness rejects a plugin. It names the harness and the plugin. Its `cause` is the `PluginSourceError` of the rejection.
- `PluginLoadError`: Claude Code did not load a plugin under test, or `codex plugin add` would not install it. The error has the problem.
- `UnsupportedMcpError`: a manifest or a marketplace entry points `mcpServers` at an MCPB bundle or a URL.
- `UnknownPluginError`: `+config.ts`, a case, or a turn names a plugin that the source does not provide.
- `MissingFakeServerError`: a plugin under test declares a server without a fake in `+servers/<server>/`.
- `MissingAdapterError`: a `+schema.ts` or a world with rows needs `database`. `+config.ts` does not set it.

A continued case or a child turn that sets `plugins` or `servers` fails to parse. The error says that it inherits the key from the turn.

The server sets have their own errors:

- `UnknownServerError`: `servers` in the front matter of a case or a root turn names a server that `+servers/` does not have.
- `ExcludedServerError`: the world of a case or a conversation names a server outside the set of its sessions.

The harnesses of the suite have their own errors:

- `DuplicateHarnessError`: two harnesses of `+config.ts` share an ID.
- `UnknownHarnessError`: `harness` in the front matter of a case names a harness that `+config.ts` does not list.
- `InvalidOverridesError`: the section of a harness in a front matter does not pass the `overrides` schema of that harness. The message names the file, the harness, and each issue.

The cases of the suite have their own errors:

- `MissingPromptError`: a case has no `+prompt.md`.
- `NestedCaseError`: a case is inside another case.
- `UnmatchedGlobError`: a glob of `asc run` matches no case.

The pin has its own errors:

- `PinSourceError`: `asc pin` found no report to pin. It gives the reason of each harness: `none`, `unknown`, `ambiguous`, `unreadable` (another version of Ascendo wrote the report or it is not a valid report), `lite`, `stopped`, or `subset` (globs selected the cases of the report).
- `InvalidPinError`: `.ascendo/pins/<harness>.json` is not valid JSON or does not match the pin format. Both modes read the pin before any session. A broken pin therefore stops the invocation before it costs anything. `asc pin` does not replace it either.
- `PinConflictError`: `asc pin` would replace a pin although a pinned case changed together with a plugin that it loads. `conflicts` gives the harness, the cases, the plugins, and the shared files of each conflict.

`formatError` from `@ascendo/core` renders the chain: the message of each `AscendoError`, a `ZodError` cause as its readable issues, an operating system error as its message, and any other error with its stack. Such an error comes from user code or from a bug.

The CLI prints `formatError` through the `error` method of its Commander program and exits with 1.

## Generated Types

TypeScript cannot read the file system. `asc sync` writes `.ascendo/local/types/servers.d.ts`.

This file augments the `Servers` interface with the schema module and the tool modules of each server. `World`, `GradeContext`, and the presets get their types from it.

The generator does not use the TypeScript API. It lists the server directories and their files. It writes `typeof import(...)` references.

The generator uses the subpath imports of `package.json` for the specifiers when an entry covers the file. Otherwise it uses relative paths.

The project `tsconfig.json` must include `.ascendo/local/types/**/*.d.ts`.

The types are not committed: `asc sync` rebuilds them in milliseconds. A project runs `asc sync` in the `prepare` script of its `package.json`. An install and CI thus generate them.

`sync` from `@ascendo/core` takes two directories: the project root and the suite. Core owns the layout below them.

`sync` globs `<suite>/+servers/*/*.ts`, reads `<root>/package.json`, and writes `<root>/.ascendo/local/types/servers.d.ts`. The output is inside the root. TypeScript therefore resolves its subpath imports against the project `package.json`.

`sync` fails when the suite is not a directory.

The CLI command is `asc sync`. It passes the current directory as the root and `./evals` (or `--suite <dir>`) as the suite.

`sync` also writes `<root>/.ascendo/.gitignore`. This file ignores everything in `.ascendo/` but itself and `pins/`. Git thus takes only the pins.

The file is part of the generated output. Ascendo rewrites it on every `asc sync`. The user therefore does not edit it.

Only `asc sync` generates the types and `.ascendo/.gitignore`. Other commands do not.

`asc sync` is therefore the setup step of a project. Its `prepare` script runs it on every install.

## Not in Scope Yet

- A read-only `node:vfs` mount of the final workspace.
- Codex sign-in with a ChatGPT plan. `codex()` takes an API key only.
  - Each session would need a copy of the ChatGPT login in its `CODEX_HOME`.
  - The token must stay out of the recordings and the logs.
- LLM-backed tool handlers.
- Faults that match on call input.
- A search helper that escapes FTS5 queries.
- Pass-through to live MCP servers.
- MCP resources, including the `ui://` resources of MCP Apps. Tools can already declare `_meta.ui`. Ascendo advertises it as it is.
- Cost limits.
- Isolation from the built-in plugins and other defaults of the harness. Ascendo uses the harness as it is.
- Rows and files that more than one case shares.
- A command that deletes the stale entries of the store. `.ascendo/store/` can be deleted by hand, at the cost of every session in it.
- Passthrough of `ANTHROPIC_BASE_URL`, proxy, and certificate variables for gateways and corporate networks.
- A `bake` cache of the template databases. A template takes milliseconds to create. A copy takes microseconds.
- Enforcing read-only graders with the Node permission model in a child process.
- A refresh of the baseline condition alone. `--force` runs both conditions again.
- Plugin MCP servers.
  - Claude Code names a server that a plugin declares `plugin:<plugin>:<server>`. Its tools are `mcp__plugin_<plugin>_<server>__<tool>`.
  - Ascendo registers each fake as a user server. Its tools are `mcp__<server>__<tool>`.
  - The tool name is the only thing that tells Claude which plugin a server belongs to. A session therefore cannot tell a fake of a plugin server from a user server.
  - A skill, an agent, or a hook matcher that names the plugin form of a tool does not match the fake.
- A reference condition: a stored version of the plugin (such as a Git commit) in place of the baseline without the plugin. The same verdicts would then compare two versions of the plugin.

## Sources

- [Test plugins with evals](https://code.claude.com/docs/en/plugin-evals.md): the behavior of `claude plugin eval` that Ascendo improves on, including its no-plugin baseline and its trigger checks that stay out of the score.
- [Codex SDK](https://github.com/openai/codex/tree/main/sdk/typescript), [Codex configuration](https://github.com/openai/codex/blob/main/docs/config.md), and [Codex sandbox](https://github.com/openai/codex/blob/main/docs/sandbox.md): threads, the config of a Codex process, plugins, and the sandbox modes.
- [Agent SDK: TypeScript](https://code.claude.com/docs/en/agent-sdk/typescript.md) and [Modifying system prompts](https://code.claude.com/docs/en/agent-sdk/modifying-system-prompts.md): session options and the default system prompt.
- [Work with sessions](https://code.claude.com/docs/en/agent-sdk/sessions.md): `resume`, `forkSession`, and moving session files.
- [Extend agents with skills](https://code.claude.com/docs/en/agent-sdk/skills.md): a `/<name>` prompt runs a skill that the `skills` option omits.
- [How Claude Code uses prompt caching](https://code.claude.com/docs/en/prompt-caching.md): the cache scope and the TTL of each request.
- [Environment variables](https://code.claude.com/docs/en/env-vars.md): `CLAUDE_CODE_OAUTH_TOKEN`, `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB`, `CLAUDE_CONFIG_DIR`, and `CLAUDE_CODE_PROJECT_DIR_NAME`.
- [How Claude remembers your project](https://code.claude.com/docs/en/memory.md): `autoMemoryEnabled`.
- [MCP tools specification](https://modelcontextprotocol.io/specification/2026-07-28/server/tools): content blocks, `structuredContent`, and `outputSchema`.
- [drizzle-team/drizzle-orm#2046](https://github.com/drizzle-team/drizzle-orm/issues/2046): Drizzle has no virtual table support.
- [Evaluating Large Language Models Trained on Code](https://arxiv.org/abs/2107.03374): pass@k.
- [τ-bench](https://arxiv.org/abs/2406.12045): pass^k.
- [Adding Error Bars to Evals](https://arxiv.org/abs/2411.00640) (Miller, 2024): paired differences over the cases, their standard error, and the power analysis.
- [Probable Inference, the Law of Succession, and Statistical Inference](https://doi.org/10.1080/01621459.1927.10502953) (Wilson, 1927): the Wilson interval.
- [Interval Estimation for the Difference Between Independent Proportions](<https://doi.org/10.1002/(SICI)1097-0258(19980430)17:8%3C873::AID-SIM779%3E3.0.CO;2-I>) (Newcombe, 1998): the Newcombe interval of a difference of rates.
- [A Better Bound on the Variance](https://doi.org/10.1080/00029890.2000.12005203) (Bhatia and Davis, 2000): the variance bound that makes fractional passes conservative.
- [Non-Inferiority Clinical Trials](https://www.fda.gov/regulatory-information/search-fda-guidance-documents/non-inferiority-clinical-trials) (FDA): the non-inferiority margin.
- [Points to Consider on Switching between Superiority and Non-Inferiority](https://www.ema.europa.eu/en/documents/scientific-guideline/points-consider-switching-between-superiority-and-non-inferiority_en.pdf) (EMA, CPMP/EWP/482/99): superiority read from a non-inferiority interval needs no correction for multiplicity.
- [SWE-bench](https://arxiv.org/abs/2310.06770): targets and canaries, as its `FAIL_TO_PASS` and `PASS_TO_PASS` tests.
- [Counterfactual Trace Auditing of LLM Agent Skills](https://arxiv.org/abs/2605.11946): the ceiling of the baseline pass rate. Above it, a task shows no gain.
- [Agent-as-a-Judge](https://arxiv.org/abs/2410.10934): judges that inspect the workspace with tools.
