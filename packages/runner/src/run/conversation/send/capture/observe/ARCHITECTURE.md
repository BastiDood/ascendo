# Observation

A Session observes an on-demand Excerpt when its context can hold the Excerpt. It observes a Plugin Whole when Ascendo cannot tell which parts of the Plugin it reached. Ascendo decides this by matching the values of each tool call and its output against strings that it computed itself.

## Reads of a Session

Observation reads the records of a Session as the Harness reports them. No adapter prepares anything else for it:

- **Calls.** The input of each tool request and of each operation is a call. Each value of the input and each key is a text of its own. The prompt is a call too. A Harness can attach the files that a prompt names. A request that only runs other calls is no call itself. The adapter marks it when each of those calls has a record of its own, such as a script of Codex.
- **Outputs.** Each text and each structured value of a tool output is an output. So is a message of a subagent or of a background task. Any tool can print paths.
- **Other messages.** Every other text observes nothing. The Harness puts the directory of a skill into the text of that skill.
- **Skills and agents.** The Harness resolves the name of each invoked skill or agent to its Excerpt, `<plugin>:<part>:<path>`. It also tells when it could not map a name.
- **Hidden calls.** A Harness can run a call that no thread made: a shell command that a skill embeds or a tool call of the agent of a hook. Its input is a call. Its output is an output. The transcript does not show it.
- **Hooks.** The Harness reports each event for which it ran a hook. The Session observes what the hooks of that event read.

A Session is opaque when its records can hide a path:

- a tool output holds a block that the Harness does not know
- the Harness cut an output
- the history of a thread or its boundary is missing
- a call ran that no record holds, such as a command that never ended

The records hold placeholders for the directories and the names of the machine. Observation puts the names back first. It then puts the path below `+plugins/` in the place of the placeholder of each Plugin.

## Steps

