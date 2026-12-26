# Conversations

This subsystem sends the messages of a Case for each of its Attempts. Read the [subsystem architecture](./ARCHITECTURE.md) before you change when a Run is Blocked or how a Session continues another one.

- Identify the record of an Attempt by its last Session. The first one stays when an edit rules out a later one.
- Never give a new Session the home of an earlier Session that a stored Attempt can still continue. A Harness can install the Plugins there again.
- Never let two Attempts continue the same Session in one Invocation. One bad reply would then fail both.
