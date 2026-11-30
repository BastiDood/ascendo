import { AscendoError } from '@ascendo/core/adapter';

export class MissingCredentialsError extends AscendoError {
	override readonly name = 'MissingCredentialsError';

	constructor() {
		super('Set CODEX_API_KEY to an OpenAI API key.');
	}
}

/** The API key of every session. Sessions never read the login or the configuration of the user. */
export function credentialsFrom(env: Readonly<Record<string, string | undefined>>) {
	const { CODEX_API_KEY: key } = env;
	if (typeof key === 'undefined' || key === '') throw new MissingCredentialsError();
	return key;
}
