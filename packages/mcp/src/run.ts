import { resolve } from 'node:path';
import { env } from 'node:process';

import { AscendoError, formatError } from '@ascendo/core';
import type { RefreshScopes, RunOptions, RunResult } from '@ascendo/runner/run/isolated';
import { McpServer, type UriTemplate } from '@modelcontextprotocol/server';
import {
	InMemoryTaskStore,
	type TaskHandle,
	TasksExtension,
} from '@modelcontextprotocol/server/ext/tasks';
import { createTracker, type Tracker } from 'fire-forget';
import { z } from 'zod';

import { JSON_REPORT } from './report/index.ts';
import { selection } from './selection.ts';

type RunInput = z.infer<typeof RunInput>;
const RunInput = z
	.strictObject({
		...selection,
		mode: z
			.enum(['lite', 'full'])
			.describe(
				'Check each Role for a Verdict from Attempt 1 through 3 in `lite` or from Attempt 3 through `maxRuns` in `full`. `maxRuns` defaults to 5 and must be at least 3.',
			),
		refresh: z
			.enum(['all', 'baseline', 'plugin'] satisfies RefreshScopes)
			.exactOptional()
			.describe(
				'Replace stored evidence for the selected Condition. Use `all` for both Conditions. Omit to reuse unchanged evidence.',
			),
	})
	.describe(
		'`mode` applies to the Cases selected by `globs`. For a Pin, choose `full` and omit `globs`.',
	);

type RunOutput = z.infer<typeof RunOutput>;
const RunOutput = z
	.strictObject({
		outcome: z
			.enum([
				'success',
				'stopped',
				'interrupt',
				'errored',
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
						errored: z
							.int()
							.nonnegative()
							.describe(
								'Runs that ended with an error. The report then has no Verdict.',
							),
						failed: z
							.int()
							.nonnegative()
							.describe(
								'Failed Grader requirements and Cases with Blocked Plugin Runs.',
							),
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

const RUN_TOOL = {
	description:
		'Evaluate a trusted Suite as an MCP Task. Sessions can incur charges. Use `list_cases` to check pending work first.\n\nKeep the connection open. Poll `tasks/get` with `taskId` for progress and the result. Use `tasks/cancel` to interrupt. Check `isError` before reading the outcome. To analyze a saved report, read its `json` Resource instead of starting another evaluation. To show it to the user, call `open_report` when the server offers it.',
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
		this.registerTool('run_suite', RUN_TOOL, async (input, ctx) => {
			this.#connection.signal.throwIfAborted();
			const task = await tasks.create(ctx);
			this.#connection.signal.throwIfAborted();
			const handle = store.handle(task.taskId);
			this.#tracker.fire(evaluate(this.#tracker, handle, root, input, html));
			return task;
		});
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

				switch (event.type) {
					case 'limit':
						tracker.fire(task.status(event.message));
						break;
					case 'conflict':
						tracker.fire(
							task.status(`Pin conflict for \`${event.conflict.harness}\`.`),
						);
						break;
					case 'planned':
					case 'finished':
						tracker.fire(
							task.status(
								`${event.progress.finished}/${event.progress.total} Runs finished. Latest Harness: \`${event.progress.harness}\`.`,
							),
						);
						break;
				}
			},
		};

		const { outcome } = await runSuite(invocation);
		const structuredContent = summarize(outcome, html);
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
interface ReportInput extends Pick<Detail['input'], 'harness' | 'file'> {
	readonly report: Pick<Detail['input']['report'], 'id' | 'stopped' | 'pinConflict'>;
}

interface HarnessOutcome extends Pick<Detail, 'errored' | 'failed' | 'unresolved' | 'regressed'> {
	readonly input: ReportInput;
}

interface Evaluation extends Pick<RunResult['outcome'], 'reason'> {
	readonly details: readonly HarnessOutcome[];
}

/** Evaluation outcomes belong to the completed Tool result regardless of CLI exit code. */
export function summarize({ details, reason }: Evaluation, html?: UriTemplate) {
	return {
		outcome: reason,
		reports: details.map(
			({
				input: {
					harness,
					file,
					report: { id, stopped, pinConflict },
				},
				errored,
				failed,
				unresolved,
				regressed,
			}) => {
				const address = { harness, id };
				return {
					harness,
					id,
					json: JSON_REPORT.uri.expand(address),
					html: html?.expand(address),
					file,
					errored: errored?.errored ?? 0,
					failed,
					unresolved,
					regressions: regressed?.roles ?? [],
					stopped: stopped?.reason,
					pinConflict: typeof pinConflict !== 'undefined',
				};
			},
		),
	} satisfies RunOutput;
}
