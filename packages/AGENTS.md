# Ascendo Packages

- Scope a commit that spans several packages as the common ancestor of their scopes (e.g., `adapters` for both adapters). Leave the scope out when they share no ancestor.
- Keep the Agent Skills, the documentation, and the docs site in `web` in step with the implementation. Update them in the same change as the behavior they describe.
- Update the corresponding web pages when the Agent Skills change. Keep documentation, web, and Agent Skill updates in separate commits.
- Use a `Map` for every dictionary. A dictionary is a collection whose keys are data, such as Case IDs, paths, or names. An object inherits keys such as `constructor`. It also loses the key `__proto__` in an assignment and reorders keys such as `10`.
  - Convert an object to a `Map` where it is deserialized: a configuration, front matter, JSON, or a message of an SDK. Give the boundary schema a `Map` as its output.
  - Convert a `Map` to an object only where it is serialized. Every type between the two boundaries holds the `Map`.
  - Keep an object for a closed set of literal keys, such as `Record<Condition, ...>`.
