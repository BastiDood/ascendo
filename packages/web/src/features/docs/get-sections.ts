import { getCollection } from 'astro:content';

import { SECTIONS } from '#content.config.ts';

/** The pages of the docs, grouped by section in the order of the sidebar. */
export async function getSections() {
	const pages = await getCollection('docs');
	pages.sort(({ data: a }, { data: b }) => a.order - b.order);
	return SECTIONS.map(section => ({
		section,
		pages: pages.filter(({ data }) => data.section === section),
	}));
}
