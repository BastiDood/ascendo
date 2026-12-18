import { getCollection } from 'astro:content';

import { SECTIONS } from '#content.config.ts';

/** The pages of the docs, grouped by section in the order of the sidebar. */
export async function getSections() {
	const pages = await getCollection('docs');
	pages.sort(({ data: a }, { data: b }) => a.order - b.order);
	const groups = Object.groupBy(pages, ({ data }) => data.section);
	return SECTIONS.map(section => ({
		section,
		pages:
			groups[section]?.map(entry => ({
				entry,
				href: `/docs/${entry.id}/`,
			})) ?? [],
	}));
}

export type Sections = Awaited<ReturnType<typeof getSections>>;
export type DocPage = Sections[number]['pages'][number];
