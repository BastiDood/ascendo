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
