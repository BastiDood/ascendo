import { AscendoError } from '@ascendo/core/adapter';

export interface OauthToken {
	readonly type: 'oauth';
	/** A token from `claude setup-token`. */
	readonly token: string;
}

export interface ApiKey {
	readonly type: 'api-key';
	readonly key: string;
}

/** How each session authenticates. Sessions never read the configuration of the user. */
export type Credentials = OauthToken | ApiKey;

/** The host lacks the credential of the harness. The invocation checks it before any session. */
export class MissingCredentialsError extends AscendoError {
	override readonly name = 'MissingCredentialsError';

	constructor() {
		super('Set ANTHROPIC_API_KEY or CLAUDE_CODE_OAUTH_TOKEN (from `claude setup-token`).');
	}
}

/** An API key wins over an OAuth token. Claude Code applies the same order. */
export function credentialsFrom({
	ANTHROPIC_API_KEY: key,
	CLAUDE_CODE_OAUTH_TOKEN: token,
}: Readonly<Record<string, string | undefined>>): Credentials {
	if (typeof key !== 'undefined' && key !== '') return { type: 'api-key', key };
	if (typeof token !== 'undefined' && token !== '') return { type: 'oauth', token };
	throw new MissingCredentialsError();
}

export function secretOf(credentials: Credentials) {
	switch (credentials.type) {
		case 'api-key':
			return credentials.key;
		case 'oauth':
			return credentials.token;
	}
}

/** The only variables that a session receives from the host. */
export function credentialEnvironment(credentials: Credentials) {
	switch (credentials.type) {
		case 'api-key':
			return { ANTHROPIC_API_KEY: credentials.key };
		case 'oauth':
			return { CLAUDE_CODE_OAUTH_TOKEN: credentials.token };
	}
}
