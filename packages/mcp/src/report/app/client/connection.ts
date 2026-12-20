import manifest from '@ascendo/mcp/package.json' with { type: 'json' };
import {
	App,
	type AppEventMap,
	type McpUiUpdateModelContextRequest,
} from '@modelcontextprotocol/ext-apps';
import { createTracker } from 'fire-forget';

import { describeView, type AppEvent, type AppState } from './state.ts';

interface Fragment {
	readonly text: string;
}

export type SectionResult = Fragment | string;

/** The only owner of the host connection. It turns host messages into events. */
export class ReportConnection {
	readonly #tracker = createTracker();
	readonly #app = new App({ name: 'ascendo', version: manifest.version });
	readonly #listeners = new AbortController();

	async connect(dispatch: (event: AppEvent) => void, dispose: () => void) {
		this.#listen('toolinput', () => {
			dispatch({ type: 'input' });
		});
		this.#listen('toolcancelled', () => {
			dispatch({ type: 'cancelled' });
		});
		this.#listen('toolresult', ({ structuredContent, isError }) => {
			const capabilities = this.#app.getHostCapabilities();
			const context = this.#app.getHostContext();
			dispatch({
				type: 'result',
				content: structuredContent,
				isError: isError === true,
				resources: typeof capabilities?.serverResources !== 'undefined',
				saved: context?.viewState,
			});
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
			const message = Error.isError(error) ? error.message : 'Unable to connect to the host.';
			dispatch({ type: 'failed', message });
		}
	}

	/** Save the shown view for the next render and tell the model what the user sees. */
	readonly sync = (state: AppState) => {
		if (typeof state === 'string') return;

		const { view } = state;
		const capabilities = this.#app.getHostCapabilities();
		if (
			typeof capabilities?.viewState !== 'undefined' &&
			capabilities.viewState.readOnly !== true
		) {
			this.#tracker.fire(
				this.#app.setViewState({ base: view.report.base, section: view.section }),
			);
		}
		if (typeof capabilities?.updateModelContext?.text === 'undefined') return;

		const { text, structuredContent } = describeView(view);
		const context: McpUiUpdateModelContextRequest['params'] = {
			content: [{ type: 'text', text }],
		};
		if (typeof capabilities.updateModelContext.structuredContent !== 'undefined') {
			context.structuredContent = structuredContent;
		}
		this.#tracker.fire(this.#app.updateModelContext(context));
	};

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
