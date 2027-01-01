# Suite Contracts

A Suite can load its own copy of the authoring package. Discovery must recognize a complete Assertion or Metric across package instances. Graders compose Assertions directly. A Metric becomes an Assertion only through a threshold. Otherwise a fraction would have no unambiguous truth value.

## Evidence Selection

The Suite supplies its registry of Fake Servers through generated types. Without that registry TypeScript cannot promise a database handle. A check selects the Runtime, trace, Workspace, a named database, or all connected databases. The configured adapter determines the database handle.

A composite declares the union of its children's requirements so discovery can reject an impossible database request before any paid work. Evaluation loads only the branches it visits. A skipped check cannot incur I/O or produce a Grader Error.

Replies and Workspace files supply literal text. A Suite can transform that text before matching. Only a content check needs the transformation. Checks on the same selection share its result for the Run. Absence and invalid text remain Unavailable. An existence check still asks whether the source exists.

A parsed selection shares one Standard Schema result across its checks for a Run. The schema supplies either a typed value or issues. Rejection proves that validation failed. It establishes nothing about the value a successful parse would have supplied. Checks on that value remain Unavailable even under negation. A successful schema can itself produce `null` or `undefined`. Only the issues signal rejection.

Only Suites that import `@ascendo/core/presets/marked` need the optional peer `marked`. Markdown extraction takes one string so a Suite can also apply it to a field of a Tool input or result. Combining calls or content blocks could match a phrase that no single block contained. Inline formatting can split a word. Joining its parts preserves the word. Distinct blocks need a line break to keep adjacent words apart.

## Assertion Logic

Assertions use Strong Kleene three-valued logic (K3). In the order Fail, Unavailable, Pass, conjunction takes the minimum and disjunction takes the maximum. Negation exchanges Pass and Fail. It preserves Unavailable. Empty conjunction yields Pass. Empty disjunction yields Fail. Distributivity and De Morgan's laws hold. An Assertion or its negation can still be Unavailable.

Evaluation is left to right. A decisive Fail ends a conjunction. A decisive Pass ends a disjunction. Unavailable alone can do neither. Even a threshold of zero cannot turn an absent measurement into a Pass. A Grader Error in an evaluated branch has no truth value and propagates.

## Adapter Boundaries

The Runner supplies a protected Invocation directory for Runtime files that need short paths. A Harness must allocate a private child for each process that needs one. Only the Session scratch directory is intended for agent work.

A Harness describes how a Plugin can reach a Session before execution and supplies native evidence after it. Separate policies for agent Sessions and Votes let the same Runtime use different models, settings, and scheduling. The database adapter describes the schema, accepts World rows, and exposes typed access. Its stable identity and effective settings let a consumer distinguish database semantics without owning the connection lifetime.

A Harness distinguishes a Vote that produced no usable output (`invalid_output`) from a Session failure (`failure`). The Runner validates any returned value against the same Vote contract. A valid Vote uses the result of an Assertion. An explicit `null` with a rationale is Unavailable. Missing output has no such assessment. The Harness casting the Votes can set a nonnegative retry limit per Vote. Omission permits one retry. This keeps retry decisions independent of SDK error text. A rejected rate limit has its own signal because it affects other Sessions.
