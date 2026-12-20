import type { McpUiResourceMeta } from '@modelcontextprotocol/ext-apps';
import type { McpServer } from '@modelcontextprotocol/server';

import type { LoadRenderer } from '#report/page.ts';

export const APP_URI = 'ui://ascendo/report';
const APP_NAME = 'report-app';
const APP_MIME_TYPE = 'text/html;profile=mcp-app';

/** Report tables read best with the full width. The host may ignore the preference. */
const APP_DISPLAY = {
	availableDisplayModes: ['inline', 'fullscreen'],
	preferredDisplayMode: 'fullscreen',
} satisfies McpUiResourceMeta;

export function registerApp(server: McpServer, loadRenderer: LoadRenderer) {
	server.registerResource(
		APP_NAME,
		APP_URI,
		{ mimeType: APP_MIME_TYPE },
		async (_uri, { mcpReq: { signal } }) => {
			const [{ SCRIPT }, { renderShell }] = await Promise.all([
				import('./script.ts'),
				loadRenderer(),
			]);
			signal.throwIfAborted();
			return {
				contents: [
					{
						uri: APP_URI,
						mimeType: APP_MIME_TYPE,
						text: renderShell(SCRIPT),
						_meta: { ui: APP_DISPLAY },
					},
				],
			};
		},
	);
}
