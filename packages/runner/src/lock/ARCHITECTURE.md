# Concurrency

File locks of SQLite keep the commands of one checkout apart. Only SQLite opens a lock file. A connection holds its lock in an open transaction. Closing the connection or ending the process releases the lock. The journal of each lock stays in memory. Each lock thus stays one file.

| Lock     | File                                  | Holder                                                                         | Mode      | Held                                                                                        |
| -------- | ------------------------------------- | ------------------------------------------------------------------------------ | --------- | ------------------------------------------------------------------------------------------- |
| Checkout | `.ascendo/+lock`                      | `asc run`                                                                      | shared    | from before its first read of the Store until after its last write, its HTML pages included |
| Checkout | `.ascendo/+lock`                      | `asc pin list`                                                                 | shared    | through the listing                                                                         |
| Checkout | `.ascendo/+lock`                      | a reader of the local reports                                                  | shared    | through the read                                                                            |
| Checkout | `.ascendo/+lock`                      | `asc list`                                                                     | exclusive | through the inspection of all Chains                                                        |
| Checkout | `.ascendo/+lock`                      | Pin writers                                                                    | exclusive | through validation and publication of the selection                                         |
| Checkout | `.ascendo/+lock`                      | `asc clean`                                                                    | exclusive | from before it lists anything until after its last deletion                                 |
| Chain    | `+local/+locks/<harness>/<chain-key>` | one step of a Conversation in one Condition. The key is that of the Root Case. | exclusive | from the read of its Attempts until the Sessions and grades of the step are stored          |

`asc sync` takes no lock. Shared checkout readers wait for exclusive access to end. Exclusive checkout operations fail immediately when busy. A blocking SQLite timeout would suspend unrelated work on the event loop. Retry outside SQLite. These locks require a local filesystem.

## Race Freedom

An inspection or deletion must exclude writers from the first listing to the last move. A run must hold the checkout from its first read through presentation. Otherwise a cleanup can remove a selected Attempt or a run can publish into a Chain already selected for deletion.

A descendant Chain Key includes the preceding key. One lock on the Root Case therefore covers all branches in the Condition. Read again after each grant. Another Invocation may have supplied all missing work. Apply `--refresh` on the first grant only. Release the lock between steps so two Invocations cannot wait on each other's Conversations.

Only exclusive cleanup can delete a Chain lock file. Replacing a file while another process holds it would split the lock. The checkout lock must survive cleanup.

## Deadlocks

- Take the lock of the checkout before any lock of a Chain.
- A job takes the lock of its Conversation before it asks for a slot.
- A job holds at most one lock of a Chain. It requests no other lock while it holds one.
- A job that holds a slot never waits for a lock.

Every holder of a lock of a Chain thus waits only for resources of its own process. These are the slots and the queue of the Code Graders. No holder of a slot waits for a lock. No cycle of waits can form.
