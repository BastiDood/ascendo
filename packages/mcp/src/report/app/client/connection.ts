import manifest from '@ascendo/mcp/package.json' with { type: 'json' };
import { App, type AppEventMap } from '@modelcontextprotocol/ext-apps';

import type { AppEvent } from './state.ts';

/** The only owner of the host connection. It turns host messages into events. */
export class ReportConnection {
	readonly #app = new App({ name: 'ascendo', version: manifest.version });
	readonly #listeners = new AbortController();

	async connect(dispatch: (event: AppEvent) => void, dispose: () => void) {
		this.#listen('toolinput', () => {
			dispatch({ type: 'input' });
		});
		this.#listen('toolcancelled', () => {
			dispatch({ type: 'cancelled' });
		});
		this.#listen('toolresult', result => {
			dispatch({ type: 'result', result });
		});
		this.#app.onteardown = () => {
			this.#listeners.abort();
			dispose();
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

	#listen<K extends keyof AppEventMap>(event: K, handler: (params: AppEventMap[K]) => void) {
		this.#app.addEventListener(event, handler);
		this.#listeners.signal.addEventListener(
			'abort',
			() => this.#app.removeEventListener(event, handler),
			{ once: true },
		);
	}
}
