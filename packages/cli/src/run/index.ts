import { env, stderr, stdout } from 'node:process';

import { pinConflictText, shortReportId } from '@ascendo/reporter';
import { progressLine, reportLines } from '@ascendo/reporter-ansi';
import { runSuite, type RunOptions } from '@ascendo/runner/run/inlined';

import { importHtmlReporter } from '#html.ts';
import { paint, paintError } from '#style.ts';

import { runGate } from './gate.ts';
import { totalNotice } from './progress.ts';

export async function run(
	options: Pick<
		RunOptions,
		'root' | 'source' | 'suite' | 'mode' | 'globs' | 'refresh' | 'signal'
	>,
) {
	const html = await importHtmlReporter();
	// Load the renderer before the Suite starts any paid Sessions.
	if (typeof html !== 'undefined') await import('@ascendo/reporter-html/render');

	let previousTotal = 0;

	const runOptions = {
		...options,
		env,
		onEvent(event) {
			switch (event.type) {
				case 'limit':
					stderr.write(`${event.message}\n`);
					break;
				case 'conflict':
					stderr.write(`${pinConflictText(event.conflict)}\n\n`);
					break;
				case 'planned':
					// The next finished run announces every change of the total at once.
					break;
				case 'finished': {
					const { run, progress } = event;
					const notice = totalNotice(previousTotal, progress.total);
					previousTotal = progress.total;

					if (typeof notice !== 'undefined') {
						stderr.write(`${paintError('yellow', notice)}\n`);
					}

					stdout.write(`${progressLine(run, progress, paint)}\n`);
				}
			}
		},
		async present(reports, directory) {
			for (const { harness, file, report } of reports) {
				stdout.write(
					`\n${paint('bold', `\`${harness}\``)}\n\n${reportLines(report, paint).join('\n')}\n`,
				);
				stdout.write(
					`Report ${paint('bold', `\`${shortReportId(report.id)}\``)} of \`${harness}\`: ${paint('dim', `\`${file}\``)}\n`,
				);
			}

			if (typeof html !== 'undefined') {
				for (const { harness, page } of await html.writeHtmlReports(directory, reports)) {
					stdout.write(`HTML Report of \`${harness}\`: ${paint('dim', `\`${page}\``)}\n`);
				}
			}
		},
	} satisfies RunOptions;

	try {
		const { outcome } = await runSuite(runOptions);
		const { code, messages } = runGate(outcome);
		for (const message of messages) stderr.write(`${message}\n`);
		return code;
	} catch (error) {
		if (options.signal.aborted && Error.isError(error) && error.name === 'AbortError') {
			return 130;
		}
		throw error;
	}
}
