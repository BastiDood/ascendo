# Ascendo

An offline evaluation runner for Claude Code and Codex plugins. It fakes each MCP server of a plugin with a SQLite-backed implementation, runs the plugin through a harness adapter, and grades the result.

Read [the architecture](./ARCHITECTURE.md) before you change behavior. Update it in the same change when a decision changes. Each package and some subsystems have an `ARCHITECTURE.md` of their own. The `AGENTS.md` beside it says when to read it.

The "Defined Terms" of the architecture are the required vocabulary of code, comments, documents, and conversation with me. Use those exact terms. Do not substitute synonyms such as "fingerprint" for a digest, "plugin model" for the Plugin Scope, "cache entry" for an Attempt, or "experiment" for a Case.

## Glossary

- "You" are the "Agent" or "Assistant".
- "I" am the "Developer", "Contributor", and "Maintainer" of this project.
- The "User" is the author of a Suite who runs Ascendo on their plugins.

## Documentation

- Keep every `ARCHITECTURE.md` at the level of systems and their data flow. Name no source file, function, type, or error class. Such names go stale. Their behavior belongs in the JSDoc beside the code.
- Match the style of the existing text. Headings, table headers, and row labels are in Title Case with lowercase prepositions. Questions, full sentences, and diagram text are in sentence case.
- Write bold lead-ins in sentence case. In Title Case, a reader could take one for a Defined Term. A Defined Term within a lead-in keeps its capitals.
- Treat the `ARCHITECTURE.md` files as a hierarchy. Each one assumes that the documents of its parent directories are already loaded. Repeat nothing from them.
- An `ARCHITECTURE.md` may link only to a document below its own directory. It never links to a parent or a sibling. State a needed fact of a sibling instead.
- Move a section into the directory of the subsystem that owns it when only that subsystem needs it. Link to it from the parent.
- Keep the product contract in the architecture: the files of a Suite, the front matter and configuration keys, the paths below `.ascendo/`, the commands and flags of `asc`, and the report fields.
- An `AGENTS.md` opens with the scope of its directory in one or two sentences. It then says when to read the `ARCHITECTURE.md` beside it. Everything else in it is a gotcha that an agent must not fall into. Put each gotcha in the `AGENTS.md` of the directory that it applies to.
- An `AGENTS.md` repeats nothing of a parent `AGENTS.md` and cites no parent or sibling document. A harness that loads it has already loaded its parents.
- Describe only the current state. Write no history and no migration notes. Ascendo has public `0.x` releases. Until `1.0`, a change may still break the Store, its layout, and every contract.

## Code

- Verify every claim about a Harness in its source or its binary before code depends on it. Never assume a format detail such as a separator.
- Handle no case that the Harness cannot produce under the configuration of Ascendo.
- Call `parse` in a `try`/`catch` that wraps only the call. Never use `safeParse`.
- Prefer spreading Zod shapes over chaining `.extend()` to reduce TypeScript checking costs. Preserve the unknown-key policy and any object-level validation.
- Prefer iterators and generators to arrays that the code walks once. Read each file and directory once per Invocation.
- Use plain string operations where they do the job. Never use a `RegExp` for them.
- Write no helper that only wraps one expression.
- tsdown writes `exports` and `publishConfig.exports` of each package that it builds. Change the entries of its config instead. Then run the `prepack` script of the package.
- Wrap each notable identifier in backticks in every message for a User or an agent. This covers errors, warnings, terminal output, and Tool results. Identifiers include IDs, names, paths, keys, commands, flags, globs, and versions. Wrap each item of a list on its own. HTML marks up identifiers with `<code>` instead of backticks.
- Write ASCII only in code, tests, and docs. Where a font ligature renders a glyph, write its ASCII sequence, such as `->` for an arrow or `...` for an ellipsis. Comments and the text that a reporter shows to users may use other typographic glyphs where they read more clearly. Examples are middle dots, plus-minus signs, and Greek letters.
- No comment, JSDoc, test name, error message, or document joins two clauses as "X, <preposition> Y", "X, and Y", or "X, because Y". Split the sentence. A serial list keeps its Oxford comma.
- Tests pass structured data to pure logic. No test holds JSON text or data recorded on a real machine such as a user path or a session ID. Keep the parsing of JSON and JSONL in a thin wrapper around the logic. The wrapper needs no test.

## Typical Workflow

Run `pnpm asc` as the base command when you test the CLI.

After a feature, a fix, a refactor, or any other notable change:

1. Run the linter `pnpm lint:fix`.
2. Run the formatter `pnpm fmt:fix`.
3. Run the type checker `pnpm check`.
4. Run the tests `pnpm test`.

Put temporary outputs and artifacts of the project (e.g., sample reports) in `.scratchpad/`.

Write each commit message as a Conventional Commit. Commit package code, Agent Skills, docs, and `@ascendo/web` separately. Use the scope that the `AGENTS.md` of the package states.
