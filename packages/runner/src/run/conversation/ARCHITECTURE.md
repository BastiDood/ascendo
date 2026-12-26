# Conversations

This subsystem brings each Case to its Runs in one Condition. It sends the messages of the Conversation one after another. It decides after each reply whether the next message follows. It resumes the stored Attempts that lack a message after an edit.

## Lifetime

One Conversation serves all Waves of its Case in one Condition. Only the holder of its lock can store a Session, a score, or a record of a Blocked Attempt:

```mermaid
flowchart TB
    lock["Take the lock and read the Chains"] --> decide{"Decide which Attempts count"}
    subgraph slots["Slots without a record, side by side"]
        send["Send the next message and store the reply"] --> check{"Blocking Graders of the reply"}
        check -->|"every one scores 1"| send
        check -->|"the Attempt ended"| grade["Grade the last reply and record the Run"]
    end
    decide -->|"continue or new"| send
    decide -->|"finish"| grade
    grade --> decide
    decide -->|"every slot has a record"| release["Record the Blocked Attempts and release the lock"]
```

A later Wave reads only what the earlier ones did not. A stored reply never changes. Only its scores can grow.

## Attempts

Every Attempt starts at the first message with a Session of its own. Take a Case `refund/yes` whose message "Yes" follows the message of `refund/ask`. Its Graders score only the reply to "Yes":

```mermaid
flowchart TB
    subgraph yes["Runs of refund/yes in one Condition"]
        a1["Attempt 1: refund/ask"] --> gate1{"Blocking Graders of refund/ask"}
        gate1 -->|every one scores 1| b1["Attempt 1: Yes"]
        b1 --> s1["Graders of refund/yes score the Run"]
        a2["Attempt 2: refund/ask"] --> gate2{"Blocking Graders of refund/ask"}
        gate2 -->|one scores below 1| z2["Blocked: the Run scores 0"]
        a3["Attempt 3: refund/ask"] -->|the Session errors| e3["Errored: no summary counts the Run"]
    end
    subgraph ask["Runs of refund/ask in the same Condition"]
        c1["Attempts 1 to 3: refund/ask"] --> s3["Graders of refund/ask score the Runs"]
    end
```

- **No shared reply.** One unlucky reply could otherwise fail every Run after it at once. The interval of the Verdict assumes that the Runs do not depend on each other. The two Cases above therefore ask the same question in separate Sessions.
- **Blocked Runs count.** The messages of a Conversation depend on each other. A failed premise thus scores the whole Run zero in either Condition. Leaving these Runs out would compare only the Conversations that went well.
- **Only Blocked Plugin Runs fail the command.** The Baseline runs without the Plugin. No edit could fix what blocks it.
- **Checks of an earlier reply.** The Runner runs only the Blocking Graders on it. Their scores lie beside the Session like any other score. They follow the same reuse rule.
- **Failures of a Grader.** A Grader Error or a Vote without a valid verdict stops the Invocation. It never makes a Run Blocked.

## Resuming After an Edit

Each message has its own Chain. Its Chain Key covers the Chain Key of the message before. Its Reach covers what the Sessions of that message observed. An edit thus invalidates an Attempt from the first message that it affects:

| Edit                                                                    | Messages That Run Again                                                                                             |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| The World or the Workspace of the root Case, or the Surface of a Plugin | All                                                                                                                 |
| The prompt of a Case                                                    | That message and the ones after it                                                                                  |
| A file that Sessions of one message read                                | That message and the ones after it                                                                                  |
| A Blocking Grader                                                       | None. The stored replies get a new score. An Attempt that now passes goes on. An Attempt that now fails ends there. |
| A Grader of the last message                                            | None                                                                                                                |

The Runner continues each stored Attempt from its last valid reply. The history of the earlier replies stays the same. Two Git branches of one checkout can each continue the same reply. After a merge, the earliest continuation counts even when the other one got further. A Blocked Attempt is always the shorter one. Counting the longest continuation would hide it.

## Resume Data

The Runner keeps Resume Data for each reply that another message can follow. It holds the history as the Harness wrote it, the Workspace after the reply, the database of each Fake Server after the reply, and the usage totals of the Session. A Harness reports these totals again for the Session that continues the history. The Runner subtracts them so that each Session counts only its own usage.

The history contains the encrypted reasoning of the model. The provider accepts that reasoning only under certain requirements. A continued Session otherwise starts without it. Other requirements decide whether the provider can reuse its prompt cache. The columns for Claude Code and Codex say whether a requirement applies to that Harness:

| Requirement          | Claude Code | Codex | How Ascendo Meets It                                                                                                                      |
| -------------------- | ----------- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Unchanged History    | Yes         | Yes   | The Resume Data holds the bytes that the Harness wrote. The only change is a placeholder for a printed credential.                        |
| Working Plugin Paths | Yes         | Yes   | Every Invocation of a project uses the same temporary directory. The Codex Harness also installs the Plugins again at each earlier path.  |
| Known Workspace Path | Yes         | Yes   | The Claude Harness adds a message after the history that names the old and the new directory. Codex reports its working directory itself. |
| Same System Prompt   | Yes         | Yes   | The Runner ignores Resume Data that another version of the Harness wrote.                                                                 |
| Same Conversation ID | No          | Yes   | Each Session gets a copy of the history under the original ID in its own home.                                                            |
| Same Account         | Yes         | Yes   | Resume Data never leaves the machine that ran the Session. The Claude Harness also reports when the API drops the reasoning.              |

The API drops the reasoning when the user changes the account on the same machine. The reply then says nothing about the Plugin. Its Run is therefore Errored. The Runner also deletes the Resume Data that the reply continued. The next Invocation thus starts a new Attempt.
