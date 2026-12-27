import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as sleep } from 'node:timers/promises';

import { AscendoError } from '@ascendo/core';

import { artifactsDirectory } from '#artifacts.ts';

/** The result code of SQLite for a lock that another connection holds. */
const SQLITE_BUSY = 5;

/** The name of the lock file of the checkout. */
const LOCK = '+lock';

/**
 * The wait after a refusal in milliseconds. On Windows, SQLite retries a refused request twice
 * with a sleep of one timer tick in between. Each refusal thus blocks the event loop for about 31 ms.
 * A wait of a second keeps that near 3% for the lock of the checkout. The lock of a chain is refused
 * within a millisecond. Hundreds of them can wait. A lock is held for minutes. Noticing its release a
 * second late is thus cheap.
 */
const POLL = 1000;

/** `asc clean` holds the lock of the checkout exclusively. It never waits for a run to end. */
export class CheckoutBusyError extends AscendoError {
	override readonly name = 'CheckoutBusyError';

	constructor() {
		super('Another Ascendo command is running in this checkout.');
	}
}

/** Nobody shares the lock of a chain. `sole` only excludes others of its kind, which SQLite refuses without a retry. */
type LockMode = 'shared' | 'exclusive' | 'sole';

/**
 * The lock of the checkout that `asc run` holds shared from before its first read of the store
 * until after its last write. It waits while `asc clean` holds it. A process that waits here holds
 * nothing yet. Ctrl+C thus ends it as usual. Disposal releases the lock.
 */
export async function shareCheckout(root: string, signal?: AbortSignal) {
	const directory = artifactsDirectory(root);
	await mkdir(directory, { recursive: true });
	return await waitForLock(join(directory, LOCK), 'shared', signal);
}

/** List and clean must reject a busy checkout before discovery or worker startup. */
export function exclusive<Input extends { readonly root: string }, Result>(
	operation: (input: Input) => Promise<Result>,
) {
	return async (input: Input) => {
		using _ = await ownCheckout(input.root);
		return await operation(input);
	};
}

/**
 * The lock of the checkout that `asc clean` holds exclusively from before it lists anything until
 * after its last deletion. It fails at once while any other command holds it. Disposal releases it.
 */
export async function ownCheckout(root: string) {
	const directory = artifactsDirectory(root);
	await mkdir(directory, { recursive: true });
	const lock = tryLock(join(directory, LOCK), 'exclusive');
	if (typeof lock === 'undefined') throw new CheckoutBusyError();
	return lock;
}

/**
 * The exclusive lock of a chain at `file`. It waits until no other process holds it. It
 * throws once `signal` aborts. Disposal releases the lock.
 */
export async function lockChain(file: string, signal: AbortSignal) {
	await mkdir(dirname(file), { recursive: true });
	return await waitForLock(file, 'sole', signal);
}

/**
 * Requests the lock with no wait until SQLite grants it. A blocking wait would block the event loop.
 * Without `signal`, it waits until the lock is granted.
 */
async function waitForLock(file: string, mode: LockMode, signal?: AbortSignal) {
	while (true) {
		signal?.throwIfAborted();
		const lock = tryLock(file, mode);
		if (typeof lock !== 'undefined') return lock;

		// oxlint-disable-next-line no-await-in-loop -- each request waits for the refusal of the last one
		await sleep(POLL, void 0, { signal });
	}
}

/**
 * The connection that holds the lock, or nothing when another connection holds a lock that
 * conflicts with it. The journal stays in memory. The lock thus stays one file. WAL would let readers
 * stop blocking writers. The `PRAGMA` itself can be refused. It thus runs inside the request. A
 * shared lock needs a read: a deferred transaction takes no lock before it. A refused read leaves
 * the transaction open. Closing the connection ends it.
 */
export function tryLock(file: string, mode: LockMode) {
	using guard = new DisposableStack();
	const client = guard.use(new DatabaseSync(file, { timeout: 0 }));

	try {
		client.exec('PRAGMA journal_mode = MEMORY');
		switch (mode) {
			case 'exclusive':
				client.exec('BEGIN EXCLUSIVE');
				break;
			case 'sole':
				client.exec('BEGIN IMMEDIATE');
				break;
			case 'shared':
				client.exec('BEGIN');
				client.prepare('SELECT count(*) FROM sqlite_schema').get();
				break;
		}
	} catch (error) {
		if (Error.isError(error) && 'errcode' in error && error.errcode === SQLITE_BUSY) return;
		throw error;
	}
	return guard.move();
}
