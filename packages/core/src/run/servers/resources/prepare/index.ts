import type { Writable } from 'type-fest';
import { z } from 'zod';

import type { ListedResourceTemplate, Resource, ReadResourceContent } from '#contract/resources.ts';

import { Static, Reader } from './data.ts';
import { Template } from './template.ts';

/** Discovery prepares only data shared by all Sessions. */
export interface ResourceCatalog {
	readonly resources: readonly Resource[];
	readonly templates: readonly ListedResourceTemplate[];
	readonly bodies: ReadonlyMap<string, ReadResourceContent>;
	readonly routes: readonly z.infer<typeof Template>[];
	readonly fallback: Reader | undefined;
}

const Declarations = z.strictObject({
	resources: z.record(z.url(), Static).default({}),
	templates: z.array(Template).default([]),
	read: Reader.exactOptional(),
});

export const ResourcesModule: z.ZodType<{ default: ResourceCatalog }> = z.object({
	default: Declarations.transform<ResourceCatalog>(prepareResources),
});

function prepareResources(
	{ resources, templates, read }: z.infer<typeof Declarations>,
	{ issues }: z.RefinementCtx,
) {
	const advertised = new Set<string>();
	const templateListings: ListedResourceTemplate[] = [];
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

	const listings: Resource[] = [];
	const bodies = new Map<string, ReadResourceContent>();
	for (const [uri, { text, blob, ...metadata }] of Object.entries(resources)) {
		const body: Writable<ReadResourceContent> =
			typeof text === 'string' ? { uri, text } : { uri, blob };
		if (typeof metadata.mimeType !== 'undefined') body.mimeType = metadata.mimeType;
		const { _meta: meta } = metadata;
		if (typeof meta !== 'undefined') Object.assign(body, { _meta: meta });
		bodies.set(uri, Object.freeze(body));
		listings.push({ uri, ...metadata });
	}

	return Object.freeze({
		resources: freeze(listings),
		templates: freeze(templateListings),
		bodies,
		routes: templates,
		fallback: read,
	});
}

/** Only parsed listing data belongs to the catalog. No Suite objects or callbacks are frozen. */
function freeze<Value>(value: Value): Readonly<Value> {
	if (typeof value === 'object' && value !== null) {
		for (const child of Object.values(value)) freeze(child);
	}
	return Object.freeze(value);
}
