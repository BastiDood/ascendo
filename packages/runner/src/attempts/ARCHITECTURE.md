# Stored Attempts

Admitting an Attempt must be independent of whether a reply passed. Otherwise an edit, a merge, or a missing local file can select successes or failures. A Role can use an Attempt only if it can serve every selected Case of that Role in the Conversation. Counting two continuations of one reply under different numbers would treat correlated results as independent.

## Eligibility

`asc run` can obtain missing Blocking Grader scores. `asc list` has only stored facts. Both consider the requested Attempts in order. Looking farther could spend Votes on a reply no Verdict needs.

| State     | Meaning                                                                                                                                                     | Counts |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Finished  | It has a reply to the message of the Case, or a Grader blocked it in exactly this version of the messages.                                                  | Yes    |
| Resumable | It lacks a message or was Blocked in another version. Its Resume Data and its Evidence are here.                                                            | Yes    |
| Stranded  | The same without its Resume Data. That data is missing, lost its reasoning, or belongs to another version of the Harness or to another temporary directory. | No     |
| Unscored  | It needs a score of any reply. Its Evidence is on another machine.                                                                                          | No     |

An eligible Attempt keeps the order of its first Session. The ID breaks timestamp ties. The two Roles can use different Attempts under the same number. A Role can never reuse one under two numbers. A merge can change the order of a future report. It cannot change a saved one.

## Blocked Attempts

A missing reply has no dependency state. Without an equivalent record, editing a later message on another machine could strand every successful Attempt while keeping every Blocked one. A record in each missed Chain binds the blocking Session to the dependency state and Grader digests of the missed messages.

```mermaid
flowchart TB
    subgraph stored["Stored on another machine"]
        a["Attempt 1: Blocked at the first message"]
        b["Attempts 2 and 3: answered both messages"]
    end
    stored -->|"no edit"| reuse["All three count"]
    stored -->|"edit of the second message"| fresh["None counts. Three new Attempts start."]
```

Publish these records only after the step finishes. A stop midway could otherwise leave just the Blocked Attempts eligible. A new Grader must meet the same availability test even for a message that never went out. A stricter Blocking Grader can make later scores irrelevant. A looser one can reopen the branch without moving it earlier in the order.

## Remaining Biases

- A looser Blocking Grader strands the Attempts that it lets go on when another machine began them.
- A stop delays the records of the Blocked Attempts. Until the same machine runs the Case again, another one ignores them and still counts the finished ones.
- An agent can create Git files in the reply to a later message. That Evidence never leaves its machine. A new Grader on another machine then ignores this Attempt and still accepts a Blocked one whose Evidence is shared.
