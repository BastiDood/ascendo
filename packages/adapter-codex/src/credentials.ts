import { AscendoError } from '@ascendo/core/adapter';

/** The host lacks the credential of the harness. The invocation checks it before any session. */
export class MissingCredentialsError extends AscendoError {
	override readonly name = 'MissingCredentialsError';

	constructor() {
		super('Set CODEX_API_KEY to an OpenAI API key.');
	}
}

/** The API key of every session. Sessions never read the login or the configuration of the user. */
export function credentialsFrom({
	CODEX_API_KEY: key,
}: Readonly<Record<string, string | undefined>>) {
	if (typeof key === 'undefined' || key === '') throw new MissingCredentialsError();
	return key;
}
