# `@ascendo/format`

This package formats the numbers that the reporters show. Read the [package architecture](./ARCHITECTURE.md) before you change how a number prints.

- Scope the commits of this package as `format`.
- Import nothing that knows a report, such as `@ascendo/core`. The UI package depends on this one and must stay free of a report.
- Import nothing that needs Node or a browser. The CLI and the browser bundle of the HTML reporter both load this package.
- Never use a formatter as a CSS length. A position or a width takes the raw percent. Display rounding would move the mark.
