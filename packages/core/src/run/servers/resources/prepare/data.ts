import { z } from 'zod';

import type {
	ResourceContext,
	ResourceData,
	ResourceMetadata,
	StaticResource,
} from '#contract/resources.ts';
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

const Concrete = Metadata.extend({ size: z.int().nonnegative().exactOptional() });
const Text = { text: z.string(), blob: z.never().exactOptional() };
const Blob = { blob: z.base64(), text: z.never().exactOptional() };
export const Static = z.union([
	Concrete.extend(Text),
	Concrete.extend(Blob),
]) satisfies z.ZodType<StaticResource>;

const ContentMetadata = Metadata.pick({ mimeType: true, _meta: true });
export const Content = z
	.union([ContentMetadata.extend(Text), ContentMetadata.extend(Blob)])
	.optional() satisfies z.ZodType<ResourceData | undefined>;

// Core supplies the context. Pass it through without opening the lazy database snapshot.
export const Reader: z.ZodType<
	(context: ResourceContext<unknown>) => Promise<ResourceData | undefined>
> = z.function({
	input: [z.unknown()],
	output: z.promise(Content),
});
export type Reader = z.infer<typeof Reader>;
