# Ascendo

An offline evaluation runner for Claude Code and Codex plugins. It fakes each MCP server of a plugin with a SQLite-backed implementation, runs the plugin through a harness adapter, and grades the result.

Before changing behavior, read [the architecture](./ARCHITECTURE.md) and follow the relevant branch down to the module you are changing. Update the owning document in the same change as the decision.

The "Defined Terms" of the architecture are the required vocabulary of code, comments, documents, and conversation with me. Use those exact terms. Do not substitute synonyms such as "fingerprint" for a digest, "plugin model" for the Plugin Scope, "cache entry" for an Attempt, or "experiment" for a Case.

## Glossary

- "You" are the "Agent" or "Assistant".
- "I" am the "Developer", "Contributor", and "Maintainer" of this project.
- The "User" is the author of a Suite who runs Ascendo on their plugins.

## Documentation

- Make each `ARCHITECTURE.md` sufficient to reason about its module given only the architecture of its ancestors. Assume that context. Never repeat it or send the reader elsewhere to recover it.
- Give each decision one owner. Keep local decisions in the narrowest module that needs them. Put shared assumptions, contracts, and data flow at the lowest common ancestor of the consumers. The parent explains how its children cooperate and links directly to each child's architecture.
- Link down one level of the architecture at a time. Skip directories without architecture. Never traverse a parent, refer to a sibling document, or disguise either with a repository path or URL. Local anchors and external sources are fine.
- Explain the constraints behind a design, the alternatives they rule out, the limits of the guarantee, and why the design works. Preserve correctness arguments and counterexamples. For a possible optimization, say what evidence or capability would justify it. Distinguish deferred work from exclusions by design.
- Omit anything a reader can readily learn from the code. Keep implementation details in JSDoc. Never cite implementation files, functions, types, or error classes. Keep externally observable names where they define a contract, such as Suite files, settings, Store paths, commands, flags, and report fields.
- Match the style of the existing text. Headings, table headers, and row labels are in Title Case with lowercase prepositions. Questions, full sentences, and diagram text are in sentence case.
- Write bold lead-ins in sentence case. In Title Case, a reader could take one for a Defined Term. A Defined Term within a lead-in keeps its capitals.
- An `AGENTS.md` opens with the scope of its directory in one or two sentences. It then says when to read the `ARCHITECTURE.md` beside it. Everything else in it is a gotcha that an agent must not fall into. Put each gotcha in the `AGENTS.md` of the directory that it applies to.
- An `AGENTS.md` repeats nothing of a parent `AGENTS.md` and cites no parent or sibling document. A harness that loads it has already loaded its parents.
- Describe the current design. Write no history or migration notes. Ascendo has public `0.x` releases. Until `1.0`, a change may still break the Store, its layout, and every contract.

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
