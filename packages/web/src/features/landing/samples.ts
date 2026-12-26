/** A minimal `evals/+config.ts` for Claude Code. */
export const CONFIG = `import { claude } from '@ascendo/adapter-claude';
import type { Config } from '@ascendo/core';

export default {
	harness: [claude()],
} satisfies Config;`;

/** Both cases answer the same reply. Only the requested remedy changes. */
const AFTER_DAMAGE = `---
role: target
after: refunds/damaged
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
