# Plugins

This subsystem reads the Plugin Source, lists the files of each Plugin, makes the Plugin Copy, checks the Plugin Scope that each Harness derives, and resolves the declared reads of each Plugin. The Runner never interprets the plugin conventions of a Harness.

## Plugin Source

`asc run` takes the Plugin Source with `--marketplace <dir>`. The option defaults to the current directory. The Plugin Source is a directory with `.claude-plugin/marketplace.json` or else one Plugin.

The `plugins` of the marketplace list each Plugin by `name` and by a local `source` path:

- An offline Run cannot fetch a remote source. A marketplace entry with a remote source fails the Run.
- A source path is `.` or starts with `./`. With `metadata.pluginRoot`, any other path is below that directory. Without it, no Harness loads such a path. It therefore fails the Run.
- A Plugin is at the marketplace or below it. Its directory must exist.
- The name of each entry must match the manifests of its Plugin.
- No name may appear twice.

An entry can also declare components of its Plugin, such as `skills` and `hooks`. The Runner does not read them. Each Harness combines them with the Plugin as it does outside Ascendo.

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

The Runner copies the Plugin Source once for the Invocation, before any Session, to `+plugins/` in the temporary directory. The Plugin Copy has the structure of the source: `.claude-plugin/marketplace.json` as it is and the listed files of each Plugin at the path of its entry. One Plugin without a marketplace is at `+plugins/<directory>/`. Every Session of every Harness loads the Plugin Copy. The Runner then reads the bytes of each Plugin from the Plugin Copy once. The Plugin Scopes and every digest of the keys come from that one snapshot. An edit of a Plugin during an Invocation thus changes no Plugin Scope, no key, and no Session.

- Sources can overlap, such as `./` and `./plugins/a`. Each file is copied once. It counts for every Plugin that contains it.
- The Plugin Copy is read-only. A Session that writes to a file of its Plugin fails. A Plugin keeps its state in `CLAUDE_PLUGIN_DATA`, as Claude Code documents.
- Each file has no write permission. Its execute permission stays. The digest does not cover that permission. A change of it alone needs `--refresh all`.
- Each directory has no write permission. Windows ignores this permission of a directory. There, a Session can add files to the Plugin Copy or delete files from it.
- What a Session copies out of its Plugin can take over these permissions. An agent that edits such a file then has to change its permission first.
- A deletion that a directory without write permission refuses restores the permissions of the tree and runs again. This covers the Plugin Copy, the homes, and what they leave in the Store.
- The Runner clones each file where the volume supports it.
- An ignored `node_modules/` is linked into the Plugin Copy. Hooks can then import its packages. No key covers the packages. They stay writable.
- Of the marketplace, the Plugin Copy has only these files. A Plugin can reach another Plugin by a relative path as in the marketplace. Its digest does not cover that Plugin.

## Plugin Scopes

Each Harness derives the Plugin Scope of each Plugin from its name, the name of its directory, the bytes of each listed file by POSIX path, and its marketplace entry. Discovery calls the Plugin Scope of every Harness of the Suite for every Plugin before any Session. It passes the bytes that the Runner read from the Plugin Copy. The keys and the Observations of each Harness use the checked Plugin Scopes. Each Session also receives the Plugin Scope of every Plugin that it loads.

A Plugin Scope declares:

- The on-demand **Excerpts**. An Excerpt is a whole file or the front matter or the body of a Markdown file. The Harness splits only a file whose body a name invokes: a skill, a command, or an agent. Every other file is one whole Excerpt. An Excerpt enters a Session through a name, an include, a mention, or a declared read.
- For each Excerpt that a name invokes, its kind (`skill` or `agent`), its names within the Plugin, the Excerpts that the Harness loads together with it, and whether loading it runs code of the Plugin. An agent includes the skills that it preloads.
- The **Surface**: every Excerpt that the Plugin Scope does not list as on demand, plus the marketplace entry. Anything that the adapter does not list therefore stays Surface. The Plugin Scope can also list a Surface Excerpt for its names alone, such as the body of a skill that the Harness loads by path or describes by its body. The surface digest covers such an Excerpt. A mention of it observes nothing.
- Whether the Plugin runs code in every Session, such as through hooks. All of such a Plugin is Surface. A process of a Plugin can read the files of every Plugin of the Session. When any Plugin of a Plugin Set runs code, every Plugin of the Plugin Set therefore counts as Surface in full.
- The **Roots**: the installs of the Harness and the tokens of its environment.

