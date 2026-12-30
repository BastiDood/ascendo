---
name: ship-new-release
description: Use when preparing and shipping an Ascendo release, including package bumps, release notes, and a signed tag.
---

# Ship New Release

1. Find the previous release tag with `git describe --tags --abbrev=0` and review the diff since that tag. Review the whole history if no tag exists. Choose a patch for compatible fixes, a minor for compatible features, or a major for breaking changes. For `0.x` versions, use a minor bump for breaking changes.
2. Apply SemVer to each package independently. Bump only the packages that need to ship this release.
   - Check each dependent against the changed package's public contract. If the change breaks a supported use by a dependent, give the package that introduced the break a breaking bump. Classify any changes to the dependent by their effect on its own consumers.
   - Let package managers resolve compatible versions within the dependent's published `dependencies` and `peerDependencies` ranges. An older lockfile selection alone never requires a bump.
   - Bump a dependent only when it needs to ship its own changes, a new bundle, or a revised dependency range. Defer incidental wording and documentation edits until its next release.
   - Keep `workspace:^` for internal peers. Verify that the packed manifests contain the intended SemVer ranges.
3. Order the bumped packages by depth, deepest first. The depth of a package is the length of its longest chain of `@ascendo/*` entries in `dependencies` and `peerDependencies` across the whole workspace. Break ties by name. This order puts `@ascendo/cli` first. Derive the release names:
   - The versions list each `name@version` in this order, such as `@ascendo/cli@1.0.0` and `@ascendo/core@0.2.0`.
   - The tag drops the `@ascendo/` scope and the `@` of each version. It joins the versions with `+`, such as `cli1.0.0+core0.2.0`.
   - Use `Ascendo <cli-version>: <headline>` for the title. Use the version of `@ascendo/cli` for `<cli-version>` even when it stays the same.
   - Write the headline as a short phrase in Title Case, usually two to five words. Name one main feature or benefit for Users. Avoid imperative phrasing and lists of changes.
   - Use `chore: bump versions for <core-version> release` for the version bump commit. Replace `<core-version>` with the version of `@ascendo/core` after the bumps.
4. Fill the [changelog template](./assets/changelog-template.md) from the same diff. Follow its comments. Then finish the draft:
   - Compare it with every commit, public export, command, flag, MCP tool, configuration key, and report field that changed since the previous tag. Check each name against the code of both versions. Describe only changes that ship in this release. For each bumped package, check back to its last published version for changes deferred across intervening tags.
   - Replace `{{VERSIONS}}` with a bulleted list of the versions in the same order. Wrap each entry in backticks.
   - Remove unused sections and template comments.
   - Save it in `.scratchpad/tags/` under the tag (e.g., `.scratchpad/tags/cli1.0.0+core0.2.0.md`).
   - Share the version diff, the draft, the tag, and a proposed title in the final message. Ask for approval of all four.
5. Once the bumps are committed and release approval is given, confirm that the approved release commit is the tip of local `main`. Set `$TAG` to the approved tag and `$TITLE` to the approved title. Run the commands below in order. Stop on failure. Add `--draft` to `gh release create` if requested. Then share the release URL.

```bash
git tag --sign --cleanup=verbatim --file ".scratchpad/tags/$TAG.md" "$TAG" main
git verify-tag "$TAG"
git push --atomic origin main "$TAG"
gh release create "$TAG" --title "$TITLE" --verify-tag --notes-from-tag
```
