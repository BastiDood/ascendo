# Observation

A Session observes an on-demand Excerpt when its context can hold the Excerpt. It observes a Plugin Whole when Ascendo cannot tell which parts of the Plugin it reached. Ascendo never parses a command, a script, or a path. It matches the text of each tool call against strings that it computed itself. It assumes the whole Plugin wherever that match explains nothing. Over-invalidation is acceptable. A stale reuse is a bug. The one exception is a script that `dangerouslyDeclaredReads` declares. Its mention observes what the declaration says that it reads. The Session then records a Disclosure.

## Reads of a Session

The Harness reports what a Session read:

- the Excerpts that the Harness loaded without a path by their IDs, `<plugin>:<part>:<path>`, such as the body of an invoked skill, an agent, or an expanded command
- the Plugins whose loaded content the adapter could not map to an Excerpt
- the calls: the input of each tool call of every thread, subagents included, as text. A call holds the tool name and its full input with the working directory where the Harness records one. A Harness that attaches the files that a typed prompt names also reports each typed prompt as a call.
- the outputs: the output of each tool call that can name the paths that it touched, such as `rg -l`, `Get-ChildItem -Recurse`, the search tools of Claude Code, and the report of a subagent
- whether the Session is opaque: the adapter could not account for every tool call of the Session

The Harness also resolves the name of each invoked skill or agent to its Excerpt.

## Steps

Observation takes the loaded Plugins with their Plugin Scopes and the reads of a Session. It is pure. It returns the Plugins that the Session observed Whole, the observed Excerpts, a Pessimization for each Plugin that became Whole, and a Disclosure for each mention of declared scripts:

1. An opaque Session observes every loaded Plugin Whole (`opaque`).
2. Each Plugin that the adapter could not map is Whole (`unmapped`). The loaded Excerpts are closed over the Excerpts that they include. An agent thus observes the skills that it preloads. When one of them runs code, every loaded Plugin is Whole (`executes`). A process can read the files of every Plugin.
3. Each call is matched against the Roots of every Plugin (see [Matching](#matching)).
4. Each line of each output is matched the same way against the Roots with a path only. A token of the environment appears only in a command. A printed path ends at its line. A `..` on one line therefore cannot continue a marker on an earlier one. A call stays one text. A `..` after a `cd` into a Root climbs from that Root.

A Pessimization of the reason `unexplained` or `file` holds the call or the line of an output that caused it. It also records which of the two caused it. No call and no line causes the other reasons.

An Excerpt or a Plugin in the reads that the Session did not load is a bug of the adapter. Observation then throws.

The Runner stores the Observation, the Pessimizations, and the Disclosures of each Attempt and each Recording with the digests of that time.

## Roots

Each Plugin has these Roots:

- the Root of its Plugin Copy: the marker `+plugins/` with the path of its entry, such as `tracker/`
- the Roots of its Plugin Scope

A marker is the text that every Plugin of the place shares, such as `plugins/cache/ascendo/` or `${CLAUDE_PLUGIN_ROOT}`. A Root matches every spelling that ends with it: an absolute path, `~/...`, `$HOME/...`, and a relative path such as `../../../+plugins/tracker/`.

## Normalization

Each call, each marker, each path, and each file path pass through one normalization: Unicode NFC, lowercase, and one `/` for every run of `/` and `\`. The normalization is a loop over the characters without a regular expression. A JSON-escaped Windows path then reads like a POSIX path. A second copy of each call has every `%XX` escape decoded. A `file:` URL with `%2B` for `+` then matches. Both copies are scanned.

## Matching

For each occurrence of a marker:

- When a `..` follows the start of the marker anywhere in the call or the line, every loaded Plugin is Whole. A `..` after a Root can climb into the Root of any Plugin, as in `cat .../+plugins/tracker/../other/skills/ping/SKILL.md`. A `..` before the marker only climbs to the directory that holds the Root.
- When the path of a Plugin follows the marker only without its trailing separator, each Plugin whose path starts with that text is Whole (`unexplained`). The text after it can only extend the name of the directory, such as `tracker*` or `tracker-v2`. A search tool at the Root of a Plugin, such as `Glob` of Claude Code, names its Root this way.
- When no path of a Plugin follows the marker, even without its separator, every loaded Plugin is Whole. That covers a Root that a quote splits, such as `+plugins/"tracker"/...`, and the root of the marketplace.
- Otherwise, each Plugin whose path follows the marker is a candidate. A token has an empty path. Every Plugin is then a candidate. From the end of the Root, the walk follows a trie of the normalized paths of the listed files of the candidate along the text. It collects the first file that it reaches and every file whose path extends that file. That covers a glob or a brace expansion after a full file name, such as `.../notes.md*`.

## Attribution

For each candidate:

- An inert file observes its on-demand Excerpts: the whole file, or the body of a file that a name invokes. An inert file of the Surface observes nothing.
- A file that is not inert and that `dangerouslyDeclaredReads` declares observes the on-demand Excerpts of every file in its closure. The Session records a Disclosure: the Plugin, the declared files that the mention names, and the call or the line of output as its cause. When a loaded Plugin runs code in every Session, the Chain Key holds the full digest of every loaded Plugin. A declaration then narrows nothing. The declared file is `file` like any other.
- Any other file that is not inert makes every loaded Plugin Whole (`file`). It can be a script or data that a script reads. Ascendo never analyses scripts. A mention that names declared and undeclared files together is `file`.
- When nothing is collected, the candidate is Whole (`unexplained`). The text then names its Root, a directory, a glob before a file name, or a variable.

The Disclosures of a Session are unique by Plugin, files, and cause. A Plugin that the Session observed Whole keeps no Excerpt and no Disclosure. Its full digest covers every Excerpt. Its reuse trusts no declaration. Ascendo cannot check a declaration. A declared script that reads a file outside its closure makes a reuse stale. The reporters therefore warn with each Disclosure.

A `cd` into a Plugin, a working directory inside it, and a relative path from there therefore make the Plugin Whole. What a `cd` does is never worked out.

## Disclosed Limits

A call can reach a Plugin without any Root in its text or its output. String matching cannot see these reads:

- A recursive read from an ancestor directory that prints no path, such as `grep -rh label ../../..` or `find ../../.. -name '*.md' -exec cat {} +`. No Plugin is below `HOME`. `~` therefore reaches none.
- A `cd` into an ancestor of a Root followed by a relative path below it.
- A path in the 8.3 short form of Windows, such as `_PLUGI~1` for `+plugins`.
- An encoded or assembled command, such as `-EncodedCommand` or `$(echo /run/+plu)gins/...`.

Running a Markdown file of a Plugin as a script, as in `bash notes.md`, is out of scope by design. No fix is planned. Every Markdown file is text.

The built-in plugins of Claude Code (`cc-plugin-*@builtin`) load in every Session despite `disableBundledSkills`. Only a hard-coded list of `<name>@builtin` keys in `enabledPlugins` turns them off. Ascendo therefore leaves them on. Their names belong to Claude Code and observe nothing.
