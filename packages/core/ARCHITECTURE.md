# Suite Contracts

`@ascendo/core` defines the contracts that a Suite author uses to describe a Suite and grade its Runs. The author-facing entry exports configuration, Tools, Resources, Worlds, Graders, and their evidence types. The generated Suite types extend these contracts with the Fake Servers and database of one Suite.

- `@ascendo/core/presets` builds Assertions and Metrics over the trace and the Workspace. A selection describes Evidence. Only a completed check can grade a Session. The grading contract marks each Assertion and Metric so Discovery can recognize checks across copies of the package. Combinators accept Assertions. A threshold converts a Metric to an Assertion. Custom checks share the same synchronous or asynchronous evaluation contract.
- `@ascendo/core/harness` defines how a Harness derives a Plugin Scope and receives Fake Servers and Session inputs. It defines the outcomes and Evidence that a Harness returns. The Harness prepares once for all Judges of a graded Session. The Runner supplies definitions and read-only queries for connected Fake Servers with nonblank schema definitions. The Harness exposes database Tools only when the Runner supplies at least one database. Concurrent Votes receive independent prompts, overrides, logs, and temporary directories. A Harness can declare independent scheduling policies for Runs and Votes. By default, the Runs of one Chain take turns. The first Vote of each Judge must then succeed before the others start.
- `@ascendo/core/database` defines how the database adapter reads a schema, inserts the rows of a World, and wraps SQLite for Suite code. It declares a stable ID and can supply the effective settings that affect database behavior.

The Runner reads the Suite and executes these contracts. Each Harness adapter defines the behavior of its Harness.

## Assertion Logic

Assertions use Strong Kleene three-valued logic (K3). In the order Fail, Unavailable, Pass, conjunction takes the minimum and disjunction takes the maximum. Negation exchanges Pass and Fail. It preserves Unavailable. Empty conjunction yields Pass. Empty disjunction yields Fail. Distributivity and De Morgan's laws hold. An Assertion or its negation can still be Unavailable.

Evaluation proceeds from left to right. A decisive result skips the remaining checks. A successful conjunction of multiple Assertions summarizes the number that passed. A successful disjunction names the first passing alternative. A single Assertion retains its rationale in either group. Successful negation omits the rejected explanation. A passing threshold reports the measurement and minimum. A decisive failure retains its rationale. Separate lines distinguish missing Evidence or failed alternatives. A Grader Error in an evaluated check propagates. It has no truth value. An inclusive threshold compares an available Metric to a minimum. Even a zero threshold preserves Unavailable.
