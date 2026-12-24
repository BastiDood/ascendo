import type {
	ResourceContext,
	ResourceData,
	ResourceMetadata,
	StaticResource,
} from '@ascendo/core';
import { z } from 'zod';

import type { Database } from '#run/database.ts';
import { Annotations, Icon, JsonObject } from '#run/servers/metadata.ts';

export const Metadata = z.strictObject({
	name: z.string().min(1),
	title: z.string().exactOptional(),
	description: z.string().exactOptional(),
	mimeType: z.string().exactOptional(),
	annotations: Annotations.exactOptional(),
	icons: z.array(Icon).exactOptional(),
	_meta: JsonObject.exactOptional(),
} satisfies Record<keyof ResourceMetadata, z.ZodType>);

const Concrete = { ...Metadata.shape, size: z.int().nonnegative().exactOptional() };
const Text = { text: z.string(), blob: z.never().exactOptional() };
const Blob = { blob: z.base64(), text: z.never().exactOptional() };
export const Static = z.union([
	z.strictObject({ ...Concrete, ...Text }),
	z.strictObject({ ...Concrete, ...Blob }),
]) satisfies z.ZodType<StaticResource>;

const { shape: ContentMetadata } = Metadata.pick({ mimeType: true, _meta: true });
export const Content = z
	.union([
		z.strictObject({ ...ContentMetadata, ...Text }),
		z.strictObject({ ...ContentMetadata, ...Blob }),
	])
	.optional() satisfies z.ZodType<ResourceData | undefined>;

// Core supplies the context. Pass it through without opening the lazy database snapshot.
export type Reader = z.infer<typeof Reader>;
export const Reader = z.function({
	input: [z.custom<ResourceContext<Database['handle']>>()],
	output: z.promise(Content),
});
