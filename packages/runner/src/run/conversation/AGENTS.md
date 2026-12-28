# Conversations

This subsystem sends the messages of a Conversation for each of its Attempts. Read the [subsystem architecture](./ARCHITECTURE.md) before you change when a Run is Blocked or how a Session continues another one.

- Identify the record of a Run by its Case and the last Session of its Attempt. Two Cases can share the reply that ended both. The first Session stays when an edit rules out a later one.
- Never give a new Session the home of an earlier Session that a stored Attempt can still continue. A Harness can install the Plugins there again.
- Never let two Attempts continue the same Session. One bad reply would then fail both. Two Cases of one Attempt can continue it.
- Never hold the lock of a Conversation while the Scheduler waits for another one. Two Invocations could then wait for each other without an end.
