import { shortReportId, type Report } from '@ascendo/reporter';
import { renderToString, type JSX } from '@solidjs/web';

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

export function createRenderer(bundle: BrowserBundle) {
	const stylesheet = asset(bundle.stylesheet);
	return { renderBody, renderDocument, renderShell, renderStandalone, stylesheet };

	/** Render the page with relative or absolute asset URLs. */
	function renderDocument(report: Report, assetBase: AssetBase) {
		return renderPage(report, {
			scriptUrl: assetBase + bundle.script,
			stylesheetUrl: assetBase + bundle.stylesheet,
		});
	}

	/** Embed the compiled assets so the page needs no adjacent files. */
	function renderStandalone(report: Report) {
		const script = asset(bundle.script);
		return renderPage(report, { script, stylesheet });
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

	function asset(name: string) {
		const source = bundle.files[name];
		if (typeof source === 'undefined') throw new TypeError(`Missing report asset \`${name}\`.`);
		return source;
	}
}

/** Static markup of the page for an existing document shell. No browser assets. */
function renderBody(report: Report) {
	return renderToString(() => <Page report={report} />, { noScripts: true });
}

/** Render the report with linked or embedded assets. */
function renderPage(report: Report, assets: Assets) {
	const document = renderToString(
		() => (
			<Document title={`Ascendo Report ${shortReportId(report.id)}`} assets={assets}>
				<Page report={report} />
			</Document>
		),
		{ noScripts: true },
	);
	return `<!doctype html>${document}`;
}

function Document({ title, assets, children }: DocumentProps) {
	return (
		<html lang="en">
			<head>
				<meta charset="utf-8" />
				<meta name="viewport" content="width=device-width,initial-scale=1" />
				<title>{title}</title>
				{'script' in assets ? (
					<style innerHTML={assets.stylesheet.replaceAll('</', String.raw`<\/`)} />
				) : (
					<link rel="stylesheet" href={assets.stylesheetUrl} />
				)}
			</head>
			<body>
				{children}
				{'script' in assets ? (
					<script
						type="module"
						innerHTML={assets.script.replaceAll('</', String.raw`<\/`)}
					/>
				) : (
					<script src={assets.scriptUrl} defer />
				)}
			</body>
		</html>
	);
}

interface DocumentProps {
	readonly title: string;
	readonly assets: Assets;
	readonly children: JSX.Element;
}
