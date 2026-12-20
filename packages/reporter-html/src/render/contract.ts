/** The browser entry points and the text files that the build emits. */
export interface BrowserBundle {
	readonly script: string;
	readonly stylesheet: string;
	readonly files: Readonly<Record<string, string>>;
}
