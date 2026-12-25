# Recorded Turns

This subsystem finds or records the Turn that a Case continues. It checks the assertions of the Recording and gives it to each Session that starts from it.

Only a Pass on every Turn Assertion permits continuation. Fail, Unavailable, and Grader Error each block descendants. The report preserves the distinction and the available reasons.

The Triggers that a Turn declares never block. They are in no Chain Key. An edit of them reads the stored Recording again.

The report lists each Recording that a Case reached. A Case with counted Runs reached the Recording below which they ran. A blocked Case reached the Recording that failed its check. A Recording that no Case uses any longer is left out.

## Contents of a Recording

A Case that continues a Turn measures how the Plugins do after one particular reply of the agent. It does not cover every reply that the agent could give in that Turn. Every Attempt of a Chain therefore continues the same Recording. The ID of that Recording is part of the Chain Key. A new Recording of the Turn thus starts a new Chain for each Case that continues it. A child Turn continues its parent in the same way.

A Recording is a stored Session like an Attempt. Two of its parts matter to the Sessions that continue it:

- **Dependencies.** The Recording holds its Observation, its Pessimizations, and its Disclosures. What the recording Session read also affects every Session that continues it.
- **Resume Data.** This is the history as the Harness wrote it, the Workspace after the Turn, and the database of each Fake Server after the Turn. It also includes the usage totals of the recording Session. A Harness reports these totals again for each Session that continues the history. The Runner subtracts them so that each Session counts only its own usage.

The Chain Key of a Turn covers:

- the IDs of the Conversation and the Turn
- its prompt
- its effective Harness settings and Runtime
- the Recording of its parent or else `+world.ts` and `+workspace/` of the Conversation
- the inputs that every Chain Key covers, such as the Condition

## Resuming a Recording

The history of a Recording contains the encrypted reasoning of the model. The provider accepts that reasoning only under certain requirements. A continued Session otherwise starts without it. Other requirements decide whether the provider can reuse its prompt cache. The columns for Claude Code and Codex say whether a requirement applies to that Harness:

| Requirement          | Claude Code | Codex | How Ascendo Meets It                                                                                                                      |
| -------------------- | ----------- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Unchanged History    | Yes         | Yes   | The Resume Data holds the bytes that the Harness wrote. The only change is a placeholder for a printed credential.                        |
| Working Plugin Paths | Yes         | Yes   | Every Invocation of a project uses the same temporary directory. The Codex Harness also installs the Plugins again at each recorded path. |
| Known Workspace Path | Yes         | Yes   | The Claude Harness adds a message after the history that names the old and the new directory. Codex reports its working directory itself. |
| Same System Prompt   | Yes         | Yes   | The Runner ignores Resume Data that another version of the Harness wrote.                                                                 |
| Same Conversation ID | No          | Yes   | Each Session gets a copy of the history under the original ID in its own home.                                                            |
| Same Account         | Yes         | Yes   | Resume Data never leaves the machine that recorded it. The Claude Harness also reports when the API drops the reasoning.                  |

Several Sessions can continue one Recording at the same time. Each of them has its own Workspace and its own copy of the history. None of them changes the Recording.

## Choosing a Recording

A Turn can have several Recordings. For example, two teammates can each record it. A Recording follows the same reuse rule as an Attempt. A single Recording is enough for a Turn. The Runner chooses one Recording for each Case and Condition in this order:

1. It takes a Recording that already has enough reusable Attempts of the Case. No Session has to start. The Recording can therefore come from any machine.
2. Otherwise, it looks at the Recordings that this machine can continue. It takes the one with the most reusable Attempts of the Case. This leaves the fewest Attempts to run.
3. Otherwise, it records the Turn again. Every Case that needs a new Recording shares this one.

A Case can move to another Recording this way. Only the Attempts that continue the new Recording count there. Attempts that continue different Recordings never count together. A Case keeps its Recording for both Waves.

The Claude Harness can report that the API dropped the reasoning of a history. This happens when the user changes the account on the same machine. The Runner then takes these steps:

1. It discards the Session.
2. It stops using the Resume Data of the Recording and of every Turn before it. The same account recorded all of them.
3. It continues the earliest other Recording that this machine can continue. Without one, it records the Turns again.

The API could also drop the reasoning of a Recording that the same Invocation made. Another Recording would give the same result. The Runner therefore keeps the Sessions that continue it.
