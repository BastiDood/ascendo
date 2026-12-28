import {
	Route0,
	type ParamDefinition,
	type SearchParamDefinition,
	type SearchOutput,
} from '@1gr14/route0';
import { AscendoError } from '@ascendo/core';
import type { UnknownRecord } from 'type-fest';
import { z } from 'zod';

import type { Database } from '#database/index.ts';

import { Content, Metadata } from './data.ts';

interface TemplateArguments {
	readonly params: UnknownRecord;
	readonly search: SearchOutput;
	readonly db: Database['handle'];
}

const TemplateReader = z.function({
	input: [z.custom<TemplateArguments>()],
	output: z.promise(Content),
});

class InvalidResourceBaseUriError extends AscendoError {
	override readonly name = 'InvalidResourceBaseUriError';
	readonly baseUri: string;

	constructor(baseUri: string) {
		super(`Resource \`baseUri\` \`${baseUri}\` must hold a scheme and authority.`);
		this.baseUri = baseUri;
	}
}

class InvalidResourceTemplatePatternError extends AscendoError {
	override readonly name = 'InvalidResourceTemplatePatternError';
	readonly template: string;

	constructor(template: string) {
		super(
			`Resource \`template\` \`${template}\` must start with \`/\` and use Route0 path and query syntax.`,
		);
		this.template = template;
	}
}

class UnsupportedResourceTemplatePathError extends AscendoError {
	override readonly name = 'UnsupportedResourceTemplatePathError';
	readonly template: string;

	constructor(template: string) {
		super(
			`Resource \`template\` \`${template}\` requires named path parameters without wildcards or optional segments.`,
		);
		this.template = template;
	}
}

class ReservedResourceQueryError extends AscendoError {
	override readonly name = 'ReservedResourceQueryError';
	readonly template: string;

	constructor(template: string) {
		super(
			`Route0 cannot return the query parameter \`__proto__\` in Resource template \`${template}\`.`,
		);
		this.template = template;
	}
}

type Options = z.infer<typeof Options>;
const Options = z.strictObject({
	...Metadata.shape,
	baseUri: z.string().transform(parseBaseUri),
	template: z.string(),
	read: TemplateReader,
});
export type Template = z.infer<typeof Template>;
export const Template = Options.transform(compileTemplate);

function parseBaseUri(baseUri: string) {
	const base = URL.parse(baseUri);
	if (
		base === null ||
		!baseUri.toLowerCase().startsWith(`${base.protocol}//`) ||
		base.username !== '' ||
		base.password !== '' ||
		baseUri.includes('?') ||
		baseUri.includes('#')
	) {
		throw new InvalidResourceBaseUriError(baseUri);
	}

	switch (base.pathname) {
		case '':
		case '/':
			return base;
		default:
			throw new InvalidResourceBaseUriError(baseUri);
	}
}

function compileTemplate({ baseUri: { protocol, host }, template, read, ...metadata }: Options) {
	const separator = template.indexOf('&');
	const path = separator === -1 ? template : template.slice(0, separator);
	const url = URL.parse(`${protocol}//${host}${path}`);
	if (!template.startsWith('/') || template.endsWith('&') || url?.pathname !== path) {
		throw new InvalidResourceTemplatePatternError(template);
	}

	const route = Route0.create(template);
	const pathParams = Object.entries<ParamDefinition>(route.params);
	if (pathParams.some(([name, { required }]) => name === '*' || !required)) {
		throw new UnsupportedResourceTemplatePathError(template);
	}

	const queryParams = Object.entries<SearchParamDefinition>(route.searchParams);

	if (Object.hasOwn(route.searchParams, '__proto__')) {
		throw new ReservedResourceQueryError(template);
	}

	const queryNames = queryParams.map(([name, { array }]) => (array ? `${name}*` : name));
	const query = queryNames.length === 0 ? '' : `{?${queryNames.join(',')}}`;
	const mutableDefault = queryParams.some(([, param]) => param.default instanceof Date);
	const uriTemplate = `${protocol}//${host}${route.toUriTemplate()}${query}`;
	return { protocol, host, route, mutableDefault, read, listing: { uriTemplate, ...metadata } };
}
