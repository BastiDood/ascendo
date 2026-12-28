# `@ascendo/web`

This package is the Astro site at `https://ascendo.run/`: a landing page and the docs. Read the [package architecture](./ARCHITECTURE.md) before you change a route, the content, the Markdown pipeline, or the deployment.

- Scope the commits of this package as `web`.
- Run the scripts of this package from the root with `pnpm --filter @ascendo/web <script>`. The root `pnpm check` skips this package. Run its own `check` as well.
- Keep `typescript` on the alias of TypeScript 6. `astro check` needs the compiler API that TypeScript 7 lacks.
- Write every class as one whole literal. Tailwind finds a class only in the text of a source.

## Docs

- Write for the User. Explain how to use the CLI, terminal output, and HTML reports to make decisions. Preserve the practical guidance and limitations of the Agent Skills. Leave JSON fields and stored evidence inspection to the Agent Skills. Link a page instead of naming a skill.
- Write in the style of the skills. Use the terms of the glossary skill exactly. Write them in lowercase in prose. Only headings, page titles, buttons, and labels use Title Case.
- Keep the practical rules in words. Put the derivations of the verdicts and their sources on The Math. Link to it from the practical guidance.
- Use a callout for an aside: `NOTE` for background, `TIP` for advice, and `WARNING` for a gotcha that breaks a Suite.
- Write math as LaTeX between `$` signs. A formula that does not parse fails the build.
- Declare every symbol in prose before its formula, such as "Let $K$ be the number of cases". Put every symbol in math, also within a sentence, such as "$t$-test".
- Cite a source with a link in the sentence. Add no footnotes.
- Start a paragraph or a short list without a bold lead-in. Use one only in a longer list of steps or rules that a reader scans and for each assumption in an "Assumptions" section.
- Label a heading with a noun phrase or an instruction. Never open one with "Why", "What", or "How".
- Write for a peer who builds Suites. State the point directly. Ask no rhetorical questions and set no exercises.
- Leave a table cell without a value blank. Write no dash and no "None".
- Add a figure only if it carries the point of the text beside it.

## Islands

- A component of `@ascendo/ui` reads its props once. Solid creates a component without tracking. A signal that a prop reads therefore never updates it. Render the component in a function child that reads each signal into a constant first.
- Hydrate an island with `client:visible` unless it sits above the fold.
