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

import { APP_URI, JSON_REPORT } from './report/index.ts';
import { selection } from './selection.ts';

const RunInput = z
	.strictObject({
		...selection,
		mode: z
			.enum(['lite', 'full'])
			.describe('Run the first Wave with `lite` or evaluate all required Waves with `full`.'),
		refresh: z
			.enum(['all', 'baseline', 'plugin'] satisfies typeof REFRESH_SCOPES)
			.exactOptional()
			.describe(
				'Replace stored evidence for the named Condition or both with `all`. Omit to reuse unchanged evidence.',
			),
	})
	.describe(
		'`mode` applies to the Cases selected by `globs`. Refreshing shared Recordings can cause other Cases to rerun later. For a Pin, choose `full` and omit `globs`.',
	);
type RunInput = z.infer<typeof RunInput>;

const RunOutput = z
	.strictObject({
		outcome: z
			.enum([
				'success',
				'stopped',
				'interrupt',
				'failed',
				'regressed',
				'unresolved',
				'conflict',
			])
			.describe(
				'Overall evaluation result across Harnesses. Task completion alone does not imply success.',
			),
		reports: z
			.array(
				z
					.strictObject({
						harness: z
							.string()
							.describe('Harness ID for report lookup and Pin selection.'),
						id: z
							.string()
							.describe('Full report ID shared by Harnesses in this Invocation.'),
						file: z.string().describe('Local JSON report path.'),
						json: z
							.string()
							.describe(
								'Read this URI with `resources/read` for the full JSON report.',
							),
						html: z
							.string()
							.optional()
							.describe(
								'Standalone HTML Resource URI when the HTML Reporter is installed.',
							),
						failed: z.int().nonnegative().describe('Failed enforcement findings.'),
						unresolved: z.int().nonnegative().describe('Unresolved findings.'),
						regressions: z
							.array(z.enum(['target', 'canary']))
							.readonly()
							.describe('Roles whose Plugin Runs regressed against the current Pin.'),
						stopped: z
							.enum(['interrupt', 'rate_limit', 'error'])
							.optional()
							.describe('Reason this Harness stopped early. Omitted on completion.'),
						pinConflict: z
							.boolean()
							.describe(
								'Whether changes to both the Case and plugin conflict with the Pin.',
							),
					})
					.describe(
						'Use `harness` and `id` together to identify one report. `file`, `json`, and `html` refer to the same evaluation.',
					),
			)
			.describe('One summary per available Harness report.'),
	})
	.describe(
		'Check every report even when `outcome` indicates a stop. Other Harnesses may have completed successfully.',
	);
type RunOutput = z.infer<typeof RunOutput>;

const RUN_TOOL = {
	description:
		'Evaluate a trusted Suite as an MCP Task. Sessions can incur charges. Use `list_cases` to check pending work first.\n\nKeep the connection open. Poll `tasks/get` with `taskId` for progress and the result. Use `tasks/cancel` to interrupt. Check `isError` before reading the outcome. To reopen a saved report, use `resources/list` and `resources/read` instead of starting another evaluation.',
	inputSchema: RunInput,
	outputSchema: RunOutput,
	annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
};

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
			typeof html === 'undefined'
				? RUN_TOOL
				: { ...RUN_TOOL, _meta: { ui: { resourceUri: APP_URI } } },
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
	const details = new Map<string, HarnessOutcome>();
	for (const detail of outcome.details) details.set(detail.harness, detail);
	return {
		outcome: outcome.reason,
		reports: reports.map(({ harness, file, report }) => {
			const detail = details.get(harness);
			if (typeof detail === 'undefined') {
				throw new MissingHarnessOutcomeError(harness, report.id);
			}

			const { failed, unresolved, regressions, stopped, pinConflict } = detail;
			const address = { harness, id: report.id };
			return {
				harness,
				id: report.id,
				json: JSON_REPORT.uri.expand(address),
				html: html?.expand(address),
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
