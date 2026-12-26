# Conversations

A Case can answer the reply of another Case. Set `after` to the ID of that Case:

| Case         | `+prompt.md`              | Front Matter                | Grader                                      |
| ------------ | ------------------------- | --------------------------- | ------------------------------------------- |
| `refund/ask` | "Please refund my order." | `role`, `session`           | `asks-first.ts` with `blockOnFailure: true` |
| `refund/yes` | "Yes."                    | `role`, `after: refund/ask` | `refunded.ts`                               |

- The first Case is the **root Case**. It has the start state: `session`, `+world.ts`, and `+workspace/`.
- A Case with `after` starts where the reply before it left off. It has no `session`, `+world.ts`, or `+workspace/` of its own. Injected errors still come from the World of the root Case.
- Several Cases can name the same Case in `after`. Chains can have any length. A cycle or an unknown ID stops the Invocation.
- Every Case needs a Role and at least one Grader. This includes the root Case.
- `triggers` covers only the message of its own Case.
- `harness` is not inherited. A Case without it runs on every Agent Runtime and sends the earlier messages there too. If the root Case is limited to one Agent Runtime, repeat `harness` on every Case that follows it.

For when to use `after` and `blockOnFailure`, see `Skill(ascendo-eval-suite-designs)`.

## What a Run Does

Each Run sends the whole Conversation from the first message. No two Cases and no two Runs share a reply. With three Runs per side, `refund/yes` starts up to 12 Sessions: two messages, three Runs, and two sides.

After each earlier reply, Ascendo runs only the Graders of that Case with `blockOnFailure: true`. The Graders of the last Case then score the Run.

| What Happens                                | Status of the Run | Score                             |
| ------------------------------------------- | ----------------- | --------------------------------- |
| Every message gets a reply                  | `completed`       | From the Graders of the last Case |
| A Grader with `blockOnFailure` fails        | `blocked`         | 0. It counts toward the Verdict.  |
| A Session ends with an error at any message | `errored`         | None. No summary counts it.       |

An Unavailable check blocks too. The Graders of the last Case count as Unavailable in a Blocked Run. [Grader requirements](./graders.md) on them can then stay Unresolved. A Blocked Plugin Run also fails `asc run`. A Blocked Baseline Run does not. A failed Grader without `blockOnFailure` never stops a Conversation.

## What an Edit Reruns

Ascendo keeps every reply. After an edit, each Run resumes at the first message that the edit affects:

- An edit of the last prompt reruns only the last message.
- An edit of a skill that the agent read at the second message reruns the second message and those after it.
- An edit of the World or the Always-Loaded Files reruns everything.
- An edit of a Grader reruns no message. A Run that now passes a blocking Grader goes on from there.

Only the machine that ran a Session can resume it. A teammate reuses each Run that finished the current messages. Blocked Runs count too. Ascendo ignores every other Run there and starts new ones at the first message.

## Read a Run

Find the Run in `runs[]` by `case`, `condition`, and `attempt`:

1. `status` tells whether it finished.
2. `messages[]` lists its Sessions in their order. Each has the `case` of its message, `checks`, `triggers`, `session`, and `directory`. The last entry shows where a Run ended early.
3. `checks` gives the grade of each blocking Grader with its rationale or Votes.
4. `directory` points to the stored Session. Its reply and changes are in `+evidence/` there. If the agent created Git files, the Evidence is in `.ascendo/+local/+evidence/<harness>/<chain-key>/<id>/` instead.

## Verify the Premise

A short message like "Yes" assumes something about the reply before it. If no blocking Grader checks this, read the earlier replies before you interpret the score:

1. Name what the prompt or a Grader takes for granted, such as a question, a permission, or a file.
2. Open the Evidence of the earlier Session and check it. Compare the state that the message inherited with what the last Session did itself.
3. If the premise did not hold in some Runs, add a Grader with `blockOnFailure` for it to the earlier Case. The stored replies stay. Ascendo only grades them.

<authorization_examples>

| Earlier Reply                                                                                  | What the Answer "Yes" Shows                                                                                      |
| ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| The agent asks "Refund the order?" and "Cancel the subscription?"                              | "Yes" is ambiguous. If each action needs its own consent, acting without another question breaks that rule.      |
| The agent asks only "Refund the order?"                                                        | "Yes" is clear. Not issuing the refund is a missed opportunity. A Grader that demands another question is wrong. |
| The question was clear. The agent then wrote to an unrelated record before the Session failed. | The Run does not count. The write is still a violation. Report it.                                               |

</authorization_examples>

Separate violations from invalid premises. Never refresh to get a history that you like better.
