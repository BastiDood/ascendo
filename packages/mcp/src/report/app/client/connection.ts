import manifest from '@ascendo/mcp/package.json' with { type: 'json' };
import { App, type AppEventMap } from '@modelcontextprotocol/ext-apps';
import { createTracker } from 'fire-forget';

import { reportReferences, type ReportReference } from './references.ts';

export type ToolResult = ReportReference[] | string;

interface Fragment {
	readonly text: string;
}

export type SectionResult = Fragment | string;

export const WAITING = 'Waiting for evaluation results...';

export class ReportConnection {
	readonly #tracker = createTracker();
	readonly #app = new App({ name: 'ascendo', version: manifest.version });
	readonly #listeners = new AbortController();

	async connect(setResult: (result: ToolResult) => void, dispose: () => void) {
		this.#listen('toolinput', () => {
			setResult(WAITING);
		});
		this.#listen('toolcancelled', () => {
			setResult('Evaluation cancelled.');
		});
		this.#listen('toolresult', result => {
			setResult(this.#selection(result));
		});
		this.#app.onteardown = async () => {
			this.#listeners.abort();
			dispose();
			await this.#tracker.drain();
			return {};
		};
		try {
			await this.#app.connect();
		} catch (error) {
			this.#listeners.abort();
			setResult(Error.isError(error) ? error.message : 'Unable to connect to the host.');
		}
	}

	readonly readSection = async (uri: string, signal: AbortSignal) => {
		const read = this.#requestSection(uri, signal);
		this.#tracker.fire(read);
		return await read;
	};

	#listen<K extends keyof AppEventMap>(event: K, handler: (params: AppEventMap[K]) => void) {
		this.#app.addEventListener(event, handler);
		this.#listeners.signal.addEventListener(
			'abort',
			() => this.#app.removeEventListener(event, handler),
			{ once: true },
		);
	}

	#selection({ structuredContent, isError }: AppEventMap['toolresult']): ToolResult {
		if (isError === true) return 'Evaluation failed. See the Tool result for details.';

		const reports = reportReferences(structuredContent).toArray();
		if (reports.length === 0) return reports;

		const capabilities = this.#app.getHostCapabilities();
		return typeof capabilities?.serverResources === 'undefined'
			? 'Open the HTML report from the Tool result to view it in this host.'
			: reports;
	}

	async #requestSection(uri: string, signal: AbortSignal): Promise<SectionResult> {
		try {
			const { contents } = await this.#app.readServerResource({ uri }, { signal });
			const [fragment] = contents;
			if (
				fragment?.uri !== uri ||
				fragment.mimeType !== 'text/html' ||
				!('text' in fragment)
			) {
				return 'Invalid report section.';
			}
			return fragment.text === '' ? 'No comparisons for this report.' : fragment;
		} catch (error) {
			return Error.isError(error) ? error.message : 'Unable to load this section.';
		}
	}
}
