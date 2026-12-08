# Plugins

This subsystem reads the Plugin Source, lists the files of each Plugin, makes the Plugin Copy, and checks the Plugin Scope that each Harness derives. Core never interprets the plugin conventions of a Harness.

## Plugin Source

`asc run` takes the Plugin Source with `--marketplace <dir>`. The option defaults to the current directory. The Plugin Source is a directory with `.claude-plugin/marketplace.json` or else one Plugin.

The `plugins` of the marketplace list each Plugin by `name` and by a local `source` path:

- An offline Run cannot fetch a remote source. A marketplace entry with a remote source fails the Run.
- A source path is `.` or starts with `./`. With `metadata.pluginRoot`, any other path is below that directory. Without it, no Harness loads such a path. It therefore fails the Run.
- A Plugin is at the marketplace or below it. Its directory must exist.
- The name of each entry must match the manifests of its Plugin.
- No name may appear twice.

An entry can also declare components of its Plugin, such as `skills` and `hooks`. Core does not read them. Each Harness combines them with the Plugin as it does outside Ascendo.

## Manifests

Ascendo supports three plugin formats:

| Format       | Manifest                     | MCP servers                                                                                                                                                                 |
| ------------ | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Agent Plugin | `plugin.json` at the root    | `mcp.json` at the root with `mcpServers`                                                                                                                                    |
| Codex        | `.codex-plugin/plugin.json`  | The same as a Claude manifest                                                                                                                                               |
| Claude       | `.claude-plugin/plugin.json` | `.mcp.json` at the root, as `{ "mcpServers": { ... } }` or as the server map itself, and `mcpServers` of the manifest as servers inline or the path of a configuration file |

A root `plugin.json` is an Agent Plugin manifest only when its `$schema` starts with `https://agent-plugins.org/schemas/`. Codex reads it by the same rule. Any other root `plugin.json` is no manifest.

Codex refuses an Agent Plugin manifest and loads nothing of the Plugin in these cases. Each of them fails the Run:

- a `$schema` of a version that Codex does not support
- a `name` that breaks the name rule of Codex
- a `version`, `description`, `author`, `homepage`, `repository`, or `license` that is `null` or of another type, and the same for a field of `author`
- an `author` with a key other than `name`, `email`, or `url`
- `keywords` that are no list of texts
- an `extensions` or `extensions["com.openai"]` that is no object, which Codex drops

Any field that Codex does not read passes. Beside an Agent Plugin manifest, Codex reads no name and no server of `.codex-plugin/plugin.json`. Discovery then reads neither. It still requires that file to be part of the Plugin. Codex reads its hooks and apps.

A directory with none of these manifests is a Plugin only when a marketplace lists it. A Plugin can have several manifests. Each Harness reads the manifest of its own format. Discovery therefore reads every manifest that exists in the order of the table. That order is the order of Codex. It reads `.mcp.json` of every Plugin as Claude Code does:

- Every manifest must give the Plugin the same name.
- The Plugin declares the servers of every manifest and of its marketplace entry. The `mcpServers` of an entry is that of a Claude manifest.
- Claude Code needs no manifest. The Plugin Scope of the Claude Harness checks the directory of such a Plugin.

Only the bundle names its servers. A manifest that points `mcpServers` at an MCPB bundle or a URL therefore fails the Run. A configuration file that the manifest names must exist.

## Fake Servers of a Plugin

Every MCP server is a user server. A Fake Server stands for a server that the user installed before the Run. Both Conditions therefore open the same Fake Servers: the Server Set of the Case.

Discovery matches each server that a Plugin declares to the Fake Server of the same name. This holds for a remote server too. A declared server without a Fake Server in `+servers/<server>/` fails the Run. A Case can still leave such a server out of its Server Set. One Fake Server serves every Plugin that declares a server of its name. It keeps its user-server tool names `mcp__<server>__<tool>`.

## Listed Files

The digest of a Plugin covers each of its files that no rule ignores. Discovery lists them with the `ignore` package and runs no Git. The rules apply in this order. The last pattern that matches a path wins:

1. The defaults ignore `.git`, `node_modules/`, `.DS_Store`, and `Thumbs.db`.
2. Every `.gitignore` from the Git repository of the Plugin down. Those outside the Plugin count too. Without a repository, the first one is in the project directory. For a Plugin outside the project directory, it is in the Plugin.
3. `.ascignore` in the project directory, which is optional. It has the syntax of `.gitignore`. It applies to the Plugins inside the project directory. Its negated patterns restore what Git ignores, such as `!dist/` for build output that a hook loads.

The Suite and `.ascendo/` are never part of a Plugin. No pattern restores them. `asc pin` and an edit of a Grader therefore never change a Plugin.

The list differs from that of Git in these ways:

- Patterns match with case on every system. Clones on different systems therefore agree.
- `.git/info/exclude`, the global ignore file, and the index are not read. A tracked file that a `.gitignore` ignores is therefore left out.
- A link counts as the file or the directory that it points to. A Harness follows it too.
- When Git ignores the Plugin as a whole, only the `.gitignore` files inside the Plugin apply.

