# Observation

This subsystem turns the reads of a Session into its Observation: the Units that it observed and the Plugins that it observed Whole. Read the [subsystem architecture](./ARCHITECTURE.md) before you change how a Session observes its Plugins.

- Never parse a command, a script, or a path. Match only exact strings that core computed itself after the one normalization. Where the match explains nothing, make the Plugin Whole.
- Never narrow an Observation to save a rerun. A stale reuse is a bug. A needless rerun only costs money.
- Every rule that makes a Plugin Whole records a Pessimization with its reason. A rule that a call or a line of output triggers also records that text as the cause. The reporters warn with it.
