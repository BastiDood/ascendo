import { on } from 'node:events';
import { transferableAbortSignal } from 'node:util';
import { Worker } from 'node:worker_threads';

import { AscendoError } from '@ascendo/core';

import type { InvocationEvent, RunOptions } from '#run/contract.ts';
import type { evaluate, EvaluationResult } from '#run/index.ts';
import type { clean, listCases } from '#run/inspect/index.ts';
import type { CleanResult } from '#run/inspect/scopes.ts';

interface Operations {
	run: typeof evaluate;
	list: typeof listCases;
	clean: typeof clean;
}

interface OperationResults {
	run: EvaluationResult;
	list: string[];
	clean: CleanResult;
}

interface Invocation<K extends keyof Operations> {
	readonly operation: K;
	readonly input: Parameters<Operations[K]>[0];
	readonly events?: boolean;
}
export type Request = { [K in keyof Operations]: Invocation<K> }[keyof Operations];

interface EventMessage {
	type: 'event';
	event: InvocationEvent;
}
interface ResultMessage<K extends keyof Operations> {
	type: 'result';
	result: OperationResults[K];
}
interface FailureMessage {
	type: 'failure';
	message: string;
}
export type ResponseFor<K extends keyof Operations> =
	| EventMessage
	| ResultMessage<K>
	| FailureMessage;

/** Each worker owns one Suite module graph. It cannot outlive the operation. */
export async function isolate<T extends Request>(
	entry: string,
	request: T,
	onEvent?: RunOptions['onEvent'],
) {
	const url = new URL(entry.endsWith('.ts') ? '../worker.ts' : '../worker.mjs', entry);
	await using worker = new Worker(url, {
		workerData: { ...request, events: typeof onEvent !== 'undefined' } satisfies Request,
		transferList:
			request.operation === 'run' ? [transferableAbortSignal(request.input.signal)] : [],
		stdout: true,
	});
	worker.stdout.pipe(process.stderr, { end: false });
	for await (const args of on(worker, 'message', { close: ['exit'] })) {
		// The private worker checks message variants at their send sites.
		// oxlint-disable-next-line typescript/no-unsafe-assignment
		const message: ResponseFor<T['operation']> = args[0];
		switch (message.type) {
			case 'failure':
				throw new AscendoError(message.message);
			case 'result':
				return message.result;
			case 'event':
				onEvent?.(message.event);
		}
	}
	throw new Error('Invocation worker exited without a result.');
}
