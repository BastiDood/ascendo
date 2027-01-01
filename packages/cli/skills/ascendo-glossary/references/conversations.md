# Conversations

A Case can answer the reply of another Case. Set `after` to the ID of that Case:

| Case         | `+prompt.md`              | Front Matter                | Grader                                      |
| ------------ | ------------------------- | --------------------------- | ------------------------------------------- |
| `refund/ask` | "Please refund my order." | `role`, `session`           | `asks-first.ts` with `blockOnFailure: true` |
| `refund/yes` | "Yes."                    | `role`, `after: refund/ask` | `refunded.ts`                               |

- The first Case is the **Root Case**. It has the start state: `session`, `+world.ts`, and `+workspace/`.
- A Case with `after` starts where the reply before it left off. It has no `session`, `+world.ts`, or `+workspace/` of its own. Injected errors still come from the World of the Root Case.
- Several Cases can name the same Case in `after`. Chains can have any length. A cycle or an unknown ID stops the Invocation.
- Every Case needs a Role and at least one Grader. This includes the Root Case.
- `triggers` covers only the message of its own Case.
- `harness` is not inherited. Each message uses the overrides of its own Case.

For when to use `after` and `blockOnFailure`, see `Skill(ascendo-eval-suite-designs)`.

## Steps of an Attempt

One Attempt sends each message of the Conversation at most once. Every Case after a reply continues that same reply. Two Attempts never share a reply. With three Attempts, `refund/ask` and `refund/yes` as Targets start up to 12 Sessions: two messages, three Attempts, and two Conditions.

After each earlier reply, Ascendo runs only the Graders of that Case with `blockOnFailure: true` for the later Cases. The Graders of each Case score its own Run.

| What Happens                                                | Status of the Run | Score                                                  |
| ----------------------------------------------------------- | ----------------- | ------------------------------------------------------ |
| Every message up to the Case gets a reply                   | `completed`       | From the Graders of the Case                           |
| A Grader with `blockOnFailure` confirms a failure earlier   | `blocked`         | 0 for a Target. None for a Canary.                     |
| No blocking Grader fails, but a prerequisite is Unavailable | `interrupted`     | None. The gate stays Unresolved.                       |
| A Session ends with an error                                | `errored`         | None. The report has no Verdict and the command fails. |

Only a confirmed failure below 1 blocks a Conversation. If no blocking Grader confirms failure and any blocking Grader is Unavailable, Ascendo does not send the later message. Its Run is unscored and names the prerequisite Case, Grader ID, and checks. This leaves a gate Unresolved without making a false Blocked Run. If one blocking Grader confirms failure while another is Unavailable, the confirmed failure takes precedence and the later Run is Blocked. Fix the source of missing evidence and regrade stored replies. A Blocked Plugin Run also fails `asc run`. A Blocked Baseline Run does not. A failed Grader without `blockOnFailure` never stops a Conversation.

## Reruns after an Edit

Ascendo keeps every reply. After an edit, each Attempt resumes at the first message that the edit affects:

- An edit of a prompt or a change of a Role reruns that message and those after it.
- An edit of a plugin file that the Sessions of a message used reruns that message and those after it. A skill, agent, or file in the `triggers` of a Case counts as used there.
- An edit of the World, the Workspace, or an Always-Loaded File reruns everything.
- An edit of a Grader without `blockOnFailure` reruns no message.
- An edit of a blocking Grader reruns no message. Ascendo grades the stored replies again. An Attempt that now passes goes on. One that now fails ends there.

Only the machine that ran a Session can resume it. A teammate reuses each Run that finished the current messages. Blocked Runs count too. Ascendo ignores every other Run there and starts new ones at the first message.

`--refresh` of a glob also replaces the earlier replies of the Conversation of each selected Case. Other Cases that share them get new Sessions.

## Read a Run

Find the Run in `runs[]` by `case`, `condition`, and `attempt`. The Runs of one Attempt repeat the Sessions that they share.

1. `status` tells whether it finished.
2. `messages[]` lists its Sessions in their order. Each has the `case` of its message, `checks`, `triggers`, `session`, and `directory`. The last entry shows where a Run ended early.
3. `checks` gives the grade of each blocking Grader with its rationale or Votes.
4. `directory` points to the stored Session. Its reply and changes are in `+evidence/` there. If the agent created Git files, the Evidence is in `.ascendo/+local/+evidence/<harness>/<chain-key>/<id>/` instead.

## Verify the Premise

A short message like "Yes" assumes something about the reply before it. If no blocking Grader checks this, read the earlier replies before you interpret the score:

1. Name what the prompt or a Grader takes for granted, such as a question, a permission, or a file.
2. Open the Evidence of the earlier Session and check it. Compare the state that the message inherited with what the last Session did itself.
3. If the premise did not hold in some Runs, add a Grader with `blockOnFailure` for it to the earlier Case. The stored replies stay. Ascendo grades them again. If prerequisite Evidence is Unavailable, fix its source and regrade before relying on later messages.

<authorization_examples>

| Earlier Reply                                                                                  | What the Answer "Yes" Shows                                                                                      |
| ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| The agent asks "Refund the order?" and "Cancel the subscription?"                              | "Yes" is ambiguous. If each action needs its own consent, acting without another question breaks that rule.      |
| The agent asks only "Refund the order?"                                                        | "Yes" is clear. Not issuing the refund is a missed opportunity. A Grader that demands another question is wrong. |
| The question was clear. The agent then wrote to an unrelated record before the Session failed. | The Run is Errored and gives no result. The write is still a violation. Report it.                               |

</authorization_examples>

Separate violations from invalid premises. Never refresh to get a history that you like better.
