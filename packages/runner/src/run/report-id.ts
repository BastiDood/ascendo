import { randomBytes } from 'node:crypto';

/** 32 lowercase hexadecimal characters, random in every position, so that any prefix is as unique as its length allows. */
export function createReportId() {
	return randomBytes(16).toString('hex');
}

export { shortReportId } from '@ascendo/reporter';
