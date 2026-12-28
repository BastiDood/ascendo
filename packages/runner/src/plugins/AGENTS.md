# Plugins

This subsystem reads the Plugin Source, makes the Plugin Copy, and checks the Plugin Scope that each Harness derives. Read the [subsystem architecture](./ARCHITECTURE.md) before you change how the Runner reads, lists, copies, or checks a Plugin.

- Every field of a Plugin Scope that shapes what a Session observes must enter the scope digest. A field that the digest leaves out keeps the Chain Key when it changes. The lookup then reuses Observations of the old shape. A file that no name invokes stays out on purpose. Its own digest covers it. A new one would otherwise rerun every Case.
- Write each file of the Plugin Copy anew. Never hard-link it to the Plugin Source. A hard link passes on an edit in place. The digests would then no longer describe what the Sessions load.
- The Runner never decides what a Harness loads from a Plugin. Put a rule of a Harness into its adapter.
