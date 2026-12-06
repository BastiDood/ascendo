# `@ascendo/core`

## Gotchas

- Every field of `PluginScope` that shapes what a session observes must enter `scopeDigest`. A field that the digest leaves out keeps the chain key when it changes, so the lookup reuses observations of the old shape.
