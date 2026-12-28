# Stored Attempts

This subsystem decides which stored Attempts of a Conversation count. `asc run` and `asc list` share the decision.

## The Decision

The decision reads nothing and sends nothing. It gets the facts of one Conversation in one Condition and a request for each Role: its Cases and the number of Attempts. If a fact is missing, it returns a question instead of an answer. The caller answers the question and decides again:

```mermaid
flowchart TB
    facts["Facts: Chains, records of Blocked Attempts, current digests, known answers"] --> decide{"Decide"}
    decide -->|"question"| ask["Can this machine continue these Sessions? Does a Blocking Grader end these Attempts?"]
    ask -->|"answer"| facts
    decide -->|"decision"| attempts["The stored Attempts of each Role in their order"]
```

- **Two callers.** Both share the loop and give it their own answers. `asc run` runs a Blocking Grader when the Store lacks its score. `asc list` answers from the Store alone.
- **New Sessions.** Each Session that the Invocation ran becomes a fact as soon as it is stored. An errored one counts too. Without it, the decision would ask for the same message without an end.
- **Repetition.** The Runner decides again after each new Session until every wanted Run has a record. A decision thus never depends on an earlier one.
- **No needless questions.** The decision looks only at as many Attempts as a request wants. Nobody pays for a Vote on an Attempt that no Verdict reads.

## The Rule

An Attempt counts for a Role when it can serve every selected Case of that Role in the Conversation. A Verdict would otherwise mix Attempts that share a reply. The Runner judges the Attempt for each Case on the way from the first message to the message of the Case:

| State     | Meaning                                                                                                                                                     | Counts |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Finished  | It has a reply to the message of the Case, or a Grader blocked it in exactly this version of the messages.                                                  | Yes    |
| Resumable | It lacks a message or was Blocked in another version. Its Resume Data and its Evidence are here.                                                            | Yes    |
| Stranded  | The same without its Resume Data. That data is missing, lost its reasoning, or belongs to another version of the Harness or to another temporary directory. | No     |
| Unscored  | It needs a score of any reply. Its Evidence is on another machine.                                                                                          | No     |

New Attempts take the place of the ones that do not count. Both Roles share each new one.

The two Roles can use different Attempts under the same number. Each Role has a calculation of its own. It reads each Attempt once.

## Records of Blocked Attempts

A Blocked Attempt has no reply to the messages that it missed. Its own Sessions therefore do not show for which version of these messages it counts. If it stayed after every edit, an edit on another machine would leave only the Blocked Attempts. The Runner thus stores a record beside the replies to the message of each Case that missed it. The record names the Blocked Session, the digests of everything that a missed message can reach, and the Graders of the missed messages. A Blocked Attempt then loses its place under the same conditions as one that went on:

```mermaid
flowchart TB
    subgraph stored["Stored on another machine"]
        a["Attempt 1: Blocked at the first message"]
        b["Attempts 2 and 3: answered both messages"]
    end
    stored -->|"no edit"| reuse["All three count"]
    stored -->|"edit of the second message"| fresh["None counts. Three new Attempts start."]
```

## Consequences

- **An edit on the machine that began the Attempts.** Each one that passed gets the edited message. The Blocked ones get a new record. Another machine then reuses all of them.
- **The time of a record.** The Runner writes the records of a step after every Attempt of it ended. A stop can otherwise leave only the Blocked Attempts with a place. A stop thus leaves no record. The next Invocation of the same machine writes it.
- **A Session that errored.** Its Attempt keeps the earlier replies and those of other Cases. The next Invocation sends the failed message again. Another machine ignores only this Attempt. The other Attempts stay.
- **A new Grader.** A Blocked Attempt needs a score or its Evidence for each Grader of the messages that it missed. No such Grader ever runs on it. The Attempts that went on need the same.
- **A stricter Blocking Grader.** It can end an Attempt that once answered later messages. No Grader runs on these replies any more. The Attempt gets a record like every other Blocked one and counts without their scores.
- **A looser Blocking Grader.** The Attempts that it lets go on keep their place in the order.
- **A new Case after an old one.** The stored Attempts go on with its message if the reply before it has Resume Data. The Runner keeps Resume Data only for a reply that a Case of the Suite follows. New Attempts otherwise start.

## Order

The Attempts keep the order of their first Session whatever they lack. The ID of the Session decides between two of the same instant. A Role stops at its first Verdict. Any other order could follow the scores and favor one side.

A merge of two Stores or an edit can change which Attempts come first. The next report can then differ. A saved report never changes.

A new Session can use an edited skill that the older ones skipped. The older Attempts then lose their replies from that message on. The Runs keep no score from before.

## Remaining Biases

Three small biases remain:

- A looser Blocking Grader strands the Attempts that it lets go on when another machine began them.
- A stop delays the records of the Blocked Attempts. Until the same machine runs the Case again, another one ignores them and still counts the finished ones.
- An agent can create Git files in the reply to a later message. That Evidence never leaves its machine. A new Grader on another machine then ignores this Attempt and still accepts a Blocked one whose Evidence is shared.