Observation takes the loaded Plugins with their Plugin Scopes and the records of a Session one by one. It performs no I/O. It returns the Plugins that the Session observed Whole, the observed Excerpts, the files that a call named (see [Named Files](#named-files)), a Pessimization for each Plugin that became Whole, a Disclosure for each mention of declared programs, and a Disclosure for each Plugin whose code started without a call:

1. An opaque Session observes every loaded Plugin Whole (`opaque`).
2. A name that the adapter could not map makes every loaded Plugin Whole (`unmapped`). The loaded Excerpts are closed over the Excerpts that they include. An agent thus observes the skills that it preloads. When one of them runs code that no record shows, every loaded Plugin is Whole (`executes`). A process can read the files of every Plugin.
3. Each call is matched against the Roots of every Plugin (see [Matching](#matching)).
4. Each line of each output is matched the same way against the Roots with a path only. A token of the environment appears only in a command. A printed path ends at its line. A `..` on one line therefore cannot continue a marker on an earlier one. A value of a call stays one text. A `..` after a `cd` into a Root climbs from that Root. When one value of a call names a Root and another value holds a `..`, every loaded Plugin is Whole. A glob can climb from the directory beside it.

A Pessimization of the reason `unexplained` or `file` holds the call or the line of an output that caused it. It also records which of the two caused it. No call and no line causes the other reasons.

An invoked Excerpt that the Session did not load is a bug of the adapter. Observation then throws.

The Runner stores the Observation, the Pessimizations, and the Disclosures of each Session with the digests of that time.

## Roots

Each Plugin has these Roots:

- the Root of its Plugin Copy: the marker `+plugins/` with the path of its entry, such as `tracker/`
- the Roots of its Plugin Scope

A marker is the text that every Plugin of the place shares, such as `plugins/cache/ascendo/` or `${CLAUDE_PLUGIN_ROOT}`. A Root matches every spelling that ends with it: an absolute path, `~/...`, `$HOME/...`, and a relative path such as `../../../+plugins/tracker/`.

## Normalization

Each value of a call, each marker, each path, and each file path pass through one normalization: Unicode NFC, lowercase, and one `/` for every run of `/` and `\`. The normalization is a loop over the characters without a regular expression. An escaped Windows path in a script then reads like a POSIX path. A second copy of each value and each output line has every `%XX` escape decoded. A `file:` URL with `%2B` for `+` then matches. Both copies are scanned.

## Matching

For each occurrence of a marker:

- When a `..` follows the start of the marker anywhere in the value or the line, every loaded Plugin is Whole. A `..` after a Root can climb into the Root of any Plugin, as in `cat .../+plugins/tracker/../other/skills/ping/SKILL.md`. A `..` before the marker only climbs to the directory that holds the Root. Three dots or more are an ellipsis, such as the spread of JavaScript. They climb nowhere.
- Otherwise, the text is followed along the paths of the listed files of each Plugin until it leaves them. The path of the Plugin below the marker is part of each path.
- When the text passed a file, it names that file and every file whose path extends it. That covers a glob or a brace expansion after a full file name, such as `.../notes.md*`.
- When it passed no file, it can reach the files below the place where it left. The Plugin is Whole (`unexplained`). That covers a directory, a glob, a variable, a quote within a path, and a path that an output cut short. `tracker*` can thus reach `tracker` and `tracker-v2`.
- When it leaves at an ASCII letter, a digit, `_`, or `-`, it can **stray** from the Plugin. It then observes nothing of this one. It strays when it spells the whole path of another Plugin below the marker. A Plugin at the root of its marketplace is the exception. Its files can include those of the other one. It also strays when it goes on as a plain path to a name that no file has. An agent guessed that path.

A plain path holds only ASCII letters, digits, `_`, `-`, `.`, and `/` up to its end. A glob, a variable, a regular expression, or a short name of Windows such as `refere~1` can still match a file. So can some plain paths. Unless the text names another Plugin, these do not stray:

- a path into `node_modules`. The Plugin Copy links the packages without listing them.
- a name that differs only in its extension. Some runtimes load `run.ts` for `run.js`.
- a name after a backslash that can start with an escape such as `\n` or that is a class of a regular expression such as `\w`
- any path after a token of the environment. `CLAUDE_SKILL_DIR` stands for the directory of a skill.

A `cd` into a directory of a Plugin, a working directory inside it, and a relative path from there make the Plugin Whole. What a `cd` does is never worked out. A directory and a glob before a file name make it Whole too. A shell can leave the directory that the text names. A brace expansion turns `references/{.,.}./shared.md` into a path with a `..`.

## Programs by Name

A shell can run some files of a Plugin by their bare names (see the Plugin Scope). A call names such a program when its normalized text holds the name without its extension anywhere. The mention is attributed like one of its path. A prompt and an output run nothing. They name no program this way. When a loaded Plugin is opaque, no name is matched.

## Attribution

For each file that a text names:

- An inert file observes its on-demand Excerpts: the whole file, or the body of a file that a name invokes. An inert file of the Surface observes nothing.
- A file that is not inert and that `dangerouslyDeclaredReads` declares observes the on-demand Excerpts of every file in its closure. The Session records a Disclosure: the Plugin, the declared files that the mention names, and the call or the line of output as its cause. When a loaded Plugin is opaque, the Chain Key holds the full digest of every loaded Plugin. A declaration then narrows nothing. The declared file is `file` like any other.
- Any other file that is not inert makes every loaded Plugin Whole (`file`). It can be a script or data that a script reads. Ascendo never analyses scripts. A mention that names declared and undeclared files together is `file`.

The Disclosures of a Session are unique by Plugin, files, and cause. A Plugin that the Session observed Whole keeps no other Observation and no Disclosure. Its full digest covers every file. Its reuse trusts no declaration.

## Named Files

A call **names** a file when one of its values spells the path of the file after a Root. Such a file is a Trigger if it is on demand and no name invokes it. The longest path that the text spells counts. `labels.md*` thus names `labels.md` and not the other files that the glob reads.

- Only the input of a tool request, of an operation, or of a hidden call names a file. A listing or a search prints paths that nobody opened. A prompt comes from the Case.
- A directory, a glob before a file name, and a program by its bare name name no file.
- The files that `dangerouslyDeclaredReads` lists for a program are possible reads. Only the program itself is named.
- A `..` after the file changes nothing about its name. It still makes every loaded Plugin Whole.
- A named file proves no successful read. A Session that is opaque or that observed the Plugin Whole keeps the files that its calls named.

## Disclosed Limits

A call can reach a Plugin without any Root in its text or its output. String matching cannot see these reads:

- A recursive read from an ancestor directory that prints no path, such as `grep -rh label ../../..` or `find ../../.. -name '*.md' -exec cat {} +`. No Plugin is below `HOME`. `~` therefore reaches none.
- A `cd` into an ancestor of a Root followed by a relative path below it.
- A path in the 8.3 short form of Windows, such as `_PLUGI~1` for `+plugins`.
- A program that runs without its name in a call, such as one that a build script of the workspace starts.
- An encoded or assembled command, such as `-EncodedCommand`, `$(echo /run/+plu)gins/...`, `xargs -I NAME cat .../NAME/SKILL.md`, or `ls $(dirname <guessed path>)`.

Running a Markdown file of a Plugin as a script, as in `bash notes.md`, is out of scope by design. No fix is planned. Every Markdown file is text.

The built-in plugins of Claude Code (`cc-plugin-*@builtin`) load in every Session despite `disableBundledSkills`. Only a hard-coded list of `<name>@builtin` keys in `enabledPlugins` turns them off. Ascendo therefore leaves them on. Their names belong to Claude Code and observe nothing.
