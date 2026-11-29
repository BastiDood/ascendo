import { randomBytes } from 'node:crypto';

/** How many characters of a report ID the CLI prints, the way Git abbreviates a commit. */
const SHORT_LENGTH = 8;

/** 32 lowercase hexadecimal characters, random in every position, so that any prefix is as unique as its length allows. */
export function createReportId() {
	return randomBytes(16).toString('hex');
}

export function shortReportId(id: string) {
	return id.slice(0, SHORT_LENGTH);
}
