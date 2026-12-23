/** A minimal `evals/+config.ts` for Claude Code. */
export const CONFIG = `import { claude } from '@ascendo/adapter-claude';
import type { Config } from '@ascendo/core';

export default {
	harness: [claude({ model: 'claude-sonnet-5-5' })],
	concurrency: 4, // default: 1
} satisfies Config;`;

/** Both cases continue the same turn. Only the requested remedy changes. */
const AFTER_DAMAGE = `---
role: target
after: order/damaged
---`;

export const BRANCHES = [
	{
		id: 'partial-order',
		action: 'Refund',
		prompt: `${AFTER_DAMAGE}\n\nRefund just the damaged item on order 1042.`,
	},
	{
		id: 'damaged-item',
		action: 'Replace',
		prompt: `${AFTER_DAMAGE}\n\nReplace the damaged item on order 1042.`,
	},
] as const;
