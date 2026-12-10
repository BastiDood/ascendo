---
name: ship-new-release
description: Use when preparing and shipping an Ascendo release, including package bumps, release notes, and a signed tag.
---

# Ship New Release

1. Find the previous release tag with `git describe --tags --abbrev=0` and review the diff since that tag. Review the whole history if no tag exists. Choose a patch for compatible fixes, a minor for compatible features, or a major for breaking changes. For `0.x` versions, use a minor bump for breaking changes.
2. Bump each affected package from its own version and update peer ranges as needed. Include dependents that need a new peer range. Keep `workspace:^` for internal peers so that `pnpm` resolves each range at pack time. Check the packed manifests for the intended ranges.
3. Order the bumped packages by depth, deepest first. The depth of a package is the length of its longest chain of `@ascendo/*` entries in `dependencies` and `peerDependencies` across the whole workspace. Break ties by name. This order puts `@ascendo/cli` first. Derive two names from it:
   - The title joins each `name@version` with a spaced `+`, such as `@ascendo/cli@1.0.0 + @ascendo/core@0.2.0`.
   - The tag drops the `@ascendo/` scope and the `@` of each entry. It joins the entries with `+`, such as `cli1.0.0+core0.2.0`.
4. Fill the [changelog template](./assets/changelog-template.md) from the same diff. Replace `{{TITLE}}` with the title and wrap each of its entries in backticks. Save the draft in `.scratchpad/tags/` under the tag, such as `.scratchpad/tags/cli1.0.0+core0.2.0.md`. Remove unused sections and template comments. Share the version diff, draft, title, and tag for approval.
5. Once the bumps are committed and release approval is given, set `TAG` to the approved tag and `TITLE` to the approved title. Run the commands below in order. Stop on failure. Add `--draft` to `gh release create` if requested. Then share the release URL.

```bash
git tag --sign --cleanup=verbatim --file ".scratchpad/tags/$TAG.md" "$TAG"
git verify-tag "$TAG"
git push --tags
gh release create "$TAG" --title "$TITLE" --verify-tag --notes-from-tag
```
