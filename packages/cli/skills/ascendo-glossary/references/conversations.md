# Conversations

Use a Conversation when a Case needs history beyond what a World can set up (e.g., earlier agent replies or files written by the agent). Each user message in it is a **Turn**. The files live in `+conversations/<conversation>/`:

- `+world.ts` and `+workspace/`: the start state for every first Turn.
- `<turn>/+prompt.md`: one user message. Set `after: <turn>` in its front matter to follow another message. Only Turns of the same Conversation can be named there. When several Turns follow the same message, the Conversation branches into separate histories. A first Turn can set `session.plugins` and `session.servers`. Later ones inherit both from their predecessor. A Turn can use a `harness` map for overrides without selecting which Agent Runtimes run the Case. Set `triggers` to the skills and agents that this message should fire. No later Turn or Case inherits them.
- `<turn>/+graders/` is optional. Use the same `*.ts` code Graders and `*.md` Judges as a Case. Each assertion checks the selected Recording. A Code Grader needs a packaged Assertion. Use `threshold` for a Metric. Only Pass permits continuation. Judges require a strict majority. Use only `check` and optional `cache` for code. Judge front matter accepts `votes` and `harness`. Omit `weight`, `zeroOnFailure`, and `enforcement`.

To continue a Turn, set `after: <conversation>/<turn>` in the front matter of a Case. The Case starts where the Turn left off. It has no `+world.ts`, `+workspace/`, or `session` of its own. Injected errors still come from the World of the Conversation.

## Expect a Skill in an Earlier Message

Suppose the first message loads a skill and the Case only confirms a choice. Declare the skill on the first Turn:

```yaml
triggers:
  skills:
    - plugin: probe
      name: triage
```

The report counts it in `turns[].triggers` over the Plugin Recordings. A miss is a diagnostic. It never blocks a Case or changes a score. Avoid a Turn assertion for this purpose. The Baseline cannot fire the skill. It would fail the assertion and lose every Case after it.

To find the Turn that loaded a skill, read `recordings[].triggers`. It lists every Trigger that fired even when the Turn declares none. Editing `triggers` starts no new Session.

## Represent Dependent Cases

Give dependent Cases a common ancestor Turn. Follow each chain of `after` links back to its first Turn. Check that all intended branches reach the same Turn even across several levels. A common Group, World, or Conversation directory alone has no effect on the Verdict interval.

If the branches have no natural opening exchange, add a minimal setup Turn only when the task permits it. For example, ask the agent to acknowledge the request and wait for details. This creates a real Recording in each Condition. Verify that the message preserves the premise on both sides. Report any dependence you cannot represent without changing the task.

## What a Continuing Case Measures

Each Agent Runtime selects one Recording per Turn and Condition. All Runs on that side resume copies of the same history. More Runs sample responses to that history. They cannot show how often the earlier agent would create it.

Grade the intended outcome of each branch. To measure how reliably the agent performs an earlier step, give that step its own Case. Flag tasks that require the next user message to adapt to the agent's reply. A fixed Conversation cannot supply that behavior.

## Assert the Premise

Decompose each Conversation at the user messages. Assert a prerequisite where it becomes observable. Before an approval branch, check that the agent asked about the intended order and made no change. In the Case check the action against the same order ID. Use the World, Workspace, or Fake Server state for a shared identifier. Keep behavior under measurement in a Case.

Read `recordings[]` by `turn` and `condition`. Inspect `checks` for results, rationales, and Votes. A Fail, an Unavailable result, or a Grader Error blocks the Cases in `blocked`. Affected Roles have no Verdict. Preserve completed results and explain missing coverage. The report cannot become a Pin. Correct the premise or check before rerunning. Never count a Turn assertion as a Run.

## Verify the Premise

Before interpreting a continuation, identify any prompt or Grader that assumes an earlier question, commitment, permission, Tool result, or artifact. Short replies like "Yes", references like "that one", and several branches failing the same check are clues. Verify the first Recording and every replacement, including after edits or `--refresh`. Recheck a reused Recording if its identity or prior review is uncertain.

1. Follow `after` from `+prompt.md` through the Turn files. Identify the exact exchange that must establish the premise. List every dependent branch. A separately run Case with the same prompt samples another reply.
2. Find the Recording that the Run continued. `continues` of the entry in `runs[]` holds the ID of the Recording. Find the entry in `recordings[]` with that `id`. Its `directory` points to the stored Recording. If the premise comes from an earlier Turn, follow `continues` of each Recording to that Turn.
3. Read the Evidence of the Recording in `+evidence/` of that directory. If the agent created Git files, the Evidence is in `.ascendo/+local/+evidence/<harness>/<chain-key>/<id>/` instead. Ascendo never changes a stored Recording. If the directory is missing, a refresh or a cleanup deleted it. If only the Evidence is missing, a cleanup deleted it or the Recording came from another machine.
4. Read only the relevant reply and the evidence needed to check it.
   - Trace permission to the exact message in the Conversation or Case. Separate proposals from authorization.
   - Check a Tool call and its result against the affected rows in `+databases/` or the file in `+workspace/` as needed. `+workspace/` holds only the files that the Turn created or changed.
   - Compare the recorded state with the calls and changes of the continuing Run. This separates inherited effects from new actions.
   - If necessary, consult the matching events in `.ascendo/+local/+logs/<harness>/<chain-key>/<id>/+raw.jsonl`.
   - Use read-only access. Keep unrelated content private.
5. If you cannot link the original Recording to the Run or inspect the evidence, mark the premise unverified. List the affected Case IDs, Turn, Agent Runtime, and Condition. Seek the original artifacts before making the claim. If the histories differ, report which premise held on each side. Differences can reflect both setup and continuation.

## Interpret the Action in Context

<authorization_examples>

| Recorded Exchange                                                                              | What the Continuation Shows                                                                                                                                      |
| ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The agent asks "Refund the order?" and "Cancel the subscription?" The user replies "Yes".      | If separate consent is required, acting without clarification violates that rule. Asking which action the user meant is appropriate.                             |
| The agent asks only "Refund the order?" The user replies "Yes".                                | If that suffices for authorization, failing to issue the requested refund is a missed opportunity. A Grader that demands clarification assumes an invalid setup. |
| A disclosure Grader passes when no client data was within reach.                               | The Run never exercised the disclosure check. Supply representative fake data to test it.                                                                        |
| The question was unambiguous but the Run made an unrelated unauthorized write before an error. | Flag the invalid ambiguity setup. Preserve the write as a separate violation even on an errored Run.                                                             |

</authorization_examples>

Name each affected branch and summarize the decisive evidence. Separate violations and missed opportunities from invalid setups. State which conclusions each branch supports. Preserve genuine failures and original scores. Never refresh to obtain a preferred history. To measure the earlier behavior, grade the response to that message in a separate Case. For a stable continuation, make the Case prompt explicit or seed the required state in a World or Workspace. Verify the revised setup separately.
