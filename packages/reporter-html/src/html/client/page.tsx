import { shortReportId, type Report } from '@ascendo/core';
import { Show } from 'solid-js';

import { Island } from './island.tsx';

/**
 * Static except for its islands, which hydrate in the browser. It renders only on the server. A case
 * without a score has no bar, and the chart goes when no case has one.
 */
export function Page({ report }: { report: Report }) {
	const scores = report.cases.flatMap(({ id, plugin }) =>
		typeof plugin.summary.mean === 'undefined'
			? []
			: [{ case: id, score: plugin.summary.mean }],
	);
	return (
		<main class="mx-auto max-w-3xl p-8 font-sans text-slate-900">
			<h1 class="text-2xl font-semibold">Report {shortReportId(report.id)}</h1>
			<p class="mt-1 text-sm text-slate-500">
				{report.mode} · {report.settings.run.harness} ·{' '}
				<time datetime={report.startedAt}>{report.startedAt}</time>
			</p>
			<Show when={scores.length > 0}>
				<section class="mt-8">
					<h2 class="text-lg font-medium">Treatment Score by Case</h2>
					<Island name="scores" props={{ scores }} />
				</section>
			</Show>
		</main>
	);
}
