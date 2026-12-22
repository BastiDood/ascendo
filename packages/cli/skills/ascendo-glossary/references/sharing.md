# Sharing the Cache

A Run costs money. A team that shares its stored Runs pays for each one only once. A teammate also sees why a Run failed without repeating it.

## How Sharing Works

1. `asc sync --share <level>` writes `.ascendo/.gitignore`. The level decides which files Git ignores.
2. The author commits `.ascendo/` with the change that they evaluated.
3. A teammate pulls and runs `asc run`. Ascendo reuses each stored Run whose inputs are unchanged. It pays only for the rest.

Put the command into the `prepare` script of `package.json`. Every install then writes the same level on every machine. A plain `asc sync` resets the level to `transcripts`.

## What Each Level Adds

Each level also commits the files of the levels above it.

| `--share`               | Committed Files                                                       | What a Teammate Gains                                          |
| ----------------------- | --------------------------------------------------------------------- | -------------------------------------------------------------- |
| `pins`                  | The Pins                                                              | Compare their own Runs with the accepted report                |
| `results`               | Scores, Votes, Triggers, models, cost, and digests of files           | Reuse Runs instead of paying for them                          |
| `transcripts` (default) | Everything that an agent, a Tool, or a Grader wrote and the databases | Read why a Run failed and grade it without a new agent Session |

The difference between `results` and `transcripts` shows when someone edits a Grader. The edited Grader has to read what the agent did. With `transcripts`, it reads the stored Run. With `results`, that text is missing and Ascendo has to run the agent again.

## Choose a Level

A higher level saves the team more money but publishes more of each Run. Publishing is permanent. Once a commit holds a transcript, everyone who can read the repository can read it. Deleting the file later does not remove it from the history. The level therefore depends on who can read the repository and on what a transcript of this Suite can quote.

Start from `transcripts` and go down only for a reason:

- **Stay at `transcripts`** when only the team can read the repository and the Suite uses made-up data. A transcript then quotes nothing that the team could not already read in the Suite. In return, teammates can read failures and regrade Runs after an edit to a Grader.
- **Go down to `results`** when strangers can read the repository or when the Suite uses real data. A transcript could then expose customer data or internal details. This level leaves out all text that an agent, a Tool, or a Grader wrote. Teammates still reuse the Runs because reuse needs only scores and digests. They lose the explanation behind each score and pay for new Runs after an edit to a Grader.
- **Go down to `pins`** when even the facts about a Run are confidential. `results` still shows the names of Plugins, Cases, and Graders next to the models and the cost. With `pins`, teammates can only compare against the accepted report and pay for all of their own Runs. A Pin also holds names and settings. Check it before you share it.

Follow `Skill(ascendo-privacy-check)` before the first commit at `transcripts`. Ascendo already replaces the home directory, the project directory, the user name, the host name, and the API key or token of the Agent Runtime. It cannot recognize any other private data. It also never changes a database or a file that the agent wrote.

## Keep the Repository Small

Git keeps every Run that a commit ever held. Deleting a Run later shrinks the checkout but not the history. Most Runs of an editing session are obsolete by its end. Commit only the last ones:

1. Leave `.ascendo/+cache/` out of commits while you edit.
2. Run `asc run full` when the change is ready. It produces the Runs that the team will reuse.
3. Run `asc clean superseded` with authorization. It deletes the Runs of earlier edits before they reach the history.
4. Commit `.ascendo/` once with the change.
5. Prefer a squash merge. It drops the versions of the cache between the first and the last commit.

## What Stays on Each Machine

These files are useless or incomplete elsewhere:

- **Resume Data of a Recording.** Anthropic and OpenAI drop the reasoning of a recorded history for another account. A teammate would continue from less than the author did. That would skew the comparison of the Conditions. The shared Runs of the Case stay reusable. If the Case needs one new Run, Ascendo records the Turn again and reruns every Attempt of the Case in that Condition.
- **Transcripts of agents that created Git files.** Git would obey a `.gitignore` or a `.git` directory in the Evidence and commit only a part of it. The results are shared.
- **Reports, HTML pages, and raw logs.** They name local paths and settings. Promote a report to a Pin to share it.

## Explain a Teammate's Rerun

Check these causes before you suspect a defect:

- `unscored` in `cases[].reuse` means that a Grader needs a transcript that this machine lacks. The Grader was edited or sets `cache: false`.
- A continuing Case reruns when it needs one new Run. Its Resume Data exists only on the machine that recorded the Turn.

Two teammates can add Runs to the same Case without a conflict. Each Run has its own directory. Git reports a conflict only when both scored the same Run. Take either side of the whole file. Never merge its contents by hand.
