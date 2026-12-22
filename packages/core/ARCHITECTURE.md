# Suite Contracts

`@ascendo/core` defines the contracts that a Suite author uses to describe a Suite and grade its Runs. The author-facing entry exports configuration, Tools, Resources, Worlds, Graders, and their evidence types. The generated Suite types extend these contracts with the Fake Servers and database of one Suite.

- `@ascendo/core/presets` provides Grader operations that check the trace and the changed files of a Run.
- `@ascendo/core/harness` defines how a Harness derives a Plugin Scope and receives Fake Servers and Session inputs. It also defines the outcomes and evidence that a Harness returns. A Harness can declare independent scheduling policies for Runs and Votes. By default, the Runs of one Chain take turns. The first Vote of each Judge must then succeed before the others start.
- `@ascendo/core/database` defines how the database adapter reads a schema, inserts the rows of a World, and wraps SQLite for Suite code.

The Runner reads the Suite and executes these contracts. Each Harness adapter defines the behavior of its Harness.
