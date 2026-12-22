# Concurrency

File locks of SQLite keep the commands of one checkout apart. Only SQLite opens a lock file. A connection holds its lock in an open transaction. Closing the connection or ending the process releases the lock. The journal of each lock stays in memory. Each lock thus stays one file.

| Lock     | File                                  | Holder                                               | Mode      | Held                                                                                        |
| -------- | ------------------------------------- | ---------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------- |
| Checkout | `.ascendo/+lock`                      | `asc run`                                            | shared    | from before its first read of the Store until after its last write, its HTML pages included |
| Checkout | `.ascendo/+lock`                      | `asc pin list`                                       | shared    | through the listing                                                                         |
| Checkout | `.ascendo/+lock`                      | a reader of the local reports                        | shared    | through the read                                                                            |
| Checkout | `.ascendo/+lock`                      | `asc list`                                           | exclusive | through the inspection of all Chains                                                        |
| Checkout | `.ascendo/+lock`                      | Pin writers                                          | exclusive | through validation and publication of the selection                                         |
| Checkout | `.ascendo/+lock`                      | `asc clean`                                          | exclusive | from before it lists anything until after its last deletion                                 |
| Chain    | `+local/+locks/<harness>/<chain-key>` | the Turn of an Invocation                            | exclusive | from the read of its Recordings until it stored a new one                                   |
| Chain    | `+local/+locks/<harness>/<chain-key>` | the check of a Recording by its assertions           | exclusive | while its Graders and Judges run                                                            |
| Chain    | `+local/+locks/<harness>/<chain-key>` | the Attempts of one Wave of a Chain of an Invocation | exclusive | from the read of its Attempts until the Sessions and grades of the Wave are stored          |

- `asc run`, `asc pin list`, and readers of reports wait for an exclusive holder to release the checkout.
- `asc list`, `asc clean`, and Pin writers fail at once if another command holds the checkout.
- A lock request of SQLite with a timeout blocks the event loop. Every wait therefore requests its lock with no wait. After each refusal it waits 1 s. On Windows, each refused request itself blocks the event loop for about 31 ms.
- Each Chain acquires one lock per Wave after its prerequisite Recording is available. It releases the lock after all its Sessions and grades settle. The lock is free between Waves.
- An Invocation reads the Chain right after each grant. The first grant of `--refresh` deletes the old Attempts inside it. A later grant, such as that of the Second Wave, applies the reuse rule again to the Attempts that another Invocation stored meanwhile and to those of its own.
- A stored Session never changes. A continuing Case thus reads its Recording without a lock. An Invocation with `--refresh` can delete the Recording meanwhile. The Case stops with an error if it still needs a deleted file.
- Only `asc clean` deletes the lock file of a Chain. It holds the exclusive lock of the checkout then. No Invocation can hold a lock of a Chain at that time. Nothing deletes the lock file of the checkout.
- The locks of SQLite hold on local disks only. `.ascendo/` must not lie on a network file system.

## Order of Operations

Each rule closes one race:

- A run takes the lock of the checkout before its first read of the Store. A run that read first could choose an Attempt that a clean then deletes.
- A run releases the lock of the checkout only after its last write. A run that released it earlier could write into a Chain that a clean is deleting.
- A clean takes the lock of the checkout before it lists anything. A clean that listed first would delete by a listing that a run has changed since.

```mermaid
sequenceDiagram
    participant First as asc run
    participant Lock as .ascendo/+lock
    participant Clean as asc clean
    participant Later as later asc run
    First->>Lock: request shared
    Lock-->>First: granted
    Clean->>Lock: request exclusive with no wait
    Lock-->>Clean: refused
    Note over Clean: fails with an error
    First->>Lock: release after the last write
    Clean->>Lock: request exclusive with no wait
    Lock-->>Clean: granted
    Later->>Lock: request shared
    Lock-->>Later: refused
    Note over Later: waits 1 s after each refusal
    Clean->>Lock: release after the last deletion
    Later->>Lock: request shared
    Lock-->>Later: granted
```

Two runs of one Chain take turns. The second reuses what the first stored:

```mermaid
sequenceDiagram
    participant A as asc run A
    participant Lock as +locks/{harness}/{chain-key}
    participant Chain as +cache/{harness}/{chain-key}
    participant B as asc run B
    A->>Lock: request exclusive
    Lock-->>A: granted
    A->>Chain: read the Attempts and find none that agrees
    B->>Lock: request exclusive
    Lock-->>B: refused
    Note over B: waits 1 s after each refusal
    A->>Chain: store three Attempts and their grades
    A->>Lock: release after the First Wave
    B->>Lock: request exclusive
    Lock-->>B: granted
    B->>Chain: read the Attempts and find three that agree
    Note over B: reuses all three
    B->>Lock: release after the First Wave
```

## Deadlocks

- Take the lock of the checkout before any lock of a Chain.
- A job takes the lock of its Chain before it asks for a slot.
- A job holds at most one lock of a Chain. It never waits for another lock while it holds one.
- A Case that continues a Turn waits for the Recording of the Turn. The Turn takes its lock, records, stores its Recording, and releases the lock. Only then does the Case take the lock of its own Chain. A Turn that continues a Turn waits for its parent the same way.
- A job that holds a slot never waits for a lock.

Every holder of a lock of a Chain thus waits only for resources of its own process. These are the slots and the queue for the database images of Judges. No holder of a slot waits for a lock. No cycle of waits can form.

```mermaid
sequenceDiagram
    participant Case as Attempt of a Case
    participant Turn as Turn
    participant TurnLock as lock of the Chain of the Turn
    participant CaseLock as lock of the Chain of the Case
    Case->>Turn: wait for the Recording
    Turn->>TurnLock: request exclusive
    TurnLock-->>Turn: granted
    Note over Turn: reuses the Recording or records it in a slot
    Turn->>TurnLock: release
    Turn-->>Case: the Recording
    Case->>CaseLock: request exclusive
    CaseLock-->>Case: granted
    Note over Case: runs its Session in a slot, then grades it
    Case->>CaseLock: release
```
