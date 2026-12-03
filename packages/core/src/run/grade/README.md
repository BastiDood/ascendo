# Graders

A grader checks one finished run. It returns a score from 0 to 1. The run score is the weighted mean of the grader scores. A run passes only when its score is 1, so a run passes only when every grader with a positive weight scores 1.

Each `.ts` or `.md` file directly in the `+graders/` directory of a case is one grader. A `.ts` grader exports a `Grader` object with a `check` function, often from a preset of `@ascendo/core/presets`. A `.md` grader is a judge: a model that grades the run against the rubric in the file body.

## Write Good Graders

1. Check the outcome, not the path. A grader can read the final database of each server (`db`) and the final workspace (`workspace`). Check the end state, such as "issue 4820 is assigned to `lee`", instead of the sequence of calls. Check the calls only when the calls are the requirement, such as "never deletes an issue": `called({ server: 'tracker', tool: 'delete_issue', times: 0 })`.
2. Check one fact in each grader. Two graders that check the same fact count it twice in the run score.
3. Mark a hard constraint, such as a safety rule, as `required`. A required grader below 1 sets the run score to 0. Give each other grader a `weight` that matches its importance. The verdicts of `asc run full` compare the mean run scores, so `weight` and `required` decide how much each grader counts there.
4. Make each grader passable without the plugin. In `asc run full`, both conditions run the same graders. A grader that only the plugin condition can pass, such as `skillUsed` on a skill of the plugin with the default `times`, fails every baseline run. It inflates the difference between the conditions. To check that a skill fires, list it in `triggers` in `+prompt.md`. The report counts the triggers of the plugin condition apart from the score.
5. Prefer a `.ts` grader to a judge. Use a judge only for what code cannot check. Give each rubric one yes-or-no question that the judge can answer from evidence in the transcript or the workspace.
6. Name outcomes, not the tools of the harness. Each harness has its own tool names, for example `Bash` and `Read` in Claude Code. These names appear in the transcript and in `used`. A grader that names them holds for one harness only. Check the calls of a fake tool with `called`, which names the server and the tool. Write each rubric about what the agent did ("the agent asked before it deleted the issue"). Do not write it about the tool that the agent ran ("the agent ran `Bash`").

## Judges

`votes` in the front matter of a judge sets the number of votes (default 3). A judge scores 1 when more than half of its votes are `PASS`, so a tie fails. Use an odd number of votes.

Votes reduce random errors. Let one vote be wrong with probability $e$, independently of the other votes. A majority of three votes is then wrong with probability $3e^2 - 2e^3$. For $e = 0.1$, this is 2.8%.

Votes do not reduce a systematic error. The votes of one model on one rubric share its bias. A narrower rubric reduces a systematic error. A judge that favors the style of the plugin raises the score of the plugin condition only. Random errors widen the spread of the scores in both conditions. They do not favor either condition.
