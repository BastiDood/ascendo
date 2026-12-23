# UI

This package holds the Solid components that the pages of Ascendo share, together with their theme. It reads no report. It draws the Roles and the Verdicts that every page shows, keyed by their plain string values. Each component takes plain values as props. The HTML reporter renders its page with them. The documentation site renders the same components. A change to how a Role or a Verdict looks therefore reaches both.

## Contract

- Each module is a subpath of the package by its file name, such as `@ascendo/ui/popover.tsx`.
- `@ascendo/ui/theme.css` holds the tokens, the popover fallbacks, and the base styles of the components. A consumer imports it after `tailwindcss`. It registers the sources of the package with Tailwind itself. A consumer therefore never names a path below `node_modules`.
- The components use Tailwind classes with the tokens of the theme. The icons of a Role, a Trigger, and a report message belong to the package. It also names the class sets that many elements repeat, such as those of a badge or a Verdict. The consumer provides the icon plugin of Tailwind.
- The light or the dark set of tokens follows the system theme.
- The score scale uses amber for scores from 50% through scores below 75%. A muted gray square with a horizontal stroke marks Unavailable Evidence.

## Shipping

The package ships its sources and no compiled script. Each consumer compiles the components for its own renderer, such as the static pages of the HTML reporter or the islands of Astro.

- Every subpath of a component carries the `solid` condition. Solid's Vite plugin recognizes a Solid library by that condition. It then compiles the library with the settings of the app instead of pre-bundling it.
- The `default` condition names the same sources. A consumer without Vite compiles them itself. The HTML reporter does so with its development load hook and its server build.
- The published package adds a `types` condition that names emitted declarations. A consumer thus type-checks against the declarations and never against the sources under its own settings. In the workspace, the exports have no `types` condition. Each consumer there type-checks the sources under its own settings.
- Solid and Tailwind are peers. The consumer and the package thus share one runtime and one stylesheet.
