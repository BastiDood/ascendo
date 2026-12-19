# `@ascendo/core`

Core owns the Suite authoring contracts, Grader presets, and the Harness and database interfaces. Read the [package architecture](./ARCHITECTURE.md) before changing these contracts.

- Scope the commits of this package as `core`.
- An error that a Suite author can fix extends the base error of core. Code that wraps an error passes the original error as `cause`.
- Keep the `Servers`, `Register`, and `Runtimes` declarations available for augmentation through `@ascendo/core`.
