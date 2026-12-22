# `@ascendo/ui`

This package holds the Solid components that the pages of Ascendo share, together with their theme. Read the [package architecture](./ARCHITECTURE.md) before you change a component, the theme, or how the package ships.

- Scope the commits of this package as `ui`.
- Import nothing that reads a report, such as `@ascendo/reporter`. Name a Role or a Verdict as its plain string value. Keep how a report reads or derives a value in its reporter.
- Import nothing that needs Node. Every consumer bundles the components for the browser.
- Never import `tailwindcss` in the theme. The consumer imports it once before the theme. A second import duplicates the base styles and the theme.
- Write every class as one whole literal. Tailwind finds a class only in the text of a source.
- Keep the subpaths of `exports` and `publishConfig.exports` in step. Keep the `solid` condition on every subpath that holds a component.
