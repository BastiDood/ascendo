import { on } from 'node:events';
import { transferableAbortSignal } from 'node:util';
import { Worker } from 'node:worker_threads';

import { AscendoError } from '@ascendo/core';

import type { CleanOptions, CleanResult } from '#clean/scopes.ts';
import type { ListOptions } from '#list/index.ts';
import type { EvaluationOptions, InvocationEvent, RunOptions } from '#run/contract.ts';
import type { EvaluationResult } from '#run/index.ts';

interface OperationInputs {
	run: EvaluationOptions;
	list: ListOptions;
	clean: CleanOptions;
}

interface OperationResults {
	run: EvaluationResult;
	list: string[];
	clean: CleanResult;
}

interface Invocation<K extends keyof OperationInputs> {
	readonly operation: K;
	readonly input: OperationInputs[K];
}
export type Request = { [K in keyof OperationInputs]: Invocation<K> }[keyof OperationInputs];

interface EventMessage {
	type: 'event';
	event: InvocationEvent;
}
interface ResultMessage<K extends keyof OperationInputs> {
	type: 'result';
	result: OperationResults[K];
}
interface FailureMessage {
	type: 'failure';
	message: string;
}
export type ResponseFor<K extends keyof OperationInputs> =
	| EventMessage
	| ResultMessage<K>
	| FailureMessage;

/** Each worker owns one Suite module graph. It cannot outlive the operation. */
export async function isolate<T extends Request>(
	entry: string,
	request: T,
	onEvent?: RunOptions['onEvent'],
) {
	const url = new URL(entry.endsWith('.ts') ? '../isolate/worker.ts' : '../worker.mjs', entry);
	await using worker = new Worker(url, {
		workerData: request,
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
