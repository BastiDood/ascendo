# Scheduler

This subsystem decides which Attempts each Case still needs. `asc run` and `asc list` share it. It reads scores and asks for Runs. It starts no Session itself.

## The Loop

```mermaid
flowchart TB
    start["No Run yet"] --> ask{"What do the Runs so far leave open?"}
    ask -->|"one more Attempt or a Baseline"| bring["Each idle Conversation runs its new Attempts"]
    bring -->|"one Conversation ends"| ask
    ask -->|"nothing while every Conversation is idle"| stop["End"]
    ask -->|"an Errored Run or a stop"| stop
```

The Scheduler asks again after each Conversation. A Conversation that still runs gets its new Attempts when it ends. The answer reads only complete Attempts and a loss of credit. No later Run takes either back. The order in which the Conversations end thus changes no answer. The same Store always leads to the same Attempts.

- **Roles.** Each Role without a Verdict gets one more Attempt of all its Cases. A Role with its Verdict gets none. Neither Role waits for the other one.
- **Targets.** Both Conditions run each Attempt.
- **Canaries.** The Plugin Condition runs alone while every Canary passes. A perfect Baseline is then the worst case for the Plugin. Once a Canary loses credit, the Baseline Condition of every Canary catches up. It starts at once and does not wait for the other Canaries. The Verdict is read again before another Attempt starts.
- **Requirements.** A Grader requirement is a rate over the Attempts that ran. It asks for none. A Canary whose requirement reads the Baseline Condition gets a Baseline Run beside each Plugin Run.
- **Limit.** No Case gets more Attempts than the Mode allows. An undecided Role goes on to this limit even when a Verdict becomes unlikely.
- **Speculation.** No Attempt starts before every Case of its Role finished the one before it. The Verdict could make it superfluous.
- **Errors.** An Errored Run ends the loop. The Attempts that already sent a message finish. The Runner starts no other one. No Verdict could read it.
- **No step back.** A Case never gets fewer Attempts than before. A replaced Attempt could otherwise take the Runs of its Baseline out of the report.

## Shared Attempts

A request names Cases and not messages. When a Role has its Verdict, its messages still go out if a Case of the other Role follows them. Only their Blocking Graders run then. The Runs of such messages are not reported because nobody asked for them.
