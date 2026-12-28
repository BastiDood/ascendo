import type { ReadResourceContent } from '@ascendo/core';
import type { ResourceServer } from '@ascendo/core/harness';
import type { Writable } from 'type-fest';
import { z } from 'zod';

import { Static, Reader } from './data.ts';
import { Template } from './template.ts';

/** Discovery prepares only data shared by all Sessions. */
export interface ResourceCatalog extends Pick<ResourceServer, 'resources' | 'templates'> {
	readonly bodies: ReadonlyMap<string, ReadResourceContent>;
	readonly routes: readonly Template[];
	readonly fallback: Reader | undefined;
}

type Declarations = z.infer<typeof Declarations>;
const Declarations = z.strictObject({
	resources: z.record(z.url(), Static).default({}),
	templates: z.array(Template).default([]),
	read: Reader.exactOptional(),
});

export type ResourcesModule = z.infer<typeof ResourcesModule>;
export const ResourcesModule: z.ZodType<{ default: ResourceCatalog }> = z.object({
	default: Declarations.transform<ResourceCatalog>(prepareResources),
});

function prepareResources(
	{ resources, templates, read }: Declarations,
	{ issues }: z.RefinementCtx,
) {
	const advertised = new Set<string>();
	const templateListings: ResourceServer['templates'] = [];
	for (const { listing } of templates) {
		const { uriTemplate } = listing;
		if (advertised.has(uriTemplate)) {
			issues.push({
				code: 'custom',
				input: templates,
				path: ['templates'],
				message: 'The advertised `uriTemplate` values must be unique.',
			});
			return z.NEVER;
		}
		advertised.add(uriTemplate);
		templateListings.push(listing);
	}

	const listings: ResourceServer['resources'] = [];
	const bodies = new Map<string, ReadResourceContent>();
	for (const [uri, { text, blob, ...metadata }] of Object.entries(resources)) {
		const body: Writable<ReadResourceContent> =
			typeof text === 'undefined' ? { uri, blob } : { uri, text };
		if (typeof metadata.mimeType !== 'undefined') body.mimeType = metadata.mimeType;

		const { _meta: meta } = metadata;
		if (typeof meta !== 'undefined') Object.assign(body, { _meta: meta });
		bodies.set(uri, body);
		listings.push({ uri, ...metadata });
	}

	return {
		resources: listings,
		templates: templateListings,
		bodies,
		routes: templates,
		fallback: read,
	};
}
