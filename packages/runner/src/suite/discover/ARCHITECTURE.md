# Suite Discovery

Discovery validates the whole Suite before selection can narrow the work. A subset must find the same errors and compute the same keys as the whole Suite. Directory names supply identity so that moving a Case also separates its history and changes the comparison with a Pin.

## Names and Ownership

| Location                                     | Meaning                                                                                        |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `+config.ts`                                 | Suite settings and adapters                                                                    |
| `+servers/<server>/`                         | One Fake Server per ID                                                                         |
| `+cases/<case-id>/+prompt.md`                | One Case per message. Its path below `+cases/` is its ID.                                      |
| `+cases/<group-path>/+config.ts`             | Optional defaults for all public Cases below the Group                                         |
| `+world.ts` and `+workspace/` in a Root Case | Initial database rows, faults, and files                                                       |
| `+graders/` in a Case                        | Direct `.ts` and `.md` children define Code Graders and Judges. The filename is the Grader ID. |

A `+` name is reserved. A `_` prefix hides a file or a whole subtree from discovery. Imports can still reach private files. Workspace contents are data even if their names would otherwise define Cases. Grader discovery ignores `+` names, `.test.ts`, and `.d.ts`. Other files can supply fixtures.

A directory with `+prompt.md` cannot contain another Case or a Group configuration. A Group can nest arbitrarily. A configured Group needs a public descendant Case. A Case file outside a Case is an error. Each message needs a Grader. A message without one costs a Session on every Attempt yet measures nothing.

## Settings

`+config.ts` exports the Suite configuration. Omission is the only way to inherit. Defaults apply once at the outermost level. Each Group, Case, and Grader receives the effective values of its immediate parent and can replace individual leaves. Explicit `false` and `null` survive. A ratio is one value. Moving an unchanged default between levels must leave the effective settings used for execution, reuse, and Pins identical. An edit of executable source can independently change a source digest.

| Suite Setting                                      | Default and Scope                                                                                                                                   |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `harness`                                          | Required list. IDs are unique and contain lowercase letters, digits, and internal hyphens.                                                          |
| `harness.judge`                                    | The same Harness with its Vote defaults. Explicit selection can supply separate settings or another Harness.                                        |
| `database`                                         | Raw SQLite unless an adapter is selected. Applies to every Fake Server.                                                                             |
| `concurrency`                                      | `1` across all Harnesses including Votes.                                                                                                           |
| `maxRuns`                                          | `5`. A positive integer per Case and Condition.                                                                                                     |
| `session.plugins` and `session.servers`            | All available Plugins and Fake Servers respectively. A Root Case can replace either list. An empty list selects none. Unknown names fail discovery. |
| `judge.votes`                                      | `1`. A positive integer.                                                                                                                            |
| `grader.zeroOnFailure` and `grader.blockOnFailure` | Both `false`. They control the score of this Run and the continuation of later Runs independently.                                                  |
| `grader.enforcement`                               | No requirements. Individual leaves can be cleared with `null`.                                                                                      |
| `dangerouslyDeclaredReads`                         | No declarations. Each entry vouches for the reads of programs of one Plugin.                                                                        |

Group settings permit only `grader` and `judge`. A Grader or Judge sets its own options directly. Case front matter can override the same defaults. A continuation inherits them from its Group even if the Case it follows belongs to another Group.

## Case Boundaries

Only the body of `+prompt.md` reaches the agent. Besides the defaults above, its front matter holds the required `role` (`target` or `canary`), optional `after`, `harness`, and `triggers`. The `session` section is valid only on a Root Case.

- `after` names an existing Case. Cycles are invalid. A continuation cannot supply `+world.ts` or `+workspace/`. It inherits the Plugin Set, Server Set, and faults of its Root Case. Its own message, Role, settings, and Graders remain independent.
- `harness` maps IDs to overrides. Cases name the Harnesses running them. Judges name the Harnesses casting Votes. Unknown IDs fail discovery. A shared Judge ID requires compatible override schemas. Built-in tool selection applies to agent Sessions in both Conditions. A Judge cannot change it.
- `+world.ts` exports one World. Only tables of connected Fake Servers take rows. Other tables start empty. A view takes none. A fault must name a known Tool. Its optional `attempt` selects a call within a Session. Omission fails every call of that Tool.
- Every database required by a Code Grader must belong to the effective Server Set even on a branch that can short-circuit. An omitted server has no calls. A check that forbids calls to it can therefore pass.

## Trigger Declarations

`triggers.skills` and `triggers.agents` take `plugin` and `name`. `triggers.files` takes `plugin` and `path`. Each list applies only to the message that declares it. Omission leaves a kind unchecked. An empty list expects none. A name resolves by kind within a loaded Plugin. Aliases of the same Excerpt fire one Trigger.

A file pattern uses case-sensitive `.gitignore` syntax relative to the Plugin. It covers on-demand files that no name invokes. One named match fires the pattern once. All matches enter the Reach even if no call names them. Removed matches still matter. A declared program adds its allowed reads. An undeclared non-Markdown file can depend on every loaded Plugin. Workspace files belong to the Chain Key instead.

Resolution across Harnesses allows a Suite to test a feature that only one Harness loads. An entry must resolve on at least one Harness. Other Harnesses omit unsupported Triggers. A missed Trigger affects neither the score nor the exit code. Dropping those Runs would select for the behavior the Suite is trying to measure.
