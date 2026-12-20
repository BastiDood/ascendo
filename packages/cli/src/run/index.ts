import { env, stderr, stdout } from 'node:process';
import { styleText } from 'node:util';

import { pinConflictText, shortReportId } from '@ascendo/reporter';
import { progressLine, reportLines, type Paint } from '@ascendo/reporter-ansi';
import { runSuite, type RunOptions } from '@ascendo/runner/run/inlined';

import { importHtmlReporter } from '#html.ts';

import { runGate } from './gate.ts';
import { waveNotice } from './progress.ts';

// `styleText` checks the stream. Piped output and `NO_COLOR` therefore get plain text.
const paint = ((format, text) => styleText(format, text, { stream: stdout })) satisfies Paint;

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
			if (event.type === 'conflict') {
				stderr.write(`${pinConflictText(event.conflict)}\n\n`);
				return;
			}

			const { run: record, progress } = event;
			const notice = waveNotice(previousTotal, progress.total);
			previousTotal = progress.total;

			if (typeof notice !== 'undefined') {
				stderr.write(`${styleText('yellow', notice, { stream: stderr })}\n`);
			}

			stdout.write(`${progressLine(record, progress, paint)}\n`);
		},
		async present(reports, directory) {
			for (const { harness, file, report } of reports) {
				stdout.write(
					`\n${paint('bold', `\`${harness}\``)}\n\n${reportLines(report, paint).join('\n')}\n`,
				);
				stdout.write(
					`Report ${paint('bold', `\`${shortReportId(report.id)}\``)} of \`${harness}\`: \`${file}\`\n`,
				);
			}

			if (typeof html !== 'undefined') {
				for (const { harness, page } of await html.writeHtmlReports(directory, reports)) {
					stdout.write(`HTML report of \`${harness}\`: \`${page}\`\n`);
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
