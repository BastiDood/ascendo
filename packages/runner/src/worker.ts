import { parentPort, workerData } from 'node:worker_threads';

import { AscendoError, formatError } from '@ascendo/core';

import type { Request, ResponseFor } from '#isolate.ts';
import type { InvocationEvent } from '#run/contract.ts';

if (parentPort === null) throw new Error('An Invocation requires a parent worker port.');
const port = parentPort;
try {
	// The typed launcher is the only producer of worker data.
	// oxlint-disable-next-line typescript/no-unsafe-argument
	await dispatch(workerData);
} catch (error) {
	if (!(error instanceof AscendoError)) throw error;
	port.postMessage({ type: 'failure', message: formatError(error) } satisfies ResponseFor<never>);
}

async function dispatch(request: Request) {
	switch (request.operation) {
		case 'run': {
			const { evaluate } = await import('#run/index.ts');
			const result =
				request.events === true
					? await evaluate(request.input, forward)
					: await evaluate(request.input);
			port.postMessage({ type: 'result', result } satisfies ResponseFor<'run'>);
			return;
		}
		case 'list': {
			const { listCases } = await import('#run/inspect/index.ts');
			const result = await listCases(request.input);
			port.postMessage({ type: 'result', result } satisfies ResponseFor<'list'>);
			return;
		}
		case 'clean': {
			const { clean } = await import('#run/inspect/index.ts');
			const result = await clean(request.input);
			port.postMessage({ type: 'result', result } satisfies ResponseFor<'clean'>);
		}
	}
}

function forward(event: InvocationEvent) {
	port.postMessage({ type: 'event', event } satisfies ResponseFor<'run'>);
}
