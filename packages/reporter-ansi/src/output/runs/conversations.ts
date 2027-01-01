import { conditionLabel, messageResult, type MessageMark, type Report } from '@ascendo/reporter';

import { prepareTable, type Paint } from '#output/table.ts';

type Runs = Report['runs'];

/** How many Attempts went on after each earlier message of a Case out of those that sent it. */
export function conversationLines(
	cases: Report['cases'],
	byCase: ReadonlyMap<string, Runs>,
	paint: Paint,
) {
	const rows = cases.flatMap(({ id, before }) => {
		const { baseline = [], plugin = [] } = Object.groupBy(
			byCase.get(id) ?? [],
			({ condition }) => condition,
		);
		return before.map((message, index) => [
			{ text: `\`${id}\`` },
			{ text: `\`${message}\`` },
			{ text: wentOn(marksAt(index, baseline)) },
			{ text: wentOn(marksAt(index, plugin)) },
		]);
	});
	if (rows.length === 0) return [];

	const table = prepareTable({
		header: ['Case', 'Earlier Message', conditionLabel('baseline'), conditionLabel('plugin')],
		numeric: [false, false, true, true],
		rows,
	});
	return [paint('bold', 'Attempts That Went On'), ...table.render(paint)];
}

function marksAt(index: number, runs: Runs) {
	return runs.values().map(run => {
		const { mark } = messageResult(run, index);
		return mark;
	});
}

export function wentOn(marks: Iterable<MessageMark>) {
	let sent = 0;
	let went = 0;
	for (const mark of marks) {
		switch (mark) {
			case 'interrupted':
			case 'unsent':
				break;
			case 'answered':
			case 'passed':
				++sent;
				++went;
				break;
			case 'unavailable':
			case 'failed':
			case 'errored':
				++sent;
				break;
		}
	}
	return sent === 0 ? '' : `${went}/${sent}`;
}
