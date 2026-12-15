# Ascendo Packages

- Scope a commit that spans several packages as the common ancestor of their scopes (e.g., `adapters` for both adapters). Leave the scope out when they share no ancestor.
- Keep the Agent Skills, the documentation, and the docs site in `web` in step with the implementation. Update them in the same change as the behavior they describe.
- Update the corresponding web pages when the Agent Skills change. Keep documentation, web, and Agent Skill updates in separate commits.
