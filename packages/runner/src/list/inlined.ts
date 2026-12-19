import { listCases as inspect, type ListOptions } from '#run/inspect/index.ts';
import { ownCheckout } from '#run/lock/index.ts';

export type { ListOptions } from '#run/inspect/index.ts';

export async function listCases(options: ListOptions) {
	using _ = await ownCheckout(options.root);
	return await inspect(options);
}
