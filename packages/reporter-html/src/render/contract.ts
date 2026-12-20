/** A report section or one of its nested views. */
export type ReportSection = 'summary' | 'summary/settings' | 'verdicts' | 'cases';

export type SectionChoices = readonly (readonly [path: ReportSection, label: string])[];

/** The browser entry points and the text files that the build emits. */
export interface BrowserBundle {
	readonly script: string;
	readonly stylesheet: string;
	readonly files: Readonly<Record<string, string>>;
}

/** A directory URL ending in a slash. Use `./` for assets beside the page. */
export type AssetBase = `${string}/`;
