# Scheduler

This subsystem decides which Attempts each Case still needs. `asc run` and `asc list` share it. It reads scores and asks for Runs. It starts no Session itself.

## The Loop

```mermaid
flowchart TB
    start["No Run yet"] --> ask{"What do the Runs so far leave open?"}
    ask -->|"one more Attempt or a Baseline"| bring["The caller brings each Case to its Attempts"]
    bring --> check{"Did every Run end with a result?"}
    check -->|"yes"| ask
    check -->|"an Errored or an interrupted Run"| stop["End"]
    ask -->|"nothing"| stop
```

The question depends only on the Runs so far. The same Store thus always leads to the same Attempts.

- **Roles.** Each Role without a Verdict gets one more Attempt of all its Cases. A Role with its Verdict gets none. Both Roles take their steps together.
- **Targets.** Both Conditions run each Attempt.
- **Canaries.** The Plugin Condition runs alone while every Canary passes. A perfect Baseline is then the worst case for the Plugin. Once a Canary loses credit, the Baseline Condition of every Canary catches up. The Verdict is read again before another Attempt starts.
- **Requirements.** A Grader requirement is a rate over the Attempts that ran. It asks for none. A Canary whose requirement reads the Baseline Condition gets a Baseline Run beside each Plugin Run.
- **Limit.** No Case gets more Attempts than the Mode allows. An undecided Role goes on to this limit even when a Verdict becomes unlikely.
- **Errors.** An Errored Run ends the loop. The Attempts that already sent a message finish. The Runner starts no other one. No Verdict could read it.
- **No step back.** A Case never gets fewer Attempts than before. A replaced Attempt could otherwise take the Runs of its Baseline out of the report.

## Shared Attempts

A request names Cases and not messages. When a Role has its Verdict, its messages still go out if a Case of the other Role follows them. Only their Blocking Graders run then. The Runs of such messages are not reported because nobody asked for them.