A manifest that a rule ignores fails the Run. An ignored MCP file is no part of the Plugin. It declares no server. A manifest that names one fails the Run too.

## Plugin Copy

Core copies the Plugin Source once for the Invocation, before any Session, to `+plugins/` in the temporary directory. The Plugin Copy has the structure of the source: `.claude-plugin/marketplace.json` as it is and the listed files of each Plugin at the path of its entry. One Plugin without a marketplace is at `+plugins/<directory>/`. Every Session of every Harness loads the Plugin Copy. Core then reads the bytes of each Plugin from the Plugin Copy once. The Plugin Scopes and every digest of the keys come from that one snapshot. An edit of a Plugin during an Invocation thus changes no Plugin Scope, no key, and no Session.

- Sources can overlap, such as `./` and `./plugins/a`. Each file is copied once. It counts for every Plugin that contains it.
- The Plugin Copy is read-only. A Session that writes to a file of its Plugin fails. A Plugin keeps its state in `CLAUDE_PLUGIN_DATA`, as Claude Code documents.
- Each file has no write permission. Its execute permission stays. The digest does not cover that permission. A change of it alone needs `--force`.
- Each directory has no write permission. Windows ignores this permission of a directory. There, a Session can add files to the Plugin Copy or delete files from it.
- What a Session copies out of its Plugin can take over these permissions. An agent that edits such a file then has to change its permission first.
- A deletion that a directory without write permission refuses restores the permissions of the tree and runs again. This covers the Plugin Copy, the homes, and what they leave in the Store.
- Core clones each file where the volume supports it.
- An ignored `node_modules/` is linked into the Plugin Copy. Hooks can then import its packages. No key covers the packages. They stay writable.
- Of the marketplace, the Plugin Copy has only these files. A Plugin can reach another Plugin by a relative path as in the marketplace. Its digest does not cover that Plugin.

## Plugin Scopes

Each Harness derives the Plugin Scope of each Plugin from its name, the name of its directory, the bytes of each listed file by POSIX path, and its marketplace entry. Discovery calls the Plugin Scope of every Harness of the Suite for every Plugin before any Session. It passes the bytes that core read from the Plugin Copy. The keys and the Observations of each Harness use the checked Plugin Scopes. Each Session also receives the Plugin Scope of every Plugin that it loads.

A Plugin Scope declares:

- The **Units**. The anchor of a Unit is the file that names it. Its members are whole files or the front matter or the body of a Markdown file. The Unit also lists the names by which the Harness invokes it, the Units that a Session observes together with it, and whether observing it runs code of the Plugin.
- The **Surface**: every part that no Unit claims, plus the marketplace entry. Anything that the adapter places in no Unit therefore stays Surface.
- Whether the Plugin runs code in every Session, such as through hooks. All of such a Plugin is Surface. A process of a Plugin can read the files of every Plugin of the Session. When any Plugin of a Plugin Set runs code, every Plugin of the Plugin Set therefore counts as Surface in full.
- The **Roots**: the installs of the Harness and the tokens of its environment.

A Markdown file is inert. Any other file can be a script or data that a script reads. Its bytes therefore do not decide what enters the context.

A Plugin Scope that rejects a Plugin rejects it for its Harness only. Discovery also checks each Plugin Scope. A violation is a bug of the adapter:

- Every anchor and every member is a listed file.
- No part belongs to two Units.
- No two Units share an anchor or a name.
- Every Unit that a Unit includes is a Unit of the Plugin.
- Only a Markdown file is split into front matter and body.

## Front Matter

Core turns every CRLF into LF. It then splits a Markdown file as Claude Code does. The front matter runs from a leading `---` to the next `---` anywhere. It ends with the whitespace after that `---`. The front matter and the body together are the whole text. An edit anywhere therefore changes one of them.

Core has the one YAML parser of every front matter. Each Harness parses the front matter of a Plugin with it. So does discovery for a Suite file. It merges `<<` as Claude Code does. It rejects YAML that does not parse, a duplicate key, and a front matter that is no mapping. Each adapter keeps the rules of its Harness on top of it, such as how the Harness finds the front matter.

## Digests

- The **unit digest** covers the members of one Unit.
- The **surface digest** covers the Surface of a Plugin and its marketplace entry.
- The **scope digest** covers the shape of the Plugin Scope: how it splits the Plugin into Units, which parts run code, and its Roots.
- The **full digest** covers every listed file of a Plugin and its marketplace entry. It stands for a Plugin that a Session observed Whole.

The Chain Key covers the surface digest and the scope digest of each Plugin of the Plugin Set. When any Plugin of the Plugin Set runs code in every Session, the Chain Key takes the full digest of every Plugin of the Plugin Set in place of its surface digest. The Generations check the unit digests and the full digests of what their Sessions observed.
