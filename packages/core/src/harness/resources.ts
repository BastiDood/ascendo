import type { WritableDeep } from 'type-fest';

import type { ListedResourceTemplate, ReadResourceContent, Resource } from '#contract/resources.ts';

/** The resource endpoints and wire data of a Fake Server in one Session. */
export interface ResourceServer {
	readonly resources: WritableDeep<Resource[]>;
	readonly templates: WritableDeep<ListedResourceTemplate[]>;
	readonly read: (uri: string) => Promise<ReadResourceContent | undefined>;
}
