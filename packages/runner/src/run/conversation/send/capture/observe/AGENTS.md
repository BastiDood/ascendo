# Observation

This subsystem turns the reads of a Session into its Observation: the Excerpts that it observed, the files that its calls named, the Plugins that it observed Whole, its Pessimizations, and its Disclosures. Read the [subsystem architecture](./ARCHITECTURE.md) before you change how a Session observes its Plugins.

- Never parse a command, a script, or a path. Match only exact strings that the Runner computed itself after the one normalization. A plain path that no file has observes nothing. Where any other text names no file, make each Plugin that it can reach Whole.
- Narrow an Observation only where no listed file can be read. A stale reuse is a bug. A needless rerun only costs money.
- Every rule that makes a Plugin Whole records a Pessimization with its reason. A rule that a call or a line of output triggers also records that text as the cause. The reporters warn with it.
- Never attribute a mention of a file that is not inert unless `dangerouslyDeclaredReads` declares it. A declared script records a Disclosure with its cause. Never narrow a mention that also names an undeclared file.