A Markdown file is inert. Any other file can be a script or data that a script reads. Its bytes therefore do not decide what enters the context.

The edges between Excerpts take three forms. An include loads one Excerpt with another. An Excerpt that executes runs code that can read every Plugin. A declared read lets a script read the files that `dangerouslyDeclaredReads` names (see [Declared Reads](#declared-reads)).

A Plugin Scope that rejects a Plugin rejects it for its Harness only. Discovery also checks each Plugin Scope. A violation is a bug of the adapter:

- Every Excerpt is of a listed file.
- No two Excerpts overlap. A whole file overlaps each of its halves.
- No two Excerpts of one kind share a name. A skill and an agent can share one.
- A Surface Excerpt that the Plugin Scope lists carries a kind and its names.
- Every Excerpt that an Excerpt includes carries a kind and its names.
- Only a Markdown file is split into front matter and body.

## Front Matter

The Runner turns every CRLF into LF. It then splits a Markdown file as Claude Code does. The front matter runs from a leading `---` to the next `---` anywhere. It ends with the whitespace after that `---`. The front matter and the body together are the whole text. An edit anywhere therefore changes one of them.

The Runner has the one YAML parser of every front matter. Each Harness parses the front matter of a Plugin with it. So does discovery for a Suite file. It merges `<<` as Claude Code does. It rejects YAML that does not parse, a duplicate key, and a front matter that is no mapping. Each adapter keeps the rules of its Harness on top of it, such as how the Harness finds the front matter.

## Declared Reads

`dangerouslyDeclaredReads` in `+config.ts` maps the name of a Plugin to a list of entries `{ files, reads }`:

- Each pattern has the syntax of `.gitignore`. It is relative to the root of the Plugin. It matches with case on every system.
- `files` selects scripts. `reads` names the files that running them can read.
- A file that two entries select reads the union of both.
- The closure crosses entries. A script that reads a file that another entry selects also reads what that entry declares. Scripts that read each other share one closure.
- A declaration cannot reach another Plugin. Its paths are relative to its own Plugin.

Discovery resolves the entries once for each Plugin against its listed files. Each of these fails the Run:

- a Plugin name that the Plugin Source does not provide
- a `files` or `reads` pattern that matches no listed file
- a `files` pattern that selects a Markdown file. A Markdown file is text and runs nothing.

Ascendo cannot check a declaration. It trusts it. A script that reads more than its entry declares makes a reuse stale. Every Session that relies on a declaration records a Disclosure.

## Digests

- The **excerpt digest** covers one Excerpt.
- The **surface digest** covers the Surface of a Plugin and its marketplace entry.
- The **scope digest** covers the shape of the Plugin Scope and the resolved declaration graph of the Plugin: which Excerpts are on demand, their names and includes, which Excerpts run code, the Roots, and every file that each declared script reads. The declarations of a Plugin that runs code in every Session narrow nothing. They stay out of its scope digest.
- The **full digest** covers every listed file of a Plugin and its marketplace entry. It stands for a Plugin that a Session observed Whole.

Every digest covers the fields of a manifest and of the marketplace entry. It leaves out their formatting and the descriptive fields: `version`, `description`, `author`, `homepage`, `repository`, `license`, and `keywords`. No Harness passes them to the model. Ascendo trusts that a Plugin never reads or modifies its own manifest. A root `plugin.json` that is no Agent Plugins manifest counts in full.

The Chain Key covers the surface digest and the scope digest of each Plugin of the Plugin Set. When any Plugin of the Plugin Set runs code in every Session, the Chain Key takes the full digest of every Plugin of the Plugin Set in place of its surface digest. The reuse rule checks the excerpt digests and the full digests of the Reach of the Chain.
