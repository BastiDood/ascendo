/** A minimal `evals/+config.ts` for Claude Code. */
export const CONFIG = `import { claude } from '@ascendo/adapter-claude';
import type { Config } from '@ascendo/core';

export default {
	harness: claude({ model: 'claude-sonnet-5-5' }),
	concurrency: 4, // default: 1
} satisfies Config;`;

/** The `+prompt.md` of a first Target. */
export const PROMPT = `---
role: target
---

Triage the failing tests in this repository.`;
