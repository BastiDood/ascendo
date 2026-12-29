import { ReportSchema, type Report } from '@ascendo/reporter';
import type { MessageTone } from '@ascendo/ui/report-message.tsx';
import type { AppEventMap } from '@modelcontextprotocol/ext-apps';
import { z } from 'zod';

import { REPORT_META } from '#report/page.ts';

/** A message in place of the report. */
export interface Message {
	readonly tone: MessageTone;
	readonly text: string;
}

interface ShownReport {
	readonly report: Report;
}

export type AppState = Message | ShownReport;

export const LOADING: Message = { tone: 'loading', text: 'Loading the report...' };

/** The host started or cancelled the Tool call. */
interface CallEvent {
	readonly type: 'input' | 'cancelled';
}

interface FailedEvent {
	readonly type: 'failed';
	readonly message: string;
}

interface ResultEvent {
	readonly type: 'result';
	readonly result: AppEventMap['toolresult'];
}

/** What the host did. */
export type AppEvent = CallEvent | FailedEvent | ResultEvent;

/** Turn each host event into what the App shows. */
export function present(event: AppEvent): AppState {
	switch (event.type) {
		case 'input':
			return LOADING;
		case 'cancelled':
			return { tone: 'info', text: 'The report request was cancelled.' };
		case 'failed':
			return { tone: 'error', text: event.message };
		case 'result':
			return presentResult(event.result);
	}
}

function presentResult({ isError, content, _meta }: ResultEvent['result']) {
	if (isError === true) {
		const lines: string[] = [];
		for (const block of content) if (block.type === 'text') lines.push(block.text);

		const text = lines.join('\n');
		return {
			tone: 'error',
			text: text === '' ? 'The report could not be opened.' : text,
		} satisfies Message;
	}
	if (typeof _meta === 'undefined') return UNDELIVERED;

	let report: Report;
	try {
		report = ReportSchema.parse(_meta[REPORT_META]);
	} catch (error) {
		if (error instanceof z.ZodError) return UNDELIVERED;
		throw error;
	}
	return { report } satisfies ShownReport;
}

const UNDELIVERED: Message = {
	tone: 'error',
	text: 'The report did not reach this view. Ask the assistant to summarize it instead.',
};
