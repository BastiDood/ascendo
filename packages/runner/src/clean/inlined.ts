import { clean as prune, type CleanOptions } from '#run/inspect/index.ts';
import { ownCheckout } from '#run/lock/index.ts';

export type { CleanOptions, CleanResult } from '#run/inspect/index.ts';

export async function clean(options: CleanOptions) {
	using _ = await ownCheckout(options.root);
	return await prune(options);
}
