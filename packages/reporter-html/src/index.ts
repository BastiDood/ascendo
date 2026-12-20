import { buildAssets, loadDocument } from './render/index.ts';
import { writeReports, type WrittenReport } from './write.ts';

export { buildAssets, loadDocument } from './render/index.ts';
export type { Asset, AssetLinks, ReportAssets } from './render/contract.ts';

/**
 * Each report as an HTML page. The pages of one version share a script and a stylesheet. Each page
 * links them relatively. The directory thus stays portable as a whole.
 */
export async function writeHtmlReports(directory: string, reports: readonly WrittenReport[]) {
	if (reports.length === 0) return [];

	const [assets, renderDocument] = await Promise.all([buildAssets(), loadDocument()]);
	return await writeReports(directory, reports, { assets, renderDocument });
}
