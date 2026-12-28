# Conversations

This subsystem brings the Cases of a Conversation to their Runs in one Condition. It sends each message of an Attempt at most once. It decides after each reply whether the next message follows. It resumes the stored Attempts that lack a message.

## Lifetime

One Conversation serves every step of the Scheduler in one Condition. Only the holder of its lock can store a Session, a score, or a record of a Blocked Attempt:

```mermaid
flowchart TB
    lock["Take the lock and read the Chains"] --> decide{"Decide which Attempts count"}
    subgraph attempts["Attempts without a wanted Run, side by side"]
        send["Send the next message and store the reply"] --> check{"Blocking Graders of the reply"}
        check -->|"every one scores 1"| send
        send --> grade["Grade the reply for its own Case and record the Run"]
        check -->|"one scores below 1"| blocked["Record a Blocked Run for every Case after it"]
    end
    decide -->|"a Run is missing"| send
    grade --> decide
    blocked --> decide
    decide -->|"every wanted Run has a record"| release["Record the Blocked Attempts and release the lock"]
```

A step that asks for nothing more takes no lock and returns the same Runs. The lock covers one step. Two Invocations would otherwise each hold a Conversation while they wait for that of the other. A later step reads the Store again. A stored reply never changes. Only its scores can grow.

## Attempts

Take the Root Case `refund/ask` with the messages "Yes" of `refund/yes` and "No" of `refund/no` after it. One Attempt answers all three with three Sessions:

```mermaid
flowchart TB
    ask["Session 1: refund/ask"] --> gate{"Blocking Graders of refund/ask"}
    ask --> askrun["Every Grader of refund/ask scores its Run"]
    gate -->|"every one scores 1"| yes["Session 2 continues the reply: Yes"]
    gate -->|"every one scores 1"| no["Session 3 continues the reply: No"]
    gate -->|"one scores below 1"| blocked["The Runs of refund/yes and refund/no are Blocked"]
    yes --> yesrun["Every Grader of refund/yes scores its Run"]
    no --> norun["Every Grader of refund/no scores its Run"]
```

- **Shared replies.** The Cases of one Attempt share the replies before their own messages. The Verdict counts their Runs as one result. No two Attempts share a reply. One bad reply could otherwise fail every Run of a Case.
- **Only what a Case needs.** A message goes out when a wanted Run of its own Case or of a later one needs it. For a later Case, only its Blocking Graders run.
- **One pass per Grader.** Each Grader runs at most once on a reply in one Invocation. The Blocking Graders go first when another message waits for them.
- **Blocked Runs.** The messages of a Conversation depend on each other. A failed premise ends the Attempt for every Case after it in either Condition. A Target then scores 0. A Canary has no score.
- **Only Blocked Plugin Runs fail the command.** The Baseline runs without the Plugin. No edit could fix what blocks it.
- **Errored Runs.** The first one of a Harness keeps every Attempt without a message from starting. Its Runs are `interrupted`. The Errored Run stays in the report even when an edit rules out an earlier reply of its Attempt.
- **Order after a stop.** Every Case reads the same Attempt under the same number. The Attempts that more Cases finished come first.
- **Failures of a Grader.** A Grader Error or a Vote without a valid verdict stops the Invocation. It never makes a Run Blocked.

## Resuming After an Edit

Each message has its own Chain. Its Chain Key covers the Chain Key of the message before. Its Reach covers what the Sessions of that message observed. An edit thus invalidates an Attempt from the first message that it affects:

| Edit                                                                    | Messages That Run Again                                                                                             |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| The World or the Workspace of the Root Case, or the Surface of a Plugin | All                                                                                                                 |
| The prompt or the Role of a Case                                        | That message and the ones after it                                                                                  |
| A skill or an agent that Sessions of one message used                   | That message and the ones after it                                                                                  |
| A Blocking Grader                                                       | None. The stored replies get a new score. An Attempt that now passes goes on. An Attempt that now fails ends there. |
| Any other Grader                                                        | None                                                                                                                |

A change of a Role also needs new Sessions. A Target becomes a Canary because its Runs passed. The same Runs cannot also prove that it holds.

The Runner continues each stored Attempt from its last valid reply. The history of the earlier replies stays the same. Two Git branches of one checkout can each continue the same reply. After a merge, the earliest continuation counts even when the other one got further. A Blocked Attempt is always the shorter one. Counting the longest continuation would hide it.

## Resume Data

The Runner keeps Resume Data for each reply that a Case of the Suite follows. Several Cases can continue it at the same time. Each one works on a copy. It holds the history as the Harness wrote it, the Workspace after the reply, the database of each Fake Server after the reply, and the usage totals of the Session. A Harness reports these totals again for the Session that continues the history. The Runner subtracts them so that each Session counts only its own usage.

The history contains the encrypted reasoning of the model. The provider accepts that reasoning only under certain requirements. A continued Session otherwise starts without it. Other requirements decide whether the provider can reuse its prompt cache. The columns for Claude Code and Codex say whether a requirement applies to that Harness:

| Requirement          | Claude Code | Codex | How Ascendo Meets It                                                                                                                      |
| -------------------- | ----------- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Unchanged History    | Yes         | Yes   | The Resume Data holds the bytes that the Harness wrote. The only change is a placeholder for a printed credential.                        |
| Working Plugin Paths | Yes         | Yes   | Every Invocation of a project uses the same temporary directory. The Codex Harness also installs the Plugins again at each earlier path.  |
| Known Workspace Path | Yes         | Yes   | The Claude Harness adds a message after the history that names the old and the new directory. Codex reports its working directory itself. |
| Same System Prompt   | Yes         | Yes   | The Runner ignores Resume Data that another version of the Harness wrote.                                                                 |
| Same Conversation ID | No          | Yes   | Each Session gets a copy of the history under the original ID in its own home.                                                            |
| Same Account         | Yes         | Yes   | Resume Data never leaves the machine that ran the Session. The Claude Harness also reports when the API drops the reasoning.              |

The API drops the reasoning when the user changes the account on the same machine. The reply then says nothing about the Plugin. Its Run is therefore Errored. The Runner also deletes the Resume Data that the reply continued. The next Invocation thus starts a new Attempt. Such a Run keeps no other Attempt from starting. One Invocation can then find every history that the new account cannot continue.
