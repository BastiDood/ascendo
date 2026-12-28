# Stored Attempts

This subsystem links the stored Sessions of a Conversation to Attempts and decides which of them count. Read the [subsystem architecture](./ARCHITECTURE.md) before you change that decision or the record of a Blocked Attempt.

- Never let the outcome of an Attempt decide whether it counts. Leaving out only the Attempts that went on would favor the ones that a Grader blocked.
- A Blocked Attempt must meet every condition that an Attempt with all replies meets. Any condition that only the others must meet leaves too many Blocked Runs after an edit.
- Never prefer the longer of two continuations of one reply. A Blocked Attempt is always the shorter one.
- Never let one Role read the same Attempt twice under different numbers. Its results would no longer be independent.
- Never sort the Attempts by anything besides the start of their first Session.
