/** A report section or one of its nested views. */
export type ReportSection = 'summary' | 'summary/settings' | 'verdicts' | 'cases';

/** The browser entry points and the text files that the build emits. */
export interface BrowserBundle {
	readonly script: string;
	readonly stylesheet: string;
	readonly files: Readonly<Record<string, string>>;
}
