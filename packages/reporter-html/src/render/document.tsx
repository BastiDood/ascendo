import { shortReportId, type Report } from '@ascendo/reporter';
import { HydrationScript, renderToString, useHead, type JSX } from '@solidjs/web';
import { NoHydration, Show } from 'solid-js';

import type { AssetBase, BrowserBundle } from '#render/contract.ts';

import { Page } from './page/index.tsx';

interface EmbeddedAssets {
	readonly script: string;
	readonly stylesheet: string;
}

interface LinkedAssets {
	readonly scriptUrl: string;
	readonly stylesheetUrl: string;
}

type Assets = EmbeddedAssets | LinkedAssets;

export function createRenderer({ script, stylesheet: styles }: BrowserBundle) {
	const stylesheet = styles.source;
	return { renderBody, renderDocument, renderShell, renderStandalone, stylesheet };

	/** Render the page with relative or absolute asset URLs. */
	function renderDocument(report: Report, assetBase: AssetBase) {
		return renderPage(report, {
			scriptUrl: assetBase + script.name,
			stylesheetUrl: assetBase + styles.name,
		});
	}

	/** Embed the compiled assets so the page needs no adjacent files. */
	function renderStandalone(report: Report) {
		return renderPage(report, { script: script.source, stylesheet });
	}

	function renderShell(script: string) {
		const document = renderToString(
			() => (
				<Document title="Ascendo Report" assets={{ script, stylesheet }}>
					<div id="report" class="bg-background text-foreground tabular-nums" />
				</Document>
			),
			{ noScripts: true },
		);
		return `<!doctype html>${document}`;
	}
}

/** Static markup of the page for an existing document shell. No browser assets. */
function renderBody(report: Report) {
	return renderToString(
		() => (
			<NoHydration>
				<Page report={report} />
			</NoHydration>
		),
		{ noScripts: true },
	);
}

/** Render the report with linked or embedded assets. */
function renderPage(report: Report, assets: Assets) {
	const document = renderToString(() => (
		<Document title={`Ascendo Report ${shortReportId(report.id)}`} assets={assets} hydrate>
			<NoHydration>
				<Page report={report} />
			</NoHydration>
		</Document>
	));
	return `<!doctype html>${document}`;
}

function Document({ title, assets, children, hydrate = false }: DocumentProps) {
	useHead(
		'script' in assets
			? [
					{ tag: 'style', props: { children: assets.stylesheet } },
					{ tag: 'script', props: { type: 'module', children: assets.script } },
				]
			: [
					{ tag: 'link', props: { rel: 'stylesheet', href: assets.stylesheetUrl } },
					{ tag: 'script', props: { src: assets.scriptUrl, defer: true } },
				],
	);
	return (
		<html lang="en">
			<head>
				<meta charset="utf-8" />
				<Show when={hydrate}>
					<HydrationScript eventNames={[]} />
				</Show>
				<meta name="viewport" content="width=device-width,initial-scale=1" />
				<title>{title}</title>
			</head>
			<body>{children}</body>
		</html>
	);
}

interface DocumentProps {
	readonly hydrate?: boolean;
	readonly title: string;
	readonly assets: Assets;
	readonly children: JSX.Element;
}
