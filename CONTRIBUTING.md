# Contributing

## Development Setup

```sh
# Installs the pinned Node.js versions + package dependencies.
pnpm install
```

Read [the architecture](./ARCHITECTURE.md) before you change behavior. Its Defined Terms are the vocabulary of the code, the documents, the issues, and the pull requests.

## Developer Workflow

Run `pnpm asc` as the base command when you test the CLI. Put temporary outputs of the project (e.g., sample reports) in `.scratchpad/`. Git ignores it.

After a feature, a fix, a refactor, or any other notable change:

1. Run the linter `pnpm lint:fix`.
2. Run the formatter `pnpm fmt:fix`.
3. Run the type checker `pnpm check`.
4. Run the tests `pnpm test`.

## AI Usage

You may use AI agents to write issues, pull requests, and code. Humans read and review all of them. Disclose every use of an agent out of respect for them.

- Name the exact agent and its version together with the model (e.g., `Claude Code 2.1.12 @ claude-opus-5-5`). A vendor name such as "Claude" or "AI" is not enough.
- Disclose the prose of an issue, the prose of a pull request, and the code of a commit on their own.
- End every issue and pull request description with this banner if an agent helped write it:
  ```md
  > [!NOTE]
  > 🤖 This work was assisted in part by Claude Code 2.1.12 (`claude-opus-5-5`).
  ```
- Add an `Assisted-By:` trailer to every commit that an agent wrote any part of. Add one trailer per agent.
  ```git-commit
  fix(core): reject a Grader without a `check`

  Assisted-By: Claude Code 2.1.12 @ claude-opus-5-5
  ```
- Review every line that an agent wrote before you submit it. You must be able to explain it without the agent.
