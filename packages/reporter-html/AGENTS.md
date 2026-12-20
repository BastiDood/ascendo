# `@ascendo/reporter-html`

This package renders a report as a static HTML page with interactive islands. It reads only the report. Read the [package architecture](./ARCHITECTURE.md) before you change the page, its islands, or how the reporter compiles them.

- Scope the commits of this package as `reporters/html`.

## Islands

- The browser script bundles every island with its imports. Use `@ascendo/reporter` for the report contract and interpretation in an island.
- Spread the props of an island as a plain object on both sides. Any other spread compiles to `mergeProps`. That call takes a hydration key. A spread on one side only moves the keys of the browser. The browser then creates new elements instead of claiming the server markup.
- A section reaches the shared folder of the browser tree through its subpath import, never through a relative parent path.

## Compilation

- Node runs the development load hook synchronously. Compile the TypeScript and JSX of both component trees inside that hook.
- The publication build must replace the development renderer. Keep native compilers external even during declaration generation. Check the tarball for stray native binaries.
- The server build compiles the sources of `@ascendo/ui`. Declare every external import left by those components in the reporter.
- Keep the public declarations independent of JSX and the DOM. No component sources ship with the package.
