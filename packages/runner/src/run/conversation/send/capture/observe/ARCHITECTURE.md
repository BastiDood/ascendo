# Observation

An Observation bounds the Plugin content that could have reached a Session. A Trigger answers a narrower question about what the Session named. Confusing the two would count directory listings as deliberate use or let a file edit escape invalidation.

## Sources of Uncertainty

- A prompt can attach files. Requests, operations, hidden calls, and their arguments can supply paths. Even a key can be a path. A wrapper can be skipped only when its recorded operations account for every read.
- Tool outputs, subagent reports, and background notifications can expose paths. Ordinary instructions can list skills without using them. The Surface already accounts for those instructions.
- An unknown output block, truncation, a missing thread boundary, or an unrecorded operation can hide a path. The Session then observes every loaded Plugin Whole (`opaque`).
- An unresolved invocation can reach any loaded Plugin (`unmapped`). A known invocation includes the transitive preloads of its Excerpt. Unseen execution from any of them can read every Plugin (`executes`).
- A reported hook event accounts for every hook of that event. Code without event evidence must be covered even in Sessions with no corresponding record.

## Matching

A marker identifies the Plugin Copy or a Root supplied by a Harness. Matching the suffix below the machine-specific prefix catches absolute, home-relative, and relative spellings. Exact absolute paths alone would miss these as well as case variants and escaped Windows separators.

Compare both the original and percent-decoded text after Unicode NFC normalization, lowercasing, and collapsing runs of either separator to `/`. Restore redacted names for matching. A Plugin placeholder stands for its path under `+plugins/`. A call can combine a working directory in one argument with a path in another. Output lines stand alone. Environment tokens matter only in commands.

| Evidence                                                      | Conservative Interpretation                                                                           |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Parent traversal after a marker or across arguments           | Every loaded Plugin can be reached. An ellipsis does not climb.                                       |
| Complete file path                                            | Include the file and every listed path extending it. A trailing wildcard can select both.             |
| Directory, glob, variable, quoted fragment, or truncated path | Every reachable Plugin is Whole (`unexplained`). A prefix can reach several Plugins.                  |
| Unambiguous path to another Plugin                            | Exclude the first unless its source also contains the second.                                         |
| Plain path to a nonexistent file                              | A guess reaches nothing. This exception requires proof that the spelling cannot select a listed file. |

A plain path uses ASCII letters, digits, `_`, `-`, `.`, and `/`. Extension substitution, an escaped character, a Windows short name, linked `node_modules`, or an environment token can defeat that proof. A shell can also expand braces into a traversal. Inferring a working directory from a previous `cd` would require interpreting each shell and script language. Resolved paths supplied by a Harness could safely narrow these cases.

## Attribution

A Markdown mention observes its on-demand Excerpts. A shell command can invoke a program by its bare name without an extension. Count even an incidental match in a call. A prompt or printed line cannot execute a bare name.

A non-Markdown file can execute or supply input to a program. Without a trusted declaration it makes every loaded Plugin Whole (`file`). A mixture of declared and undeclared files has the same effect. A declared program adds the closure of its reads and a Disclosure. Opaque startup already covers all files. It permits no narrowing.

Record the triggering call or output line for `file`, `unexplained`, and script Disclosures. A Whole Plugin needs no further Excerpts or Disclosures. Its reuse no longer trusts a declaration. Preserve named files even then.

## Named Files

Only a call input spelling a path below the Plugin Copy or a Root can fire a file Trigger. A printed listing, a prompt, a bare program name, and declared reads do not qualify. The longest complete filename wins. `labels.md*` can name `labels.md` without naming other matches. A later traversal cannot undo the mention. A name establishes no successful read.

## Disclosed Limits

No string match can see a read that leaves no recognizable marker. Examples include recursive reads from an ancestor, a changed working directory above the Root, Windows short paths, indirect execution by a build, and encoded or dynamically assembled commands. Executing Markdown as a script is outside the design.

Matching snippets of Plugin content in output would miss transformations and require arbitrary thresholds for common text. Filesystem access times can be disabled or stale. Operating-system tracing can require elevated privileges. Portable unprivileged tracing could close some gaps. Line ranges would still be unsafe dependencies since an earlier insertion changes what a fixed range returns.
