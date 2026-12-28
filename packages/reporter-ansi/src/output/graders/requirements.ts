import { absoluteLabel, absoluteEvidence, graderComparisons, type Report } from '@ascendo/reporter';

import { prepareTable, type Cell, type Paint } from '#output/table.ts';

export function requirementLines(cases: Report['cases'], paint: Paint) {
	const rows: Cell[][] = [];
	for (const entry of cases) {
		for (const { id, allowances } of graderComparisons(entry)) {
			for (const allowance of allowances) {
				const { decision, policy, source } = allowance;
				const prefix = [
					{ text: `\`${entry.id}\`` },
					{ text: `\`${id}\`` },
					{ text: absoluteLabel(policy) },
				];
				const suffix = [{ text: decision }, { text: `\`${source}\`` }];
				if (decision === 'cleared') {
					rows.push([...prefix, { text: '-' }, { text: '-' }, { text: '-' }, ...suffix]);
					continue;
				}

				const { limit, runs, interrupted, misses, unavailable, incomplete } = allowance;
				const { attempts, lower, upper, threshold } = absoluteEvidence(allowance);
				const range =
					lower === upper
						? `${lower}/${attempts}`
						: `${lower}/${attempts} to ${upper}/${attempts}`;

				const counts = `${runs - misses.length - incomplete.length} pass, ${misses.length} fail, ${unavailable.length} unavailable`;
				const gaps = incomplete.length - unavailable.length;
				const evidence = [counts];
				if (gaps > 0) evidence.push(`${gaps} incomplete`);
				if (interrupted > 0) evidence.push(`${interrupted} interrupted`);

				rows.push([
					...prefix,
					{ text: `${threshold}/${limit.per}` },
					{ text: range },
					{ text: evidence.join(', ') },
					...suffix,
				]);
			}
		}
	}

	if (rows.length === 0) return [];

	const table = prepareTable({
		header: [
			'Case',
			'Grader',
			'Plugin Requirement',
			'Limit',
			'Possible Rate',
			'Evidence',
			'Result',
			'Source',
		],
		numeric: [false, false, false, true, true, false, false, false],
		rows,
	});
	return [paint('bold', 'Grader Requirements'), ...table.render(paint)];
}
