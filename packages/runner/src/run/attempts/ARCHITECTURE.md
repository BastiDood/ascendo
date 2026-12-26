# Stored Attempts

This document describes which stored Attempts of a Conversation count.

## The Rule

An Attempt counts when it finished exactly the current Conversation. The machine that began an Attempt can also continue it. Every other stored Attempt is ignored. New ones take its place and start at the first message. The Runner judges each Attempt alone:

| State     | Meaning                                                                                                                                                     | Counts |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Current   | It has a reply to the last message, or a Grader blocked it in exactly this Conversation. An Attempt that this Invocation ran is also current.               | Yes    |
| Resumable | It lacks a message or was Blocked in another version of the Conversation. Its Resume Data and its Evidence are here.                                        | Yes    |
| Stranded  | The same without its Resume Data. That data is missing, lost its reasoning, or belongs to another version of the Harness or to another temporary directory. | No     |
| Unscored  | It needs a score of any reply. Its Evidence is on another machine.                                                                                          | No     |

## Records of Blocked Attempts

A Blocked Attempt has no reply to the messages that it missed. Its own Sessions therefore do not show for which version of these messages it counts. If it stayed after every edit, an edit on another machine would leave only the Blocked Attempts. The Runner thus stores a record beside the replies to the last message. The record names the Blocked Session, the digests of everything that a missed message can reach, and the Graders of the missed messages. A Blocked Attempt then loses its place under the same conditions as one that went on:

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
- **The time of a record.** The Runner writes the records of a Wave after every Attempt of it ended. A stop can otherwise leave only the Blocked Attempts with a place. A stop thus leaves no record. The next Invocation of the same machine writes it.
- **A Session that errored.** Its Attempt keeps the earlier replies. The next Invocation sends the failed message again. Another machine ignores only this Attempt. An errored Run counts nowhere. The other Attempts stay.
- **A new Grader.** A Blocked Attempt needs a score or its Evidence for each Grader of the messages that it missed. No such Grader ever runs on it. The Attempts that went on need the same.
- **A stricter Blocking Grader.** It can end an Attempt that once answered later messages. No Grader runs on these replies any more. The Attempt gets a record like every other Blocked one and counts without their scores.
- **A looser Blocking Grader.** The Attempts that it lets go on keep their place in the order. The ones that passed before would otherwise come first and raise the score.

## Order

The current Attempts come first. The resumable ones follow. Nobody thus pays for the open messages of another version while enough Attempts belong to this one. Each group is in the order of its first Session. A new Session can read an edited file that the older ones skipped. The older Attempts then lose their replies from that message on. The Runner selects again after each new Session. The Runs keep no score from before.

## Remaining Biases

Three small biases remain:

- A looser Blocking Grader strands the Attempts that it lets go on when another machine began them.
- A stop delays the records of the Blocked Attempts. Until the same machine runs the Case again, another one ignores them and still counts the finished ones.
- An agent can create Git files in the reply to a later message. That Evidence never leaves its machine. A new Grader on another machine then ignores this Attempt and still accepts a Blocked one whose Evidence is shared.
