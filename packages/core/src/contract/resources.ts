import type { NormalizeRouteDefinition, ParamsOutput, SearchOutput } from '@1gr14/route0';
import type { JsonObject, ReadonlyDeep } from 'type-fest';

import type { Annotations, Icon } from './mcp.ts';
import type { Database } from './servers.ts';

export interface ResourceMetadata {
	readonly name: string;
	readonly title?: string;
	readonly description?: string;
	readonly mimeType?: string;
	readonly annotations?: Annotations;
	readonly icons?: readonly Icon[];
	readonly _meta?: ReadonlyDeep<JsonObject>;
}

export interface Resource extends ResourceMetadata {
	readonly uri: string;
	readonly size?: number;
}

export interface ListedResourceTemplate extends ResourceMetadata {
	readonly uriTemplate: string;
}

type ResourceDataMetadata = Pick<ResourceMetadata, 'mimeType' | '_meta'>;

interface ResourceText extends ResourceDataMetadata {
	readonly text: string;
	readonly blob?: never;
}

interface ResourceBlob extends ResourceDataMetadata {
	readonly blob: string;
	readonly text?: never;
}

export type ResourceData = ResourceText | ResourceBlob;

type ResourceAddress = Pick<Resource, 'uri'>;

interface ReadResourceText extends ResourceAddress, ResourceText {}
interface ReadResourceBlob extends ResourceAddress, ResourceBlob {}
export type ReadResourceContent = ReadResourceText | ReadResourceBlob;

interface StaticMetadata extends ResourceMetadata {
	readonly size?: number;
}

interface StaticText extends StaticMetadata, ResourceText {}
interface StaticBlob extends StaticMetadata, ResourceBlob {}
export type StaticResource = StaticText | StaticBlob;
export type ResourceReadResult = ResourceData | undefined | Promise<ResourceData | undefined>;

export interface ResourceContext<Handle = Database> {
	readonly uri: string;
	/** A snapshot of the current Session database. SQLite rejects accidental writes to it. */
	readonly db: Handle;
}

interface RouteContext<Route extends string> {
	readonly params: ParamsOutput<Route>;
	readonly search: SearchOutput<Route>;
}

export interface TemplateContext<Pattern extends string> extends RouteContext<
	NormalizeRouteDefinition<Pattern>
> {
	readonly db: Database;
}

export interface TemplateOptions<Pattern extends string> extends ResourceMetadata {
	readonly baseUri: string;
	readonly template: Pattern;
	readonly read: (context: TemplateContext<NoInfer<Pattern>>) => ResourceReadResult;
}

const DECLARATION = Symbol('Resource template');

/** Only the template helper can infer the reader arguments from the pattern. */
export interface ResourceTemplate {
	readonly [DECLARATION]: true;
}

export function resourceTemplate<const Pattern extends `/${string}`>(
	options: TemplateOptions<Pattern>,
) {
	return { ...options, [DECLARATION]: true } satisfies ResourceTemplate;
}

/** The default export of a Fake Server's `+resources.ts`. */
export interface Resources {
	readonly resources?: Readonly<Record<string, StaticResource>>;
	readonly templates?: readonly ResourceTemplate[];
	/** Receives URIs that no static Resource or template claims. */
	readonly read?: (context: ResourceContext) => ResourceReadResult;
}
