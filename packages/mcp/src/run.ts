import { resolve } from 'node:path';
import { env } from 'node:process';

import { AscendoError, formatError } from '@ascendo/core';
import type { REFRESH_SCOPES, RunOptions, RunResult } from '@ascendo/runner/run/isolated';
import { McpServer, type UriTemplate } from '@modelcontextprotocol/server';
import {
	InMemoryTaskStore,
	type TaskHandle,
	TasksExtension,
} from '@modelcontextprotocol/server/ext/tasks';
import { createTracker, type Tracker } from 'fire-forget';
import { z } from 'zod';

import { jsonReport } from './report.ts';
import { selection } from './selection.ts';

const RunInput = z.strictObject({
	...selection,
	mode: z
		.enum(['lite', 'full'])
		.describe('Run the first Wave with `lite` or evaluate all required Waves with `full`.'),
	refresh: z
		.enum(['all', 'baseline', 'plugin'] satisfies typeof REFRESH_SCOPES)
		.exactOptional()
		.describe(
			'Replace stored evidence for the selected Conditions. Omit to reuse unchanged evidence.',
		),
});
type RunInput = z.infer<typeof RunInput>;

const RunOutput = z.strictObject({
	outcome: z.enum([
		'success',
		'stopped',
		'interrupt',
		'failed',
		'regressed',
		'unresolved',
		'conflict',
	]),
	reports: z.array(
		z.strictObject({
			harness: z.string(),
			id: z.string().describe('Report ID.'),
			file: z.string().describe('Local JSON report path.'),
			json: z.string().describe('JSON report Resource URI.'),
			html: z
				.string()
				.optional()
				.describe('Standalone HTML report Resource URI when available.'),
			failed: z.int().nonnegative().describe('Failed enforcement findings.'),
			unresolved: z.int().nonnegative().describe('Unresolved findings.'),
			regressions: z.array(z.enum(['target', 'canary'])).readonly(),
			stopped: z.enum(['interrupt', 'rate_limit', 'error']).optional(),
			pinConflict: z.boolean(),
		}),
	),
});
type RunOutput = z.infer<typeof RunOutput>;

export class TaskServer extends McpServer {
	readonly #store: InMemoryTaskStore;
	readonly #tracker = createTracker();
	readonly #connection = new AbortController();

	constructor(identity: { name: string; version: string }, root: string, html?: UriTemplate) {
		const store = new InMemoryTaskStore();
		const tasks = new TasksExtension(store);
		super(identity, { extensions: [tasks] });
		this.#store = store;
		this.registerTool(
			'run_suite',
			{
				description:
					'Evaluate a trusted Suite as an MCP Task. Starts Harness Sessions that can incur usage charges. Poll `tasks/get` for progress and report paths.',
				inputSchema: RunInput,
				outputSchema: RunOutput,
				annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
			},
			async (input, ctx) => {
				this.#connection.signal.throwIfAborted();
				const task = await tasks.create(ctx);
				this.#connection.signal.throwIfAborted();
				const handle = store.handle(task.taskId);
				this.#tracker.fire(evaluate(this.#tracker, handle, root, input, html));
				return task;
			},
		);
	}

	override async close() {
		this.#connection.abort(new Error('The MCP connection is closing.'));
		this.#store.close();
		try {
			await this.#tracker.drain();
		} finally {
			await super.close();
		}
	}
}

async function evaluate(
	tracker: Tracker,
	task: TaskHandle,
	root: string,
	{ suite, marketplace, ...options }: Readonly<RunInput>,
	html?: UriTemplate,
) {
	try {
		const { runSuite } = await import('@ascendo/runner/run/isolated');
		task.signal.throwIfAborted();

		const invocation: RunOptions = {
			...options,
			root,
			suite: resolve(root, suite),
			source: resolve(root, marketplace),
			env,
			signal: task.signal,
			onEvent(event) {
				if (task.signal.aborted) return;

				const message =
					event.type === 'conflict'
						? `Pin conflict for \`${event.conflict.harness}\`.`
						: `${event.progress.finished}/${event.progress.total} Runs finished. Latest Harness: \`${event.progress.harness}\`.`;
				tracker.fire(task.status(message));
			},
		};

		const result = await runSuite(invocation);
		const structuredContent = summarize(result, html);
		const text = `Evaluation outcome: \`${structuredContent.outcome}\`. Reports: ${structuredContent.reports.length}.`;
		await task.complete({ structuredContent, content: [{ type: 'text', text }] });
	} catch (error) {
		if (task.signal.aborted) return;

		const text =
			Error.isError(error) && !(error instanceof AscendoError)
				? error.message
				: formatError(error);
		await task.complete({ isError: true, content: [{ type: 'text', text }] });
	}
}

type Detail = RunResult['outcome']['details'][number];
interface HarnessOutcome extends Pick<Detail, 'harness' | 'failed' | 'unresolved' | 'regressions'> {
	readonly stopped?: Detail['stopped'];
	readonly pinConflict?: Detail['pinConflict'];
}

interface Evaluation {
	readonly reports: readonly {
		readonly harness: string;
		readonly file: string;
		readonly report: { readonly id: string };
	}[];
	readonly outcome: {
		readonly reason: RunResult['outcome']['reason'];
		readonly details: readonly HarnessOutcome[];
	};
}

/** A Runner invariant failed before the Tool could associate a report with its findings. */
export class MissingHarnessOutcomeError extends Error {
	override readonly name = 'MissingHarnessOutcomeError';
	readonly harness: string;
	readonly report: string;

	constructor(harness: string, report: string) {
		super(`Missing outcome for report \`${report}\` of Harness \`${harness}\`.`);
		this.harness = harness;
		this.report = report;
	}
}

/** Evaluation outcomes belong to the completed Tool result regardless of CLI exit code. */
export function summarize({ reports, outcome }: Evaluation, html?: UriTemplate) {
	const details = new Map(outcome.details.map(detail => [detail.harness, detail]));
	return {
		outcome: outcome.reason,
		reports: reports.map(({ harness, file, report }) => {
			const detail = details.get(harness);
			if (typeof detail === 'undefined') {
				throw new MissingHarnessOutcomeError(harness, report.id);
			}

			const { failed, unresolved, regressions, stopped, pinConflict } = detail;
			return {
				harness,
				id: report.id,
				json: jsonReport.uri.expand({ harness, id: report.id }),
				html: html?.expand({ harness, id: report.id }),
				file,
				failed,
				unresolved,
				regressions,
				stopped: stopped?.reason,
				pinConflict: typeof pinConflict !== 'undefined',
			};
		}),
	} satisfies RunOutput;
}
