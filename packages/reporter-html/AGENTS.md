# `@ascendo/reporter-html`

This package renders a report as a static HTML page with local timestamps. It reads only the report. Read the [package architecture](./ARCHITECTURE.md) before you change the page or its compilation.

- Scope the commits of this package as `reporters/html`.
- A section reaches the shared folder of the page through its subpath import, never through a relative parent path.

## Compilation

- Node runs the development load hook synchronously. Compile the TypeScript and JSX of both component trees inside that hook.
- The publication build must replace the development renderer. Keep native compilers external even during declaration generation. Check the tarball for stray native binaries.
- The server build compiles the sources of `@ascendo/ui`. Declare every external import left by those components in the reporter.
- Keep the public declarations independent of JSX and the DOM. No component sources ship with the package.
