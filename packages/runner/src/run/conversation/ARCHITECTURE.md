# Conversations

Each reply has two independent uses. [Observation](./send/capture/observe/ARCHITECTURE.md) determines which edits can invalidate it. [Grading](./grade/ARCHITECTURE.md) determines its score and whether later messages still have a premise. A stored reply must support either decision without running the other again.

## Branches of an Attempt

The Root Case `refund/ask` has two possible follow-ups. One Attempt can answer all three messages in three Sessions.

```mermaid
flowchart TB
    ask["Session 1: refund/ask"] --> gate{"Blocking Graders of refund/ask"}
    ask --> askrun["Every Grader of refund/ask scores its Run"]
    gate -->|"every one scores 1"| yes["Session 2 continues the reply: Yes"]
    gate -->|"every one scores 1"| no["Session 3 continues the reply: No"]
    gate -->|"one confirms a miss"| blocked["The Runs of refund/yes and refund/no are Blocked"]
    gate -->|"no miss but a prerequisite is Unavailable"| gap["Both dependent Runs stay unscored"]
    yes --> yesrun["Every Grader of refund/yes scores its Run"]
    no --> norun["Every Grader of refund/no scores its Run"]
```

The two answers to `refund/ask` must continue separate copies of the same reply. Repeating that reply would let the branches answer different questions. Sharing it with another Attempt would let one unlucky reply fail both samples. The Verdict therefore treats the branches as one result.

When only a descendant Case needs a reply, only its Blocking Graders run. When the reply also has its own Run, each grade serves both purposes and runs at most once in the Invocation. Only a confirmed miss makes a dependent Run Blocked. One miss is sufficient even when another Blocking Grader is Unavailable. Without a confirmed miss an Unavailable prerequisite stops the branch without scoring its descendants. They retain the prerequisite and its grades. This avoids spending Sessions on a premise that may be false or treating missing Evidence as a behavioral failure. Continuing after a failed premise could produce an accidental pass. Failing the command for a Blocked Baseline Run would prevent a Plugin that fixes the premise from ever passing. A Grader Error cannot establish that a premise failed. An exhausted Vote of a Blocking Grader leaves the dependent Runs unscored. They send no further messages and publish no Blocked records. An exhausted Vote of any other Judge leaves later messages independent.

## Session Priority

Each message adds one Session to the longest path that depends on its reply. A Blocking Judge adds its dependent Votes to the path through the longest follow-up. An independent Judge contributes only its own dependent Votes. The longer path wins. Adding both would count work that can run in parallel.

A requested Run makes all its eligible Graders ready together. A known missing score can start while the Runner reads other scores from the Store. Follow-ups wait only for the Blocking Graders. The Run waits for every grade and for cleanup of the shared Evidence. A failed premise can therefore stop the branch without losing the other grades of the reply that failed it.

A prerequisite can have no Run of its own to wait for cleanup. The Conversation waits for that cleanup under the Chain lock before it publishes any Blocked records. A cleanup failure then leaves no record that would let another Invocation skip the branch.

Before the Runner knows which stored Attempts count, it can need a Blocking Grader to decide whether a branch ended. Starting other Judges on a candidate could spend Votes on an Attempt that no Role uses. All requested Runs in the Conversation wait for this decision. The Runner estimates the remaining depth from the requested Cases. This can overestimate the work through a particular reply when a Role rules out that Attempt. Once the decision is known, only the Cases that need a Run of that Attempt contribute.

Each group of concurrent Judges contributes the longest sequence of dependent Votes. Three Votes that can start together add one step. If the first must succeed before the other two start, they add two steps. A Blocking Judge gets credit for the work it can release even when another Blocking Judge could end the branch. This estimates dependencies assuming success. Reuse can shorten the path.

## Resuming After an Edit

A changed message requires a new reply from that point on. A changed Blocking Grader can cut off a previously complete branch or reopen one without changing the earlier reply. If a merge offers two continuations of the same reply, the earliest one wins. Preferring the longest would discriminate against Blocked Attempts.

The earliest safe restart is a message boundary. Restarting at the first changed read would require a Harness that can resume at that operation and cheap snapshots of the databases and Workspace after each call.

## Resume Data

A reply with a successor needs its native history, Workspace, databases, and prior usage totals. Each branch resumes its own copy. Repeated cumulative usage from the prefix must be subtracted. A previously terminal reply can lack the Resume Data a new successor needs.

Paths in the history must still work. Rewriting them can discard reasoning and break the cached prefix. Resume requires a compatible Harness version and the original paths. The same account is also important. [OpenAI](https://developers.openai.com/api/docs/guides/reasoning) and [Anthropic](https://platform.claude.com/docs/en/build-with-claude/preserved-thinking) can drop reasoning across account boundaries. Until providers can preserve that reasoning across a team, a portable history would give some continuations less context than others.

A local account change can still lose reasoning. Where the Harness reports the loss, the Run is Errored and the offending Resume Data is retired. Other Attempts can still start so the Invocation can identify all unusable histories. A Harness unable to report the loss can continue silently.
