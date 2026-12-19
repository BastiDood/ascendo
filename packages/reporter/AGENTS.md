# `@ascendo/reporter`

This package owns the saved report format and its interpretation. Read the [package architecture](./ARCHITECTURE.md) before changing report fields, validation, summaries, or command outcomes.

- Keep all runtime imports usable in the browser.
- To change a field, update its schema and the Runner that supplies it. Preserve omission when the field has no value.
