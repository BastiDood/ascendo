# Suite Discovery

This subsystem reads the Suite and resolves its configuration before Ascendo plans any Runs. Read the [subsystem architecture](./ARCHITECTURE.md) before changing the Suite layout, inheritance, or discovery checks.

- Every layer must declare each inherited setting as a required field in its input interface. The layer immediately above supplies its effective value. Never reach past the parent to look up a default.
- Only authored overrides may be optional. Apply the default once at the outermost layer. Each layer passes its local override to the next layer when present. Only omission inherits.
- For hashing, the effective value is the final value after all applicable overrides. Hash only that value. An inherited default contributes only when it survives every override. Never hash the chain of defaults or the scope that supplied the value.
- Keep source digests separate from setting resolution. A source edit can change the source digest even when the effective value stays the same.
