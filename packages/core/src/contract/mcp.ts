export interface Annotations {
	readonly audience?: readonly ('user' | 'assistant')[];
	readonly priority?: number;
	/** An ISO 8601 date and time with a `Z` or an offset. */
	readonly lastModified?: string;
}

export interface Icon {
	readonly src: string;
	readonly mimeType?: string;
	readonly sizes?: readonly string[];
	readonly theme?: 'light' | 'dark';
}

export interface TextContent {
	readonly type: 'text';
	readonly text: string;
}

export interface ImageContent {
	readonly type: 'image';
	readonly data: string;
	readonly mimeType: string;
}

export interface AudioContent {
	readonly type: 'audio';
	readonly data: string;
	readonly mimeType: string;
}

export interface ResourceContent {
	readonly type: 'resource';
	readonly resource: {
		readonly uri: string;
		readonly mimeType: string;
		readonly blob: string;
	};
}

export interface LinkContent {
	readonly type: 'resource_link';
	readonly uri: string;
	readonly name: string;
	readonly mimeType?: string;
	readonly description?: string;
}

export type ResponseContent =
	| TextContent
	| ImageContent
	| AudioContent
	| ResourceContent
	| LinkContent;
