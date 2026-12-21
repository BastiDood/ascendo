# Suite Contracts

`@ascendo/core` defines the contracts that a Suite author uses to describe a Suite and grade its Runs. The author-facing entry exports configuration, Tools, Resources, Worlds, Graders, and their evidence types. The generated Suite types extend these contracts with the Fake Servers and database of one Suite.

- `@ascendo/core/presets` provides Grader operations that match and order evidence in a Trace.
- `@ascendo/core/harness` defines how a Harness receives Plugin Scopes, Fake Servers, and Session inputs. It also defines the outcomes and evidence that a Harness returns. A Harness can declare independent scheduling policies for Runs and Votes. The defaults serialize Runs of one Session Key and start the first Vote of each Judge before the others.
- `@ascendo/core/database` defines how the database adapter reads a schema, inserts the rows of a World, and wraps SQLite for Suite code.

The [Runner](../runner/ARCHITECTURE.md) reads the Suite and executes these contracts. The [shared Adapter package](../adapter/ARCHITECTURE.md) provides operations for the Runner and Harness adapters. Each Harness adapter defines the behavior of its Harness.
