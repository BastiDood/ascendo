# Plugins

A Plugin Scope can justify reuse only when it describes the bytes the Harness loads. Discovery must establish the identity of a Plugin across formats, freeze one snapshot for the Invocation, and reject interpretations that disagree with the Runtime.

## Source and Manifests

A Plugin Source is a local marketplace with `.claude-plugin/marketplace.json` or one Plugin. Each marketplace entry needs a unique `name` and an existing local `source` within the marketplace. A path is `.` or begins with `./` unless `metadata.pluginRoot` supplies its base. Remote sources cannot support offline discovery. A listed directory can lack a manifest.

| Format       | Manifest                     | MCP Servers                                                                                                                                                                 |
| ------------ | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Agent Plugin | `plugin.json` at the root    | `mcp.json` at the root with `mcpServers`                                                                                                                                    |
| Codex        | `.codex-plugin/plugin.json`  | The same as a Claude manifest                                                                                                                                               |
| Claude       | `.claude-plugin/plugin.json` | `.mcp.json` at the root, as `{ "mcpServers": { ... } }` or as the server map itself, and `mcpServers` of the manifest as servers inline or the path of a configuration file |

A root `plugin.json` is an Agent Plugin manifest only when its `$schema` starts with `https://agent-plugins.org/schemas/`. Codex reads it by the same rule. Any other root `plugin.json` is no manifest.

Names must agree across the marketplace and applicable manifests. An Agent Plugin takes precedence over the Codex manifest for name and servers. The Codex overlay can still supply other components. An unsupported schema version or invalid metadata can cause Codex to skip the whole Plugin. Discovery rejects these inputs. A marketplace entry can contribute server declarations alongside the manifests.

Every declared server needs a matching `+servers/<server>/` even when remote. A URL or bundle hiding the server names cannot establish that match. One Fake Server serves every Plugin that names it. A Case may omit it from its Server Set to model a user who has not signed in.

## Snapshot Boundary

A file belongs to every Plugin whose source contains it. Overlapping sources must see the same bytes. Copy each file independently of the writable original. A hard link would let an in-place edit change a Session without changing its digest. Preserve the marketplace layout so relative references resolve as they do at the source.

The digest of a Plugin covers each of its files that no rule ignores. The rules apply in this order. The last matching pattern wins.

1. The defaults ignore `.git`, `node_modules/`, `.DS_Store`, and `Thumbs.db`.
2. Every `.gitignore` from the Git repository of the Plugin down. Those outside the Plugin count too. Without a repository, the first one is in the project directory. For a Plugin outside the project directory, it is in the Plugin.
3. `.ascignore` in the project directory, which is optional. It has the syntax of `.gitignore`. It applies to the Plugins inside the project directory. Its negated patterns restore what Git ignores, such as `!dist/` for build output that a hook loads.

The Suite and `.ascendo/` are never part of a Plugin. No pattern restores them. `asc pin` and an edit of a Grader therefore never change a Plugin.

Several differences from Git keep discovery independent of local checkout state.

- Patterns match with case on every system. Clones on different systems therefore agree.
- `.git/info/exclude`, the global ignore file, and the index are not read. A tracked file that a `.gitignore` ignores is therefore left out.
- A link counts as the file or the directory that it points to. A Harness follows it too.
- When Git ignores the Plugin as a whole, only the `.gitignore` files inside the Plugin apply.

A manifest that a rule ignores fails the Invocation. An ignored MCP file is no part of the Plugin. It declares no server. A manifest that names one fails the Invocation too.

The snapshot preserves execute permission but does not hash it. A permission-only change needs `--refresh all`. Read-only directories cannot prevent additions or deletions on Windows. Linked `node_modules/` remains writable and outside the digests. A relative read into another Plugin is outside the first Plugin's digest.

## Scope Invariants

An adapter may classify only listed files. A whole file cannot overlap a split Excerpt. Only Markdown can split. Front matter and body must cover the entire normalized text. Leaving a delimiter or whitespace out of both would make an edit invisible. A name must be unique within its kind. Included Excerpts need names. An automatically loaded body can still carry a name for Trigger reporting.

Unclassified content stays Surface. Includes add dependencies transitively. An agent can preload a skill even if no call names it. Unseen code can read every loaded Plugin. When startup is opaque, every loaded Plugin therefore enters the Chain Key in full. A skill directory cannot bound a script's reads.

## Declared Reads

`dangerouslyDeclaredReads` maps each Plugin to programs and each program to file patterns. The declaration narrows possible reads. Only the Harness can establish whether a program ran.

- A program is the exact path of a file from the root of its Plugin. It is a script, a file that a shell runs by its bare name, or a file that holds code itself, such as a hook file.
- Each of its reads is a pattern in the syntax of `.gitignore`. It is relative to the root of the Plugin. It matches with case on every system.
- A program also reads itself.
- A program that reads another declared program also reads what that one declares. Programs that read each other share their reads.
- A declaration cannot reach another Plugin. Its paths are relative to its own Plugin.

A declaration must cover all startup commands of the Plugin. Match literal paths and bare program names without interpreting shell syntax.

| What the Command Names                                           | What It Reads                                 |
| ---------------------------------------------------------------- | --------------------------------------------- |
| A Markdown file                                                  | That file                                     |
| Any other file                                                   | What the declaration of that file reaches     |
| A Root without a file, a variable, a glob, or a parent traversal | What the declaration of its hook file reaches |
| Nothing of the Plugin                                            | No file of the Plugin                         |

The declaration of a hook file covers every command in that file. The reads of a command with an event stay on demand. A Session observes them when the Harness reports a hook of that event. The report does not tell which hook ran. Every hook of the event thus counts. The reads of a command without an event are Surface.

Discovery rejects unknown Plugins, unlisted programs, patterns without a match, and incomplete startup declarations. Markdown can be a program only as a known holder of startup code. A command that cannot be attributed to a file needs a declaration for its hook file. A marketplace entry has no such path inside the Plugin.

A declaration is a promise. A hook can discover a Root through the environment without naming it. A constructed command can hide a program name. A bare name in ordinary prose can cause an extra rerun. Arguments cannot narrow a program's list. Enforcing the promise would require a portable sandbox for every child process.

## Digest Boundaries

- An on-demand dependency covers its Excerpt and paths extending the entire filename. Otherwise adding a file matching `notes.md*` would escape the old Observation.
- The surface digest covers automatically available content and the marketplace entry. The full digest covers every listed file and that entry.
- The scope digest covers names, includes, execution, Roots, bare programs, and the resolved reads of programs and hook events. A new ordinary reference need not invalidate every Case. A new reference matching a declared pattern changes the graph itself.

Manifest formatting and descriptive fields (`version`, `description`, `author`, `homepage`, `repository`, `license`, and `keywords`) stay outside the manifest and entry digests. All other fields count even when unknown. A marketplace file also listed as Plugin content counts in full. So does a root `plugin.json` that is ordinary content.

**Trust boundary.** A Plugin must neither read nor modify its own manifest. Otherwise an ignored metadata edit can leave stale Runs without a warning. Use `--refresh plugin` in that case. The pinned Runtime must also keep descriptive fields out of context. Newly interpreted fields can introduce startup or automatic reads without a change to the manifest. Requiring a list of every harmless field would force broad reruns whenever a harmless one appeared.
