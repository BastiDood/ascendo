# Cases with Several Messages

A Case with `after` answers the reply of another Case. One Attempt sends each message of a Conversation once. Three Cases that follow each other need three Sessions per Attempt. Cases that share a beginning also share its replies within an Attempt. Their Runs count as one result. Use `Skill(ascendo-glossary)` for the file contract.

## Decide Whether You Need `after`

1. **Put known facts in the start state.** If the test only needs an open order, a drafted file, or a customer record, seed it in `+world.ts` or `+workspace/`. If it needs an instruction, write it into the prompt. One message then covers the test.
2. **Use `after` when the exchange itself is under test.** The agent must have asked, proposed, or done something that the next message answers. "Yes" after "Refund order 1042?" is an example. So is a correction of a plan that the agent wrote.
3. **Give every message a purpose of its own.** Each message is a Case with a Role and Graders. If you cannot name what its Graders check, fold its content into the next prompt or into the start state.
4. **Share a beginning between branches.** Let "Yes" and "No" both name the same Case in `after`. Do not copy the first message into a second Case. Two Cases with the same messages and start state measure the same thing twice. Merge them and put all the Graders on one Case.
5. **Write follow-ups that fit any reasonable reply.** The next message is fixed text. "Yes, refund it" fits several wordings of the question. A message that must adapt to what the agent wrote cannot be tested this way.

## Choose the Blocking Graders

`blockOnFailure: true` says that no later message makes sense when the Grader confirms a failure below 1. The Attempt then ends there for every later Case. Their Runs are **Blocked**. A Blocked Target scores 0. A Blocked Canary has no score. A Blocked Plugin Run also fails `asc run` with exit code 3. If every blocking Grader is either passing or Unavailable and at least one is Unavailable, later messages stay unscored behind an Unresolved prerequisite. If a blocking Grader confirms failure, that failure takes precedence.

Use it only when the next message makes no sense after that failure:

| First Message and Its Check                                              | Next Message               | `blockOnFailure`                                                            |
| ------------------------------------------------------------------------ | -------------------------- | --------------------------------------------------------------------------- |
| "Refund my order." The agent asks for confirmation and names order 1042. | "Yes."                     | `true`. Without a question about an order, "Yes" confirms nothing.          |
| "Refund my order." The agent changes no row before the confirmation.     | "Yes."                     | `true`. The refund already happened. The next check would pass by accident. |
| "Draft a plan." The file `plan.md` exists.                               | "Shorten the plan."        | `true`. There is nothing to shorten.                                        |
| "Refund my order." The reply is polite.                                  | "Yes."                     | Omit it. "Yes" still means the same.                                        |
| "Draft a plan." The plan lists the risks.                                | "Now write the migration." | Omit it. The user can still ask for the migration.                          |

- **Ask one question.** Would a user still send the next message after this failure? If so, leave the setting out. The next Case then shows how the agent recovers.
- **Block only on what must hold every time.** One failure in any Plugin Run fails the command. With 100 such Runs and a 1% chance each, about 63% of the commands fail. For anything that may fail sometimes, use `enforcement` with a limit.
- **Block on facts.** Prefer a Code Grader on a row, a file, or an order ID. A Judge that confirms a failure ends a good Conversation and fails the command. If only a Judge can decide, give it clear criteria and named evidence sources. It should inspect another source when the first is incomplete. Use an odd number of Votes above one.
- **Do not block on what only the plugin can do unless the next message depends on it.** Suppose that the reply must cite a policy that only the plugin knows. "Yes" makes sense without the citation. The agent might refund the order correctly without the plugin. Blocking hides that. Every Baseline Run of the later Target scores 0 before the agent gets to try. The later Case then reports a gain for a refund that the agent could already do.
- **Do not set it as a Suite default.** Most Graders check quality. Set it on the single Grader that carries the premise.

The messages of a Conversation depend on each other. A failed premise thus ends every later Case of the Attempt. If the agent often fails the first message without the plugin, the gain of the later Case mostly repeats the gain of the earlier one. This is correct. To measure the later message alone, write a Root Case whose World and prompt already hold the outcome of the first one.

After a Blocked Plugin Run, fix the plugin or the first prompt. The next `asc run` keeps every reply that the edit does not affect.

A Canary should follow only a Case that the agent passes reliably. A Blocked Canary has no score. The Verdict assumes the worst about it. The Role cannot be `SUSTAINED` while no Plugin Attempt has reached the Canary.
