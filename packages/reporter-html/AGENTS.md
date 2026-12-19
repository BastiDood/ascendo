# `@ascendo/reporter-html`

This package renders a report as a static HTML page with interactive islands. It reads only the report. Read the [package architecture](./ARCHITECTURE.md) before you change the page, its islands, or how the reporter compiles them.

- Scope the commits of this package as `reporters/html`.

## Islands

- The browser script bundles every island with its imports. Use `@ascendo/reporter` for the report contract and interpretation in an island.
- Spread the props of an island as a plain object on both sides. Any other spread compiles to `mergeProps`. That call takes a hydration key. A spread on one side only moves the keys of the browser. The browser then creates new elements instead of claiming the server markup.
- A section reaches the shared folder of the browser tree through its subpath import, never through a relative parent path.

## Compilation

- Node does not strip types below `node_modules`. The load hook must compile every TypeScript module of the component tree and of `@ascendo/ui` itself.
- Node runs the hooks of `registerHooks` synchronously. Keep the load hook synchronous.
- The compilers are native binaries that work only as installed dependencies. Never let tsdown bundle a dependency. The build fails when it would.
- The reporter emits only declarations. Import the server entry by its path with its full type.
