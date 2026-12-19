# `@ascendo/adapter`

This package owns operations that the Runner and Harness adapters share. Read the [package architecture](./ARCHITECTURE.md) before changing its entries or moving work across the Adapter boundary.

- Keep the error classes for Plugin parsing here. Subclass the error from `@ascendo/core` so the Runner and both Harnesses agree on its identity.
- Keep rules for installing Plugins, interpreting Plugin Scopes, and normalizing native evidence with the Harness that supplies them.
